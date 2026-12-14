import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { NextFunction, Response } from 'express';
import { TaskManagementModule } from '../src/modules/task-management.module.js';
import type { TaskRequest } from '../src/modules/task-access/task-access.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe.skipIf(process.env.TV2_TEST_LOCAL !== '1')('Task API on local PostgreSQL', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const ownerId = randomUUID();
  const outsiderId = randomUUID();
  const workspaceId = randomUUID();
  const otherWorkspaceId = randomUUID();
  const otherBoardId = randomUUID();

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (url.hostname !== '127.0.0.1' || url.pathname !== '/saas_task') {
      throw new Error('TV2 fixture tests require the local Compose database');
    }
    const testing = await Test.createTestingModule({ imports: [TaskManagementModule] }).compile();
    app = testing.createNestApplication();
    app.use((req: TaskRequest & { headers: Record<string, unknown> }, _res: Response, next: NextFunction) => {
      const fixtureActor = req.headers['x-fixture-actor'];
      if (fixtureActor === 'owner') req.user = { id: ownerId };
      if (fixtureActor === 'outsider') req.user = { id: outsiderId };
      next();
    });
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.$transaction(async (tx) => {
      const role = await tx.role.upsert({ where: { name: 'Owner' }, create: { name: 'Owner' }, update: {} });
      for (const [userId, id] of [[ownerId, workspaceId], [outsiderId, otherWorkspaceId]]) {
        await tx.user.create({ data: { id: userId, email: `${userId}@example.test`, fullName: 'TV2 fixture', passwordHash: 'fixture-login-disabled' } });
        await tx.workspace.create({ data: { id, name: 'TV2 workspace', slug: id, ownerId: userId } });
        await tx.workspaceMember.create({ data: { workspaceId: id, userId, roleId: role.id } });
      }
      await tx.board.create({ data: { id: otherBoardId, workspaceId: otherWorkspaceId, name: 'Other board', createdBy: outsiderId } });
    });
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.workspace.deleteMany({ where: { id: { in: [workspaceId, otherWorkspaceId] } } });
        await prisma.user.deleteMany({ where: { id: { in: [ownerId, outsiderId] } } });
      }
    } finally {
      await app?.close();
    }
  });

  it('validates input, scopes resources and persists Board/List/Card changes', async () => {
    const api = request(app.getHttpServer());
    const path = `/api/v1/workspaces/${workspaceId}`;
    const owner = ['x-fixture-actor', 'owner'] as const;
    await api.get(`${path}/boards`).expect(401);
    await api.get(`${path}/boards`).set('x-fixture-actor', 'outsider').expect(403);
    await api.get(`${path}/boards/${otherBoardId}/lists`).set(...owner).expect(404);
    await api.post(`${path}/boards`).set(...owner).send({ name: ' ' }).expect(400);
    const board = await api.post(`${path}/boards`).set(...owner).send({ name: 'Kanban' }).expect(201);
    const lists = `${path}/boards/${String(board.body.id)}/lists`;
    const first = await api.post(lists).set(...owner).send({ name: 'Todo', position: 1 }).expect(201);
    const second = await api.post(lists).set(...owner).send({ name: 'Doing', position: 2 }).expect(201);
    const card = await api.post(`${path}/lists/${String(first.body.id)}/cards`).set(...owner).send({ title: 'Fixture' }).expect(201);
    const cardPath = `${path}/cards/${String(card.body.id)}`;
    await api.post(`${cardPath}/move/${String(second.body.id)}`).set(...owner).send({ position: 1 }).expect(200);
    const saved = await api.get(cardPath).set(...owner).expect(200);
    expect(saved.body.listId).toBe(second.body.id);
    const comment = await api.post(`${cardPath}/comments`).set(...owner).send({ content: 'Fixture comment' }).expect(201);
    await api.patch(`${cardPath}/comments/${String(comment.body.id)}`).set(...owner).send({ content: 'Updated' }).expect(200);
    await api.get(cardPath).set(...owner).expect(200).expect((result) => {
      expect(result.body.comments[0].content).toBe('Updated');
    });
    await api.delete(cardPath).set(...owner).expect(204);
    await api.get(cardPath).set(...owner).expect(404);
  });
});

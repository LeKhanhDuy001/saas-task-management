import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { JwtService } from '@nestjs/jwt';
import { getJwtSecret } from '../src/auth/auth-secrets.js';
import { TaskManagementModule } from '../src/modules/task-management.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe.skipIf(process.env.TV2_TEST_LOCAL !== '1')('Task API on local PostgreSQL', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const ownerId = randomUUID();
  const outsiderId = randomUUID();
  const workspaceId = randomUUID();
  const otherWorkspaceId = randomUUID();
  const planId = randomUUID();
  const otherBoardId = randomUUID();

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (url.hostname !== '127.0.0.1' || url.port !== '55433' || url.pathname !== '/saas_task_e2e') {
      throw new Error('TV2 fixture tests require the isolated E2E database');
    }
    const testing = await Test.createTestingModule({ imports: [TaskManagementModule] }).compile();
    app = testing.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.$transaction(async (tx) => {
      await tx.plan.create({ data: {
        id: planId, name: 'Free', billingCycle: 'monthly', price: 0,
        isActive: true, stripePriceId: null,
        maxMembers: 3, maxBoards: 2, maxStorageMb: 1, features: {},
      } });
      const role = await tx.role.upsert({ where: { name: 'Owner' }, create: { name: 'Owner' }, update: {} });
      for (const [userId, id] of [[ownerId, workspaceId], [outsiderId, otherWorkspaceId]]) {
        await tx.user.create({ data: { id: userId, email: `${userId}@example.test`, isVerified: true, fullName: 'TV2 fixture', passwordHash: 'fixture-login-disabled' } });
        await tx.workspace.create({ data: { id, name: 'TV2 workspace', slug: id, ownerId: userId } });
        await tx.subscription.create({ data: { planId, workspaceId: id, status: 'active' } });
        await tx.workspaceMember.create({ data: { workspaceId: id, userId, roleId: role.id } });
      }
      await tx.board.create({ data: { id: otherBoardId, workspaceId: otherWorkspaceId, name: 'Other board', createdBy: outsiderId } });
    });
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.subscription.deleteMany({ where: { planId } });
        await prisma.plan.deleteMany({ where: { id: planId } });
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
    const jwt = new JwtService({ secret: getJwtSecret('JWT_ACCESS_SECRET') });
    const bearer = (sub: string) => 'Bearer ' + jwt.sign({ sub, type: 'access' }, { expiresIn: '5m' });
    const owner = ['Authorization', bearer(ownerId)] as const;
    await api.get(`${path}/boards`).expect(401);
    await api.get(`${path}/boards`).set('Authorization', bearer(outsiderId)).expect(403);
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

  it('enforces roles, archived read-only mode, collaboration, attachments, and concurrent quotas', async () => {
    const api = request(app.getHttpServer());
    const path = `/api/v1/workspaces/${workspaceId}`;
    const jwt = new JwtService({ secret: getJwtSecret('JWT_ACCESS_SECRET') });
    const bearer = (sub: string) => 'Bearer ' + jwt.sign({ sub, type: 'access' }, { expiresIn: '5m' });
    const owner = ['Authorization', bearer(ownerId)] as const;
    const outsider = ['Authorization', bearer(outsiderId)] as const;

    const memberId = randomUUID();
    const memberRole = await prisma.role.upsert({ where: { name: 'Member' }, create: { name: 'Member' }, update: {} });
    await prisma.user.create({ data: { id: memberId, email: `${memberId}@example.test`, isVerified: true, fullName: 'TV2 member', passwordHash: 'fixture-login-disabled' } });
    await prisma.workspaceMember.create({ data: { workspaceId, userId: memberId, roleId: memberRole.id } });
    const member = ['Authorization', bearer(memberId)] as const;

    try {
      // Member cannot create board (403)
      await api.post(`${path}/boards`).set(...member).send({ name: 'Denied' }).expect(403);

      // Concurrent board creation when 1 of 2 slots remains (TV2-BE06)
      const [b1, b2] = await Promise.all([
        api.post(`${path}/boards`).set(...owner).send({ name: 'QuotaBoard-1', defaultLists: true }),
        api.post(`${path}/boards`).set(...owner).send({ name: 'QuotaBoard-2', defaultLists: true }),
      ]);
      const statuses = [b1.status, b2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);
      const boardId = String(b1.status === 201 ? b1.body.id : b2.body.id);

      const listsRes = await api.get(`${path}/boards/${boardId}/lists`).set(...member).expect(200);
      const listId = String(listsRes.body[0].id);
      const cardRes = await api.post(`${path}/lists/${listId}/cards`).set(...member).send({ title: 'Collab card' }).expect(201);
      const cardPath = `${path}/cards/${String(cardRes.body.id)}`;

      // Collaboration: member assign, outsider rejected, labels, checklist, comment author isolation
      await api.put(`${cardPath}/members/${memberId}`).set(...member).expect(200);
      await api.put(`${cardPath}/members/${outsiderId}`).set(...member).expect(404);
      const labelRes = await api.post(`${cardPath}/labels`).set(...member).send({ name: 'Cloud', color: '#2563eb' }).expect(201);
      const checklistRes = await api.post(`${cardPath}/checklists`).set(...member).send({ title: 'Verify' }).expect(201);
      const itemRes = await api.post(`${cardPath}/checklists/${String(checklistRes.body.id)}/items`).set(...member).send({ content: 'Item 1' }).expect(201);
      await api.patch(`${cardPath}/checklist-items/${String(itemRes.body.id)}`).set(...member).send({ isChecked: true }).expect(200);
      const ownerComment = await api.post(`${cardPath}/comments`).set(...owner).send({ content: 'Owner note' }).expect(201);
      await api.patch(`${cardPath}/comments/${String(ownerComment.body.id)}`).set(...member).send({ content: 'Hijack' }).expect(404);
      await api.delete(`${cardPath}/labels/${String(labelRes.body.labelId)}`).set(...member).expect(204);

      // Attachments: MIME check, incomplete confirm (409), upload + idempotent confirm, download, cross-workspace isolation
      await api.post(`${cardPath}/attachments/presign`).set(...member).send({ fileName: 'bad.exe', contentType: 'application/octet-stream', fileSize: 10 }).expect(400);
      const payload = Buffer.from('hello cloud attachment\n');
      const presign = await api.post(`${cardPath}/attachments/presign`).set(...member).send({
        fileName: 'note.txt', contentType: 'text/plain', fileSize: payload.length,
      }).expect(201);
      await api.post(`${cardPath}/attachments/confirm`).set(...member).send({ token: presign.body.token }).expect(409);
      await api.put(String(presign.body.uploadUrl)).set('Content-Type', 'text/plain').send(payload).expect(204);
      const confirmed = await api.post(`${cardPath}/attachments/confirm`).set(...member).send({ token: presign.body.token }).expect(201);
      await api.post(`${cardPath}/attachments/confirm`).set(...member).send({ token: presign.body.token }).expect(201);
      const attId = String(confirmed.body.id);

      // Cross-workspace download rejected (403)
      await api.get(`${cardPath}/attachments/${attId}/download`).set(...outsider).expect(403);

      // Archived board is read-only for mutations, but allows download
      await api.patch(`${path}/boards/${boardId}`).set(...owner).send({ isArchived: true }).expect(200);
      await api.post(`${cardPath}/comments`).set(...member).send({ content: 'Blocked' }).expect(409);
      const dl = await api.get(`${cardPath}/attachments/${attId}/download`).set(...member).expect(200);
      await api.get(String(dl.body.downloadUrl)).expect(200);
      await api.patch(`${path}/boards/${boardId}`).set(...owner).send({ isArchived: false }).expect(200);

      // Storage quota concurrency (maxStorageMb = 1 MB = 1048576 bytes; two 600KB uploads race)
      const bigBytes = Buffer.alloc(600 * 1024, 'a');
      const [pA, pB] = await Promise.all([
        api.post(`${cardPath}/attachments/presign`).set(...member).send({ fileName: 'a.txt', contentType: 'text/plain', fileSize: bigBytes.length }),
        api.post(`${cardPath}/attachments/presign`).set(...member).send({ fileName: 'b.txt', contentType: 'text/plain', fileSize: bigBytes.length }),
      ]);
      expect(pA.status).toBe(201);
      expect(pB.status).toBe(201);
      await api.put(String(pA.body.uploadUrl)).set('Content-Type', 'text/plain').send(bigBytes).expect(204);
      await api.put(String(pB.body.uploadUrl)).set('Content-Type', 'text/plain').send(bigBytes).expect(204);
      const [cA, cB] = await Promise.all([
        api.post(`${cardPath}/attachments/confirm`).set(...member).send({ token: pA.body.token }),
        api.post(`${cardPath}/attachments/confirm`).set(...member).send({ token: pB.body.token }),
      ]);
      expect([cA.status, cB.status].sort((a, b) => a - b)).toEqual([201, 409]);

      // Cleanup uploaded attachments
      const winnerId = String(cA.status === 201 ? cA.body.id : cB.body.id);
      await api.delete(`${cardPath}/attachments/${attId}`).set(...member).expect(204);
      await api.delete(`${cardPath}/attachments/${winnerId}`).set(...member).expect(204);
    } finally {
      await prisma.card.deleteMany({ where: { createdBy: memberId } });
      await prisma.workspaceMember.deleteMany({ where: { workspaceId, userId: memberId } });
      await prisma.user.deleteMany({ where: { id: memberId } });
    }
  });
});

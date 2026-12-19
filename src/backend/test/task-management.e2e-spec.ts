import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { JwtService } from '@nestjs/jwt';
import { getJwtSecret } from '../src/auth/auth-secrets.js';
import { TaskManagementModule } from '../src/modules/task-management.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { taskBusinessDay } from '../src/modules/task-access/task-workflow.js';

const futureDueDate = () => new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();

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
    const todoPath = `${path}/lists/${String(first.body.id)}/cards`;
    const doingPath = `${path}/lists/${String(second.body.id)}/cards`;
    const review = await api.post(lists).set(...owner).send({ name: 'Chờ duyệt', position: 3 }).expect(201);
    const done = await api.post(lists).set(...owner).send({ name: 'Hoàn thành', position: 4 }).expect(201);
    const dueDate = futureDueDate();
    await api.post(doingPath).set(...owner).send({ title: 'Wrong start', dueDate }).expect(409);
    await api.post(todoPath).set(...owner).send({ title: 'Missing deadline' }).expect(400);
    await api.post(todoPath).set(...owner).send({ title: 'Today', dueDate: taskBusinessDay() + 'T00:00:00.000Z' }).expect(400);
    await api.post(todoPath).set(...owner).send({ title: 'Past', dueDate: '2000-01-01T00:00:00.000Z' }).expect(400);
    const card = await api.post(todoPath).set(...owner).send({ title: 'Fixture', dueDate }).expect(201);
    const cardPath = `${path}/cards/${String(card.body.id)}`;
    await api.post(`${cardPath}/move/${String(first.body.id)}`).set(...owner).send({ position: 2 }).expect(200);
    await api.post(`${cardPath}/move/${String(second.body.id)}`).set(...owner).send({ position: 1, transitionNote: 'Unassigned' }).expect(409);
    await api.patch(cardPath).set(...owner).send({ listId: second.body.id, description: 'Description', transitionNote: 'Unassigned' }).expect(409);
    await api.put(`${cardPath}/members/${ownerId}`).set(...owner).expect(200);
    await api.post(`${cardPath}/move/${String(second.body.id)}`).set(...owner).send({ position: 1 }).expect(409);
    const comment = await api.post(`${cardPath}/comments`).set(...owner).send({ content: 'Fixture comment' }).expect(201);
    // Existing comments and descriptions do not replace a fresh transition note.
    await api.post(`${cardPath}/move/${String(second.body.id)}`).set(...owner).send({ position: 1 }).expect(409);
    await api.post(`${cardPath}/move/${String(second.body.id)}`).set(...owner).send({ position: 1, transitionNote: '   ' }).expect(409);
    await api.patch(cardPath).set(...owner).send({ listId: second.body.id, description: 'Existing description' }).expect(409);
    await api.post(`${cardPath}/move/${String(second.body.id)}`).set(...owner).send({
      position: 1, transitionNote: 'a'.repeat(1001),
    }).expect(400);
    // The note and move must roll back together on an invalid drop.
    await api.post(`${cardPath}/move/${String(second.body.id)}`).set(...owner).send({
      order: { cardId: randomUUID(), after: true }, transitionNote: 'Must roll back',
    }).expect(409);
    await api.get(cardPath).set(...owner).expect(200).expect((result) => {
      expect(result.body.listId).toBe(first.body.id);
      expect(result.body.comments).toHaveLength(1);
    });
    await api.post(`${cardPath}/move/${String(second.body.id)}`).set(...owner).send({
      position: 1, transitionNote: 'Bắt đầu triển khai', expectedListId: first.body.id,
    }).expect(200);
    const saved = await api.get(cardPath).set(...owner).expect(200);
    expect(saved.body.listId).toBe(second.body.id);
    expect(saved.body.description).toBeNull();
    expect(saved.body.comments).toHaveLength(2);
    expect(saved.body.comments[1]).toMatchObject({
      userId: ownerId, content: 'Chuyển trạng thái: Todo → Doing\nBắt đầu triển khai',
    });
    // Stale submissions cannot silently reorder or create duplicate notes.
    await api.post(`${cardPath}/move/${String(second.body.id)}`).set(...owner).send({
      position: 1, transitionNote: 'Bắt đầu triển khai', expectedListId: first.body.id,
    }).expect(409);
    await api.get(cardPath).set(...owner).expect(200).expect((result) => {
      expect(result.body.comments).toHaveLength(2);
    });
    await api.patch(cardPath).set(...owner).send({ dueDate: '2000-01-01T00:00:00.000Z' }).expect(400);
    await api.patch(`${cardPath}/comments/${String(comment.body.id)}`).set(...owner).send({ content: 'Updated' }).expect(200);
    await api.get(cardPath).set(...owner).expect(200).expect((result) => {
      expect(result.body.comments[0].content).toBe('Updated');
    });
    await api.delete(cardPath).set(...owner).expect(204);
    await api.get(cardPath).set(...owner).expect(404);

    const assigned = await api.post(todoPath).set(...owner).send({
      title: 'Assigned on creation', description: 'Ready', dueDate, assigneeIds: [ownerId],
    }).expect(201);
    const assignedPath = `${path}/cards/${String(assigned.body.id)}`;
    await api.get(assignedPath).set(...owner).expect(200).expect((result) => {
      expect(result.body.members).toEqual([{ userId: ownerId }]);
    });
    // Both move endpoints reject skipped columns, even for an assigned Owner.
    await api.post(`${assignedPath}/move/${String(review.body.id)}`).set(...owner).send({ position: 1, transitionNote: 'Skip' }).expect(409);
    await api.patch(assignedPath).set(...owner).send({ listId: done.body.id, transitionNote: 'Skip' }).expect(409);
    await api.get(assignedPath).set(...owner).expect(200).expect((result) => {
      expect(result.body.listId).toBe(first.body.id);
    });
    await api.post(`${assignedPath}/move/${String(second.body.id)}`).set(...owner).send({ position: 1 }).expect(409);
    await api.post(`${assignedPath}/move/${String(second.body.id)}`).set(...owner).send({
      position: 1, transitionNote: 'Start',
    }).expect(200);
    await api.patch(assignedPath).set(...owner).send({ listId: done.body.id, transitionNote: 'Skip' }).expect(409);
    await api.patch(assignedPath).set(...owner).send({ listId: review.body.id }).expect(409);
    await api.patch(assignedPath).set(...owner).send({ listId: review.body.id, transitionNote: 'Request review' }).expect(200);
    await api.patch(assignedPath).set(...owner).send({ listId: first.body.id, transitionNote: 'Skip back' }).expect(409);
    await api.post(`${assignedPath}/move/${String(second.body.id)}`).set(...owner).send({
      position: 1, transitionNote: 'Rework',
    }).expect(200);
    await api.patch(assignedPath).set(...owner).send({ listId: review.body.id, transitionNote: 'Review again' }).expect(200);
    await api.patch(assignedPath).set(...owner).send({ listId: done.body.id }).expect(409);
    await api.patch(assignedPath).set(...owner).send({ listId: done.body.id, transitionNote: 'Approved and complete' }).expect(200).expect((result) => {
      expect(result.body.listId).toBe(done.body.id);
      expect(result.body.completedAt).toBeTruthy();
    });
    await api.patch(assignedPath).set(...owner).send({ completedAt: null }).expect(409);
    await api.patch(assignedPath).set(...owner).send({ title: 'Not allowed' }).expect(409);
    await api.post(`${assignedPath}/move/${String(first.body.id)}`).set(...owner).send({ position: 1 }).expect(409);
    await api.post(`${assignedPath}/comments`).set(...owner).send({ content: 'Not allowed' }).expect(409);
    await api.delete(`${assignedPath}/members/${ownerId}`).set(...owner).expect(409);
    await api.delete(assignedPath).set(...owner).expect(409);
    await api.patch(`${lists}/${String(done.body.id)}`).set(...owner).send({ name: 'Reopened' }).expect(409);
    await api.get(assignedPath).set(...owner).expect(200).expect((result) => {
      expect(result.body.description).toBe('Ready');
      expect(result.body.comments).toHaveLength(5);
      expect(result.body.comments[4]).toMatchObject({
        userId: ownerId, content: 'Chuyển trạng thái: Chờ duyệt → Hoàn thành\nApproved and complete',
      });
    });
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
      const createPath = `${path}/lists/${listId}/cards`;
      await api.post(createPath).set(...member).send({
        title: 'Forbidden assignment', dueDate: futureDueDate(), assigneeIds: [ownerId],
      }).expect(403);
      const cardRes = await api.post(createPath).set(...member).send({ title: 'Collab card', dueDate: futureDueDate() }).expect(201);
      const cardPath = `${path}/cards/${String(cardRes.body.id)}`;
      await api.get(cardPath).set(...member).expect(200).expect((result) => {
        expect(result.body.members).toEqual([{ userId: memberId }]);
      });

      // Member is self-assigned on create and cannot mutate assignments.
      await api.put(`${cardPath}/members/${memberId}`).set(...member).expect(403);
      await api.put(`${cardPath}/members/${ownerId}`).set(...member).expect(403);
      await api.delete(`${cardPath}/members/${memberId}`).set(...member).expect(403);
      await api.put(`${cardPath}/members/${outsiderId}`).set(...owner).expect(404);
      await api.put(`${cardPath}/members/${memberId}`).set(...owner).expect(200);
      const nextListId = String(listsRes.body[1].id);
      await api.post(`${cardPath}/move/${nextListId}`).set(...member).send({ position: 1 }).expect(409);
      await api.post(`${cardPath}/move/${nextListId}`).set(...member).send({
        position: 1, transitionNote: 'Member starts work', expectedListId: listId,
      }).expect(200);
      await api.get(cardPath).set(...member).expect(200).expect((result) => {
        expect(result.body.listId).toBe(nextListId);
        expect(result.body.comments).toHaveLength(1);
        expect(result.body.comments[0].userId).toBe(memberId);
      });

      const otherCard = await api.post(createPath).set(...owner).send({
        title: 'Owner task', description: 'Owner work', dueDate: futureDueDate(), assigneeIds: [ownerId],
      }).expect(201);
      const otherPath = `${path}/cards/${String(otherCard.body.id)}`;
      await api.post(`${otherPath}/move/${String(listsRes.body[1].id)}`).set(...member).send({ position: 1, transitionNote: 'Not my task' }).expect(403);
      await api.delete(otherPath).set(...owner).expect(204);

      // Admin has the same assignment privilege as Owner within this workspace.
      const adminRole = await prisma.role.upsert({ where: { name: 'Admin' }, create: { name: 'Admin' }, update: {} });
      await prisma.workspaceMember.update({
        where: { workspaceId_userId: { workspaceId, userId: memberId } }, data: { roleId: adminRole.id },
      });
      try {
        const adminCard = await api.post(createPath).set(...member).send({
          title: 'Admin assignment', dueDate: futureDueDate(), assigneeIds: [ownerId],
        }).expect(201);
        const adminPath = `${path}/cards/${String(adminCard.body.id)}`;
        await api.get(adminPath).set(...owner).expect(200).expect((result) => {
          expect(result.body.members).toEqual([{ userId: ownerId }]);
        });
        await api.delete(adminPath).set(...member).expect(204);
      } finally {
        await prisma.workspaceMember.update({
          where: { workspaceId_userId: { workspaceId, userId: memberId } }, data: { roleId: memberRole.id },
        });
      }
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

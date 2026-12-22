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
    await api.delete(cardPath).set(...owner).expect(409).expect((result) => {
      expect(result.body.message).toBe('Không thể xóa công việc đã có người phụ trách');
    });
    await api.get(cardPath).set(...owner).expect(200);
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
    // A task outside the first column is protected even after unassigning it.
    await api.delete(cardPath).set(...owner).expect(409).expect((result) => {
      expect(result.body.message).toBe('Chỉ được xóa công việc ở trạng thái đầu tiên');
    });
    await api.delete(`${cardPath}/members/${ownerId}`).set(...owner).expect(204);
    await api.delete(cardPath).set(...owner).expect(409);
    await api.get(cardPath).set(...owner).expect(200).expect((result) => {
      expect(result.body.listId).toBe(second.body.id);
      expect(result.body.members).toHaveLength(0);
      expect(result.body.comments).toHaveLength(2);
    });
    const deletable = await api.post(todoPath).set(...owner)
      .send({ title: 'Unassigned first-column task', dueDate }).expect(201);
    const deletablePath = `${path}/cards/${String(deletable.body.id)}`;
    await api.delete(deletablePath).expect(401);
    await api.delete(deletablePath).set(...owner).expect(204);
    await api.get(deletablePath).set(...owner).expect(404);

    // Concurrent assignment and deletion are serialized on the board lock.
    const race = await api.post(todoPath).set(...owner)
      .send({ title: 'Delete assignment race', dueDate }).expect(201);
    const racePath = `${path}/cards/${String(race.body.id)}`;
    const [assignment, deletion] = await Promise.all([
      api.put(`${racePath}/members/${ownerId}`).set(...owner),
      api.delete(racePath).set(...owner),
    ]);
    expect([[200, 409], [404, 204]]).toContainEqual([assignment.status, deletion.status]);
    if (assignment.status === 200) {
      await api.get(racePath).set(...owner).expect(200).expect((result) => {
        expect(result.body.members).toEqual([{ userId: ownerId }]);
      });
      await api.delete(`${racePath}/members/${ownerId}`).set(...owner).expect(204);
      await api.delete(racePath).set(...owner).expect(204);
    } else {
      await api.get(racePath).set(...owner).expect(404);
    }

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
    await api.delete(assignedPath).set(...owner).expect(409);
    await api.get(assignedPath).set(...owner).expect(200);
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
    const boardPath = `${path}/boards/${String(board.body.id)}`;
    await api.patch(boardPath).set(...owner).send({ isArchived: true }).expect(200);
    await api.delete(boardPath).set(...owner).send({
      reason: 'Completed', confirmation: 'Kanban',
    }).expect(409);
    await api.get(assignedPath).set(...owner).expect(200);
    // Preserve the original active-board quota fixture for the next test.
    await api.patch(boardPath).set(...owner).send({ isArchived: false }).expect(200);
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
      await api.delete(otherPath).set(...member).expect(403);
      await api.delete(otherPath).set(...owner).expect(409);
      await api.delete(`${otherPath}/members/${ownerId}`).set(...owner).expect(204);
      await api.delete(otherPath).set(...member).expect(403);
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
        await api.delete(adminPath).set(...member).expect(409);
        await api.delete(`${adminPath}/members/${ownerId}`).set(...member).expect(204);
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
      await api.put(String(presign.body.uploadUrl)).set('Content-Type', 'text/plain').send(payload).expect(409);
      const attId = String(confirmed.body.id);

      // Cross-workspace download rejected (403)
      await api.get(`${cardPath}/attachments/${attId}/download`).set(...outsider).expect(403);

      // Archived board is read-only for mutations, but allows download
      await api.patch(`${path}/boards/${boardId}`).set(...owner).send({ isArchived: true }).expect(200);
      await api.post(`${cardPath}/comments`).set(...member).send({ content: 'Blocked' }).expect(409);
      const dl = await api.get(`${cardPath}/attachments/${attId}/download`).set(...member).expect(200);
      await api.get(String(dl.body.downloadUrl)).expect(200).expect((result) => {
        expect(result.body).toEqual(payload);
        expect(result.headers['cache-control']).toBe('private, no-store');
      });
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
      await api.get(String(dl.body.downloadUrl)).expect(404);
      await api.delete(`${cardPath}/attachments/${winnerId}`).set(...member).expect(204);
    } finally {
      await prisma.card.deleteMany({ where: { createdBy: memberId } });
      await prisma.workspaceMember.deleteMany({ where: { workspaceId, userId: memberId } });
      await prisma.user.deleteMany({ where: { id: memberId } });
    }
  });

  it('deletes boards with no remaining cards, audits removal and releases quota', async () => {
    const api = request(app.getHttpServer());
    const deletionWorkspace = randomUUID();
    const adminId = randomUUID();
    const memberId = randomUUID();
    const jwt = new JwtService({ secret: getJwtSecret('JWT_ACCESS_SECRET') });
    const auth = (id: string) => ['Authorization', 'Bearer ' + jwt.sign({ sub: id, type: 'access' }, { expiresIn: '5m' })] as const;
    const path = `/api/v1/workspaces/${deletionWorkspace}`;
    const boardsPath = path + '/boards';
    const owner = auth(ownerId);
    const admin = auth(adminId);
    const member = auth(memberId);
    const outsider = auth(outsiderId);
    const reason = 'Dự án tạo nhầm';
    const confirmationFor = (name: string) => ({ reason, confirmation: name });
    const expectCanDelete = async (id: string, expected: boolean) => {
      const response = await api.get(boardsPath).set(...owner).expect(200);
      expect(response.body.items).toEqual(expect.arrayContaining([
        expect.objectContaining({ id, canDelete: expected }),
      ]));
    };
    const ownerRole = await prisma.role.findUniqueOrThrow({ where: { name: 'Owner' } });
    const adminRole = await prisma.role.upsert({ where: { name: 'Admin' }, create: { name: 'Admin' }, update: {} });
    const memberRole = await prisma.role.upsert({ where: { name: 'Member' }, create: { name: 'Member' }, update: {} });

    try {
      await prisma.$transaction(async (tx) => {
        await tx.workspace.create({ data: {
          id: deletionWorkspace, slug: deletionWorkspace, name: 'Deletion fixture', ownerId,
        } });
        await tx.subscription.create({ data: { planId, workspaceId: deletionWorkspace, status: 'active' } });
        for (const [id, roleId] of [[ownerId, ownerRole.id], [adminId, adminRole.id], [memberId, memberRole.id]]) {
          if (id !== ownerId) await tx.user.create({ data: {
            id, email: `${id}@example.test`, fullName: 'Deletion fixture', isVerified: true,
            passwordHash: 'fixture-login-disabled',
          } });
          await tx.workspaceMember.create({ data: { workspaceId: deletionWorkspace, userId: id, roleId } });
        }
      });

      const a = await api.post(boardsPath).set(...owner).send({ name: 'Empty A', defaultLists: true }).expect(201);
      const b = await api.post(boardsPath).set(...admin).send({ name: 'Empty B', defaultLists: true }).expect(201);
      const aId = String(a.body.id);
      const bId = String(b.body.id);
      const aPath = boardsPath + '/' + aId;
      const bPath = boardsPath + '/' + bId;
      expect(a.body.hasTaskHistory).toBe(false);
      await expectCanDelete(aId, true);
      expect(await prisma.list.count({ where: { boardId: aId } })).toBe(4);
      await api.post(boardsPath).set(...owner).send({ name: 'Quota blocked' }).expect(409);

      await api.delete(aPath).send(confirmationFor('Empty A')).expect(401);
      await api.delete(aPath).set(...member).send(confirmationFor('Empty A')).expect(403);
      await api.delete(aPath).set(...outsider).send(confirmationFor('Empty A')).expect(403);
      await api.delete(boardsPath + '/' + otherBoardId).set(...owner).send(confirmationFor('Other board')).expect(404);
      await api.delete(aPath).set(...owner).send({ reason: ' ', confirmation: 'Empty A' }).expect(400);
      await api.delete(aPath).set(...owner).send({ reason, confirmation: 'Wrong name' }).expect(400);
      await api.delete(aPath).set(...owner).send({ reason: 'x'.repeat(1001), confirmation: 'Empty A' }).expect(400);
      expect(await prisma.boardDeletionLog.count({ where: { workspaceId: deletionWorkspace } })).toBe(0);

      await api.delete(aPath).set(...owner).send(confirmationFor('  Empty A  ')).expect(204);
      expect(await prisma.board.findUnique({ where: { id: aId } })).toBeNull();
      expect(await prisma.list.count({ where: { boardId: aId } })).toBe(0);
      expect(await prisma.boardDeletionLog.findUnique({ where: { boardId: aId } })).toMatchObject({
        workspaceId: deletionWorkspace, boardName: 'Empty A', deletedBy: ownerId, reason,
      });
      await api.delete(aPath).set(...owner).send(confirmationFor('Empty A')).expect(404);

      // The active quota slot must be available and the selected project list updated.
      const c = await api.post(boardsPath).set(...owner).send({ name: 'History', defaultLists: true }).expect(201);
      const cId = String(c.body.id);
      const cPath = boardsPath + '/' + cId;
      await api.patch(bPath).set(...admin).send({ isArchived: true }).expect(200);
      await api.delete(bPath).set(...admin).send(confirmationFor('Empty B')).expect(204);
      expect(await prisma.boardDeletionLog.findUnique({ where: { boardId: bId } })).toMatchObject({
        boardName: 'Empty B', deletedBy: adminId,
      });
      const first = await prisma.list.findFirstOrThrow({ where: { boardId: cId }, orderBy: { position: 'asc' } });
      // Failed input must not create history.
      await api.post(`${path}/lists/${first.id}/cards`).set(...owner).send({ title: 'Invalid' }).expect(400);
      expect((await prisma.board.findUniqueOrThrow({ where: { id: cId } })).hasTaskHistory).toBe(false);
      const card = await api.post(`${path}/lists/${first.id}/cards`).set(...owner)
        .send({ title: 'First card', dueDate: futureDueDate() }).expect(201);
      const cardId = String(card.body.id);
      expect((await prisma.board.findUniqueOrThrow({ where: { id: cId } })).hasTaskHistory).toBe(true);
      await expectCanDelete(cId, false);
      const label = await api.post(`${path}/cards/${cardId}/labels`).set(...owner)
        .send({ name: 'Former task label', color: '#2563eb' }).expect(201);
      const labelId = String(label.body.labelId);
      await api.delete(cPath).set(...owner).send(confirmationFor('History')).expect(409);
      await api.patch(`${path}/cards/${cardId}`).set(...owner).send({ isArchived: true }).expect(200);
      await expectCanDelete(cId, false);
      await api.delete(cPath).set(...owner).send(confirmationFor('History')).expect(409);
      await api.patch(`${path}/cards/${cardId}`).set(...owner).send({ isArchived: false }).expect(200);
      await api.delete(`${path}/cards/${cardId}`).set(...owner).expect(204);
      expect(await prisma.card.count({ where: { list: { boardId: cId } } })).toBe(0);
      // Previous card history and unused labels must not prevent deletion.
      expect((await prisma.board.findUniqueOrThrow({ where: { id: cId } })).hasTaskHistory).toBe(true);
      await expectCanDelete(cId, true);
      await api.delete(cPath).set(...member).send(confirmationFor('History')).expect(403);
      await api.delete(cPath).set(...admin).send(confirmationFor('History')).expect(204);
      expect(await prisma.board.findUnique({ where: { id: cId } })).toBeNull();
      expect(await prisma.label.findUnique({ where: { id: labelId } })).toBeNull();
      expect(await prisma.boardDeletionLog.findUnique({ where: { boardId: cId } })).toMatchObject({
        boardName: 'History', deletedBy: adminId, reason,
      });

      // An older empty board is also removable; the history flag is informational.
      const legacy = await prisma.board.create({ data: {
        workspaceId: deletionWorkspace, name: 'Legacy', createdBy: ownerId, hasTaskHistory: true,
      } });
      await expectCanDelete(legacy.id, true);
      await api.delete(boardsPath + '/' + legacy.id).set(...owner).send(confirmationFor('Legacy')).expect(204);

      // The create-card and delete-board requests serialize on the same board.
      const race = await api.post(boardsPath).set(...owner).send({ name: 'Race', defaultLists: true }).expect(201);
      const raceId = String(race.body.id);
      const raceList = await prisma.list.findFirstOrThrow({ where: { boardId: raceId }, orderBy: { position: 'asc' } });
      const [creation, deletion] = await Promise.all([
        api.post(`${path}/lists/${raceList.id}/cards`).set(...owner).send({ title: 'Race card', dueDate: futureDueDate() }),
        api.delete(boardsPath + '/' + raceId).set(...owner).send(confirmationFor('Race')),
      ]);
      expect([[201, 409], [404, 204]]).toContainEqual([creation.status, deletion.status]);
      if (creation.status === 201) {
        expect(await prisma.board.findUnique({ where: { id: raceId } })).toMatchObject({ hasTaskHistory: true });
        expect(await prisma.card.findUnique({ where: { id: String(creation.body.id) } })).not.toBeNull();
        expect(await prisma.boardDeletionLog.findUnique({ where: { boardId: raceId } })).toBeNull();
      } else {
        expect(await prisma.board.findUnique({ where: { id: raceId } })).toBeNull();
        expect(await prisma.boardDeletionLog.findUnique({ where: { boardId: raceId } })).not.toBeNull();
      }
    } finally {
      await prisma.boardDeletionLog.deleteMany({ where: { workspaceId: deletionWorkspace } });
      await prisma.subscription.deleteMany({ where: { workspaceId: deletionWorkspace } });
      await prisma.workspace.deleteMany({ where: { id: deletionWorkspace } });
      await prisma.user.deleteMany({ where: { id: { in: [adminId, memberId] } } });
    }
  }, 20_000);

  it('enforces project and task names within their own scopes, including concurrent writes', async () => {
    const api = request(app.getHttpServer());
    const jwt = new JwtService({ secret: getJwtSecret('JWT_ACCESS_SECRET') });
    const owner = ['Authorization', 'Bearer ' + jwt.sign({ sub: ownerId, type: 'access' }, { expiresIn: '5m' })] as const;
    const scope = randomUUID();
    const otherScope = randomUUID();
    const path = `/api/v1/workspaces/${scope}`;
    const boardsPath = path + '/boards';
    const ownerRole = await prisma.role.findUniqueOrThrow({ where: { name: 'Owner' } });
    try {
      for (const id of [scope, otherScope]) {
        await prisma.workspace.create({ data: { id, slug: id, name: 'Names fixture', ownerId } });
        await prisma.subscription.create({ data: { planId, workspaceId: id, status: 'active' } });
        await prisma.workspaceMember.create({ data: { workspaceId: id, userId: ownerId, roleId: ownerRole.id } });
      }
      const createProject = (name: string) =>
        api.post(boardsPath).set(...owner).send({ name, defaultLists: true });
      const projects = await Promise.all([createProject('Test'), createProject('  TEST  ')]);
      expect(projects.map((result) => result.status).sort()).toEqual([201, 409]);
      const a = projects.find((result) => result.status === 201)!;
      const duplicateProject = projects.find((result) => result.status === 409)!;
      expect(duplicateProject.body.message).toBe('Tên dự án đã tồn tại trong Workspace.');
      const aId = String(a.body.id);
      const aName = String(a.body.name);
      const b = await createProject('Another project').expect(201);
      const bId = String(b.body.id);
      await api.patch(boardsPath + '/' + bId).set(...owner).send({ name: ' test ' }).expect(409);
      await api.patch(boardsPath + '/' + aId).set(...owner).send({ name: aName, description: 'Updated' }).expect(200);
      await api.post(`/api/v1/workspaces/${otherScope}/boards`).set(...owner)
        .send({ name: 'Test' }).expect(201);

      // Existing duplicates are preserved, and unrelated updates still work.
      await prisma.board.update({ where: { id: bId }, data: { name: aName } });
      await api.patch(boardsPath + '/' + bId).set(...owner)
        .send({ name: aName, description: 'Legacy duplicate' }).expect(200);
      await api.patch(boardsPath + '/' + bId).set(...owner).send({ name: 'Another project' }).expect(200);
      await api.patch(boardsPath + '/' + bId).set(...owner).send({ isArchived: true }).expect(200);
      await createProject(' ANOTHER PROJECT ').expect(409);
      await api.patch(boardsPath + '/' + bId).set(...owner).send({ isArchived: false }).expect(200);

      const aLists = await prisma.list.findMany({ where: { boardId: aId }, orderBy: { position: 'asc' } });
      const bFirst = await prisma.list.findFirstOrThrow({ where: { boardId: bId }, orderBy: { position: 'asc' } });
      const createTask = (listId: string, title: string) =>
        api.post(`${path}/lists/${listId}/cards`).set(...owner)
          .send({ title, dueDate: futureDueDate(), assigneeIds: [ownerId] });
      const tasks = await Promise.all([
        createTask(aLists[0].id, 'Task 1'),
        createTask(aLists[0].id, '  TASK 1  '),
      ]);
      expect(tasks.map((result) => result.status).sort()).toEqual([201, 409]);
      const task = tasks.find((result) => result.status === 201)!;
      expect(tasks.find((result) => result.status === 409)!.body.message)
        .toBe('Tên công việc đã tồn tại trong dự án.');
      const taskId = String(task.body.id);
      const taskTitle = String(task.body.title);
      const taskPath = `${path}/cards/${taskId}`;
      // Uniqueness applies across columns, not just the first status.
      await api.post(`${taskPath}/move/${aLists[1].id}`).set(...owner)
        .send({ position: 1, transitionNote: 'Start' }).expect(200);
      await createTask(aLists[0].id, 'task 1').expect(409);
      await createTask(bFirst.id, 'task 1').expect(201);
      const secondTask = await createTask(aLists[0].id, 'Task 2').expect(201);
      const secondId = String(secondTask.body.id);
      const secondPath = `${path}/cards/${secondId}`;
      await api.patch(secondPath).set(...owner).send({ title: ' Task 1 ' }).expect(409);
      await api.patch(taskPath).set(...owner).send({ title: taskTitle, description: 'Updated' }).expect(200);
      // Legacy duplicates must not prevent editing the description or resolving the duplicate.
      await prisma.card.update({ where: { id: secondId }, data: { title: taskTitle } });
      await api.patch(secondPath).set(...owner)
        .send({ title: taskTitle, description: 'Legacy duplicate' }).expect(200);
      await api.patch(secondPath).set(...owner).send({ title: 'Task 2' }).expect(200);
      await api.patch(secondPath).set(...owner).send({ isArchived: true }).expect(200);
      await createTask(aLists[0].id, ' TASK 2 ').expect(409);
      await api.patch(secondPath).set(...owner).send({ isArchived: false }).expect(200);
      await api.delete(secondPath).set(...owner).expect(409);
      await api.delete(`${secondPath}/members/${ownerId}`).set(...owner).expect(204);
      await api.delete(secondPath).set(...owner).expect(204);
      await createTask(aLists[0].id, 'Task 2').expect(201);
    } finally {
      await prisma.subscription.deleteMany({ where: { workspaceId: { in: [scope, otherScope] } } });
      await prisma.workspace.deleteMany({ where: { id: { in: [scope, otherScope] } } });
    }
  }, 20_000);

  it('only deletes empty custom columns and serializes deletion with card creation', async () => {
    const api = request(app.getHttpServer());
    const jwt = new JwtService({ secret: getJwtSecret('JWT_ACCESS_SECRET') });
    const bearer = (id: string) => 'Bearer ' + jwt.sign({ sub: id, type: 'access' }, { expiresIn: '5m' });
    const owner = ['Authorization', bearer(ownerId)] as const;
    const member = ['Authorization', bearer(outsiderId)] as const;
    const scope = randomUUID();
    const path = `/api/v1/workspaces/${scope}`;
    const ownerRole = await prisma.role.findUniqueOrThrow({ where: { name: 'Owner' } });
    const memberRole = await prisma.role.upsert({ where: { name: 'Member' }, create: { name: 'Member' }, update: {} });
    try {
      await prisma.workspace.create({ data: { id: scope, slug: scope, name: 'Column fixture', ownerId } });
      await prisma.subscription.create({ data: { planId, workspaceId: scope, status: 'active' } });
      await prisma.workspaceMember.createMany({ data: [
        { workspaceId: scope, userId: ownerId, roleId: ownerRole.id },
        { workspaceId: scope, userId: outsiderId, roleId: memberRole.id },
      ] });
      const board = await api.post(path + '/boards').set(...owner)
        .send({ name: 'Columns', defaultLists: true }).expect(201);
      const boardId = String(board.body.id);
      const listsPath = `${path}/boards/${boardId}/lists`;
      const initial = await api.get(listsPath).set(...owner).expect(200);
      expect(initial.body).toHaveLength(4);
      for (const column of initial.body as { id: string; isDefault: boolean; canDelete: boolean; cardCount: number }[]) {
        expect(column).toMatchObject({ isDefault: true, canDelete: false, cardCount: 0 });
        await api.delete(listsPath + '/' + column.id).set(...owner).expect(409);
      }
      const defaultId = String(initial.body[0].id);
      await api.patch(listsPath + '/' + defaultId).set(...owner)
        .send({ name: 'Renamed default', isDefault: false }).expect(200);
      await api.patch(listsPath + '/' + defaultId).set(...owner)
        .send({ direction: 1 }).expect(200);
      await api.delete(listsPath + '/' + defaultId).set(...owner).expect(409);
      await api.patch(listsPath + '/' + defaultId).set(...owner).send({ isArchived: true }).expect(409);
      expect((await prisma.list.findUniqueOrThrow({ where: { id: defaultId } })).isDefault).toBe(true);

      const created = await api.post(listsPath).set(...owner).send({ name: 'Custom', position: 0 }).expect(201);
      const columnId = String(created.body.id);
      const columnPath = listsPath + '/' + columnId;
      expect(created.body.isDefault).toBe(false);
      const assertColumn = async (canDelete: boolean, cardCount: number) => {
        const result = await api.get(listsPath).set(...owner).expect(200);
        expect((result.body as { id: string }[]).find((item) => item.id === columnId))
          .toMatchObject({ canDelete, cardCount, isDefault: false });
      };
      await assertColumn(true, 0);
      await api.delete(columnPath).expect(401);
      await api.delete(columnPath).set(...member).expect(403);
      await api.delete(listsPath + '/' + randomUUID()).set(...owner).expect(404);

      const card = await api.post(`${path}/lists/${columnId}/cards`).set(...owner)
        .send({ title: 'Work in custom column', dueDate: futureDueDate() }).expect(201);
      const cardPath = `${path}/cards/${String(card.body.id)}`;
      await assertColumn(false, 1);
      await api.delete(columnPath).set(...owner).expect(409);
      await api.patch(cardPath).set(...owner).send({ isArchived: true }).expect(200);
      await assertColumn(false, 1);
      await api.delete(columnPath).set(...owner).expect(409);
      await api.patch(columnPath).set(...owner).send({ isArchived: true }).expect(200);
      await api.delete(columnPath).set(...owner).expect(409);
      await api.patch(columnPath).set(...owner).send({ isArchived: false }).expect(200);
      await api.patch(cardPath).set(...owner).send({ isArchived: false }).expect(200);
      await api.delete(cardPath).set(...owner).expect(204);
      await assertColumn(true, 0);
      await api.patch(columnPath).set(...owner).send({ isArchived: true }).expect(200);
      await api.delete(columnPath).set(...owner).expect(204);
      expect(await prisma.list.findUnique({ where: { id: columnId } })).toBeNull();
      expect(await prisma.list.count({ where: { boardId, isDefault: true } })).toBe(4);

      // Concurrent creation/deletion may succeed in either order, but never both.
      const race = await api.post(listsPath).set(...owner).send({ name: 'Race column', position: 0 }).expect(201);
      const raceId = String(race.body.id);
      const [creation, deletion] = await Promise.all([
        api.post(`${path}/lists/${raceId}/cards`).set(...owner).send({ title: 'Race work', dueDate: futureDueDate() }),
        api.delete(listsPath + '/' + raceId).set(...owner),
      ]);
      expect([[201, 409], [404, 204]]).toContainEqual([creation.status, deletion.status]);
      if (creation.status === 201) {
        expect(await prisma.card.findUnique({ where: { id: String(creation.body.id) } })).not.toBeNull();
      } else {
        expect(await prisma.list.findUnique({ where: { id: raceId } })).toBeNull();
      }

      // The default columns remain protected even if the project is archived.
      await api.patch(`${path}/boards/${boardId}`).set(...owner).send({ isArchived: true }).expect(200);
      await api.delete(listsPath + '/' + defaultId).set(...owner).expect(409);
    } finally {
      await prisma.subscription.deleteMany({ where: { workspaceId: scope } });
      await prisma.workspace.deleteMany({ where: { id: scope } });
    }
  }, 20_000);
});

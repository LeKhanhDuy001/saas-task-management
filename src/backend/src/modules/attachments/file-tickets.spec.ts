import { randomUUID } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import { FileTickets } from './file-tickets.js';

const ticket = {
  id: randomUUID(), userId: randomUUID(), workspaceId: randomUUID(),
  cardId: randomUUID(), fileName: 'test.txt', mimeType: 'text/plain', fileSize: 10,
};

describe('Shared file tickets', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_ACCESS_SECRET', 'c'.repeat(64));
    vi.stubEnv('JWT_REFRESH_SECRET', 'd'.repeat(64));
    vi.stubEnv('TASK_FILE_TICKET_SECRET', 'a'.repeat(64));
  });
  afterEach(() => vi.unstubAllEnvs());

  it('verifies across two backend instances', () => {
    expect(new FileTickets().verify(new FileTickets().issue(ticket, 'upload'), 'upload'))
      .toMatchObject(ticket);
  });
  it('rejects another signing secret', () => {
    const token = new FileTickets().issue(ticket, 'upload');
    vi.stubEnv('TASK_FILE_TICKET_SECRET', 'b'.repeat(64));
    expect(() => new FileTickets().verify(token, 'upload')).toThrow(ForbiddenException);
  });
  it('rejects wrong purpose and expired tickets', () => {
    const tickets = new FileTickets();
    const token = tickets.issue(ticket, 'upload');
    expect(() => tickets.verify(token, 'download')).toThrow(ForbiddenException);
    try {
      vi.useFakeTimers();
      vi.setSystemTime(Date.now() + 6 * 60_000);
      expect(() => tickets.verify(token, 'upload')).toThrow(ForbiddenException);
    } finally { vi.useRealTimers(); }
  });
  it.each(['', 'short'])('requires a strong production secret', (secret) => {
    vi.stubEnv('TASK_FILE_TICKET_SECRET', secret);
    expect(() => new FileTickets()).toThrow('TASK_FILE_TICKET_SECRET');
  });
  it('rejects reuse of the authentication secret', () => {
    vi.stubEnv('TASK_FILE_TICKET_SECRET', 'c'.repeat(64));
    expect(() => new FileTickets()).toThrow('independent');
  });
  it('keeps development compatible without a secret', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('TASK_FILE_TICKET_SECRET', '');
    const tickets = new FileTickets();
    expect(tickets.verify(tickets.issue(ticket, 'upload'), 'upload')).toMatchObject(ticket);
  });
});

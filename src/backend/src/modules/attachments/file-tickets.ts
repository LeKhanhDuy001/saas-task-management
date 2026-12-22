import { ForbiddenException, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';

export type Ticket = {
  id: string; userId: string; workspaceId: string; cardId: string;
  fileName: string; mimeType: string; fileSize: number;
};

@Injectable()
export class FileTickets {
  private readonly jwt: JwtService;

  constructor() {
    const secret = process.env.TASK_FILE_TICKET_SECRET;
    if (secret && secret.trim().length >= 32) {
      if ([process.env.JWT_ACCESS_SECRET, process.env.JWT_REFRESH_SECRET].includes(secret)) {
        throw new Error('TASK_FILE_TICKET_SECRET must be independent from authentication secrets');
      }
      this.jwt = new JwtService({ secret });
    } else if (!secret && ['development', 'test'].includes(process.env.NODE_ENV ?? '')) {
      this.jwt = new JwtService({ secret: randomBytes(32) });
    } else {
      throw new Error('TASK_FILE_TICKET_SECRET must be configured with at least 32 characters');
    }
  }

  issue(ticket: Ticket, purpose: 'upload' | 'download') {
    return this.jwt.sign({ ...ticket, purpose }, { expiresIn: '5m', algorithm: 'HS256' });
  }

  verify(token: unknown, purpose: 'upload' | 'download'): Ticket {
    try {
      if (typeof token !== 'string') throw new Error();
      const value = this.jwt.verify<Ticket & { purpose: string }>(token, { algorithms: ['HS256'] });
      if (value.purpose !== purpose) throw new Error();
      return value;
    } catch {
      throw new ForbiddenException('Invalid or expired file URL');
    }
  }
}

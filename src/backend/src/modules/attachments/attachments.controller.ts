import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException,
  Get, HttpCode, Inject, Injectable, NotFoundException, Param, ParseUUIDPipe,
  Post, Put, Req, Res, UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/authenticated-user.js';
import { WorkspaceMemberGuard } from '../../common/workspace-member.guard.js';
import { WorkspaceRoleGuard } from '../../common/workspace-role.guard.js';
import { WorkspaceRoles } from '../../common/workspace-roles.decorator.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { lockTaskBoard } from '../task-access/task-board-lock.js';
import { taskText } from '../task-access/task-input.js';
import { TaskQuotaService } from '../task-access/task-quota.service.js';
import { FILE_STORAGE, type FileStoragePort } from './file-storage.port.js';

const MAX_BYTES = 10 * 1024 * 1024;
const mimeTypes = ['image/jpeg', 'image/png', 'application/pdf', 'text/plain'];
type Ticket = {
  id: string; userId: string; workspaceId: string; cardId: string;
  fileName: string; mimeType: string; fileSize: number;
};

@Injectable()
export class FileTickets {
  private readonly jwt = new JwtService({ secret: randomBytes(32) });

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

@UseGuards(JwtAuthGuard, WorkspaceMemberGuard, WorkspaceRoleGuard)
@WorkspaceRoles('OWNER', 'ADMIN', 'MEMBER')
@Controller('api/v1/workspaces/:workspaceId/cards/:cardId/attachments')
export class AttachmentsController {
  constructor(
    private readonly db: PrismaService,
    private readonly quota: TaskQuotaService,
    private readonly tickets: FileTickets,
    @Inject(FILE_STORAGE) private readonly storage: FileStoragePort,
  ) {}

  @Post('presign')
  async presign(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const fileName = taskText(body?.fileName, 'fileName');
    const mimeType = taskText(body?.contentType, 'contentType', 150);
    const fileSize = body?.fileSize;
    if (typeof fileSize !== 'number' || !Number.isSafeInteger(fileSize)
      || fileSize <= 0 || fileSize > MAX_BYTES || !mimeTypes.includes(mimeType)) {
      throw new BadRequestException('Unsupported file type or size');
    }
    await this.db.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      await this.quota.storage(tx, workspaceId, fileSize);
    });
    const id = randomUUID();
    const token = this.tickets.issue({
      id, cardId, workspaceId, userId: actor.id, fileName, mimeType, fileSize,
    }, 'upload');
    return {
      token, uploadUrl: '/api/v1/task-files/' + token,
      storageKey: `workspaces/${workspaceId}/cards/${cardId}/${id}`,
    };
  }

  @Post('confirm')
  async confirm(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Body('token') token: unknown,
  ) {
    const ticket = this.tickets.verify(token, 'upload');
    if (ticket.userId !== actor.id || ticket.workspaceId !== workspaceId || ticket.cardId !== cardId) {
      throw new ForbiddenException();
    }
    return this.db.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      const { id, fileSize, fileName, mimeType } = ticket;
      if (await this.storage.size(id) !== fileSize) throw new ConflictException('Upload incomplete');
      if (!await tx.attachment.findUnique({ where: { id } })) {
        await this.quota.storage(tx, workspaceId, fileSize);
        await tx.attachment.create({ data: {
          id, cardId, fileName, mimeType, fileSize, uploadedBy: actor.id,
          storageKey: `workspaces/${workspaceId}/cards/${cardId}/${id}`,
        } });
      }
      return { id, cardId, fileName, mimeType, fileSize };
    });
  }

  @Get(':id/download')
  async download(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const file = await this.db.attachment.findFirst({
      where: { id, cardId, card: { list: { board: { workspaceId } } } },
    });
    if (!file) throw new NotFoundException();
    const token = this.tickets.issue({
      id, workspaceId, cardId, userId: actor.id, fileName: file.fileName,
      mimeType: file.mimeType, fileSize: Number(file.fileSize),
    }, 'download');
    return { downloadUrl: '/api/v1/task-files/' + token };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.db.$transaction(async (tx) => {
      await lockTaskBoard(tx, workspaceId, { cardId });
      const file = await tx.attachment.findFirst({ where: { id, cardId } });
      if (!file) throw new NotFoundException();
      if (file.uploadedBy !== actor.id) {
        const member = await tx.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId, userId: actor.id } }, include: { role: true },
        });
        if (!['OWNER', 'ADMIN'].includes(member?.role.name.toUpperCase() ?? '')) {
          throw new ForbiddenException();
        }
      }
      await tx.attachment.delete({ where: { id } });
    });
    await this.storage.remove(id);
  }
}

@Controller('api/v1/task-files')
export class LocalTransferController {
  constructor(
    private readonly tickets: FileTickets,
    private readonly db: PrismaService,
    @Inject(FILE_STORAGE) private readonly storage: FileStoragePort,
  ) {}

  @Put(':token')
  @HttpCode(204)
  async put(@Param('token') token: string, @Req() request: Request) {
    const ticket = this.tickets.verify(token, 'upload');
    if (request.headers['content-type'] !== ticket.mimeType) throw new BadRequestException();
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const part of request) {
      const bytes = Buffer.from(part as Uint8Array);
      size += bytes.length;
      if (size > ticket.fileSize) throw new BadRequestException('Upload exceeds expected size');
      chunks.push(bytes);
    }
    if (size !== ticket.fileSize) throw new BadRequestException('File length mismatch');
    const bytes = Buffer.concat(chunks);
    const signatures: Record<string, string> = {
      'image/png': '89504e470d0a1a0a', 'image/jpeg': 'ffd8ff', 'application/pdf': '255044462d',
    };
    const signature = signatures[ticket.mimeType];
    if (signature && !bytes.subarray(0, signature.length / 2).equals(Buffer.from(signature, 'hex'))) {
      throw new BadRequestException('File type mismatch');
    }
    if (ticket.mimeType === 'text/plain') {
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (bytes.includes(0)) throw new Error();
      } catch { throw new BadRequestException('Expected UTF-8 text'); }
    }
    await this.db.$transaction(async (tx) => {
      await lockTaskBoard(tx, ticket.workspaceId, { cardId: ticket.cardId });
      if (!await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: ticket.workspaceId, userId: ticket.userId } },
        select: { id: true },
      })) throw new ForbiddenException();
      if (await tx.attachment.findUnique({ where: { id: ticket.id } })) {
        throw new ConflictException('Attachment already confirmed');
      }
      await this.storage.put(ticket.id, bytes);
    });
  }

  @Get(':token')
  async get(@Param('token') token: string, @Res() response: Response) {
    const ticket = this.tickets.verify(token, 'download');
    const file = await this.db.attachment.findFirst({
      where: { id: ticket.id, cardId: ticket.cardId, card: { list: { board: {
        workspaceId: ticket.workspaceId,
        workspace: { members: { some: { userId: ticket.userId } } },
      } } } },
    });
    if (!file) throw new NotFoundException();
    const bytes = await this.storage.read(ticket.id);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, no-store');
    response.attachment(file.fileName).type('application/octet-stream').send(bytes);
  }
}

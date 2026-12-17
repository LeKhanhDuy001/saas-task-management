import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { INVOICE_REPOSITORY } from './repositories/invoice-repository.interface.js';
import type { IInvoiceRepository } from './repositories/invoice-repository.interface.js';
import type { InvoiceListResponseDto } from './dto/invoice-response.dto.js';

@Injectable()
export class InvoicesService {
  constructor(
    @Inject(INVOICE_REPOSITORY)
    private readonly repository: IInvoiceRepository,
  ) {}

  async list(
    workspaceId: string,
    userId: string,
    page = 1,
    limit = 20,
  ): Promise<InvoiceListResponseDto> {
    if (!userId) throw new UnauthorizedException('Authentication required');
    if (!Number.isInteger(page) || page < 1 || page > 100_000 ||
        !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Invalid invoice pagination');
    }

    const result = await this.repository.findPageForOwner(workspaceId, userId, page, limit);
    if (!result) throw new ForbiddenException('Workspace owner access is required');

    return {
      items: result.items.map((invoice) => ({
        ...invoice,
        periodStart: invoice.periodStart?.toISOString() ?? null,
        periodEnd: invoice.periodEnd?.toISOString() ?? null,
        issuedAt: invoice.issuedAt.toISOString(),
        dueAt: invoice.dueAt?.toISOString() ?? null,
        createdAt: invoice.createdAt.toISOString(),
      })),
      page,
      limit,
      total: result.total,
      totalPages: Math.ceil(result.total / limit),
    };
  }
}

import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InvoicesService } from './invoices.service.js';
import { INVOICE_REPOSITORY } from './repositories/invoice-repository.interface.js';

describe('InvoicesService', () => {
  let service: InvoicesService;
  let moduleRef: TestingModule | undefined;
  const repository = { findPageForOwner: vi.fn() };
  const now = new Date('2026-12-15T00:00:00Z');
  const invoice = {
    id: 'invoice-1', subscriptionId: 'subscription-1', stripeInvoiceId: 'in_test_1',
    invoiceNumber: null, amountDue: '9.99', currency: 'USD', status: 'paid',
    periodStart: now, periodEnd: null, issuedAt: now, dueAt: null, createdAt: now,
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    repository.findPageForOwner.mockResolvedValue({ items: [invoice], total: 21 });
    moduleRef = await Test.createTestingModule({
      providers: [InvoicesService, { provide: INVOICE_REPOSITORY, useValue: repository }],
    }).compile();
    service = moduleRef.get(InvoicesService);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });

  it('should return paginated invoices with ISO dates and exact amounts', async () => {
    const result = await service.list('workspace-1', 'user-1', 2, 20);
    expect(repository.findPageForOwner).toHaveBeenCalledWith('workspace-1', 'user-1', 2, 20);
    expect(result).toEqual({
      items: [{ ...invoice, periodStart: now.toISOString(), issuedAt: now.toISOString(), createdAt: now.toISOString() }],
      page: 2, limit: 20, total: 21, totalPages: 2,
    });
  });

  it('should return an empty page for a workspace without invoices', async () => {
    repository.findPageForOwner.mockResolvedValue({ items: [], total: 0 });
    expect(await service.list('workspace-1', 'user-1')).toEqual({ items: [], page: 1, limit: 20, total: 0, totalPages: 0 });
  });

  it('should reject non-owners', async () => {
    repository.findPageForOwner.mockResolvedValue(null);
    await expect(service.list('workspace-1', 'user-1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('should reject invalid pagination without querying the database', async () => {
    await expect(service.list('workspace-1', 'user-1', 0, 101)).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.findPageForOwner).not.toHaveBeenCalled();
  });

  it('should reject a missing authenticated user', async () => {
    await expect(service.list('workspace-1', '')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(repository.findPageForOwner).not.toHaveBeenCalled();
  });
});

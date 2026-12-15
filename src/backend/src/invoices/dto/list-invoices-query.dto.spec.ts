import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ListInvoicesQueryDto } from './list-invoices-query.dto.js';

describe('ListInvoicesQueryDto', () => {
  it('should convert numeric query strings and accept defaults', async () => {
    const query = plainToInstance(ListInvoicesQueryDto, { page: '2', limit: '10' });
    expect(query.page).toBe(2);
    expect(query.limit).toBe(10);
    expect(await validate(query)).toEqual([]);
    const defaults = plainToInstance(ListInvoicesQueryDto, {});
    expect(defaults).toMatchObject({ page: 1, limit: 20 });
    expect(await validate(defaults)).toEqual([]);
  });

  it('should reject invalid page and limit', async () => {
    const query = plainToInstance(ListInvoicesQueryDto, { page: '0', limit: '101' });
    expect(await validate(query)).toHaveLength(2);
  });
});

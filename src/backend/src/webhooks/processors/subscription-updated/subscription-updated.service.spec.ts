import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StripeService } from '../../../stripe/stripe.service.js';
import { WebhookRetryService } from '../../retry/webhook-retry.service.js';
import { SubscriptionUpdatedService } from './subscription-updated.service.js';
import { SUBSCRIPTION_UPDATED_REPOSITORY } from './subscription-updated.constants.js';

describe('SubscriptionUpdatedService', () => {
  let service: SubscriptionUpdatedService;
  let moduleRef: TestingModule | undefined;
  const repositoryMock = { findPendingEvents: vi.fn(), findLocalSubscription: vi.fn(), processUpdate: vi.fn(), ignoreEvent: vi.fn() };
  const stripeMock = { retrieveSubscription: vi.fn() };
  const retryMock = { recordFailure: vi.fn() };
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const planId = '22222222-2222-4222-8222-222222222222';
  const localSnapshot = {
    id: 'subscription-pro', workspaceId, planId, stripeSubscriptionId: 'sub_test_123', status: 'active',
    currentPeriodEnd: new Date('2027-01-15T00:00:00Z'), cancelAtPeriodEnd: false, updatedAt: new Date('2026-12-15T00:00:00Z'),
    workspace: { stripeCustomerId: 'cus_test_123' }, plan: { stripePriceId: 'price_test_pro' },
  };
  const mockSubscription = {
    id: 'sub_test_123', object: 'subscription', livemode: false, status: 'active', customer: 'cus_test_123',
    cancel_at_period_end: true, cancel_at: null, metadata: { workspaceId, planId },
    items: { has_more: false, data: [{ quantity: 1, price: { id: 'price_test_pro' }, current_period_end: localSnapshot.currentPeriodEnd.getTime() / 1000 }] },
  };
  const mockEvent = { id: 'event-1', providerEventId: 'evt_test_123', eventType: 'customer.subscription.updated', attemptCount: 0,
    payload: { livemode: false, type: 'customer.subscription.updated', data: { object: { id: 'sub_test_123' } } } };
  beforeEach(async () => {
    vi.resetAllMocks();
    repositoryMock.findPendingEvents.mockResolvedValue([structuredClone(mockEvent)]);
    repositoryMock.processUpdate.mockResolvedValue(true);
    repositoryMock.ignoreEvent.mockResolvedValue(true);
    repositoryMock.findLocalSubscription.mockResolvedValue(structuredClone(localSnapshot));
    stripeMock.retrieveSubscription.mockResolvedValue(structuredClone(mockSubscription));
    retryMock.recordFailure.mockResolvedValue(true);
    moduleRef = await Test.createTestingModule({ providers: [
      SubscriptionUpdatedService,
      { provide: SUBSCRIPTION_UPDATED_REPOSITORY, useValue: repositoryMock },
      { provide: StripeService, useValue: stripeMock },
      { provide: WebhookRetryService, useValue: retryMock },
    ] }).compile();
    service = moduleRef.get(SubscriptionUpdatedService);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });
  async function expectIgnored() {
    expect((await service.processPendingEvents()).ignored).toBe(1);
    expect(repositoryMock.ignoreEvent).toHaveBeenCalledWith('event-1', 0);
    expect(repositoryMock.processUpdate).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  }
  async function expectFailed() {
    expect((await service.processPendingEvents()).failed).toBe(1);
    expect(repositoryMock.processUpdate).not.toHaveBeenCalled();
    expect(repositoryMock.ignoreEvent).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 0 });
  }
  it('should synchronize cancellation at period end', async () => {
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processUpdate).toHaveBeenCalledWith('event-1', { snapshot: localSnapshot, status: 'active', cancelAtPeriodEnd: true }, 0);
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  });
  it('should synchronize removal of scheduled cancellation', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, cancel_at_period_end: false });
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processUpdate).toHaveBeenCalledWith('event-1', expect.objectContaining({ status: 'active', cancelAtPeriodEnd: false }), 0);
  });
  it('should synchronize flexible billing cancellation at item period end', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({
      ...mockSubscription,
      billing_mode: { type: 'flexible' },
      cancel_at_period_end: false,
      cancel_at: localSnapshot.currentPeriodEnd.getTime() / 1000,
    });
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processUpdate).toHaveBeenCalledWith(
      'event-1',
      { snapshot: localSnapshot, status: 'active', cancelAtPeriodEnd: true },
      0,
    );
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  });

  it('should not classify a different cancellation date as period-end cancellation', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({
      ...mockSubscription,
      cancel_at_period_end: false,
      cancel_at: localSnapshot.currentPeriodEnd.getTime() / 1000 + 86400,
    });
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processUpdate).toHaveBeenCalledWith(
      'event-1',
      expect.objectContaining({ status: 'active', cancelAtPeriodEnd: false }),
      0,
    );
  });

  it('should clear the local cancellation flag when flexible cancellation is removed', async () => {
    const scheduledSnapshot = { ...localSnapshot, cancelAtPeriodEnd: true };
    repositoryMock.findLocalSubscription.mockResolvedValue(scheduledSnapshot);
    stripeMock.retrieveSubscription.mockResolvedValue({
      ...mockSubscription,
      billing_mode: { type: 'flexible' },
      cancel_at_period_end: false,
      cancel_at: null,
    });
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processUpdate).toHaveBeenCalledWith(
      'event-1',
      { snapshot: scheduledSnapshot, status: 'active', cancelAtPeriodEnd: false },
      0,
    );
  });

  it.each(['past_due', 'unpaid'])('should synchronize %s subscriptions', async (status) => {
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, status });
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processUpdate).toHaveBeenCalledWith('event-1', expect.objectContaining({ status }), 0);
  });
  it.each(['past_due', 'unpaid'])('should not restore %s without a paid invoice', async (status) => {
    repositoryMock.findLocalSubscription.mockResolvedValue({ ...localSnapshot, status });
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processUpdate).toHaveBeenCalledWith('event-1', expect.objectContaining({ status }), 0);
  });
  it('should wait for initial subscription activation', async () => {
    repositoryMock.findLocalSubscription.mockResolvedValue(null);
    await expectFailed();
  });
  it('should ignore unrelated Stripe subscriptions', async () => {
    repositoryMock.findLocalSubscription.mockResolvedValue(null);
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, metadata: {} });
    await expectIgnored();
  });
  it('should defer canceled subscriptions to cancellation handler', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, status: 'canceled' });
    await expectIgnored();
  });
  it('should reject subscription price mismatch', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, items: { has_more: false, data: [{ quantity: 1, price: { id: 'price_incorrect' } }] } });
    await expectFailed();
  });
  it('should reject subscription customer mismatch', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, customer: 'cus_incorrect' });
    await expectFailed();
  });
  it('should ignore incomplete initial subscriptions', async () => {
    repositoryMock.findLocalSubscription.mockResolvedValue(null);
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, status: 'incomplete' });
    await expectIgnored();
  });
  it('should not reactivate a canceled local subscription', async () => {
    repositoryMock.findLocalSubscription.mockResolvedValue({ ...localSnapshot, status: 'canceled' });
    await expectIgnored();
  });
  // Retry integration: a real transient error, CAS conflict, and database persistence failure.
  it('should record retry information when Stripe API fails', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    stripeMock.retrieveSubscription.mockRejectedValue(new Error('Stripe unavailable'));
    const result = await service.processPendingEvents();
    expect(stripeMock.retrieveSubscription).toHaveBeenCalledWith('sub_test_123');
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
    expect(repositoryMock.processUpdate).not.toHaveBeenCalled();
    expect(result).toEqual({ total: 1, processed: 0, ignored: 0, skipped: 0, failed: 1 });
  });
  it('should skip retry when the event has changed concurrently', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    repositoryMock.processUpdate.mockRejectedValue(new Error('Transaction rolled back'));
    retryMock.recordFailure.mockResolvedValue(false);
    const result = await service.processPendingEvents();
    expect(repositoryMock.processUpdate).toHaveBeenCalledWith('event-1', expect.any(Object), 2);
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
    expect(result).toEqual({ total: 1, processed: 0, ignored: 0, skipped: 1, failed: 0 });
  });
  it('should propagate retry persistence failures to the worker', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    repositoryMock.processUpdate.mockRejectedValue(new Error('Transaction rolled back'));
    retryMock.recordFailure.mockRejectedValue(new Error('Database unavailable'));
    await expect(service.processPendingEvents()).rejects.toThrow('Database unavailable');
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
  });
});

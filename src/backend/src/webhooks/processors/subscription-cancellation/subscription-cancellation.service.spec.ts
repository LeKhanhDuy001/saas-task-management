import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StripeService } from '../../../stripe/stripe.service.js';
import { WebhookRetryService } from '../../retry/webhook-retry.service.js';
import { SubscriptionCancellationService } from './subscription-cancellation.service.js';
import { SUBSCRIPTION_CANCELLATION_REPOSITORY } from './subscription-cancellation.constants.js';

describe('SubscriptionCancellationService', () => {
  let service: SubscriptionCancellationService;
  let moduleRef: TestingModule | undefined;
  const repositoryMock = { findPendingEvents: vi.fn(), hasLocalSubscription: vi.fn(), processCancellation: vi.fn(), ignoreEvent: vi.fn() };
  const stripeMock = { retrieveSubscription: vi.fn() };
  const retryMock = { recordFailure: vi.fn() };
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const planId = '22222222-2222-4222-8222-222222222222';
  const mockSubscription = { id: 'sub_test_123', object: 'subscription', livemode: false, status: 'canceled',
    customer: 'cus_test_123', metadata: { workspaceId, planId } };
  const mockEvent = { id: 'event-1', providerEventId: 'evt_test_123', eventType: 'customer.subscription.deleted', attemptCount: 0,
    payload: { livemode: false, type: 'customer.subscription.deleted', data: { object: mockSubscription } } };
  beforeEach(async () => {
    vi.resetAllMocks();
    repositoryMock.findPendingEvents.mockResolvedValue([structuredClone(mockEvent)]);
    repositoryMock.processCancellation.mockResolvedValue(true);
    repositoryMock.ignoreEvent.mockResolvedValue(true);
    repositoryMock.hasLocalSubscription.mockResolvedValue(false);
    stripeMock.retrieveSubscription.mockResolvedValue(structuredClone(mockSubscription));
    retryMock.recordFailure.mockResolvedValue(true);
    moduleRef = await Test.createTestingModule({ providers: [
      SubscriptionCancellationService,
      { provide: SUBSCRIPTION_CANCELLATION_REPOSITORY, useValue: repositoryMock },
      { provide: StripeService, useValue: stripeMock },
      { provide: WebhookRetryService, useValue: retryMock },
    ] }).compile();
    service = moduleRef.get(SubscriptionCancellationService);
  });
  afterEach(async () => { await moduleRef?.close(); moduleRef = undefined; });
  async function expectIgnored() {
    expect((await service.processPendingEvents()).ignored).toBe(1);
    expect(repositoryMock.ignoreEvent).toHaveBeenCalledWith('event-1', 0);
    expect(repositoryMock.processCancellation).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  }
  async function expectFailed() {
    expect((await service.processPendingEvents()).failed).toBe(1);
    expect(repositoryMock.processCancellation).not.toHaveBeenCalled();
    expect(repositoryMock.ignoreEvent).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 0 });
  }
  it('should verify and process canceled subscription', async () => {
    const result = await service.processPendingEvents();
    expect(stripeMock.retrieveSubscription).toHaveBeenCalledWith('sub_test_123');
    expect(repositoryMock.processCancellation).toHaveBeenCalledWith('event-1', { workspaceId, planId, stripeCustomerId: 'cus_test_123', stripeSubscriptionId: 'sub_test_123' }, 0);
    expect(result).toEqual({ total: 1, processed: 1, ignored: 0, skipped: 0, failed: 0 });
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  });
  it('should reject subscriptions that are still active', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, status: 'active', cancel_at_period_end: true });
    await expectFailed();
  });
  it('should ignore unrelated subscriptions', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, payload: { ...mockEvent.payload, data: { object: { ...mockSubscription, metadata: {} } } } }]);
    await expectIgnored();
  });
  it('should reject missing metadata for known subscriptions', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, payload: { ...mockEvent.payload, data: { object: { ...mockSubscription, metadata: {} } } } }]);
    repositoryMock.hasLocalSubscription.mockResolvedValue(true);
    await expectFailed();
  });
  it('should reject live mode events', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, payload: { ...mockEvent.payload, livemode: true } }]);
    await expectFailed();
    expect(stripeMock.retrieveSubscription).not.toHaveBeenCalled();
  });
  it('should reject mismatched Stripe customers', async () => {
    stripeMock.retrieveSubscription.mockResolvedValue({ ...mockSubscription, customer: 'cus_incorrect' });
    await expectFailed();
  });
  it('should process expired incomplete subscriptions', async () => {
    const subscription = { ...mockSubscription, status: 'incomplete_expired' };
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, payload: { ...mockEvent.payload, data: { object: subscription } } }]);
    stripeMock.retrieveSubscription.mockResolvedValue(subscription);
    expect((await service.processPendingEvents()).processed).toBe(1);
    expect(repositoryMock.processCancellation).toHaveBeenCalledWith('event-1', expect.objectContaining({ stripeSubscriptionId: 'sub_test_123' }), 0);
  });
  // Retry integration: a real transient error, CAS conflict, and database persistence failure.
  it('should record retry information when Stripe API fails', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    stripeMock.retrieveSubscription.mockRejectedValue(new Error('Stripe unavailable'));
    const result = await service.processPendingEvents();
    expect(stripeMock.retrieveSubscription).toHaveBeenCalledWith('sub_test_123');
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
    expect(repositoryMock.processCancellation).not.toHaveBeenCalled();
    expect(result).toEqual({ total: 1, processed: 0, ignored: 0, skipped: 0, failed: 1 });
  });
  it('should skip retry when the event has changed concurrently', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    repositoryMock.processCancellation.mockRejectedValue(new Error('Transaction rolled back'));
    retryMock.recordFailure.mockResolvedValue(false);
    const result = await service.processPendingEvents();
    expect(repositoryMock.processCancellation).toHaveBeenCalledWith('event-1', expect.any(Object), 2);
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
    expect(result).toEqual({ total: 1, processed: 0, ignored: 0, skipped: 1, failed: 0 });
  });
  it('should propagate retry persistence failures to the worker', async () => {
    repositoryMock.findPendingEvents.mockResolvedValue([{ ...mockEvent, attemptCount: 2 }]);
    repositoryMock.processCancellation.mockRejectedValue(new Error('Transaction rolled back'));
    retryMock.recordFailure.mockRejectedValue(new Error('Database unavailable'));
    await expect(service.processPendingEvents()).rejects.toThrow('Database unavailable');
    expect(retryMock.recordFailure).toHaveBeenCalledWith({ id: 'event-1', attemptCount: 2 });
  });
});

import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { WebhookProcessorService } from './webhook-processor.service.js';
import { WEBHOOK_PROCESSOR_REPOSITORY } from './webhook-processor.constants.js';
import { WebhookRetryService } from '../retry/webhook-retry.service.js';

describe('WebhookProcessorService', () => {
  let service: WebhookProcessorService;
  let moduleRef: TestingModule | undefined;

  const repositoryMock = {
    findPendingCheckoutEvents: vi.fn(),
    processCheckoutCompleted: vi.fn(),
    ignoreCheckoutEvent: vi.fn(),
  };

  const retryMock = {
    recordFailure: vi.fn(),
  };

  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const planId = '22222222-2222-4222-8222-222222222222';

  const mockEvent = {
    id: 'event-1',
    providerEventId: 'evt_test_123',
    eventType: 'checkout.session.completed',
    attemptCount: 0,
    payload: {
      id: 'evt_test_123',
      livemode: false,
      data: {
        object: {
          id: 'cs_test_123',
          object: 'checkout.session',
          mode: 'subscription',
          status: 'complete',
          customer: 'cus_test_123',
          subscription: 'sub_test_123',
          client_reference_id: workspaceId,
          metadata: {
            workspaceId,
            planId,
          },
        },
      },
    },
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    repositoryMock.findPendingCheckoutEvents.mockResolvedValue([
      structuredClone(mockEvent),
    ]);
    repositoryMock.processCheckoutCompleted.mockResolvedValue(true);
    repositoryMock.ignoreCheckoutEvent.mockResolvedValue(true);
    retryMock.recordFailure.mockResolvedValue(true);

    moduleRef = await Test.createTestingModule({
      providers: [
        WebhookProcessorService,
        {
          provide: WEBHOOK_PROCESSOR_REPOSITORY,
          useValue: repositoryMock,
        },
        {
          provide: WebhookRetryService,
          useValue: retryMock,
        },
      ],
    }).compile();

    service = moduleRef.get(WebhookProcessorService);
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // TEST 1
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // TEST 2
  it('should process a valid checkout event', async () => {
    const result = await service.processPendingCheckoutEvents();

    expect(repositoryMock.findPendingCheckoutEvents).toHaveBeenCalledWith(20);
    expect(repositoryMock.processCheckoutCompleted).toHaveBeenCalledWith(
      'event-1',
      {
        workspaceId,
        planId,
        stripeCustomerId: 'cus_test_123',
        stripeSubscriptionId: 'sub_test_123',
      },
      0,
    );
    expect(retryMock.recordFailure).not.toHaveBeenCalled();

    expect(result).toEqual({
      total: 1,
      processed: 1,
      ignored: 0,
      skipped: 0,
      failed: 0,
    });
  });

  // TEST 3
  it('should handle an empty event batch', async () => {
    repositoryMock.findPendingCheckoutEvents.mockResolvedValue([]);

    const result = await service.processPendingCheckoutEvents();

    expect(result).toEqual({
      total: 0,
      processed: 0,
      ignored: 0,
      skipped: 0,
      failed: 0,
    });
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  });

  // TEST 4
  it('should skip already processed events', async () => {
    repositoryMock.processCheckoutCompleted.mockResolvedValue(false);

    const result = await service.processPendingCheckoutEvents();

    expect(result.skipped).toBe(1);
    expect(result.processed).toBe(0);
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  });

  // TEST 5
  it('should ignore unrelated checkout events', async () => {
    const event = structuredClone(mockEvent);

    repositoryMock.findPendingCheckoutEvents.mockResolvedValue([
      {
        ...event,
        payload: {
          ...event.payload,
          data: {
            object: {
              ...event.payload.data.object,
              metadata: {},
            },
          },
        },
      },
    ]);

    const result = await service.processPendingCheckoutEvents();

    expect(repositoryMock.ignoreCheckoutEvent).toHaveBeenCalledWith('event-1', 0);
    expect(repositoryMock.processCheckoutCompleted).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
    expect(result.ignored).toBe(1);
  });

  // TEST 6
  it('should reject invalid checkout metadata', async () => {
    const event = structuredClone(mockEvent);
    event.payload.data.object.metadata.workspaceId = 'invalid-workspace';
    repositoryMock.findPendingCheckoutEvents.mockResolvedValue([event]);

    const result = await service.processPendingCheckoutEvents();

    expect(result.failed).toBe(1);
    expect(repositoryMock.processCheckoutCompleted).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).toHaveBeenCalledWith({
      id: 'event-1',
      attemptCount: 0,
    });
  });

  // TEST 7
  it('should reject live mode events', async () => {
    const event = structuredClone(mockEvent);
    event.payload.livemode = true;
    repositoryMock.findPendingCheckoutEvents.mockResolvedValue([event]);

    const result = await service.processPendingCheckoutEvents();

    expect(result.failed).toBe(1);
    expect(repositoryMock.processCheckoutCompleted).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).toHaveBeenCalledWith({
      id: 'event-1',
      attemptCount: 0,
    });
  });

  // TEST 8
  it('should continue processing after an event fails', async () => {
    repositoryMock.findPendingCheckoutEvents.mockResolvedValue([
      structuredClone(mockEvent),
      {
        ...structuredClone(mockEvent),
        id: 'event-2',
        providerEventId: 'evt_test_456',
      },
    ]);

    repositoryMock.processCheckoutCompleted
      .mockRejectedValueOnce(new Error('Database error'))
      .mockResolvedValueOnce(true);

    const result = await service.processPendingCheckoutEvents();

    expect(result.total).toBe(2);
    expect(result.failed).toBe(1);
    expect(result.processed).toBe(1);
    expect(retryMock.recordFailure).toHaveBeenCalledTimes(1);
    expect(retryMock.recordFailure).toHaveBeenCalledWith({
      id: 'event-1',
      attemptCount: 0,
    });
  });

  // TEST 9
  it('should reject invalid batch size', async () => {
    await expect(service.processPendingCheckoutEvents(0)).rejects.toThrow(
      'Invalid webhook batch size',
    );

    expect(repositoryMock.findPendingCheckoutEvents).not.toHaveBeenCalled();
    expect(retryMock.recordFailure).not.toHaveBeenCalled();
  });

  // TEST 10
  it('should record retry information when checkout processing fails', async () => {
    repositoryMock.findPendingCheckoutEvents.mockResolvedValue([
      {
        ...structuredClone(mockEvent),
        attemptCount: 2,
      },
    ]);
    repositoryMock.processCheckoutCompleted.mockRejectedValue(
      new Error('Database error'),
    );

    const result = await service.processPendingCheckoutEvents();

    expect(repositoryMock.processCheckoutCompleted).toHaveBeenCalledWith(
      'event-1',
      {
        workspaceId,
        planId,
        stripeCustomerId: 'cus_test_123',
        stripeSubscriptionId: 'sub_test_123',
      },
      2,
    );
    expect(retryMock.recordFailure).toHaveBeenCalledTimes(1);
    expect(retryMock.recordFailure).toHaveBeenCalledWith({
      id: 'event-1',
      attemptCount: 2,
    });
    expect(result.failed).toBe(1);
    expect(result.processed).toBe(0);
  });

  // TEST 11
  it('should skip retry when the event has been updated concurrently', async () => {
    const event = structuredClone(mockEvent);
    event.attemptCount = 2;
    event.payload.livemode = true;
    repositoryMock.findPendingCheckoutEvents.mockResolvedValue([event]);
    retryMock.recordFailure.mockResolvedValue(false);

    const result = await service.processPendingCheckoutEvents();

    expect(retryMock.recordFailure).toHaveBeenCalledTimes(1);
    expect(retryMock.recordFailure).toHaveBeenCalledWith({
      id: 'event-1',
      attemptCount: 2,
    });
    expect(result.skipped).toBe(1);
    expect(result.failed).toBe(0);
  });

  // TEST 12
  it('should propagate retry persistence failures to the worker', async () => {
    const event = structuredClone(mockEvent);
    event.attemptCount = 2;
    event.payload.livemode = true;
    repositoryMock.findPendingCheckoutEvents.mockResolvedValue([event]);
    retryMock.recordFailure.mockRejectedValue(new Error('Database unavailable'));

    await expect(service.processPendingCheckoutEvents()).rejects.toThrow(
      'Database unavailable',
    );
    expect(retryMock.recordFailure).toHaveBeenCalledTimes(1);
  });
});

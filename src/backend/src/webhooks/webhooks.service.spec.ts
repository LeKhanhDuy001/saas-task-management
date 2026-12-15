import { Test } from '@nestjs/testing';
import type { TestingModule,} from '@nestjs/testing';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { StripeService } from '../stripe/stripe.service.js';
import { WebhooksService } from './webhooks.service.js';
import { WEBHOOK_REPOSITORY } from './webhooks.constants.js';

describe('WebhooksService', () => {
  let service: WebhooksService;
  let moduleRef: TestingModule | undefined;
  const repositoryMock = {saveReceivedEvent: vi.fn(),};
  const stripeMock = {constructWebhookEvent: vi.fn(),};

  const mockEvent = {
    id: 'evt_test_123',
    object: 'event',
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: 'cs_test_123',
      },
    },
  };
  const rawBody = Buffer.from(JSON.stringify(mockEvent),);
  const signature = 'test_signature';

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubEnv(
      'STRIPE_WEBHOOK_SECRET',
      'whsec_unit_test',
    );

    stripeMock.constructWebhookEvent.mockReturnValue(mockEvent);
    repositoryMock.saveReceivedEvent.mockResolvedValue(true);

    moduleRef =
      await Test.createTestingModule({
        providers: [
          WebhooksService,
          {
            provide: WEBHOOK_REPOSITORY,
            useValue: repositoryMock,
          },
          {
            provide: StripeService,
            useValue: stripeMock,
          },
        ],
      }).compile();

    service = moduleRef.get(WebhooksService,);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // TEST 1
  it('should be defined', () => {expect(service).toBeDefined();});

  // TEST 2
  it('should verify and save a valid webhook event', async () => {
    const result =
      await service.handleStripeWebhook(
        rawBody,
        signature,
      );

    expect(
      stripeMock.constructWebhookEvent,
    ).toHaveBeenCalledWith(
      rawBody,
      signature,
      'whsec_unit_test',
    );

    expect(
      repositoryMock.saveReceivedEvent,
    ).toHaveBeenCalledWith({
      providerEventId: mockEvent.id,
      eventType: mockEvent.type,
      payload: mockEvent,
    });

    expect(result).toEqual({received: true,});
  });

  // TEST 3
  it('should acknowledge duplicate events', async () => {
    repositoryMock.saveReceivedEvent.mockResolvedValue(false);
    const result =
      await service.handleStripeWebhook(
        rawBody,
        signature,
      );
    expect(result).toEqual({
      received: true,
    });
  });

  // TEST 4
  it('should reject invalid Stripe signatures', async () => {
    stripeMock.constructWebhookEvent
      .mockImplementation(() => {
        throw new Error('Invalid signature');
      });

    await expect(
      service.handleStripeWebhook(
        rawBody,
        'invalid_signature',
      ),
    ).rejects.toThrow(
      'Invalid Stripe webhook signature',
    );

    expect(
      repositoryMock.saveReceivedEvent,
    ).not.toHaveBeenCalled();
  });

  // TEST 5
  it('should reject missing webhook secret', async () => {
    vi.stubEnv(
      'STRIPE_WEBHOOK_SECRET',
      '',
    );

    await expect(
      service.handleStripeWebhook(
        rawBody,
        signature,
      ),
    ).rejects.toThrow('Stripe webhook secret is not configured',);

    expect(
      stripeMock.constructWebhookEvent,
    ).not.toHaveBeenCalled();

    expect(
      repositoryMock.saveReceivedEvent,
    ).not.toHaveBeenCalled();
  });

  // TEST 6
  it('should reject live mode events', async () => {
    stripeMock.constructWebhookEvent
      .mockReturnValue({
        ...mockEvent,
        livemode: true,
      });

    await expect(
      service.handleStripeWebhook(
        rawBody,
        signature,
      ),
    ).rejects.toThrow(
      'Only Stripe test events are allowed',
    );

    expect(
      repositoryMock.saveReceivedEvent,
    ).not.toHaveBeenCalled();
  });

  // TEST 7
  it('should propagate repository errors', async () => {
    repositoryMock.saveReceivedEvent
      .mockRejectedValue(
        new Error('Database unavailable'),
      );

    await expect(
      service.handleStripeWebhook(
        rawBody,
        signature,
      ),
    ).rejects.toThrow(
      'Database unavailable',
    );
  });
});
import { Test } from '@nestjs/testing';
import type { TestingModule, } from '@nestjs/testing';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { PrismaService } from '../../prisma/prisma.service.js';
import { WebhookRepository } from './webhook.repository.js';

describe('WebhookRepository', () => {
  let repository: WebhookRepository;
  let moduleRef: TestingModule | undefined;
  const prismaMock = {
    webhookEvent: {
      createMany: vi.fn(),
    },
  };

  const event = {
    providerEventId: 'evt_test_123',
    eventType: 'checkout.session.completed',
    payload: {
      id: 'evt_test_123',
      type: 'checkout.session.completed',
      livemode: false,
    },
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    moduleRef =
      await Test.createTestingModule({
        providers: [
          WebhookRepository,
          {
            provide: PrismaService,
            useValue: prismaMock,
          },
        ],
      }).compile();
    repository = moduleRef.get(
      WebhookRepository,
    );
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  // TEST 1
  it('should be defined', () => {
    expect(repository).toBeDefined();
  });

  // TEST 2
  it('should save a new webhook event', async () => {
    prismaMock.webhookEvent.createMany
      .mockResolvedValue({
        count: 1,
      });

    const result = await repository.saveReceivedEvent(event,);

    expect(
      prismaMock.webhookEvent.createMany,
    ).toHaveBeenCalledWith({
      data: [
        {
          providerEventId:
            event.providerEventId,
          eventType:
            event.eventType,
          payload:
            event.payload,
          status: 'received',
        },
      ],
      skipDuplicates: true,
    });

    expect(result).toBe(true);
  });

  // TEST 3
  it('should ignore duplicate webhook events', async () => {
    prismaMock.webhookEvent.createMany.mockResolvedValue({count: 0,});

    const result = await repository.saveReceivedEvent(event,);

    expect(result).toBe(false);
  });

  // TEST 4
  it('should propagate database errors', async () => {
    prismaMock.webhookEvent.createMany
      .mockRejectedValue(
        new Error('Database unavailable'),
      );

    await expect(
      repository.saveReceivedEvent(event),
    ).rejects.toThrow(
      'Database unavailable',
    );
  });
});
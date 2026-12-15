import {
    BadRequestException,
    Inject,
    Injectable,
    Logger,
    ServiceUnavailableException,
} from '@nestjs/common';
import type Stripe from 'stripe';

import type { Prisma, } from '../generated/prisma/client.js';
import { StripeService } from '../stripe/stripe.service.js';
import { WEBHOOK_REPOSITORY } from './webhooks.constants.js';
import type { IWebhookRepository, } from './repositories/webhook-repository.interface.js';
import type { WebhookResponseDto, } from './dto/webhook-response.dto.js';

@Injectable()
export class WebhooksService {
    private readonly logger = new Logger(
        WebhooksService.name,
    );

    constructor(
        @Inject(WEBHOOK_REPOSITORY)
        private readonly webhookRepository: IWebhookRepository,
        private readonly stripeService: StripeService,
    ) { }

    async handleStripeWebhook(
        rawBody: Buffer,
        signature: string,
    ): Promise<WebhookResponseDto> {

        // 1. Đọc Webhook Secret
        const signingSecret = process.env.STRIPE_WEBHOOK_SECRET;

        if (
            !signingSecret ||
            !signingSecret.startsWith('whsec_')
        ) {
            throw new ServiceUnavailableException('Stripe webhook secret is not configured',);
        }

        // 2. Xác minh chữ ký Stripe
        let event: Stripe.Event;

        try {
            event =
                this.stripeService.constructWebhookEvent(
                    rawBody,
                    signature,
                    signingSecret,
                );
        } catch {
            this.logger.warn('Stripe webhook signature verification failed',);
            throw new BadRequestException('Invalid Stripe webhook signature',);
        }

        // 3. Chỉ chấp nhận Sandbox Event
        if (event.livemode !== false) {
            throw new BadRequestException('Only Stripe test events are allowed',);
        }

        // 4. Chuyển payload đã xác minh thành JSON
        const payload = JSON.parse(rawBody.toString('utf8'),) as Prisma.InputJsonObject;

        // 5. Lưu event và chống trùng lặp
        const inserted =
            await this.webhookRepository.saveReceivedEvent({
                providerEventId: event.id,
                eventType: event.type,
                payload,
            });

        // 6. Kiểm tra kết quả lưu
        if (!inserted) {
            this.logger.log(`Duplicate Stripe event ignored: ${event.id}`,);
            return {
                received: true,
            };
        }

        // 7. Ghi log sự kiện mới
        this.logger.log(`Stripe event received: ${event.type} (${event.id})`,);

        // 8. Trả response cho Stripe
        return {received: true,};
    }
}
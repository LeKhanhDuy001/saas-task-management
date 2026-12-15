import { Inject, Injectable, Logger, } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { StripeService } from '../../../stripe/stripe.service.js';
import { SUBSCRIPTION_UPDATED_REPOSITORY, } from './subscription-updated.constants.js';
import type {
    ISubscriptionUpdatedRepository,
    SubscriptionUpdatedData,
} from './subscription-updated-repository.interface.js';

@Injectable()
export class SubscriptionUpdatedService {
    private readonly logger = new Logger(
        SubscriptionUpdatedService.name,
    );

    constructor(
        @Inject(SUBSCRIPTION_UPDATED_REPOSITORY)
        private readonly repository: ISubscriptionUpdatedRepository,
        private readonly stripeService: StripeService,
    ) { }

    // 1. Xử lý một nhóm Event
    async processPendingEvents(
        limit = 20,
    ): Promise<{
        total: number;
        processed: number;
        ignored: number;
        skipped: number;
        failed: number;
    }> {
        if (
            !Number.isInteger(limit) ||
            limit < 1 ||
            limit > 100
        ) {
            throw new Error(
                'Invalid subscription batch size',
            );
        }

        const events = await this.repository.findPendingEvents(limit,);

        const result = {
            total: events.length,
            processed: 0,
            ignored: 0,
            skipped: 0,
            failed: 0,
        };

        for (const event of events) {
            try {
                // 2. Kiểm tra Webhook Payload
                const payload = this.asObject(event.payload);
                const eventData = this.asObject(payload?.data);
                const subscriptionObject = this.asObject(eventData?.object);
                const subscriptionId = subscriptionObject?.id;

                if (
                    payload?.livemode !== false ||

                    payload?.type !==
                    'customer.subscription.updated' ||

                    typeof subscriptionId !== 'string' ||

                    !subscriptionId.startsWith('sub_')
                ) {
                    throw new Error(
                        'Invalid subscription update payload',
                    );
                }

                // 3. Xác minh Subscription
                const data = await this.verifySubscription(subscriptionId,);

                if (!data) {
                    const ignored =
                        await this.repository.ignoreEvent(
                            event.id,
                        );

                    if (ignored) {
                        result.ignored++;
                    } else {
                        result.skipped++;
                    }

                    continue;
                }

                // 4. Cập nhật PostgreSQL
                const processed =
                    await this.repository.processUpdate(
                        event.id,
                        data,
                    );

                if (processed) {
                    result.processed++;
                } else {
                    result.skipped++;
                }

            } catch {
                result.failed++;
                this.logger.error(
                    `Failed to synchronize subscription event: ${event.providerEventId}`,
                );
            }
        }

        return result;
    }

    // 5. Chuyển dữ liệu thành object
    private asObject(
        value: unknown,
    ): Record<string, unknown> | null {
        if (
            value === null ||
            typeof value !== 'object' ||
            Array.isArray(value)
        ) {
            return null;
        }

        return value as Record<string, unknown>;
    }

    // 6. Lấy Stripe ID
    private getStripeId(
        value: unknown,
    ): string | null {
        if (typeof value === 'string') {
            return value;
        }

        const object = this.asObject(value);

        return typeof object?.id === 'string'
            ? object.id
            : null;
    }

    // 7. Xác minh Subscription
    private async verifySubscription(
        subscriptionId: string,
    ): Promise<SubscriptionUpdatedData | null> {

        // 7.1. Đọc Snapshot trước khi gọi Stripe
        const local = await this.repository.findLocalSubscription(subscriptionId,);

        // 7.2. Đọc trạng thái hiện tại từ Stripe
        const remote = this.asObject(
            await this.stripeService
                .retrieveSubscription(subscriptionId),
        );

        if (
            !remote ||
            remote.id !== subscriptionId ||
            remote.object !== 'subscription' ||
            remote.livemode !== false
        ) {
            throw new Error(
                'Invalid Stripe subscription',
            );
        }

        // 7.3. Kiểm tra Metadata
        const metadata = this.asObject(remote.metadata);
        const workspaceId = metadata?.workspaceId;
        const planId = metadata?.planId;

        if (
            !local &&
            workspaceId === undefined &&
            planId === undefined
        ) {
            return null;
        }

        if (
            typeof workspaceId !== 'string' ||
            !isUUID(workspaceId) ||

            typeof planId !== 'string' ||
            !isUUID(planId)
        ) {
            throw new Error(
                'Invalid subscription metadata',
            );
        }

        // 7.4. Chưa được kích hoạt trong PostgreSQL
        if (!local) {
            if (
                remote.status === 'incomplete' ||
                remote.status === 'incomplete_expired' ||
                remote.status === 'canceled'
            ) {
                return null;
            }

            throw new Error(
                'Local subscription is not activated yet',
            );
        }

        // 7.5. Kiểm tra quyền sở hữu
        const customerId = this.getStripeId(remote.customer);

        if (
            local.workspaceId !== workspaceId ||

            local.planId !== planId ||

            !customerId ||

            customerId !==
            local.workspace.stripeCustomerId
        ) {
            throw new Error(
                'Subscription ownership mismatch',
            );
        }

        // 7.6. Không kích hoạt lại Subscription đã hủy
        if (local.status === 'canceled') {
            return null;
        }

        // Chuyển việc hủy sang Cancellation Handler
        if (remote.status === 'canceled') {
            return null;
        }

        // 7.7. Kiểm tra trạng thái được hỗ trợ
        if (
            remote.status !== 'active' &&
            remote.status !== 'past_due' &&
            remote.status !== 'unpaid'
        ) {
            throw new Error(
                'Unsupported Stripe subscription status',
            );
        }

        if (
            local.status !== 'active' &&
            local.status !== 'past_due' &&
            local.status !== 'unpaid'
        ) {
            throw new Error(
                'Unsupported local subscription status',
            );
        }

        // 7.8. Kiểm tra Stripe Price
        const items =
            this.asObject(remote.items);

        if (
            !items ||
            items.has_more !== false ||
            !Array.isArray(items.data) ||
            items.data.length !== 1
        ) {
            throw new Error(
                'Invalid subscription items',
            );
        }

        const item = this.asObject(items.data[0]);
        const priceId = this.getStripeId(item?.price);

        if (
            !priceId ||

            priceId !==
            local.plan.stripePriceId ||

            item?.quantity !== 1
        ) {
            throw new Error(
                'Subscription price mismatch',
            );
        }

        // 7.9. Kiểm tra cờ hủy cuối kỳ
        if (
            typeof remote.cancel_at_period_end
            !== 'boolean'
        ) {
            throw new Error(
                'Invalid cancellation flag',
            );
        }

        // 7.10. Xác định trạng thái mới
        let status: SubscriptionUpdatedData['status'] = local.status;

        if (remote.status === 'unpaid') {
            status = 'unpaid';
        }

        if (
            remote.status === 'past_due' &&
            local.status !== 'unpaid'
        ) {
            status = 'past_due';
        }

        // Stripe active không tự cấp lại quyền Pro.
        // Chờ InvoicePaid xác minh thanh toán.

        return {
            snapshot: local,
            status,
            cancelAtPeriodEnd: remote.cancel_at_period_end,
        };
    }
}
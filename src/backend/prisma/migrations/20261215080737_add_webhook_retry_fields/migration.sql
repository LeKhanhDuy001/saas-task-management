-- AlterTable
ALTER TABLE "webhook_events" ADD COLUMN     "attempt_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "last_attempt_at" TIMESTAMPTZ(6),
ADD COLUMN     "next_retry_at" TIMESTAMPTZ(6);

-- CreateIndex
CREATE INDEX "webhook_events_event_type_status_next_retry_at_received_at_idx" ON "webhook_events"("event_type", "status", "next_retry_at", "received_at");

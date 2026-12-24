DROP INDEX IF EXISTS "ix_inbox_processed_at";
DROP INDEX IF EXISTS "ix_webhook_delivery_done";
DROP INDEX IF EXISTS "ix_outbox_sent_at";
DROP INDEX IF EXISTS "ix_outbox_fan_out";
DROP INDEX IF EXISTS "ix_outbox_pending_resource";
DROP INDEX IF EXISTS "ix_outbox_pending";
CREATE INDEX "ix_outbox_pending" ON "outbox" ("next_attempt_at", "created_at") WHERE "status" = 'pending';
ALTER TABLE "outbox" DROP COLUMN IF EXISTS "fanned_out_at";
ALTER TABLE "outbox" DROP COLUMN IF EXISTS "seq";

ALTER TYPE "DeliveryStatus" ADD VALUE 'CANCELLED';

ALTER TABLE "Delivery"
    ADD COLUMN "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    ADD COLUMN "replayOffset" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "nextAttemptAt" TIMESTAMP(3);

ALTER TABLE "DeliveryAttempt" ADD COLUMN "manual" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Delivery_status_nextAttemptAt_idx" ON "Delivery"("status", "nextAttemptAt");

-- Legacy API keys keep their lifetime until explicitly rotated or revoked.
ALTER TABLE "ApiKey" ADD COLUMN "expiresAt" TIMESTAMP(3);
ALTER TABLE "WebhookEvent" ADD COLUMN "payloadPurgedAt" TIMESTAMP(3);
CREATE INDEX "WebhookEvent_payloadPurgedAt_receivedAt_idx" ON "WebhookEvent" ("payloadPurgedAt", "receivedAt");

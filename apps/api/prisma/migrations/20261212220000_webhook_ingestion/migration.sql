-- CreateEnum
CREATE TYPE "WebhookBodyFormat" AS ENUM ('JSON', 'TEXT', 'BINARY');

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "endpointId" UUID NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contentType" VARCHAR(256) NOT NULL,
    "bodyFormat" "WebhookBodyFormat" NOT NULL,
    "rawBody" BYTEA NOT NULL,
    "bodySize" INTEGER NOT NULL,
    "bodySha256" CHAR(64) NOT NULL,
    "headers" JSONB NOT NULL,
    "signatureVerified" BOOLEAN NOT NULL,
    "idempotencyKeyHash" CHAR(64),

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookOutbox" (
    "eventId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "WebhookOutbox_pkey" PRIMARY KEY ("eventId")
);

-- CreateIndex
CREATE INDEX "WebhookEvent_workspaceId_receivedAt_id_idx" ON "WebhookEvent"("workspaceId", "receivedAt", "id");

-- CreateIndex
CREATE INDEX "WebhookEvent_workspaceId_endpointId_receivedAt_id_idx" ON "WebhookEvent"("workspaceId", "endpointId", "receivedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_endpointId_idempotencyKeyHash_key" ON "WebhookEvent"("endpointId", "idempotencyKeyHash");

-- CreateIndex
CREATE INDEX "WebhookOutbox_processedAt_createdAt_idx" ON "WebhookOutbox"("processedAt", "createdAt");

-- AddForeignKey
ALTER TABLE "WebhookEvent" ADD CONSTRAINT "WebhookEvent_workspaceId_endpointId_fkey" FOREIGN KEY ("workspaceId", "endpointId") REFERENCES "WebhookEndpoint"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookOutbox" ADD CONSTRAINT "WebhookOutbox_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "WebhookEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;


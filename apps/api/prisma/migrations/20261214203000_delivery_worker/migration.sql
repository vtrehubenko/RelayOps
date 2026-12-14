-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'RETRY_SCHEDULED', 'DEAD_LETTERED');

-- CreateEnum
CREATE TYPE "DeliveryErrorCode" AS ENUM ('HTTP_ERROR', 'TIMEOUT', 'NETWORK_ERROR', 'TLS_ERROR', 'BLOCKED_DESTINATION', 'INACTIVE_TARGET', 'INTERRUPTED');

-- AlterTable
ALTER TABLE "WebhookOutbox" ADD COLUMN     "deliveryEligible" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lockToken" UUID,
ADD COLUMN     "lockedUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Delivery" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "endpointId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "destinationId" UUID NOT NULL,
    "destinationName" VARCHAR(80) NOT NULL,
    "url" VARCHAR(2048) NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "queuedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "leaseUntil" TIMESTAMP(3),
    "claimToken" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryAttempt" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "deliveryId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "statusCode" INTEGER,
    "durationMs" INTEGER,
    "errorCode" "DeliveryErrorCode",
    "retryable" BOOLEAN,

    CONSTRAINT "DeliveryAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Delivery_workspaceId_eventId_createdAt_id_idx" ON "Delivery"("workspaceId", "eventId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Delivery_status_queuedAt_leaseUntil_idx" ON "Delivery"("status", "queuedAt", "leaseUntil");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_eventId_destinationId_key" ON "Delivery"("eventId", "destinationId");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_workspaceId_id_key" ON "Delivery"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryAttempt_deliveryId_number_key" ON "DeliveryAttempt"("deliveryId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_workspaceId_endpointId_id_key" ON "WebhookEvent"("workspaceId", "endpointId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Destination_workspaceId_endpointId_id_key" ON "Destination"("workspaceId", "endpointId", "id");

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_workspaceId_endpointId_eventId_fkey" FOREIGN KEY ("workspaceId", "endpointId", "eventId") REFERENCES "WebhookEvent"("workspaceId", "endpointId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_workspaceId_endpointId_destinationId_fkey" FOREIGN KEY ("workspaceId", "endpointId", "destinationId") REFERENCES "Destination"("workspaceId", "endpointId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryAttempt" ADD CONSTRAINT "DeliveryAttempt_workspaceId_deliveryId_fkey" FOREIGN KEY ("workspaceId", "deliveryId") REFERENCES "Delivery"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Support UTC range scans for workspace reports and individual endpoints.
CREATE INDEX "Delivery_workspaceId_finishedAt_idx" ON "Delivery"("workspaceId", "finishedAt");
CREATE INDEX "Delivery_workspaceId_endpointId_finishedAt_idx" ON "Delivery"("workspaceId", "endpointId", "finishedAt");
CREATE INDEX "DeliveryAttempt_workspaceId_finishedAt_idx" ON "DeliveryAttempt"("workspaceId", "finishedAt");

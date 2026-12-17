import { z } from 'zod';

export const deliveryListQuerySchema = z
  .object({
    cursor: z.uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export type DeliveryListQuery = z.infer<typeof deliveryListQuerySchema>;
export const activityQuerySchema = deliveryListQuerySchema.extend({
  search: z.string().trim().min(1).max(80).optional(),
  order: z.enum(['asc', 'desc']).optional(),
  filter: z.enum(['failed', 'pending', 'successful']).optional(),
});
export type ActivityQuery = z.infer<typeof activityQuerySchema>;
export type DeliveryActivity = Pick<DeliveryPage, 'items' | 'nextCursor'>;
export type DeliveryStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'RETRY_SCHEDULED'
  | 'DEAD_LETTERED'
  | 'CANCELLED';
export const deliveryActionSchema = z
  .object({
    attemptCount: z.number().int().min(0).max(2147483647),
  })
  .strict();
export type DeliveryActionInput = z.infer<typeof deliveryActionSchema>;
export type DeliveryErrorCode =
  | 'HTTP_ERROR'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'TLS_ERROR'
  | 'BLOCKED_DESTINATION'
  | 'INACTIVE_TARGET'
  | 'INTERRUPTED';
export interface DeliverySummary {
  id: string;
  eventId: string;
  payloadPurgedAt: string | null;
  destinationId: string;
  destinationName: string;
  url: string;
  status: DeliveryStatus;
  attemptCount: number;
  maxAttempts: number;
  cycleAttempts: number;
  nextAttemptAt: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}
export interface DeliveryAttemptSummary {
  id: string;
  number: number;
  manual: boolean;
  startedAt: string;
  finishedAt: string | null;
  statusCode: number | null;
  durationMs: number | null;
  errorCode: DeliveryErrorCode | null;
  retryable: boolean | null;
}
export interface DeliveryDetails extends DeliverySummary {
  attempts: DeliveryAttemptSummary[];
  attemptsTruncated: boolean;
}
export interface DeliveryPage {
  deliveryEnabled: boolean;
  items: DeliverySummary[];
  nextCursor: string | null;
}

import { z } from 'zod';

export const eventListQuerySchema = z
  .object({
    endpointId: z.uuid().optional(),
    failedOnly: z.literal('true').optional(),
    cursor: z.uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export type EventListQuery = z.infer<typeof eventListQuerySchema>;
export type WebhookBodyFormat = 'JSON' | 'TEXT' | 'BINARY';
export interface EventSummary {
  id: string;
  endpointId: string;
  endpointName: string;
  receivedAt: string;
  contentType: string;
  bodyFormat: WebhookBodyFormat;
  bodySize: number;
  signatureVerified: boolean;
  hasIdempotencyKey: boolean;
}
export interface EventDetails extends EventSummary {
  headers: Record<string, string>;
  bodySha256: string;
  bodyText: string | null;
  bodyBase64: string;
}
export interface EventPage {
  items: EventSummary[];
  nextCursor: string | null;
}
export interface IngestionReceipt {
  eventId: string;
  duplicate: boolean;
}

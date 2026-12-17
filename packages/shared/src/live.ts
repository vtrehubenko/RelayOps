import { z } from 'zod';

// Notifications are hints. Only authenticated HTTP reads carry business data.
export const liveChangeSchema = z
  .object({
    workspaceId: z.uuid(),
    type: z.enum(['event', 'delivery', 'configuration', 'failure']),
    eventId: z.uuid().optional(),
  })
  .strict();
export type LiveChange = z.infer<typeof liveChangeSchema>;
export const liveMessageSchema = z.union([
  liveChangeSchema,
  z
    .object({
      workspaceId: z.uuid(),
      type: z.enum(['ready', 'sync']),
    })
    .strict(),
]);

import { z } from 'zod';

export const keyScopes = ['events:read', 'deliveries:read', 'analytics:read'] as const;
export type KeyScope = (typeof keyScopes)[number];
export const keyCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    scopes: z
      .array(z.enum(keyScopes))
      .min(1)
      .max(keyScopes.length)
      .refine((values) => new Set(values).size === values.length, 'Duplicate scopes'),
  })
  .strict();
export type KeyCreate = z.infer<typeof keyCreateSchema>;
export interface KeySummary extends KeyCreate {
  id: string;
  createdAt: string;
  revokedAt: string | null;
  expiresAt: string | null;
}
export interface CreatedKey extends KeySummary {
  token: string;
}

export const slackWebhookSchema = z
  .string()
  .max(512)
  .regex(
    /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/,
    'Use a Slack incoming webhook URL.',
  );
export const notificationUpdateSchema = z
  .object({
    inApp: z.boolean().optional(),
    slackWebhook: slackWebhookSchema.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Choose a preference.');
export type NotificationUpdate = z.infer<typeof notificationUpdateSchema>;
export interface NotificationPreferences {
  inApp: boolean;
  slackConfigured: boolean;
}

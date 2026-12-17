import { z } from 'zod';

const name = z.string().trim().min(2, 'Use at least 2 characters').max(80);
export const signingSecretSchema = z.string().min(16, 'Use at least 16 characters').max(256);
export const providers = ['GENERIC', 'GITHUB', 'STRIPE'] as const;
export const endpointCreateSchema = z
  .object({
    name,
    provider: z.enum(providers).optional(),
    signingSecret: signingSecretSchema.optional(),
  })
  .strict()
  .refine((value) => !value.provider || value.provider === 'GENERIC' || !!value.signingSecret, {
    path: ['signingSecret'],
    message: 'A signing secret is required for this provider.',
  });
export const endpointUpdateSchema = z
  .object({
    name: name.optional(),
    isActive: z.boolean().optional(),
    signingSecret: signingSecretSchema.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one change');

export const destinationUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.hash &&
      (!url.port || url.port === '443') &&
      (url.hostname.includes('.') || url.hostname.startsWith('[')) &&
      !url.hostname.endsWith('.') &&
      !/(^|\.)(localhost|local|internal|test|invalid|example)$/.test(url.hostname)
    );
  }, 'Use a public HTTPS URL on port 443 without credentials or a fragment');
export const destinationCreateSchema = z.object({ name, url: destinationUrlSchema }).strict();
export const destinationUpdateSchema = z
  .object({
    name: name.optional(),
    url: destinationUrlSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one change');

export type EndpointCreateInput = z.infer<typeof endpointCreateSchema>;
export type EndpointUpdateInput = z.infer<typeof endpointUpdateSchema>;
export type DestinationCreateInput = z.infer<typeof destinationCreateSchema>;
export type DestinationUpdateInput = z.infer<typeof destinationUpdateSchema>;
export interface EndpointSummary {
  provider: (typeof providers)[number];
  id: string;
  workspaceId: string;
  name: string;
  ingestionUrl: string;
  isActive: boolean;
  hasSigningSecret: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface DestinationSummary {
  id: string;
  workspaceId: string;
  endpointId: string;
  name: string;
  url: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

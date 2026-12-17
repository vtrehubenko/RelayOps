import { z } from 'zod';

const port = z.coerce.number().int().min(1).max(65535);
const host = z
  .hostname()
  .max(253)
  .refine((value) => value.includes('.') && !value.endsWith('.'));
const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: port.default(3001),
  ALLOW_REGISTRATION: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  PAYLOAD_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).optional(),
  DELIVERY_ALLOWED_HOSTS: z
    .string()
    .max(4096)
    .default('')
    .transform((value) =>
      value.trim() ? value.split(',').map((name) => name.trim().toLowerCase()) : [],
    )
    .pipe(z.array(host).max(100)),
  DELIVERY_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  DELIVERY_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(10000),
  DELIVERY_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  DELIVERY_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(1),
  SECRETS_ENCRYPTION_KEY: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/, 'Use 64 hexadecimal characters')
    .optional(),
  WEBHOOK_INGESTION_ORIGIN: z
    .string()
    .refine((value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
    }, 'Use an HTTP(S) origin without a path')
    .default('http://localhost:3001'),
  WEB_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .refine(
      (value) => URL.canParse(value) && new URL(value).origin === value,
      'Use an exact origin without a path',
    )
    .default('http://localhost:3000'),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\/.+/, 'A PostgreSQL connection URL is required'),
  REDIS_HOST: z.string().min(1).default('localhost'),
  REDIS_PORT: port.default(6379),
  REDIS_PASSWORD: z.string().min(1),
  REDIS_KEY_PREFIX: z
    .string()
    .regex(/^[a-zA-Z0-9_-]+$/)
    .default('relayops'),
});

export type Environment = z.infer<typeof environmentSchema>;

export function validateEnvironment(config: Record<string, unknown>): Environment {
  const result = environmentSchema.safeParse(config);
  if (!result.success) {
    // Report keys and validation messages only, never configuration values.
    throw new Error(
      `Invalid environment: ${result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
    );
  }
  if (result.data.NODE_ENV === 'production' && !result.data.WEB_ORIGIN.startsWith('https://')) {
    throw new Error('Invalid environment: WEB_ORIGIN must use HTTPS in production');
  }
  if (result.data.NODE_ENV === 'production') {
    if (!result.data.SECRETS_ENCRYPTION_KEY)
      throw new Error('Invalid environment: SECRETS_ENCRYPTION_KEY is required in production');
    if (!result.data.PAYLOAD_RETENTION_DAYS)
      throw new Error('Invalid environment: configure PAYLOAD_RETENTION_DAYS in production');
    if (result.data.DELIVERY_ENABLED && !result.data.DELIVERY_ALLOWED_HOSTS.length)
      throw new Error(
        'Invalid environment: configure DELIVERY_ALLOWED_HOSTS before enabling production delivery',
      );
  }
  result.data.ALLOW_REGISTRATION ??= result.data.NODE_ENV !== 'production';
  if (
    result.data.NODE_ENV === 'production' &&
    !result.data.WEBHOOK_INGESTION_ORIGIN.startsWith('https://')
  ) {
    throw new Error('Invalid environment: WEBHOOK_INGESTION_ORIGIN must use HTTPS in production');
  }
  return result.data;
}

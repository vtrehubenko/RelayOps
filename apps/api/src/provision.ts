import { randomBytes, randomUUID, createHmac } from 'node:crypto';
import { text } from 'node:stream/consumers';
import { PrismaClient } from '@prisma/client';
import { registerSchema } from '@relayops/shared';
import { hashPassword } from './auth/password';
import { encryptSecret } from './endpoints/secret-cipher';
import { validateEnvironment } from './config/environment';

// Operator-only command. Never put the password in arguments or shell history.
async function provision() {
  const config = validateEnvironment(process.env);
  if (config.NODE_ENV !== 'production' || !config.SECRETS_ENCRYPTION_KEY) throw new Error();
  const credentials = registerSchema.parse(JSON.parse(await text(process.stdin)));
  const demo = process.env.RELAYOPS_DEMO === 'true';
  if (demo && (config.DELIVERY_ENABLED || config.ALLOW_REGISTRATION)) throw new Error();
  const db = new PrismaClient();
  try {
    const passwordHash = await hashPassword(credentials.password);
    const workspaceId = randomUUID();
    const id = randomUUID();
    const secret = randomBytes(32).toString('hex');
    const publicId = randomBytes(24).toString('hex');
    await db.user.create({
      data: {
        name: credentials.name,
        email: credentials.email,
        passwordHash,
        memberships: demo
          ? {
              create: {
                role: 'MEMBER',
                workspace: {
                  create: {
                    id: workspaceId,
                    name: 'RelayOps demo',
                    slug: 'demo-' + workspaceId,
                    endpoints: {
                      create: {
                        id,
                        publicId,
                        name: 'Sample invoices',
                        signingSecretCiphertext: encryptSecret(
                          secret,
                          config.SECRETS_ENCRYPTION_KEY,
                          workspaceId + ':' + id,
                        ),
                      },
                    },
                  },
                },
              },
            }
          : undefined,
      },
    });
    if (demo) {
      const body = JSON.stringify({
        type: 'invoice.paid',
        invoice: 'sample-001',
        amount: 1250,
        currency: 'EUR',
      });
      const result = await fetch('http://127.0.0.1:' + config.PORT + '/ingest/' + publicId, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        body,
        headers: {
          'Content-Type': 'application/json',
          'X-Hub-Signature-256':
            'sha256=' + createHmac('sha256', secret).update(body).digest('hex'),
        },
      });
      if (result.status !== 202) throw new Error();
    }
  } finally {
    await db.$disconnect();
  }
}
void provision().catch(() => {
  console.error('Provisioning failed. Check input, existing account, database and API readiness.');
  process.exitCode = 1;
});

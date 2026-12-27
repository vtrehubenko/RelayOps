import 'reflect-metadata';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { DeliveryWorkerModule } from '../src/delivery/worker.module';
import { DeliveryRuntime } from '../src/delivery/runtime';
import { DestinationPolicy, DestinationPolicyError } from '../src/endpoints/destination-policy';
import { httpsReceiver, type ReceivedRequest } from './helpers/https-receiver';

const destination = 'https://receiver.example.com/invoices';
const attempts = new Map<string, number>();
function invoiceStatus(request: ReceivedRequest) {
  const id = request.headers['idempotency-key'];
  if (typeof id !== 'string' || request.path !== '/invoices') return 400;
  let invoice: unknown;
  try {
    invoice = JSON.parse(request.body.toString('utf8'));
  } catch {
    return 400;
  }
  if (!invoice || typeof invoice !== 'object' || !('scenario' in invoice)) return 422;
  if (invoice.scenario === 'paid') return 204;
  if (invoice.scenario !== 'outage') return 422;
  const previous = attempts.get(id) ?? 0;
  if (previous < 2) {
    attempts.set(id, previous + 1);
    return previous === 0 ? 503 : 429;
  }
  attempts.delete(id);
  return 204;
}

async function start() {
  assert.equal(process.env.NODE_ENV, 'test');
  const prefix = process.env.REDIS_KEY_PREFIX ?? '';
  assert.match(prefix, /^test_[a-f0-9]{32}$/);
  assert.equal(new URL(process.env.DATABASE_URL ?? '').searchParams.get('schema'), prefix);
  const receiver = await httpsReceiver(invoiceStatus);
  try {
    // Match the exact public-facing alias twice. Never resolve user input or use it as a network target.
    const policy = {
      async validate(value: string) {
        if (value !== destination)
          throw new BadRequestException('Only the demo receiver is available.');
        return destination;
      },
      async resolve(value: string) {
        if (value !== destination)
          throw new DestinationPolicyError('UNSAFE_ADDRESS', 'Unknown demo target.');
        return { url: new URL(receiver.url('/invoices')), address: '127.0.0.1' };
      },
    } satisfies Pick<DestinationPolicy, 'validate' | 'resolve'>;
    const module = await Test.createTestingModule({ imports: [AppModule, DeliveryWorkerModule] })
      .overrideProvider(DestinationPolicy)
      .useValue(policy)
      .compile();
    const app = module.createNestApplication({ bodyParser: false });
    configureApp(app, process.env.WEB_ORIGIN!);
    const runtime = app.get(DeliveryRuntime);
    await runtime.start();
    await app.listen(3001, '127.0.0.1');
    const stop = async () => {
      await runtime.stop();
      await app.close();
      await receiver.close();
    };
    process.once('SIGTERM', () => void stop());
    process.on('SIGINT', () => {}); // The parent coordinates shutdown.
  } catch (error) {
    await receiver.close();
    throw error;
  }
}

void start();

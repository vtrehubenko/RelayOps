import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { WebhookProvider } from '@prisma/client';
import { verifySignature } from './payload';

function verifyStripe(raw: Buffer, header: string | undefined, secret: string) {
  const fields = header?.split(',').map((part) => part.trim()) ?? [];
  const times = fields.filter((part) => part.startsWith('t='));
  const stamp = times[0]?.slice(2);
  if (
    times.length !== 1 ||
    !stamp ||
    !/^\d{1,12}$/.test(stamp) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(stamp)) > 300
  )
    throw new UnauthorizedException('Invalid webhook signature.');
  const digest = createHmac('sha256', secret)
    .update(stamp + '.')
    .update(raw)
    .digest();
  let valid = false;
  for (const field of fields) {
    if (
      /^v1=[a-f0-9]{64}$/.test(field) &&
      timingSafeEqual(digest, Buffer.from(field.slice(3), 'hex'))
    )
      valid = true;
  }
  if (!valid) throw new UnauthorizedException('Invalid webhook signature.');
}

export function verifyProvider(
  provider: WebhookProvider,
  raw: Buffer,
  headers: IncomingHttpHeaders,
  secret: string | undefined,
) {
  if (!secret) {
    if (provider !== 'GENERIC') throw new UnauthorizedException('Missing provider configuration.');
    return;
  }
  if (provider === 'STRIPE') {
    const header = headers['stripe-signature'];
    verifyStripe(raw, typeof header === 'string' ? header : undefined, secret);
  } else {
    const header = headers['x-hub-signature-256'];
    verifySignature(raw, typeof header === 'string' ? header : undefined, secret);
  }
}

// Provider retries use their own identifiers regardless of a caller-supplied Idempotency-Key.
export function receiptKey(
  provider: WebhookProvider,
  raw: Buffer,
  headers: IncomingHttpHeaders,
  json: boolean,
) {
  if (provider === 'GENERIC') return headers['idempotency-key'];
  if (!json) throw new BadRequestException('Provider webhooks require JSON.');
  if (provider === 'GITHUB') {
    const delivery = headers['x-github-delivery'];
    if (typeof delivery !== 'string' || !delivery)
      throw new BadRequestException('Missing GitHub delivery ID.');
    return delivery;
  }
  const body: unknown = JSON.parse(raw.toString('utf8'));
  if (
    !body ||
    typeof body !== 'object' ||
    !('id' in body) ||
    typeof body.id !== 'string' ||
    !/^evt_[A-Za-z0-9_]+$/.test(body.id)
  )
    throw new BadRequestException('Missing Stripe event ID.');
  return body.id;
}

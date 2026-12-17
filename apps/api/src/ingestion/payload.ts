import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import type { IncomingHttpHeaders } from 'node:http';
import type { WebhookBodyFormat } from '@relayops/shared';

export const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;
export function isIngestionRequest(method: string, path: string): boolean {
  return method === 'POST' && /^\/ingest\/[a-f0-9]{48}\/?$/.test(path);
}
export function inspectBody(
  raw: Buffer,
  contentType?: string,
): { contentType: string; bodyFormat: WebhookBodyFormat } {
  const mediaType = (contentType ?? 'application/octet-stream').split(';')[0]!.trim().toLowerCase();
  if (
    (contentType?.length ?? 0) > 256 ||
    !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(mediaType)
  )
    throw new BadRequestException('Invalid Content-Type.');
  const json = mediaType === 'application/json' || mediaType.endsWith('+json');
  if (json) {
    const charset = contentType?.match(/charset\s*=\s*"?([^;"\s]+)/i)?.[1]?.toLowerCase();
    if (charset && !['utf-8', 'utf8'].includes(charset))
      throw new BadRequestException('JSON must use UTF-8.');
    if (!isUtf8(raw)) throw new BadRequestException('JSON must use UTF-8.');
    try {
      JSON.parse(raw.toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid JSON body.');
    }
  }
  return { contentType: mediaType, bodyFormat: json ? 'JSON' : isUtf8(raw) ? 'TEXT' : 'BINARY' };
}
export function verifySignature(raw: Buffer, signature: string | undefined, secret: string): void {
  if (!signature || !/^sha256=[a-f0-9]{64}$/.test(signature))
    throw new UnauthorizedException('Invalid webhook signature.');
  const expected = createHmac('sha256', secret).update(raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex')))
    throw new UnauthorizedException('Invalid webhook signature.');
}
const allowedHeaders = new Set([
  'content-type',
  'content-length',
  'user-agent',
  'x-github-event',
  'x-github-delivery',
  'x-event-type',
  'x-request-id',
]);
const credential =
  /\b(?:bearer|basic)\s|ro_[a-f0-9]{64}|whsec_|https:\/\/hooks\.slack\.com\/services\//i;
export function captureHeaders(headers: IncomingHttpHeaders): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers)
      .slice(0, 48)
      .map(([name, value]) => {
        const text = String(value ?? '');
        const safe = name === 'content-type' ? text.split(';')[0]!.trim() : text;
        return [
          name.slice(0, 64),
          allowedHeaders.has(name) && !credential.test(safe) ? safe.slice(0, 512) : '[REDACTED]',
        ];
      }),
  );
}

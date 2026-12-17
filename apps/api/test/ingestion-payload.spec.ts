import { createHmac } from 'node:crypto';
import {
  captureHeaders,
  inspectBody,
  isIngestionRequest,
  verifySignature,
} from '../src/ingestion/payload';

describe('webhook payload security', () => {
  it('verifies exact bytes and rejects transformed JSON and malformed signatures', () => {
    const raw = Buffer.from('{ "unicode": "Привет" }\n');
    const secret = 'Provider signing secret';
    const signature = `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
    expect(() => verifySignature(raw, signature, secret)).not.toThrow();
    expect(() =>
      verifySignature(Buffer.from(JSON.stringify(JSON.parse(raw.toString()))), signature, secret),
    ).toThrow('Invalid webhook signature');
    for (const value of [
      undefined,
      'sha256=bad',
      `sha256=${'a'.repeat(64)}`,
      `${signature},${signature}`,
    ])
      expect(() => verifySignature(raw, value, secret)).toThrow();
  });
  it('accepts JSON scalars, preserves text and identifies binary bytes', () => {
    for (const value of ['null', 'true', '42', '"text"', '{}', '[]'])
      expect(inspectBody(Buffer.from(value), 'application/json').bodyFormat).toBe('JSON');
    expect(inspectBody(Buffer.from('{}'), 'application/cloudevents+json').bodyFormat).toBe('JSON');
    expect(inspectBody(Buffer.from('hello')).bodyFormat).toBe('TEXT');
    expect(inspectBody(Buffer.from([0xff, 0x00])).bodyFormat).toBe('BINARY');
    expect(() => inspectBody(Buffer.from('{bad'), 'application/json')).toThrow('Invalid JSON');
    expect(() => inspectBody(Buffer.from([0xff]), 'application/json')).toThrow('UTF-8');
    expect(() => inspectBody(Buffer.from('{}'), 'application/json; charset=utf-16')).toThrow(
      'UTF-8',
    );
  });
  it('redacts unknown credentials and bounds header capture', () => {
    const headers = captureHeaders({
      authorization: 'Bearer private',
      cookie: 'secret',
      'x-provider-token': 'private',
      'x-hub-signature-256': 'signature',
      'idempotency-key': 'sensitive-key',
      'x-github-event': 'push',
      'user-agent': 'a'.repeat(1000),
      'x-request-id': 'Bearer private',
      'content-type': 'application/json; token=private',
    });
    expect(headers['x-request-id']).toBe('[REDACTED]');
    expect(headers['content-type']).toBe('application/json');
    expect(headers['x-github-event']).toBe('push');
    expect(headers['user-agent']).toHaveLength(512);
    for (const key of [
      'authorization',
      'cookie',
      'x-provider-token',
      'x-hub-signature-256',
      'idempotency-key',
    ])
      expect(headers[key]).toBe('[REDACTED]');
    expect(
      Object.keys(
        captureHeaders(
          Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`x-${i}`, 'value'])),
        ),
      ),
    ).toHaveLength(48);
  });
  it('exempts only canonical ingestion POST routes from CSRF', () => {
    const route = `/ingest/${'a'.repeat(48)}`;
    expect(isIngestionRequest('POST', route)).toBe(true);
    expect(isIngestionRequest('POST', `${route}/`)).toBe(true);
    for (const path of ['/ingest', `${route}/admin`, '/workspaces', `/ingest/${'a'.repeat(47)}`])
      expect(isIngestionRequest('POST', path)).toBe(false);
    expect(isIngestionRequest('PATCH', route)).toBe(false);
  });
});

import { Injectable } from '@nestjs/common';
import * as https from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { isIP } from 'node:net';
import type { DeliveryErrorCode } from '@relayops/shared';
import { DestinationPolicy, DestinationPolicyError } from '../endpoints/destination-policy';
import { retryAfterMs } from './retry-policy';

export interface DeliveryResult {
  statusCode: number | null;
  durationMs: number;
  errorCode: DeliveryErrorCode | null;
  retryable: boolean;
  retryAfterMs?: number;
}
export function classifyStatus(status: number): Pick<DeliveryResult, 'errorCode' | 'retryable'> {
  return status >= 200 && status < 300
    ? { errorCode: null, retryable: false }
    : { errorCode: 'HTTP_ERROR', retryable: [408, 425, 429].includes(status) || status >= 500 };
}
class RequestTimeout extends Error {}
@Injectable()
export class DeliveryHttpClient {
  constructor(private readonly policy: DestinationPolicy) {}
  async send(input: {
    url: string;
    body: Buffer;
    contentType: string;
    eventId: string;
    deliveryId: string;
    timeoutMs: number;
  }): Promise<DeliveryResult> {
    const started = performance.now();
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), input.timeoutMs);
    let removeAbortListener = () => {};
    const aborted = new Promise<never>((_, reject) => {
      const onAbort = () => reject(new RequestTimeout());
      abort.signal.addEventListener('abort', onAbort, { once: true });
      removeAbortListener = () => abort.signal.removeEventListener('abort', onAbort);
    });
    const duration = () => Math.min(2147483647, Math.round(performance.now() - started));
    try {
      const { url, address } = await Promise.race([this.policy.resolve(input.url), aborted]);
      const hostname = url.hostname.replace(/^\[|\]$/g, '');
      return await Promise.race([
        new Promise<DeliveryResult>((resolve, reject) => {
          const request = https.request(
            {
              protocol: 'https:',
              hostname: address,
              port: Number(url.port || 443),
              path: `${url.pathname}${url.search}`,
              method: 'POST',
              agent: false,
              servername: isIP(hostname) ? undefined : hostname,
              checkServerIdentity: (_server, certificate) =>
                checkServerIdentity(hostname, certificate),
              rejectUnauthorized: true,
              signal: abort.signal,
              maxHeaderSize: 16384,
              headers: {
                Host: url.host,
                'Content-Type': input.contentType,
                'Content-Length': input.body.length,
                'User-Agent': 'RelayOps/0.1',
                'X-RelayOps-Event-Id': input.eventId,
                'X-RelayOps-Delivery-Id': input.deliveryId,
                'Idempotency-Key': input.deliveryId,
              },
            },
            (response) => {
              const statusCode = response.statusCode ?? 502;
              const classification = classifyStatus(statusCode);
              resolve({
                statusCode,
                durationMs: duration(),
                ...classification,
                retryAfterMs: classification.retryable
                  ? retryAfterMs(response.headers['retry-after'], Date.now())
                  : 0,
              });
              response.destroy();
              request.destroy();
            },
          );
          request.once('error', reject);
          request.end(input.body);
        }),
        aborted,
      ]);
    } catch (error) {
      if (abort.signal.aborted || error instanceof RequestTimeout)
        return { statusCode: null, durationMs: duration(), errorCode: 'TIMEOUT', retryable: true };
      if (error instanceof DestinationPolicyError)
        return {
          statusCode: null,
          durationMs: duration(),
          errorCode: error.code === 'DNS_FAILURE' ? 'NETWORK_ERROR' : 'BLOCKED_DESTINATION',
          retryable: error.code === 'DNS_FAILURE',
        };
      const code =
        typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
      const tls = /CERT|SELF_SIGNED|VERIFY_LEAF|ISSUER/.test(code);
      return {
        statusCode: null,
        durationMs: duration(),
        errorCode: tls ? 'TLS_ERROR' : 'NETWORK_ERROR',
        retryable: !tls && !code.startsWith('HPE_'),
      };
    } finally {
      clearTimeout(timeout);
      removeAbortListener();
    }
  }
}

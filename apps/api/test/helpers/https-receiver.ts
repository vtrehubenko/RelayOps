import { createServer, type Server } from 'node:https';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';

export interface ReceivedRequest {
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}
export async function httpsReceiver(statusFor?: (request: ReceivedRequest) => number) {
  const directory = mkdtempSync(join(tmpdir(), 'relayops-tls-'));
  const keyPath = join(directory, 'key.pem');
  const certPath = join(directory, 'cert.pem');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=receiver.test',
      '-addext',
      'subjectAltName=DNS:receiver.test',
      '-keyout',
      keyPath,
      '-out',
      certPath,
    ],
    { stdio: 'ignore' },
  );
  const certificate = readFileSync(certPath, 'utf8');
  const previousCas = getCACertificates('default');
  setDefaultCACertificates([...previousCas, certificate]);
  const received: ReceivedRequest[] = [];
  const server: Server = createServer(
    { key: readFileSync(keyPath), cert: certificate },
    (request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const incoming = {
          path: request.url ?? '/',
          headers: request.headers,
          body: Buffer.concat(chunks),
        };
        if (statusFor) {
          const status = statusFor(incoming);
          response
            .writeHead(status, status === 429 || status === 503 ? { 'Retry-After': '3' } : {})
            .end();
          return;
        }
        received.push(incoming);
        if (request.url === '/timeout') return;
        if (request.url === '/slow') {
          setTimeout(() => {
            if (!response.destroyed) response.writeHead(204).end();
          }, 150);
          return;
        }
        if (request.url === '/redirect') {
          response.writeHead(302, { Location: 'https://127.0.0.1/private' }).end();
          return;
        }
        if (
          request.url === '/recover' &&
          received.filter((item) => item.path === '/recover').length === 1
        ) {
          response.writeHead(429, { 'Retry-After': '2' }).end();
          return;
        }
        if (
          request.url === '/restart' &&
          received.filter((item) => item.path === '/restart').length === 1
        ) {
          response.writeHead(500, { 'Retry-After': '3' }).end();
          return;
        }
        if (request.url === '/error') {
          response.writeHead(503).end('failure');
          return;
        }
        if (request.url === '/large-headers') {
          response.writeHead(200, { 'X-Large': 'a'.repeat(20000) }).end();
          return;
        }
        response.writeHead(204).end();
      });
    },
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    received,
    url: (path = '/ok') => `https://receiver.test:${port}${path}`,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      setDefaultCACertificates(previousCas);
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

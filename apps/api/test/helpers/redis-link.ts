import { once } from 'node:events';
import { createConnection, createServer, type Socket } from 'node:net';

// Interrupt just the test publisher's TCP connection. The shared Redis server stays up.
export async function redisLink(host: string, port: number) {
  const active = new Set<Socket>();
  let online = true;
  const server = createServer((client) => {
    if (!online) {
      client.destroy();
      return;
    }
    const upstream = createConnection({ host, port });
    const close = () => {
      active.delete(client);
      client.destroy();
      upstream.destroy();
    };
    active.add(client);
    client.on('error', close).on('close', close);
    upstream.on('error', close).on('close', close);
    client.pipe(upstream).pipe(client);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing Redis test link address');
  function interrupt() {
    online = false;
    for (const client of active) client.destroy();
  }
  return {
    port: address.port,
    interrupt,
    restore() {
      online = true;
    },
    async close() {
      interrupt();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

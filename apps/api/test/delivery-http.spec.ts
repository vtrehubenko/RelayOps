import { ConfigService } from '@nestjs/config';
import { DestinationPolicy, DestinationPolicyError } from '../src/endpoints/destination-policy';
import { DeliveryHttpClient, classifyStatus } from '../src/delivery/http-client';
import { httpsReceiver } from './helpers/https-receiver';

describe('bounded HTTPS delivery', () => {
  let receiver: Awaited<ReturnType<typeof httpsReceiver>>;
  const config = new ConfigService({ DELIVERY_ALLOWED_HOSTS: [] });
  const policy = new DestinationPolicy({ addresses: async () => ['93.184.215.14'] }, config);
  const client = new DeliveryHttpClient(policy);
  const body = Buffer.from('{ "unicode": "Привет" }\n');
  const send = (url: string, timeoutMs = 2000) =>
    client.send({
      url,
      body,
      contentType: 'application/json',
      eventId: 'event',
      deliveryId: 'delivery',
      timeoutMs,
    });
  beforeAll(async () => {
    receiver = await httpsReceiver();
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await receiver?.close();
  });
  function localPolicy() {
    // Test-only address substitution. Production has no private-address/TLS bypass option.
    return jest
      .spyOn(policy, 'resolve')
      .mockImplementation(async (value) => ({ url: new URL(value), address: '127.0.0.1' }));
  }
  it('pins the connection while preserving TLS hostname/Host, original bytes and delivery IDs', async () => {
    const resolver = localPolicy();
    const result = await send(receiver.url());
    expect(result).toMatchObject({ statusCode: 204, errorCode: null, retryable: false });
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(resolver).toHaveBeenCalledTimes(1);
    const request = receiver.received.at(-1)!;
    expect(request.body.equals(body)).toBe(true);
    expect(request.headers).toMatchObject({
      host: new URL(receiver.url()).host,
      'idempotency-key': 'delivery',
      'x-relayops-event-id': 'event',
      'x-relayops-delivery-id': 'delivery',
    });
    expect(request.headers.authorization).toBeUndefined();
    expect(request.headers.cookie).toBeUndefined();
    expect(request.headers['x-hub-signature-256']).toBeUndefined();
  });
  it('rejects a certificate for a different hostname', async () => {
    localPolicy();
    const result = await send(receiver.url().replace('receiver.test', 'wrong.test'));
    expect(result).toMatchObject({ errorCode: 'TLS_ERROR', retryable: false, statusCode: null });
  });
  it('records redirects without following them and classifies HTTP failures', async () => {
    localPolicy();
    const before = receiver.received.length;
    expect(await send(receiver.url('/redirect'))).toMatchObject({
      statusCode: 302,
      errorCode: 'HTTP_ERROR',
      retryable: false,
    });
    expect(receiver.received).toHaveLength(before + 1);
    expect(await send(receiver.url('/error'))).toMatchObject({
      statusCode: 503,
      errorCode: 'HTTP_ERROR',
      retryable: true,
    });
  });
  it('bounds time to response headers and rejects oversized response headers', async () => {
    localPolicy();
    expect(await send(receiver.url('/timeout'), 100)).toMatchObject({
      errorCode: 'TIMEOUT',
      retryable: true,
    });
    expect(await send(receiver.url('/large-headers'))).toMatchObject({
      errorCode: 'NETWORK_ERROR',
      retryable: false,
    });
  });
  it('includes DNS time in the absolute deadline without starting a connection', async () => {
    const before = receiver.received.length;
    jest
      .spyOn(policy, 'resolve')
      .mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve({ url: new URL(receiver.url()), address: '127.0.0.1' }), 200),
          ),
      );
    expect(await send(receiver.url(), 100)).toMatchObject({ errorCode: 'TIMEOUT' });
    expect(receiver.received).toHaveLength(before);
  });
  it('blocks private DNS results at send time, even if a URL was previously valid', async () => {
    const dns = { addresses: jest.fn().mockResolvedValue(['93.184.215.14']) };
    const changing = new DestinationPolicy(dns, config);
    await changing.validate('https://hooks.example.com');
    dns.addresses.mockResolvedValue(['127.0.0.1']);
    expect(
      await new DeliveryHttpClient(changing).send({
        url: 'https://hooks.example.com',
        body,
        contentType: 'application/json',
        eventId: 'event',
        deliveryId: 'delivery',
        timeoutMs: 1000,
      }),
    ).toMatchObject({ errorCode: 'BLOCKED_DESTINATION', retryable: false });
    jest
      .spyOn(policy, 'resolve')
      .mockRejectedValue(new DestinationPolicyError('DNS_FAILURE', 'DNS unavailable'));
    expect(await send('https://hooks.example.com')).toMatchObject({
      errorCode: 'NETWORK_ERROR',
      retryable: true,
    });
  });
  it.each([408, 425, 429, 500, 503])(
    'classifies HTTP %i as retryable without scheduling a retry',
    (status) => expect(classifyStatus(status).retryable).toBe(true),
  );
  it.each([301, 302, 400, 401, 403, 404, 422])('classifies HTTP %i as non-retryable', (status) =>
    expect(classifyStatus(status).retryable).toBe(false),
  );
});

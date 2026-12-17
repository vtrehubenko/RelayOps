import { randomBytes } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { DestinationPolicy } from '../src/endpoints/destination-policy';
import { encryptSecret, decryptSecret } from '../src/endpoints/secret-cipher';

describe('signing secret encryption', () => {
  const key = randomBytes(32).toString('hex');
  const context = 'workspace:endpoint';
  it('round-trips with randomized ciphertext and rejects changed identity, key or ciphertext', () => {
    const secret = 'provider signing secret';
    const encrypted = encryptSecret(secret, key, context);
    expect(encrypted).not.toContain(secret);
    expect(encryptSecret(secret, key, context)).not.toBe(encrypted);
    expect(decryptSecret(encrypted, key, context)).toBe(secret);
    expect(() => decryptSecret(encrypted, key, 'another:endpoint')).toThrow();
    expect(() => decryptSecret(encrypted, randomBytes(32).toString('hex'), context)).toThrow();
    expect(() =>
      decryptSecret(
        `${encrypted.slice(0, -2)}${encrypted.endsWith('00') ? 'ff' : '00'}`,
        key,
        context,
      ),
    ).toThrow();
    expect(() => decryptSecret('v1.bad', key, context)).toThrow();
  });
});

describe('destination URL policy', () => {
  const addresses = jest.fn<Promise<string[]>, [string]>();
  const policy = new DestinationPolicy(
    { addresses },
    new ConfigService({ DELIVERY_ALLOWED_HOSTS: [] }),
  );
  beforeEach(() => addresses.mockReset());
  it('blocks every host when the production allowlist is empty', async () => {
    const restricted = new DestinationPolicy(
      { addresses },
      new ConfigService({ NODE_ENV: 'production', DELIVERY_ALLOWED_HOSTS: [] }),
    );
    await expect(restricted.resolve('https://hooks.example.com')).rejects.toThrow('not allowed');
    expect(addresses).not.toHaveBeenCalled();
  });
  it('checks exact host approval before DNS and still requires a public address', async () => {
    const restricted = new DestinationPolicy(
      { addresses },
      new ConfigService({ NODE_ENV: 'production', DELIVERY_ALLOWED_HOSTS: ['hooks.example.com'] }),
    );
    await expect(restricted.resolve('https://other.example.com')).rejects.toThrow('not allowed');
    expect(addresses).not.toHaveBeenCalled();
    addresses.mockResolvedValue(['10.0.0.1']);
    await expect(restricted.resolve('https://hooks.example.com')).rejects.toThrow('public IP');
    addresses.mockResolvedValue(['93.184.215.14']);
    await expect(restricted.resolve('https://hooks.example.com')).resolves.toMatchObject({
      address: '93.184.215.14',
    });
  });
  it('accepts a public HTTPS hostname without making an HTTP request', async () => {
    addresses.mockResolvedValue(['93.184.215.14', '2606:4700:4700::1111']);
    await expect(policy.validate('https://hooks.example.com/events')).resolves.toBe(
      'https://hooks.example.com/events',
    );
    expect(addresses).toHaveBeenCalledWith('hooks.example.com');
  });
  it.each([
    'http://example.com',
    'https://user:pass@example.com',
    'https://example.com/#fragment',
    'https://example.com:8443',
    'https://localhost',
    'https://host.local',
    'https://127.0.0.1',
    'https://2130706433',
    'https://0x7f000001',
    'https://[::1]',
    'https://[::ffff:127.0.0.1]',
    'https://169.254.169.254',
  ])('rejects unsafe URL %s', async (url) => {
    await expect(policy.validate(url)).rejects.toThrow();
    expect(addresses).not.toHaveBeenCalled();
  });
  it.each([
    '10.0.0.1',
    '172.16.0.1',
    '192.168.1.1',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '192.0.2.1',
    'fe80::1',
    'fc00::1',
    '::ffff:127.0.0.1',
    '2001:db8::1',
  ])('rejects mixed DNS answers containing %s', async (address) => {
    addresses.mockResolvedValue(['93.184.215.14', address]);
    await expect(policy.validate('https://hooks.example.com')).rejects.toThrow('public IP');
  });
  it('fails closed on empty answers and resolver errors', async () => {
    addresses.mockResolvedValue([]);
    await expect(policy.validate('https://hooks.example.com')).rejects.toThrow();
    addresses.mockRejectedValue(new Error('DNS unavailable'));
    await expect(policy.validate('https://hooks.example.com')).rejects.toThrow(
      'could not be resolved',
    );
  });
});

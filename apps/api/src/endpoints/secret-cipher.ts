import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export function encryptSecret(secret: string, key: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [
    'v1',
    iv.toString('hex'),
    cipher.getAuthTag().toString('hex'),
    encrypted.toString('hex'),
  ].join('.');
}

// Used by future signature verification; never expose decrypted values through a controller.
export function decryptSecret(envelope: string, key: string, context: string): string {
  const parts = envelope.split('.');
  const [version, iv, tag, encrypted] = parts;
  if (
    parts.length !== 4 ||
    version !== 'v1' ||
    !iv ||
    !/^[a-f0-9]{24}$/.test(iv) ||
    !tag ||
    !/^[a-f0-9]{32}$/.test(tag) ||
    !encrypted ||
    !/^(?:[a-f0-9]{2})+$/.test(encrypted)
  ) {
    throw new Error('Invalid encrypted secret envelope');
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(key, 'hex'),
    Buffer.from(iv, 'hex'),
    { authTagLength: 16 },
  );
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'hex')), decipher.final()]).toString(
    'utf8',
  );
}

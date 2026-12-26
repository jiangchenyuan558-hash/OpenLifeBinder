import { describe, expect, it } from 'vitest';
import {
  decryptPayloadWithPassword,
  deriveAesKey,
  encryptPayload,
  generateSalt,
} from '../src/crypto/vaultCrypto';

describe('vaultCrypto (PBKDF2-SHA256 + AES-256-GCM)', () => {
  it('encrypts and decrypts payload with correct password', async () => {
    const salt = generateSalt(16);
    const key = await deriveAesKey('strong-test-passphrase-2026', salt, 10000);
    const payload = { name: '张三', bloodType: 'O+', keyReminder: '医保卡在抽屉第二层' };

    const encrypted = await encryptPayload(payload, key, salt, 10000);
    expect(encrypted.ciphertext).not.toContain('张三');

    const decrypted = await decryptPayloadWithPassword<typeof payload>(
      encrypted,
      'strong-test-passphrase-2026'
    );
    expect(decrypted.data).toEqual(payload);
  });

  it('rejects wrong password', async () => {
    const salt = generateSalt(16);
    const key = await deriveAesKey('correct-password', salt, 10000);
    const encrypted = await encryptPayload({ secret: true }, key, salt, 10000);

    await expect(decryptPayloadWithPassword(encrypted, 'wrong-password')).rejects.toThrow();
  });

  it('rejects tampered ciphertext', async () => {
    const salt = generateSalt(16);
    const key = await deriveAesKey('correct-password', salt, 10000);
    const encrypted = await encryptPayload({ secret: true }, key, salt, 10000);

    const tampered = {
      ...encrypted,
      ciphertext: 'A' + encrypted.ciphertext.slice(1),
    };
    await expect(decryptPayloadWithPassword(tampered, 'correct-password')).rejects.toThrow();
  });
});

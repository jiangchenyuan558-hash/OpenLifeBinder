import { describe, expect, it } from 'vitest';
import {
  decryptBinaryWithKey,
  decryptPayloadWithPassword,
  deriveAesKey,
  encryptBinaryWithKey,
  encryptPayload,
  generateSalt,
} from '../src/crypto/vaultCrypto';

describe('OpenLifeBinder vaultCrypto (PBKDF2-SHA256 + AES-256-GCM)', () => {
  it('encrypts and decrypts JSON payload with correct password', async () => {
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

  it('rejects wrong password for JSON payload', async () => {
    const salt = generateSalt(16);
    const key = await deriveAesKey('correct-password', salt, 10000);
    const encrypted = await encryptPayload({ secret: true }, key, salt, 10000);

    await expect(decryptPayloadWithPassword(encrypted, 'wrong-password')).rejects.toThrow();
  });

  it('encrypts binary audio blob and rejects wrong key or tampered audio ciphertext', async () => {
    const salt = generateSalt(16);
    const rightKey = await deriveAesKey('master-voice-key-1', salt, 10000);
    const wrongKey = await deriveAesKey('master-voice-key-WRONG', salt, 10000);

    const fakeAudio = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x11, 0x22, 0x33, 0x44, 0x55]);
    const encryptedVoice = await encryptBinaryWithKey(fakeAudio.buffer, rightKey);

    // Correct key decrypts identically
    const plainBuf = await decryptBinaryWithKey(encryptedVoice, rightKey);
    expect(new Uint8Array(plainBuf)).toEqual(fakeAudio);

    // Wrong master password key cannot decrypt voice
    await expect(decryptBinaryWithKey(encryptedVoice, wrongKey)).rejects.toThrow();

    // Tampered audio ciphertext fails AES-GCM authentication
    const tamperedBytes = new Uint8Array(encryptedVoice.ciphertext);
    tamperedBytes[0] ^= 0xff;
    await expect(
      decryptBinaryWithKey({ iv: encryptedVoice.iv, ciphertext: tamperedBytes }, rightKey)
    ).rejects.toThrow();
  });
});

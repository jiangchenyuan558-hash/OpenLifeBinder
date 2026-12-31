import type { EncryptedEnvelope } from '../types';

export const PBKDF2_ITERATIONS = 310000;

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode.apply(null, Array.from(slice)));
  }
  return btoa(parts.join(''));
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function generateSalt(length = 16): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export async function deriveAesKey(
  password: string,
  saltBytes: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes as BufferSource, iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptPayload<T>(
  dataObj: T,
  key: CryptoKey,
  saltBytes: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS
): Promise<EncryptedEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(dataObj));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext
  );

  return {
    format: 'openlifebinder-encrypted',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    cipher: 'AES-256-GCM',
    salt: bytesToBase64(saltBytes),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    savedAt: new Date().toISOString(),
  };
}

export async function decryptPayloadWithPassword<T>(
  record: EncryptedEnvelope | null | undefined,
  password: string
): Promise<{ data: T; key: CryptoKey; saltBytes: Uint8Array; iterations: number }> {
  if (!record || !record.salt || !record.iv || !record.ciphertext) {
    throw new Error('Invalid encrypted record');
  }
  const saltBytes = base64ToBytes(record.salt);
  const ivBytes = base64ToBytes(record.iv);
  const ctBytes = base64ToBytes(record.ciphertext);
  const iterations = Number(record.iterations) || PBKDF2_ITERATIONS;
  const key = await deriveAesKey(password, saltBytes, iterations);

  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes as BufferSource },
    key,
    ctBytes as BufferSource
  );
  const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as T;
  return { data: parsed, key, saltBytes, iterations };
}

export async function encryptBinaryWithKey(
  arrayBuffer: ArrayBuffer,
  key: CryptoKey
): Promise<{ iv: string; ciphertext: Uint8Array }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    arrayBuffer
  );
  return {
    iv: bytesToBase64(iv),
    ciphertext: new Uint8Array(cipherBuf),
  };
}

export async function decryptBinaryWithKey(
  record: { iv: string; ciphertext: Uint8Array | ArrayBuffer },
  key: CryptoKey
): Promise<ArrayBuffer> {
  const iv = base64ToBytes(record.iv);
  const ct = record.ciphertext instanceof Uint8Array
    ? record.ciphertext
    : new Uint8Array(record.ciphertext);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ct as BufferSource
  );
}

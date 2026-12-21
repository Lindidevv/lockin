import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../src/server/crypto';

describe('crypto & BYOK AES-GCM security', () => {
  it('hashes and verifies passwords with unique salts', async () => {
    const h1 = await hashPassword('SuperSecretPass123!');
    const h2 = await hashPassword('SuperSecretPass123!');
    expect(h1).not.toBe(h2);
    expect(await verifyPassword('SuperSecretPass123!', h1)).toBe(true);
    expect(await verifyPassword('WrongPassword', h1)).toBe(false);
  });

  it('encrypts and decrypts BYOK Gemini keys cleanly with AES-256-GCM', async () => {
    const master = 'a-very-strong-32-char-master-key-01';
    const apiKey = 'AIzaSyD-Test-Key-1234567890abcdef';
    const cipher = await encryptSecret(apiKey, master);

    expect(cipher.startsWith('v1:')).toBe(true);
    expect(cipher).not.toContain(apiKey);
    expect(await decryptSecret(cipher, master)).toBe(apiKey);
  });

  it('rejects decryption with wrong master key or tampered ciphertext', async () => {
    const master = 'a-very-strong-32-char-master-key-01';
    const cipher = await encryptSecret('AIzaSyD-Secret', master);

    await expect(decryptSecret(cipher, 'wrong-master-key-at-least-16')).rejects.toThrow();
    const tampered = cipher.slice(0, -4) + 'AAAA';
    await expect(decryptSecret(tampered, master)).rejects.toThrow();
  });

  it('produces deterministic SHA-256 hex digests', async () => {
    const a = await sha256Hex('lockin-test');
    const b = await sha256Hex('lockin-test');
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });
});

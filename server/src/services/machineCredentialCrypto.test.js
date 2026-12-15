import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import {
  CredentialEncryptionUnavailableError,
  decryptMachineCredential,
  encryptMachineCredential,
  isCredentialEncryptionConfigured,
} from './machineCredentialCrypto.js';

const identity = { serialNumber: 'JYK8250300141', deviceUserId: '1' };
let previousKey;
let previousFaceKey;

beforeEach(() => {
  previousKey = process.env.MACHINE_CREDENTIAL_KEY;
  previousFaceKey = process.env.FACE_ENCRYPTION_KEY;
  process.env.MACHINE_CREDENTIAL_KEY = randomBytes(32).toString('hex');
  process.env.FACE_ENCRYPTION_KEY = randomBytes(32).toString('hex');
});
afterEach(() => {
  if (previousKey === undefined) delete process.env.MACHINE_CREDENTIAL_KEY; else process.env.MACHINE_CREDENTIAL_KEY = previousKey;
  if (previousFaceKey === undefined) delete process.env.FACE_ENCRYPTION_KEY; else process.env.FACE_ENCRYPTION_KEY = previousFaceKey;
});

describe('machine credential encryption', () => {
  it('encrypts with AES-256-GCM, never containing the plaintext, and decrypts for the same user', () => {
    const ciphertext = encryptMachineCredential('1234', identity);
    expect(ciphertext).toMatch(/^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
    expect(ciphertext).not.toContain('1234');
    expect(encryptMachineCredential('1234', identity)).not.toBe(ciphertext);
    expect(decryptMachineCredential(ciphertext, identity)).toBe('1234');
  });

  it('binds ciphertext to the machine user and detects tampering', () => {
    const ciphertext = encryptMachineCredential('1234', identity);
    expect(() => decryptMachineCredential(ciphertext, { ...identity, deviceUserId: '2' })).toThrow();
    const [version, iv, tag, data] = ciphertext.split(':');
    const altered = Buffer.from(data, 'base64');
    altered[0] ^= 0xff;
    expect(() => decryptMachineCredential([version, iv, tag, altered.toString('base64')].join(':'), identity)).toThrow();
  });

  it('fails safely when the key is missing, malformed or reused from face encryption', () => {
    for (const value of [undefined, '', 'not-hex', 'ab'.repeat(16)]) {
      if (value === undefined) delete process.env.MACHINE_CREDENTIAL_KEY; else process.env.MACHINE_CREDENTIAL_KEY = value;
      expect(isCredentialEncryptionConfigured()).toBe(false);
      expect(() => encryptMachineCredential('1234', identity)).toThrow(CredentialEncryptionUnavailableError);
    }
    process.env.MACHINE_CREDENTIAL_KEY = process.env.FACE_ENCRYPTION_KEY;
    expect(isCredentialEncryptionConfigured()).toBe(false);
    expect(() => encryptMachineCredential('1234', identity)).toThrow(CredentialEncryptionUnavailableError);
  });

  it('cannot decrypt with a different key', () => {
    const ciphertext = encryptMachineCredential('1234', identity);
    process.env.MACHINE_CREDENTIAL_KEY = randomBytes(32).toString('hex');
    expect(() => decryptMachineCredential(ciphertext, identity)).toThrow();
  });
});

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// Authenticated encryption for machine PIN/password credentials received from
// biometric devices. The key is a dedicated 32-byte secret supplied as 64 hex
// characters in MACHINE_CREDENTIAL_KEY (environment/secret manager only).
// The serial number and device user ID are bound as additional authenticated data,
// so a ciphertext cannot be moved to a different machine user.

const KEY_PATTERN = /^[\da-f]{64}$/i;
const FORMAT_VERSION = 'v1';

export class CredentialEncryptionUnavailableError extends Error {
  constructor() {
    super('Machine credential encryption is not configured.');
    this.name = 'CredentialEncryptionUnavailableError';
  }
}

function configuredKey() {
  const value = (process.env.MACHINE_CREDENTIAL_KEY || '').trim();
  if (!KEY_PATTERN.test(value)) return null;
  // Key separation: refuse to reuse the face-descriptor key for device credentials.
  if (value.toLowerCase() === (process.env.FACE_ENCRYPTION_KEY || '').trim().toLowerCase()) return null;
  return Buffer.from(value, 'hex');
}

export function isCredentialEncryptionConfigured() {
  return configuredKey() !== null;
}

function associatedData(serialNumber, deviceUserId) {
  return Buffer.from(`machine-credential:${String(serialNumber).toUpperCase()}:${deviceUserId}`, 'utf8');
}

export function encryptMachineCredential(plaintext, { serialNumber, deviceUserId }) {
  const key = configuredKey();
  if (!key) throw new CredentialEncryptionUnavailableError();
  if (typeof plaintext !== 'string' || !plaintext) throw new TypeError('Credential must be a non-empty string.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(associatedData(serialNumber, deviceUserId));
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [FORMAT_VERSION, iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

export function decryptMachineCredential(ciphertext, { serialNumber, deviceUserId }) {
  const key = configuredKey();
  if (!key) throw new CredentialEncryptionUnavailableError();
  const [version, iv, tag, data] = String(ciphertext || '').split(':');
  if (version !== FORMAT_VERSION || !iv || !tag || !data) throw new Error('Stored machine credential has an unsupported format.');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  decipher.setAAD(associatedData(serialNumber, deviceUserId));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

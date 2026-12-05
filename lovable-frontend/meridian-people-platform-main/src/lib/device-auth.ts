type JsonOptions = Record<string, unknown>;

function decodeBase64Url(value: string): ArrayBuffer {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return bytes.buffer;
}

function encodeBase64Url(value: ArrayBuffer): string {
  const bytes = new Uint8Array(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function assertWebAuthn(): void {
  if (!window.isSecureContext) throw new Error('Device authentication requires HTTPS or localhost.');
  if (!navigator.credentials || !window.PublicKeyCredential) throw new Error('This browser does not support WebAuthn device authentication.');
}

export async function registerDevice(options: JsonOptions): Promise<Record<string, unknown>> {
  assertWebAuthn();
  const optionFields = options as { challenge: string; user: { id: string }; excludeCredentials?: Array<{ id: string; type: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }> };
  const publicKey = { ...options } as unknown as PublicKeyCredentialCreationOptions;
  publicKey.challenge = decodeBase64Url(optionFields.challenge);
  publicKey.user.id = decodeBase64Url(optionFields.user.id);
  if (optionFields.excludeCredentials) publicKey.excludeCredentials = optionFields.excludeCredentials.map((credential) => ({ ...credential, id: decodeBase64Url(credential.id) }));
  const credential = await navigator.credentials.create({ publicKey }) as PublicKeyCredential | null;
  if (!credential) throw new Error('Device registration was cancelled.');
  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    id: credential.id,
    rawId: encodeBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment,
    response: {
      clientDataJSON: encodeBase64Url(response.clientDataJSON),
      attestationObject: encodeBase64Url(response.attestationObject),
      transports: response.getTransports?.() ?? [],
    },
    clientExtensionResults: credential.getClientExtensionResults(),
  };
}

export async function authenticateDevice(options: JsonOptions): Promise<Record<string, unknown>> {
  assertWebAuthn();
  const optionFields = options as { challenge: string; allowCredentials?: Array<{ id: string; type: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }> };
  const publicKey = { ...options } as unknown as PublicKeyCredentialRequestOptions;
  publicKey.challenge = decodeBase64Url(optionFields.challenge);
  if (optionFields.allowCredentials) publicKey.allowCredentials = optionFields.allowCredentials.map((credential) => ({ ...credential, id: decodeBase64Url(credential.id) }));
  const credential = await navigator.credentials.get({ publicKey }) as PublicKeyCredential | null;
  if (!credential) throw new Error('Device verification was cancelled.');
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: encodeBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment,
    response: {
      clientDataJSON: encodeBase64Url(response.clientDataJSON),
      authenticatorData: encodeBase64Url(response.authenticatorData),
      signature: encodeBase64Url(response.signature),
      ...(response.userHandle ? { userHandle: encodeBase64Url(response.userHandle) } : {}),
    },
    clientExtensionResults: credential.getClientExtensionResults(),
  };
}

export const CRED_ID_KEY = "webauthn_credential_id";
export const USER_HANDLE_KEY = "webauthn_user_handle";
export const MASTER_PASSWORD_STORAGE_KEY = "webauthn_encrypted_master_password";
export const MASTER_PASSWORD_IV_KEY = "webauthn_master_password_iv";

const PRF_SALT_KEY = "webauthn_prf_salt";
const BIOMETRIC_RECORD_VERSION = 1;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const encodeBuffer = (value: string): ArrayBuffer => {
  const source = encoder.encode(value);
  const copy = new ArrayBuffer(source.byteLength);
  new Uint8Array(copy).set(source);
  return copy;
};

const copyBuffer = (source: Uint8Array): ArrayBuffer => {
  const copy = new ArrayBuffer(source.byteLength);
  new Uint8Array(copy).set(source);
  return copy;
};

const wipeBuffer = (buffer: ArrayBuffer): void => {
  new Uint8Array(buffer).fill(0);
};

const buffersEqual = (left: ArrayBuffer, right: ArrayBuffer): boolean => {
  const leftBytes = new Uint8Array(left);
  const rightBytes = new Uint8Array(right);
  if (leftBytes.byteLength !== rightBytes.byteLength) return false;
  return leftBytes.every((byte, index) => byte === rightBytes[index]);
};

type PrfExtensionResults = {
  prf?: {
    enabled?: boolean;
    results?: {
      first?: ArrayBuffer;
    };
  };
};

type BiometricRecord = {
  version: number;
  hkdfSalt: string;
  iv: string;
  ciphertext: string;
};

export const bufferToBase64Url = (buffer: ArrayBuffer | Uint8Array): string => {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

export const base64UrlToBuffer = (base64: string): ArrayBuffer => {
  const normalized = base64.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
};

const getPrfResult = (credential: PublicKeyCredential): ArrayBuffer | null => {
  const extensions = credential.getClientExtensionResults() as PrfExtensionResults;
  return extensions.prf?.results?.first ?? null;
};

const deriveWrappingKey = async (
  prfSecret: ArrayBuffer,
  hkdfSalt: ArrayBuffer,
): Promise<CryptoKey> => {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    prfSecret,
    "HKDF",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: hkdfSalt,
      info: encodeBuffer("Nopewallet WebAuthn password wrapping v1"),
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
};

const wrapPassword = async (
  prfSecret: ArrayBuffer,
  password: string,
): Promise<string> => {
  const passwordBuffer = encodeBuffer(password);
  const hkdfSalt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  try {
    const key = await deriveWrappingKey(prfSecret, copyBuffer(hkdfSalt));
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: copyBuffer(iv) },
      key,
      passwordBuffer,
    );
    const record: BiometricRecord = {
      version: BIOMETRIC_RECORD_VERSION,
      hkdfSalt: bufferToBase64Url(hkdfSalt),
      iv: bufferToBase64Url(iv),
      ciphertext: bufferToBase64Url(ciphertext),
    };
    return JSON.stringify(record);
  } finally {
    wipeBuffer(passwordBuffer);
    wipeBuffer(prfSecret);
  }
};

const unwrapPassword = async (
  prfSecret: ArrayBuffer,
  serializedRecord: string,
): Promise<string | null> => {
  try {
    const parsed = JSON.parse(serializedRecord) as Partial<BiometricRecord>;
    if (
      parsed.version !== BIOMETRIC_RECORD_VERSION ||
      !parsed.hkdfSalt ||
      !parsed.iv ||
      !parsed.ciphertext
    ) {
      return null;
    }
    const key = await deriveWrappingKey(
      prfSecret,
      base64UrlToBuffer(parsed.hkdfSalt),
    );
    const plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: base64UrlToBuffer(parsed.iv),
      },
      key,
      base64UrlToBuffer(parsed.ciphertext),
    );
    const result = decoder.decode(plaintext);
    wipeBuffer(plaintext);
    return result;
  } catch {
    return null;
  } finally {
    wipeBuffer(prfSecret);
  }
};

export const clearBiometricCredential = (): void => {
  localStorage.removeItem(CRED_ID_KEY);
  localStorage.removeItem(USER_HANDLE_KEY);
  localStorage.removeItem(PRF_SALT_KEY);
  localStorage.removeItem(MASTER_PASSWORD_STORAGE_KEY);
  localStorage.removeItem(MASTER_PASSWORD_IV_KEY);
};

export const hasBiometricCredential = (): boolean => {
  const genuine = Boolean(
    localStorage.getItem(CRED_ID_KEY) &&
    localStorage.getItem(PRF_SALT_KEY) &&
    localStorage.getItem(MASTER_PASSWORD_STORAGE_KEY),
  );
  if (
    !genuine &&
    (
      localStorage.getItem(CRED_ID_KEY) ||
      localStorage.getItem(MASTER_PASSWORD_STORAGE_KEY)
    )
  ) {
    clearBiometricCredential();
  }
  return genuine;
};

export const registerCredential = async (
  masterPassword: string,
  rpName = "NopeWallet",
  userName = "wallet@nopewallet.com",
  displayName = "Wallet User",
): Promise<PublicKeyCredential | null> => {
  if (!masterPassword?.trim()) {
    throw new Error("Enter the wallet password before enabling biometric unlock.");
  }
  if (!isWebAuthnSupported()) {
    throw new Error("Biometric unlock is not supported by this browser.");
  }

  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));
  const prfSalt = crypto.getRandomValues(new Uint8Array(32));
  const publicKey = {
    challenge,
    rp: { name: rpName, id: window.location.hostname },
    user: { id: userId, name: userName, displayName },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      userVerification: "required",
    },
    attestation: "none",
    timeout: 60_000,
    extensions: {
      prf: {
        eval: { first: prfSalt },
      },
    },
  } as PublicKeyCredentialCreationOptions;

  let credential: PublicKeyCredential | null = null;
  try {
    credential = (await navigator.credentials.create({
      publicKey,
    })) as PublicKeyCredential | null;
  } catch {
    throw new Error("Biometric enrollment was cancelled or failed.");
  }

  if (!credential) return null;
  const prfSecret = getPrfResult(credential);
  if (!prfSecret) {
    clearBiometricCredential();
    throw new Error(
      "This device cannot securely protect the wallet key. Use password unlock instead.",
    );
  }
  if (prfSecret.byteLength === 0) {
    clearBiometricCredential();
    throw new Error(
      "This device cannot securely protect the wallet key. Use password unlock instead.",
    );
  }

  const encryptedPassword = await wrapPassword(prfSecret, masterPassword);
  localStorage.setItem(CRED_ID_KEY, bufferToBase64Url(credential.rawId));
  localStorage.setItem(USER_HANDLE_KEY, bufferToBase64Url(userId));
  localStorage.setItem(PRF_SALT_KEY, bufferToBase64Url(prfSalt));
  localStorage.setItem(MASTER_PASSWORD_STORAGE_KEY, encryptedPassword);
  localStorage.removeItem(MASTER_PASSWORD_IV_KEY);
  return credential;
};

export const authenticateWithBiometrics = async (): Promise<string | null> => {
  if (!isWebAuthnSupported()) {
    clearBiometricCredential();
    return null;
  }
  const credentialId = localStorage.getItem(CRED_ID_KEY);
  const serializedPrfSalt = localStorage.getItem(PRF_SALT_KEY);
  const encryptedPassword = localStorage.getItem(MASTER_PASSWORD_STORAGE_KEY);
  if (!credentialId || !serializedPrfSalt || !encryptedPassword) {
    clearBiometricCredential();
    return null;
  }

  try {
    const prfSalt = base64UrlToBuffer(serializedPrfSalt);
    const publicKey = {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{
        type: "public-key",
        id: base64UrlToBuffer(credentialId),
        transports: ["internal"],
      }],
      userVerification: "required",
      timeout: 60_000,
      extensions: {
        prf: {
          eval: { first: prfSalt },
        },
      },
    } as PublicKeyCredentialRequestOptions;
    const assertion = (await navigator.credentials.get({
      publicKey,
    })) as PublicKeyCredential | null;
    if (!assertion) return null;
    const expectedCredentialId = base64UrlToBuffer(credentialId);
    if (
      assertion.type !== "public-key" ||
      !buffersEqual(assertion.rawId, expectedCredentialId)
    ) {
      return null;
    }
    const prfSecret = getPrfResult(assertion);
    if (!prfSecret || prfSecret.byteLength === 0) return null;
    return await unwrapPassword(prfSecret, encryptedPassword);
  } catch {
    return null;
  }
};

export const isWebAuthnSupported = (): boolean =>
  typeof window !== "undefined" &&
  Boolean(window.PublicKeyCredential) &&
  Boolean(navigator.credentials);

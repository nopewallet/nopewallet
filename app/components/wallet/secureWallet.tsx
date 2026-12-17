"use client";

import * as bip39 from "bip39";
import { createQrlWallet } from "@/lib/qrlWallet";
import {
  registerCredential,
  isWebAuthnSupported,
} from "@/lib/webauthnCrypto";

const WALLET_KEY_PREFIX = "encryptedMnemonic";
const INDEX_KEY = `${WALLET_KEY_PREFIX}:index`;
const DEFAULT_ACCOUNT_ID = "account1";
const CURRENT_ENCRYPTION_VERSION = 4;
const PBKDF2_ITERATIONS = 600_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

type AccountId = string;

interface Storage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string, options?: Record<string, unknown>): Promise<void>;
  deleteItem(key: string): Promise<void>;
  listKeys(): Promise<string[]>;
}

type V2WalletRecord = {
  version: 2;
  cipher: "AES-GCM";
  kdf: "PBKDF2";
  hash: "SHA-256";
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
};

type V3WalletRecord = {
  version: 3;
  cipher: "AES-GCM";
  kdf: "PBKDF2";
  hash: "SHA-256";
  iterations: number;
  salt: string;
  wrappedDek: {
    iv: string;
    ciphertext: string;
  };
  payload: {
    iv: string;
    ciphertext: string;
  };
};

type V4WalletRecord = {
  version: 4;
  cipher: "AES-GCM";
  kdf: "PBKDF2";
  hash: "SHA-256";
  iterations: number;
  salt: string;
  wrappedDek: {
    iv: string;
    ciphertext: string;
  };
  payload: {
    iv: string;
    ciphertext: string;
  };
};

type EncryptedWalletRecord = V2WalletRecord | V3WalletRecord | V4WalletRecord;

export type QrlReservation = {
  index: number;
  createdAt: string;
  transactionHash?: string;
  status: "reserved" | "submitted" | "confirmed" | "consumed";
};

export type QrlWalletMaterial = {
  hexSeed: string;
  mnemonic: string;
  address: string;
  publicKey: string;
  height: number;
  hashFunction: "SHAKE_128" | "SHAKE_256" | "SHA2_256";
  nextOtsIndex: number;
  reservations: QrlReservation[];
};

export type WalletPayload = {
  format: "nopewallet-wallet-v1";
  mnemonic: string;
  networks?: {
    QRL?: QrlWalletMaterial;
  };
};

type DecryptedWallet = {
  payload: WalletPayload;
  version: 2 | 3 | 4;
};

let isNative = false;
try {
  isNative =
    typeof navigator !== "undefined" &&
    typeof navigator.userAgent === "string" &&
    navigator.userAgent.toLowerCase().includes("reactnative");
} catch {
  isNative = false;
}

let SecureStore: {
  getItemAsync?: (key: string) => Promise<string | null>;
  setItemAsync?: (
    key: string,
    value: string,
    options?: Record<string, unknown>,
  ) => Promise<void>;
  deleteItemAsync?: (key: string) => Promise<void>;
} | null = null;

if (isNative) {
  try {
    SecureStore = require("expo-secure-store");
  } catch {
    SecureStore = null;
  }
}

const storage: Storage = {
  async getItem(key) {
    if (isNative && SecureStore?.getItemAsync) return SecureStore.getItemAsync(key);
    return localStorage.getItem(key);
  },
  async setItem(key, value, options) {
    if (isNative && SecureStore?.setItemAsync) {
      await SecureStore.setItemAsync(key, value, options);
    } else {
      localStorage.setItem(key, value);
    }
  },
  async deleteItem(key) {
    if (isNative && SecureStore?.deleteItemAsync) {
      await SecureStore.deleteItemAsync(key);
    } else {
      localStorage.removeItem(key);
    }
  },
  async listKeys() {
    if (typeof localStorage === "undefined") return [];
    return Array.from(
      { length: localStorage.length },
      (_, index) => localStorage.key(index),
    ).filter((key): key is string => Boolean(key));
  },
};

const normalizeAccountId = (accountId = DEFAULT_ACCOUNT_ID) =>
  (accountId.trim() || DEFAULT_ACCOUNT_ID).toLowerCase();

const getStorageKey = (accountId?: AccountId): string =>
  `${WALLET_KEY_PREFIX}:${normalizeAccountId(accountId)}`;

const toBase64Url = (buffer: ArrayBuffer | Uint8Array): string => {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const fromBase64Url = (encoded: string): ArrayBuffer => {
  const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
};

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

const deriveEncryptionKey = async (
  password: string,
  salt: ArrayBuffer,
): Promise<CryptoKey> => {
  const passwordBuffer = encodeBuffer(password);
  try {
    const passwordKey = await crypto.subtle.importKey(
      "raw",
      passwordBuffer,
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    return await crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt,
        iterations: PBKDF2_ITERATIONS,
      },
      passwordKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    wipeBuffer(passwordBuffer);
  }
};

const encryptPayload = async (
  payload: WalletPayload,
  password: string,
): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const payloadIv = crypto.getRandomValues(new Uint8Array(12));
  const wrappedDekIv = crypto.getRandomValues(new Uint8Array(12));
  const dekBytes = crypto.getRandomValues(new Uint8Array(32));
  const kek = await deriveEncryptionKey(password, copyBuffer(salt));
  const dek = await crypto.subtle.importKey(
    "raw",
    copyBuffer(dekBytes),
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const payloadBuffer = encodeBuffer(JSON.stringify(payload));
  try {
    const ciphertext = await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: copyBuffer(payloadIv),
        additionalData: encodeBuffer("Nopewallet wallet payload v4"),
      },
      dek,
      payloadBuffer,
    );
    const wrappedDek = await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: copyBuffer(wrappedDekIv),
        additionalData: encodeBuffer("Nopewallet wrapped DEK v3"),
      },
      kek,
      copyBuffer(dekBytes),
    );
    const record: V4WalletRecord = {
      version: CURRENT_ENCRYPTION_VERSION,
      cipher: "AES-GCM",
      kdf: "PBKDF2",
      hash: "SHA-256",
      iterations: PBKDF2_ITERATIONS,
      salt: toBase64Url(salt),
      wrappedDek: {
        iv: toBase64Url(wrappedDekIv),
        ciphertext: toBase64Url(wrappedDek),
      },
      payload: {
        iv: toBase64Url(payloadIv),
        ciphertext: toBase64Url(ciphertext),
      },
    };
    return JSON.stringify(record);
  } finally {
    wipeBuffer(payloadBuffer);
    dekBytes.fill(0);
  }
};

const encryptMnemonic = (
  mnemonic: string,
  password: string,
): Promise<string> => encryptPayload({
  format: "nopewallet-wallet-v1",
  mnemonic,
}, password);

const encryptV2Mnemonic = async (
  mnemonic: string,
  password: string,
): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveEncryptionKey(password, copyBuffer(salt));
  const mnemonicBuffer = encodeBuffer(mnemonic);
  try {
    const ciphertext = await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: copyBuffer(iv),
        additionalData: encodeBuffer("Nopewallet wallet record v2"),
      },
      key,
      mnemonicBuffer,
    );
    return JSON.stringify({
      version: 2,
      cipher: "AES-GCM",
      kdf: "PBKDF2",
      hash: "SHA-256",
      iterations: PBKDF2_ITERATIONS,
      salt: toBase64Url(salt),
      iv: toBase64Url(iv),
      ciphertext: toBase64Url(ciphertext),
    } satisfies V2WalletRecord);
  } finally {
    wipeBuffer(mnemonicBuffer);
  }
};

const parseWalletRecord = (serialized: string): EncryptedWalletRecord | null => {
  try {
    const record = JSON.parse(serialized) as Partial<EncryptedWalletRecord>;
    if (
      record.cipher !== "AES-GCM" ||
      record.kdf !== "PBKDF2" ||
      record.hash !== "SHA-256" ||
      record.iterations !== PBKDF2_ITERATIONS ||
      !record.salt
    ) {
      return null;
    }
    const salt = new Uint8Array(fromBase64Url(record.salt));
    if (salt.byteLength !== 16) return null;
    if (record.version === 2) {
      if (!record.iv || !record.ciphertext) return null;
      if (
        new Uint8Array(fromBase64Url(record.iv)).byteLength !== 12
      ) {
        return null;
      }
    } else if (record.version === 3 || record.version === 4) {
      if (
        !record.wrappedDek?.iv ||
        !record.wrappedDek.ciphertext ||
        !record.payload?.iv ||
        !record.payload.ciphertext ||
        new Uint8Array(fromBase64Url(record.wrappedDek.iv)).byteLength !== 12 ||
        new Uint8Array(fromBase64Url(record.payload.iv)).byteLength !== 12
      ) {
        return null;
      }
    } else {
      return null;
    }
    return record as EncryptedWalletRecord;
  } catch {
    return null;
  }
};

const parseWalletPayload = (plaintext: string): WalletPayload | null => {
  if (bip39.validateMnemonic(plaintext)) {
    return {
      format: "nopewallet-wallet-v1",
      mnemonic: plaintext,
    };
  }

  try {
    const parsed = JSON.parse(plaintext) as Partial<WalletPayload>;
    if (
      parsed.format !== "nopewallet-wallet-v1" ||
      typeof parsed.mnemonic !== "string" ||
      !bip39.validateMnemonic(parsed.mnemonic)
    ) {
      return null;
    }
    const qrl = parsed.networks?.QRL;
    if (qrl && (
      typeof qrl.hexSeed !== "string" ||
      !/^[0-9a-f]{102}$/i.test(qrl.hexSeed) ||
      typeof qrl.mnemonic !== "string" ||
      !/^Q[0-9a-f]{78}$/i.test(qrl.address) ||
      typeof qrl.publicKey !== "string" ||
      !/^[0-9a-f]{134}$/i.test(qrl.publicKey) ||
      !Number.isInteger(qrl.height) ||
      qrl.height < 8 ||
      qrl.height > 18 ||
      !["SHAKE_128", "SHAKE_256", "SHA2_256"].includes(qrl.hashFunction) ||
      !Number.isInteger(qrl.nextOtsIndex) ||
      qrl.nextOtsIndex < 0 ||
      !Array.isArray(qrl.reservations) ||
      qrl.reservations.length > 64
    )) {
      return null;
    }
    if (qrl?.reservations.some((reservation) =>
      !Number.isInteger(reservation.index) ||
      reservation.index < 0 ||
      !["reserved", "submitted", "confirmed", "consumed"].includes(reservation.status) ||
      typeof reservation.createdAt !== "string"
    )) {
      return null;
    }
    return parsed as WalletPayload;
  } catch {
    return null;
  }
};

const decryptWallet = async (
  encrypted: string,
  password: string,
): Promise<DecryptedWallet | null> => {
  const record = parseWalletRecord(encrypted);
  if (!record) return null;

  try {
    const kek = await deriveEncryptionKey(
      password,
      fromBase64Url(record.salt),
    );
    let plaintext: ArrayBuffer;
    if (record.version === 2) {
      plaintext = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: fromBase64Url(record.iv),
          additionalData: encodeBuffer("Nopewallet wallet record v2"),
        },
        kek,
        fromBase64Url(record.ciphertext),
      );
    } else {
      const rawDek = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: fromBase64Url(record.wrappedDek.iv),
          additionalData: encodeBuffer("Nopewallet wrapped DEK v3"),
        },
        kek,
        fromBase64Url(record.wrappedDek.ciphertext),
      );
      if (rawDek.byteLength !== 32) {
        wipeBuffer(rawDek);
        return null;
      }
      try {
        const dek = await crypto.subtle.importKey(
          "raw",
          rawDek,
          { name: "AES-GCM", length: 256 },
          false,
          ["decrypt"],
        );
        plaintext = await crypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv: fromBase64Url(record.payload.iv),
            additionalData: encodeBuffer(
              record.version === 4
                ? "Nopewallet wallet payload v4"
                : "Nopewallet wallet payload v3",
            ),
          },
          dek,
          fromBase64Url(record.payload.ciphertext),
        );
      } finally {
        wipeBuffer(rawDek);
      }
    }
    const serializedPayload = decoder.decode(plaintext);
    wipeBuffer(plaintext);
    const payload = parseWalletPayload(serializedPayload);
    return payload ? { payload, version: record.version } : null;
  } catch {
    return null;
  }
};

const readAccountIndex = async (): Promise<string[]> => {
  const raw = await storage.getItem(INDEX_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? Array.from(new Set(
        parsed
          .filter((id): id is string => typeof id === "string")
          .map((id) => normalizeAccountId(id))
          .filter(Boolean),
      ))
      : [];
  } catch {
    return [];
  }
};

const listAccountIds = async (): Promise<string[]> => {
  const indexed = await readAccountIndex();
  const discovered = (await storage.listKeys())
    .filter((key) => key.startsWith(`${WALLET_KEY_PREFIX}:`) && key !== INDEX_KEY)
    .map((key) => key.slice(`${WALLET_KEY_PREFIX}:`.length));
  return Array.from(new Set(
    [...indexed, ...discovered].map((id) => normalizeAccountId(id)).filter(Boolean),
  ));
};

const writeAccountIndex = async (ids: string[]) => {
  const unique = Array.from(new Set(
    ids.map((id) => normalizeAccountId(id)).filter(Boolean),
  ));
  await storage.setItem(INDEX_KEY, JSON.stringify(unique));
};

let operationQueue: Promise<void> = Promise.resolve();
const serializeOperation = <T,>(operation: () => Promise<T>): Promise<T> => {
  const result = operationQueue.then(operation, operation);
  operationQueue = result.then(() => undefined, () => undefined);
  return result;
};

const readEncryptedAccount = async (
  accountId: string,
): Promise<{ encrypted: string; key: string } | null> => {
  const key = getStorageKey(accountId);
  const accountRecord = await storage.getItem(key);
  return accountRecord ? { encrypted: accountRecord, key } : null;
};

const loadAccount = async (
  accountId: string,
  password: string,
): Promise<WalletPayload | null> => {
  const stored = await readEncryptedAccount(accountId);
  if (!stored) return null;
  const decrypted = await decryptWallet(stored.encrypted, password);
  if (!decrypted) return null;
  if (decrypted.version < CURRENT_ENCRYPTION_VERSION) {
    try {
      const migrated = await encryptPayload(decrypted.payload, password);
      await storage.setItem(stored.key, migrated);
    } catch {
      // The original record remains intact and unlock still succeeds if migration cannot be saved.
    }
  }
  return decrypted.payload;
};

export const WalletCrypto = {
  async encryptMnemonic(mnemonic: string, password: string): Promise<string> {
    if (!password.trim()) throw new Error("A wallet password is required.");
    return encryptMnemonic(mnemonic, password);
  },
  async decryptMnemonic(encrypted: string, password: string): Promise<string | null> {
    if (!password.trim()) return null;
    return (await decryptWallet(encrypted, password))?.payload.mnemonic ?? null;
  },
};

export const SecureWallet = {
  generateMnemonic(): string {
    const entropy = crypto.getRandomValues(new Uint8Array(16));
    const entropyHex = Array.from(entropy, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    return bip39.entropyToMnemonic(entropyHex);
  },

  async saveMnemonic(
    mnemonic: string,
    password?: string,
    enableBiometrics = false,
    accountId?: string,
  ): Promise<void> {
    return serializeOperation(async () => {
      if (!password?.trim()) throw new Error("A wallet password is required.");
      if (!bip39.validateMnemonic(mnemonic)) {
        throw new Error("Invalid recovery phrase.");
      }

      const existingAccounts = await listAccountIds();
      let newAccountId = accountId
        ? normalizeAccountId(accountId)
        : DEFAULT_ACCOUNT_ID;
      if (!accountId) {
        let index = 1;
        while (
          existingAccounts.includes(newAccountId) ||
          await storage.getItem(getStorageKey(newAccountId))
        ) {
          index += 1;
          newAccountId = `account${index}`;
        }
      } else if (
        existingAccounts.includes(newAccountId) ||
        await storage.getItem(getStorageKey(newAccountId))
      ) {
        throw new Error("Account name already exists. Please choose a different account name.");
      }

      for (const existingAccount of existingAccounts) {
        const existing = await loadAccount(existingAccount, password);
        if (!existing) {
          throw new Error("Use the same password as the existing wallets.");
        }
        if (existing.mnemonic === mnemonic) {
          throw new Error("An account with this recovery phrase already exists.");
        }
      }

      const encrypted = await encryptPayload({
        format: "nopewallet-wallet-v1",
        mnemonic,
      }, password);
      const key = getStorageKey(newAccountId);
      await storage.setItem(key, encrypted, {
        requireAuthentication: enableBiometrics,
        authenticationPrompt: "Unlock your wallet",
      });
      try {
        await writeAccountIndex([...existingAccounts, newAccountId]);
      } catch (error) {
        await storage.deleteItem(key);
        throw error;
      }

    });
  },

  async enableBiometricLogin(password: string): Promise<boolean> {
    if (!password.trim() || !isWebAuthnSupported()) return false;
    return serializeOperation(async () => {
      const accounts = await listAccountIds();
      if (!accounts.length) return false;
      const verified = await loadAccount(accounts[0], password);
      if (!verified) return false;
      return Boolean(await registerCredential(password, "Nope Wallet"));
    });
  },

  async loadMnemonic(
    accountId = DEFAULT_ACCOUNT_ID,
    password?: string,
  ): Promise<string | null> {
    if (!password?.trim()) return null;
    return serializeOperation(async () => {
      const decrypted = await loadAccount(
        normalizeAccountId(accountId),
        password,
      );
      return decrypted?.mnemonic ?? null;
    });
  },

  async loadWallet(
    accountId = DEFAULT_ACCOUNT_ID,
    password?: string,
  ): Promise<WalletPayload | null> {
    if (!password?.trim()) return null;
    return serializeOperation(async () =>
      loadAccount(normalizeAccountId(accountId), password),
    );
  },

  async importBackup(
    serializedBackup: string,
    backupPassword?: string,
    destinationPassword = backupPassword,
  ): Promise<{ imported: number; skipped: number }> {
    if (!backupPassword?.trim()) throw new Error("Enter the backup wallet password.");
    if (!destinationPassword?.trim()) {
      throw new Error("Enter the current wallet password.");
    }
    return serializeOperation(async () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(serializedBackup);
      } catch {
        throw new Error("The selected file is not a valid wallet backup.");
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("The selected file is not a valid wallet backup.");
      }

      const sourceRecords = new Map<string, string>();
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value !== "string") continue;
        if (key === WALLET_KEY_PREFIX) {
          throw new Error("Legacy wallet backups are no longer supported.");
        }
        if (
          key.startsWith(`${WALLET_KEY_PREFIX}:`) &&
          key !== INDEX_KEY
        ) {
          const accountId = normalizeAccountId(
            key.slice(`${WALLET_KEY_PREFIX}:`.length),
          );
          if (!sourceRecords.has(accountId)) {
            sourceRecords.set(accountId, value);
          }
        }
      }
      if (!sourceRecords.size) {
        throw new Error("The selected backup does not contain encrypted wallet records.");
      }

      const existingAccounts = await listAccountIds();
      const existingMnemonics = new Set<string>();
      const existingQrlAddresses = new Set<string>();
      for (const accountId of existingAccounts) {
        const existing = await loadAccount(
          accountId,
          destinationPassword,
        );
        if (!existing) {
          throw new Error("Unlock the current wallet again before importing this backup.");
        }
        existingMnemonics.add(existing.mnemonic);
        if (existing.networks?.QRL) {
          existingQrlAddresses.add(existing.networks.QRL.address);
        }
      }

      const encryptedRecords = new Map<string, string>();
      const importedMnemonics = new Set<string>();
      const importedQrlAddresses = new Set<string>();
      let skipped = 0;
      for (const [accountId, encrypted] of sourceRecords) {
        const encryptedRecord = parseWalletRecord(encrypted);
        const decrypted = await decryptWallet(encrypted, backupPassword);
        if (!decrypted) {
          throw new Error(
            `Unable to decrypt wallet account "${accountId}". Check the password or backup file.`,
          );
        }
        if (!decrypted.payload.networks?.QRL && encryptedRecord?.version === 4) {
          throw new Error(
            `Wallet account "${accountId}" is an incomplete v4 backup with no QRL recovery material. Import was stopped rather than generating a different QRL address.`,
          );
        }
        if (
          existingMnemonics.has(decrypted.payload.mnemonic) ||
          importedMnemonics.has(decrypted.payload.mnemonic) ||
          Boolean(
            decrypted.payload.networks?.QRL &&
            (
              existingQrlAddresses.has(decrypted.payload.networks.QRL.address) ||
              importedQrlAddresses.has(decrypted.payload.networks.QRL.address)
            ),
          )
        ) {
          skipped += 1;
          continue;
        }
        importedMnemonics.add(decrypted.payload.mnemonic);
        if (decrypted.payload.networks?.QRL) {
          importedQrlAddresses.add(decrypted.payload.networks.QRL.address);
        }
        let destinationAccountId = accountId;
        let suffix = 2;
        while (
          existingAccounts.includes(destinationAccountId) ||
          encryptedRecords.has(destinationAccountId) ||
          await storage.getItem(getStorageKey(destinationAccountId))
        ) {
          destinationAccountId = `${accountId}-${suffix}`;
          suffix += 1;
        }
        encryptedRecords.set(
          destinationAccountId,
          await encryptPayload(decrypted.payload, destinationPassword),
        );
      }

      const writtenKeys: string[] = [];
      try {
        for (const [accountId, encrypted] of encryptedRecords) {
          const key = getStorageKey(accountId);
          await storage.setItem(key, encrypted);
          writtenKeys.push(key);
        }
        await writeAccountIndex([
          ...existingAccounts,
          ...encryptedRecords.keys(),
        ]);
      } catch (error) {
        for (const key of writtenKeys.reverse()) {
          await storage.deleteItem(key);
        }
        throw error;
      }

      return { imported: encryptedRecords.size, skipped };
    });
  },

  async exportBackup(
    password?: string,
    exportVersion: 2 | 4 = CURRENT_ENCRYPTION_VERSION,
  ): Promise<string> {
    if (exportVersion === 2 && !password?.trim()) {
      throw new Error("Enter the wallet password to export a v2-compatible backup.");
    }
    return serializeOperation(async () => {
      const accountIds = await listAccountIds();
      if (!accountIds.length) {
        throw new Error("No encrypted wallet records are available to back up.");
      }
      const records: Record<string, string> = {};
      for (const accountId of accountIds) {
        const accountKey = getStorageKey(accountId);
        const encrypted = await storage.getItem(getStorageKey(accountId));
        const parsed = encrypted ? parseWalletRecord(encrypted) : null;
        if (!encrypted || !parsed) {
          throw new Error(
            `Wallet account "${accountId}" is not a valid current-format encrypted record.`,
          );
        }
        if (exportVersion === 4) {
          if (!password?.trim()) {
            throw new Error("Unlock the wallet before exporting a v4 backup.");
          }
          const decrypted = await decryptWallet(encrypted, password);
          if (!decrypted) {
            throw new Error("Unlock the wallet before exporting a v4 backup.");
          }
          let payload = decrypted.payload;
          if (!payload.networks?.QRL) {
            const qrl = await createQrlWallet();
            payload = {
              ...payload,
              networks: {
                ...payload.networks,
                QRL: qrl,
              },
            };
            const persisted = await encryptPayload(payload, password);
            await storage.setItem(accountKey, persisted);
            records[accountKey] = persisted;
          } else {
            records[accountKey] = parsed.version === 4
              ? encrypted
              : await encryptPayload(payload, password);
          }
        } else {
          const decrypted = await decryptWallet(encrypted, password!);
          if (!decrypted) {
            throw new Error(`Unable to decrypt wallet account "${accountId}".`);
          }
          if (decrypted.payload.networks?.QRL) {
            throw new Error(
              `Wallet account "${accountId}" contains QRL recovery material. A v4 backup is required so it is not lost.`,
            );
          }
          records[accountKey] = parsed.version === 2
            ? encrypted
            : await encryptV2Mnemonic(decrypted.payload.mnemonic, password!);
        }
      }
      records[INDEX_KEY] = JSON.stringify(accountIds);
      return JSON.stringify(records, null, 2);
    });
  },

  async saveQrlWallet(
    accountId: string,
    password: string,
    qrl: QrlWalletMaterial,
  ): Promise<void> {
    if (!password.trim()) throw new Error("A wallet password is required.");
    return serializeOperation(async () => {
      const normalized = normalizeAccountId(accountId);
      const stored = await readEncryptedAccount(normalized);
      if (!stored) throw new Error("Wallet account was not found.");
      const payload = await loadAccount(normalized, password);
      if (!payload) throw new Error("Unable to unlock the wallet.");
      if (payload.networks?.QRL) {
        throw new Error("This account already has a QRL wallet.");
      }
      const updated: WalletPayload = {
        ...payload,
        networks: {
          ...payload.networks,
          QRL: qrl,
        },
      };
      await storage.setItem(stored.key, await encryptPayload(updated, password));
    });
  },

  async reserveQrlOts(
    accountId: string,
    password: string,
    nodeNextOtsIndex: number,
  ): Promise<QrlWalletMaterial> {
    if (!password.trim()) throw new Error("A wallet password is required.");
    if (!Number.isInteger(nodeNextOtsIndex) || nodeNextOtsIndex < 0) {
      throw new Error("The QRL node returned an invalid OTS index.");
    }
    return serializeOperation(async () => {
      const normalized = normalizeAccountId(accountId);
      const stored = await readEncryptedAccount(normalized);
      if (!stored) throw new Error("Wallet account was not found.");
      const payload = await loadAccount(normalized, password);
      const qrl = payload?.networks?.QRL;
      if (!payload || !qrl) {
        throw new Error("The QRL wallet is unavailable.");
      }
      const index = Math.max(qrl.nextOtsIndex, nodeNextOtsIndex);
      if (index >= 2 ** qrl.height) {
        throw new Error("This QRL wallet has exhausted its XMSS signatures.");
      }
      const reservation: QrlReservation = {
        index,
        createdAt: new Date().toISOString(),
        status: "reserved",
      };
      const updatedQrl: QrlWalletMaterial = {
        ...qrl,
        nextOtsIndex: index + 1,
        reservations: [
          ...qrl.reservations,
          reservation,
        ].slice(-32),
      };
      const updated: WalletPayload = {
        ...payload,
        networks: {
          ...payload.networks,
          QRL: updatedQrl,
        },
      };
      await storage.setItem(stored.key, await encryptPayload(updated, password));
      return updatedQrl;
    });
  },

  async updateQrlReservation(
    accountId: string,
    password: string,
    index: number,
    update: Pick<QrlReservation, "transactionHash" | "status">,
  ): Promise<void> {
    if (!password.trim()) throw new Error("A wallet password is required.");
    return serializeOperation(async () => {
      const normalized = normalizeAccountId(accountId);
      const stored = await readEncryptedAccount(normalized);
      if (!stored) throw new Error("Wallet account was not found.");
      const payload = await loadAccount(normalized, password);
      const qrl = payload?.networks?.QRL;
      if (!payload || !qrl) {
        throw new Error("The QRL wallet is unavailable.");
      }
      const reservations = qrl.reservations.map((reservation) =>
        reservation.index === index
          ? { ...reservation, ...update }
          : reservation,
      );
      if (!qrl.reservations.some((reservation) => reservation.index === index)) {
        throw new Error("The QRL OTS reservation was not found.");
      }
      const updated: WalletPayload = {
        ...payload,
        networks: {
          ...payload.networks,
          QRL: {
            ...qrl,
            reservations,
          },
        },
      };
      await storage.setItem(stored.key, await encryptPayload(updated, password));
    });
  },

  async biometricUnlock(): Promise<boolean> {
    return false;
  },

  async clearMnemonic(accountId = DEFAULT_ACCOUNT_ID): Promise<void> {
    return serializeOperation(async () => {
      const normalized = normalizeAccountId(accountId);
      await storage.deleteItem(getStorageKey(normalized));
      await writeAccountIndex(
        (await listAccountIds()).filter((id) => id !== normalized),
      );
    });
  },

  async clearAllLocalData(): Promise<void> {
    return serializeOperation(async () => {
      for (const key of await storage.listKeys()) {
        await storage.deleteItem(key);
      }
    });
  },

  async renameAccount(
    accountId: string,
    newAccountId: string,
  ): Promise<string> {
    return serializeOperation(async () => {
      const current = normalizeAccountId(accountId);
      const renamed = normalizeAccountId(newAccountId);
      if (current === DEFAULT_ACCOUNT_ID && !newAccountId.trim()) {
        throw new Error("Enter a wallet name.");
      }
      if (renamed === current) return current;
      const accounts = await listAccountIds();
      if (!accounts.includes(current)) {
        throw new Error("Wallet account was not found.");
      }
      if (
        accounts.includes(renamed) ||
        await storage.getItem(getStorageKey(renamed))
      ) {
        throw new Error("Wallet name already exists. Choose a different name.");
      }

      const stored = await storage.getItem(getStorageKey(current));
      if (!stored) throw new Error("Wallet account was not found.");
      const destinationKey = getStorageKey(renamed);
      let destinationWritten = false;
      try {
        await storage.setItem(destinationKey, stored);
        destinationWritten = true;
        await writeAccountIndex(
          accounts.map((id) => id === current ? renamed : id),
        );
        await storage.deleteItem(getStorageKey(current));
      } catch (error) {
        if (destinationWritten) {
          await storage.deleteItem(destinationKey);
        }
        await writeAccountIndex(accounts).catch(() => undefined);
        throw error;
      }
      return renamed;
    });
  },

  async hasMnemonic(accountId = DEFAULT_ACCOUNT_ID): Promise<boolean> {
    return Boolean(await readEncryptedAccount(normalizeAccountId(accountId)));
  },

  async listAccounts(): Promise<string[]> {
    return listAccountIds();
  },
};

import { sha512_256 } from "@noble/hashes/sha512";
import nacl from "tweetnacl";
import { derivePath } from "ed25519-hd-key";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const ALGORAND_PATH = "m/44'/283'/0'/0'/0'";

export type AlgorandAccount = {
  address: string;
  secretKey: Uint8Array;
  publicKey: Uint8Array;
};

export type AlgorandSuggestedParams = {
  fee: number;
  minFee: number;
  firstRound: number;
  lastRound: number;
  genesisHash: string;
  genesisId: string;
};

function base32Encode(input: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(input: string): Uint8Array {
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (const character of input.toUpperCase()) {
    const digit = BASE32_ALPHABET.indexOf(character);
    if (digit < 0) throw new Error("Invalid Algorand address.");
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  if (bits >= 8 || (bits > 0 && (value << (8 - bits)) & 255)) {
    throw new Error("Invalid Algorand address.");
  }
  return Uint8Array.from(output);
}

export function algorandAddressFromPublicKey(publicKey: Uint8Array): string {
  if (publicKey.length !== 32) {
    throw new Error("Invalid Algorand public key length.");
  }
  const digest = sha512_256(publicKey);
  const checksum = digest.slice(-4);
  const addressBytes = new Uint8Array(36);
  addressBytes.set(publicKey);
  addressBytes.set(checksum, 32);
  return base32Encode(addressBytes);
}

export function isValidAlgorandAddress(address: string): boolean {
  try {
    const normalized = address.trim();
    if (normalized.length !== 58) return false;
    const decoded = base32Decode(normalized);
    if (decoded.length !== 36) return false;
    const publicKey = decoded.slice(0, 32);
    const checksum = decoded.slice(32);
    const expected = sha512_256(publicKey).slice(-4);
    return checksum.every((byte, index) => byte === expected[index]);
  } catch {
    return false;
  }
}

export function deriveAlgorandAccount(seedHex: string): AlgorandAccount {
  const derived = derivePath(ALGORAND_PATH, seedHex).key;
  const keypair = nacl.sign.keyPair.fromSeed(derived);
  derived.fill(0);
  return {
    address: algorandAddressFromPublicKey(keypair.publicKey),
    secretKey: keypair.secretKey,
    publicKey: keypair.publicKey,
  };
}

function concat(...items: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(
    items.reduce((length, item) => length + item.length, 0),
  );
  let offset = 0;
  for (const item of items) {
    output.set(item, offset);
    offset += item.length;
  }
  return output;
}

function encodeInteger(value: number | bigint): Uint8Array {
  let integer = BigInt(value);
  if (integer < 0 || integer > 18_446_744_073_709_551_615n) {
    throw new Error("Invalid Algorand integer value.");
  }
  if (integer <= 127n) return Uint8Array.of(Number(integer));
  if (integer <= 255n) return Uint8Array.of(0xcc, Number(integer));
  if (integer <= 65_535n) {
    return Uint8Array.of(0xcd, Number(integer >> 8n), Number(integer & 255n));
  }
  if (integer <= 4_294_967_295n) {
    return Uint8Array.of(
      0xce,
      Number((integer >> 24n) & 255n),
      Number((integer >> 16n) & 255n),
      Number((integer >> 8n) & 255n),
      Number(integer & 255n),
    );
  }
  const bytes = new Uint8Array(integer <= 18_446_744_073_709_551_615n ? 8 : 16);
  for (let index = bytes.length - 1; index >= 0; index -= 1) {
    bytes[index] = Number(integer & 255n);
    integer >>= 8n;
  }
  return concat(
    Uint8Array.of(bytes.length === 8 ? 0xcf : 0xd3),
    bytes,
  );
}

function encodeString(value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > 31) {
    throw new Error("Algorand string is too long for this encoder.");
  }
  return concat(Uint8Array.of(0xa0 | bytes.length), bytes);
}

function encodeBytes(value: Uint8Array): Uint8Array {
  if (value.length <= 255) {
    return concat(Uint8Array.of(0xc4, value.length), value);
  }
  if (value.length <= 65_535) {
    return concat(
      Uint8Array.of(0xc5, value.length >> 8, value.length & 255),
      value,
    );
  }
  throw new Error("Algorand byte field is too large.");
}

function encodeMap(fields: Array<[string, Uint8Array]>): Uint8Array {
  const sorted = fields.sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  if (sorted.length > 15) throw new Error("Algorand map is too large.");
  return concat(
    Uint8Array.of(0x80 | sorted.length),
    ...sorted.flatMap(([key, value]) => [encodeString(key), value]),
  );
}

export function signAlgorandPayment({
  account,
  recipient,
  microAlgos,
  suggestedParams,
  note,
}: {
  account: AlgorandAccount;
  recipient: string;
  microAlgos: bigint;
  suggestedParams: AlgorandSuggestedParams;
  note?: Uint8Array;
}): Uint8Array {
  if (!isValidAlgorandAddress(recipient)) {
    throw new Error("Invalid Algorand recipient address.");
  }
  const amount = BigInt(microAlgos);
  const fields: Array<[string, Uint8Array]> = [
    ["amt", encodeInteger(amount)],
    ["fee", encodeInteger(suggestedParams.fee)],
    ["fv", encodeInteger(suggestedParams.firstRound)],
    ["gh", encodeBytes(Uint8Array.from(
      atob(suggestedParams.genesisHash),
      (character) => character.charCodeAt(0),
    ))],
    ["lv", encodeInteger(suggestedParams.lastRound)],
    ["rcv", encodeBytes(base32Decode(recipient).slice(0, 32))],
    ["snd", encodeBytes(account.publicKey)],
    ["type", encodeString("pay")],
  ];
  if (suggestedParams.genesisId) {
    fields.push(["gen", encodeString(suggestedParams.genesisId)]);
  }
  if (note?.length) {
    fields.push(["note", encodeBytes(note)]);
  }
  const transaction = encodeMap(fields);
  const prefix = new TextEncoder().encode("TX");
  const signature = nacl.sign.detached(concat(prefix, transaction), account.secretKey);
  return encodeMap([
    ["sig", encodeBytes(signature)],
    ["txn", transaction],
  ]);
}

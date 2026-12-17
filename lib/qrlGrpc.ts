import http2, { IncomingHttpHeaders } from "node:http2";
import { createHash } from "node:crypto";

const DEFAULT_QRL_ENDPOINTS = [
  "mainnet-1.automated.theqrl.org:19009",
  "mainnet-2.automated.theqrl.org:19009",
  "mainnet-3.automated.theqrl.org:19009",
  "mainnet-4.automated.theqrl.org:19009",
];

type WireField = {
  tag: number;
  wireType: number;
  value: bigint | Buffer;
  encoded: Buffer;
};

export type QrlUnsignedTransaction = {
  transaction: string;
  hashable: string;
  feeShor: string;
  amountShor: string;
  recipient: string;
};

function encodeVarint(value: bigint | number): Buffer {
  let remaining = BigInt(value);
  if (remaining < 0n) throw new Error("Negative protobuf values are unsupported.");
  const bytes: number[] = [];
  do {
    const next = Number(remaining & 0x7fn);
    remaining >>= 7n;
    bytes.push(next | (remaining ? 0x80 : 0));
  } while (remaining);
  return Buffer.from(bytes);
}

function encodeBytes(tag: number, value: Uint8Array | Buffer): Buffer {
  const bytes = Buffer.from(value);
  return Buffer.concat([
    encodeVarint(BigInt((tag << 3) | 2)),
    encodeVarint(bytes.length),
    bytes,
  ]);
}

function encodeUint64(tag: number, value: bigint | number): Buffer {
  return Buffer.concat([
    encodeVarint(BigInt((tag << 3) | 0)),
    encodeVarint(value),
  ]);
}

function readVarint(
  input: Buffer,
  offset: number,
): { value: bigint; offset: number } {
  let value = 0n;
  let shift = 0n;
  for (let count = 0; count < 10; count += 1) {
    if (offset >= input.length) throw new Error("Truncated protobuf varint.");
    const byte = input[offset];
    offset += 1;
    value |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value, offset };
    shift += 7n;
  }
  throw new Error("Invalid protobuf varint.");
}

function decodeFields(input: Buffer): WireField[] {
  const fields: WireField[] = [];
  let offset = 0;
  while (offset < input.length) {
    const fieldStart = offset;
    const key = readVarint(input, offset);
    offset = key.offset;
    const tag = Number(key.value >> 3n);
    const wireType = Number(key.value & 7n);
    if (wireType === 0) {
      const value = readVarint(input, offset);
      offset = value.offset;
      fields.push({
        tag,
        wireType,
        value: value.value,
        encoded: input.subarray(fieldStart, offset),
      });
      continue;
    }
    if (wireType === 2) {
      const length = readVarint(input, offset);
      offset = length.offset;
      const size = Number(length.value);
      if (!Number.isSafeInteger(size) || offset + size > input.length) {
        throw new Error("Invalid protobuf field length.");
      }
      const value = input.subarray(offset, offset + size);
      offset += size;
      fields.push({
        tag,
        wireType,
        value: Buffer.from(value),
        encoded: input.subarray(fieldStart, offset),
      });
      continue;
    }
    throw new Error(`Unsupported protobuf wire type ${wireType}.`);
  }
  return fields;
}

function firstBytes(fields: WireField[], tag: number): Buffer {
  const field = fields.find((candidate) => candidate.tag === tag && candidate.wireType === 2);
  if (!field || !(field.value instanceof Buffer)) {
    throw new Error(`Missing protobuf bytes field ${tag}.`);
  }
  return field.value;
}

function firstUint64(fields: WireField[], tag: number, fallback = 0n): bigint {
  const field = fields.find((candidate) => candidate.tag === tag && candidate.wireType === 0);
  return typeof field?.value === "bigint" ? field.value : fallback;
}

function repeatedBytes(fields: WireField[], tag: number): Buffer[] {
  return fields
    .filter((candidate) => candidate.tag === tag && candidate.wireType === 2)
    .map((candidate) => candidate.value as Buffer);
}

function repeatedUint64(fields: WireField[], tag: number): bigint[] {
  const values: bigint[] = [];
  for (const field of fields) {
    if (field.tag !== tag) continue;
    if (field.wireType === 0) {
      values.push(field.value as bigint);
      continue;
    }
    if (field.wireType === 2) {
      const packed = field.value as Buffer;
      let offset = 0;
      while (offset < packed.length) {
        const decoded = readVarint(packed, offset);
        values.push(decoded.value);
        offset = decoded.offset;
      }
    }
  }
  return values;
}

function encodePackedUint64(tag: number, values: Array<bigint | number>): Buffer {
  const packed = Buffer.concat(values.map((value) => encodeVarint(value)));
  return encodeBytes(tag, packed);
}

function qrlRawAddress(address: string): Buffer {
  if (/^Q[0-9a-f]{78}$/i.test(address)) {
    const raw = Buffer.from(address.slice(1), "hex");
    if (!raw.subarray(35).equals(
      createHash("sha256").update(raw.subarray(0, 35)).digest().subarray(28),
    )) {
      throw new Error("Invalid QRL address checksum.");
    }
    return raw;
  }
  if (!/^q1[023456789acdefghjklmnpqrstuvwxyz]{6,}$/i.test(address)) {
    throw new Error("Invalid QRL address.");
  }
  const decoded = decodeBech32(address);
  if (decoded.prefix !== "q" || decoded.payload.length !== 35) {
    throw new Error("Invalid QRL address.");
  }
  if (decoded.payload.every((byte) => byte === 0)) {
    return decoded.payload;
  }
  return Buffer.concat([
    decoded.payload,
    createHash("sha256").update(decoded.payload).digest().subarray(28),
  ]);
}

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function bech32Polymod(values: number[]): number {
  const generators = [
    0x3b6a57b2,
    0x26508e6d,
    0x1ea119fa,
    0x3d4233dd,
    0x2a1462b3,
  ];
  let checksum = 1;
  for (const value of values) {
    const high = checksum >>> 25;
    checksum = ((checksum & 0x1ffffff) << 5) ^ value;
    for (let index = 0; index < generators.length; index += 1) {
      if ((high >>> index) & 1) checksum ^= generators[index];
    }
  }
  return checksum >>> 0;
}

function bech32HrpExpand(hrp: string): number[] {
  const codes = Array.from(hrp, (character) => character.charCodeAt(0));
  return [
    ...codes.map((code) => code >>> 5),
    0,
    ...codes.map((code) => code & 31),
  ];
}

function convertWords(
  words: number[],
  fromBits: number,
  toBits: number,
  pad: boolean,
): number[] {
  let accumulator = 0;
  let bits = 0;
  const result: number[] = [];
  const maxValue = (1 << toBits) - 1;
  for (const word of words) {
    if (word < 0 || (word >>> fromBits) !== 0) {
      throw new Error("Invalid QRL Bech32 word.");
    }
    accumulator = (accumulator << fromBits) | word;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      result.push((accumulator >>> bits) & maxValue);
    }
  }
  if (pad) {
    if (bits > 0) result.push((accumulator << (toBits - bits)) & maxValue);
  } else if (
    bits >= fromBits ||
    ((accumulator << (toBits - bits)) & maxValue) !== 0
  ) {
    throw new Error("Invalid QRL Bech32 padding.");
  }
  return result;
}

function decodeBech32(address: string): {
  prefix: string;
  payload: Buffer;
} {
  const normalized = address.toLowerCase();
  if (address !== address.toLowerCase() && address !== address.toUpperCase()) {
    throw new Error("Invalid mixed-case QRL Bech32 address.");
  }
  const separator = normalized.lastIndexOf("1");
  if (separator <= 0 || separator + 7 > normalized.length) {
    throw new Error("Invalid QRL Bech32 address.");
  }
  const prefix = normalized.slice(0, separator);
  const data = normalized.slice(separator + 1);
  const words = Array.from(data, (character) => BECH32_CHARSET.indexOf(character));
  if (words.some((word) => word < 0)) {
    throw new Error("Invalid QRL Bech32 character.");
  }
  if (bech32Polymod([...bech32HrpExpand(prefix), ...words]) !== 1) {
    throw new Error("Invalid QRL Bech32 checksum.");
  }
  return {
    prefix,
    payload: Buffer.from(
      convertWords(words.slice(0, -6), 5, 8, false),
    ),
  };
}

function unsignedTransactionRequest({
  sender: _sender,
  recipient,
  amountShor,
  feeShor,
  publicKeyHex,
}: {
  sender: string;
  recipient: string;
  amountShor: bigint;
  feeShor: bigint;
  publicKeyHex: string;
}): Buffer {
  qrlRawAddress(_sender);
  if (!/^[0-9a-f]{134}$/i.test(publicKeyHex)) {
    throw new Error("Invalid QRL public key.");
  }
  return Buffer.concat([
    encodeBytes(2, qrlRawAddress(recipient)),
    encodePackedUint64(3, [amountShor]),
    encodeUint64(5, feeShor),
    encodeBytes(6, Buffer.from(publicKeyHex, "hex")),
  ]);
}

function grpcFrame(message: Buffer): Buffer {
  const prefix = Buffer.alloc(5);
  prefix.writeUInt32BE(message.length, 1);
  return Buffer.concat([prefix, message]);
}

function unwrapGrpcFrame(payload: Buffer): Buffer {
  if (payload.length < 5 || payload[0] !== 0) {
    throw new Error("The QRL node returned an invalid gRPC response.");
  }
  const size = payload.readUInt32BE(1);
  if (payload.length < 5 + size) {
    throw new Error("The QRL node returned a truncated gRPC response.");
  }
  return payload.subarray(5, 5 + size);
}

function configuredEndpoints(): string[] {
  const configured = process.env.QRL_GRPC_ENDPOINTS
    ?.split(",")
    .map((endpoint) => endpoint.trim())
    .filter(Boolean);
  return configured?.length ? configured : DEFAULT_QRL_ENDPOINTS;
}

async function callEndpoint(
  endpoint: string,
  method: string,
  payload: Buffer,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const client = http2.connect(`http://${endpoint}`, {
      peerMaxConcurrentStreams: 1,
    });
    let settled = false;
    const finish = (error: Error | null, response?: Buffer) => {
      if (settled) return;
      settled = true;
      client.close();
      if (error) reject(error);
      else resolve(response ?? Buffer.alloc(0));
    };
    const timeout = setTimeout(() => {
      finish(new Error("The QRL node request timed out."));
    }, 15_000);
    timeout.unref();
    client.on("error", (error) => {
      clearTimeout(timeout);
      finish(error);
    });
    let headers: IncomingHttpHeaders = {};
    let trailers: IncomingHttpHeaders = {};
    const request = client.request({
      ":method": "POST",
      ":path": `/qrl.PublicAPI/${method}`,
      "content-type": "application/grpc",
      te: "trailers",
      "grpc-accept-encoding": "identity",
      "user-agent": "nopewallet-qrl/1.0",
    });
    const chunks: Buffer[] = [];
    request.on("response", (response) => {
      headers = response;
    });
    request.on("trailers", (response) => {
      trailers = response;
    });
    request.on("data", (chunk) => {
      chunks.push(Buffer.from(chunk));
    });
    request.on("error", (error) => {
      clearTimeout(timeout);
      finish(error);
    });
    request.on("end", () => {
      clearTimeout(timeout);
      const status = trailers["grpc-status"] ?? headers["grpc-status"] ?? "0";
      if (status !== "0") {
        const message = trailers["grpc-message"] ?? headers["grpc-message"] ?? "Unknown QRL gRPC error";
        finish(new Error(String(message)));
        return;
      }
      try {
        finish(null, unwrapGrpcFrame(Buffer.concat(chunks)));
      } catch (error) {
        finish(error instanceof Error ? error : new Error("Invalid QRL response."));
      }
    });
    request.end(grpcFrame(payload));
  });
}

async function callQrl(method: string, payload: Buffer): Promise<Buffer> {
  let lastError: unknown;
  for (const endpoint of configuredEndpoints()) {
    try {
      return await callEndpoint(endpoint, method, payload);
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(
    lastError instanceof Error
      ? `QRL network unavailable: ${lastError.message}`
      : "QRL network unavailable.",
  );
}

function uint64Bytes(value: bigint): Buffer {
  if (value < 0n || value > 18_446_744_073_709_551_615n) {
    throw new Error("Invalid QRL uint64 amount.");
  }
  const output = Buffer.alloc(8);
  for (let index = 7; index >= 0; index -= 1) {
    output[index] = Number(value & 255n);
    value >>= 8n;
  }
  return output;
}

function transactionFromExtendedResponse(response: Buffer): {
  transaction: Buffer;
  fields: WireField[];
} {
  const transferResponse = decodeFields(response);
  const extended = firstBytes(transferResponse, 1);
  const extendedFields = decodeFields(extended);
  const transaction = firstBytes(extendedFields, 2);
  return {
    transaction,
    fields: decodeFields(transaction),
  };
}

export async function getQrlBalance(address: string): Promise<bigint> {
  const response = await callQrl("GetBalance", encodeBytes(1, qrlRawAddress(address)));
  return firstUint64(decodeFields(response), 1);
}

export async function getQrlOts(address: string): Promise<{
  nextIndex: number;
  found: boolean;
}> {
  const payload = Buffer.concat([
    encodeBytes(1, qrlRawAddress(address)),
    encodeUint64(2, 0),
    encodeUint64(3, 4),
    encodeUint64(4, 0),
  ]);
  const fields = decodeFields(await callQrl("GetOTS", payload));
  const nextIndex = firstUint64(fields, 2);
  if (nextIndex > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("The QRL node returned an unsupported OTS index.");
  }
  return {
    nextIndex: Number(nextIndex),
    found: firstUint64(fields, 3) === 1n,
  };
}

export async function prepareQrlTransfer(input: {
  sender: string;
  recipient: string;
  amountShor: bigint;
  feeShor: bigint;
  publicKeyHex: string;
}): Promise<QrlUnsignedTransaction> {
  const response = await callQrl(
    "TransferCoins",
    unsignedTransactionRequest(input),
  );
  const decoded = transactionFromExtendedResponse(response);
  const sourceAddress = repeatedBytes(decoded.fields, 1)[0];
  const feeShor = firstUint64(decoded.fields, 2);
  const publicKey = repeatedBytes(decoded.fields, 3)[0];
  const transfer = decodeFields(firstBytes(decoded.fields, 7));
  const recipients = repeatedBytes(transfer, 1);
  const amounts = repeatedUint64(transfer, 2);
  if (recipients.length !== 1 || amounts.length !== 1) {
    throw new Error("The QRL node returned an unexpected transfer shape.");
  }
  if (
    sourceAddress &&
    !sourceAddress.equals(qrlRawAddress(input.sender))
  ) {
    throw new Error("The QRL node changed the sender address.");
  }
  if (recipients[0].toString("hex") !== qrlRawAddress(input.recipient).toString("hex")) {
    throw new Error("The QRL node changed the recipient address.");
  }
  if (amounts[0] !== input.amountShor || feeShor !== input.feeShor) {
    throw new Error("The QRL node changed the transaction amount or fee.");
  }
  if (!publicKey?.equals(Buffer.from(input.publicKeyHex, "hex"))) {
    throw new Error("The QRL node changed the XMSS public key.");
  }
  const message = repeatedBytes(transfer, 3)[0] ?? Buffer.alloc(0);
  const hashable = Buffer.concat([
    uint64Bytes(feeShor),
    message,
    recipients[0],
    uint64Bytes(amounts[0]),
  ]);
  return {
    transaction: decoded.transaction.toString("base64"),
    hashable: hashable.toString("base64"),
    feeShor: feeShor.toString(),
    amountShor: amounts[0].toString(),
    recipient: input.recipient,
  };
}

export async function pushQrlTransaction(input: {
  transaction: string;
  signatureHex: string;
  transactionHashHex: string;
}): Promise<{ transactionHash: string }> {
  const transaction = Buffer.from(input.transaction, "base64");
  if (!transaction.length || transaction.length > 64_000) {
    throw new Error("The signed QRL transaction has an invalid size.");
  }
  if (!/^[0-9a-f]+$/i.test(input.signatureHex) || !/^[0-9a-f]{64}$/i.test(input.transactionHashHex)) {
    throw new Error("Invalid QRL signature or transaction hash.");
  }
  const retained = decodeFields(transaction)
    .filter((field) => field.tag !== 4 && field.tag !== 6)
    .map((field) => field.encoded);
  const signedTransaction = Buffer.concat([
    ...retained,
    encodeBytes(4, Buffer.from(input.signatureHex, "hex")),
    encodeBytes(6, Buffer.from(input.transactionHashHex, "hex")),
  ]);
  const response = decodeFields(
    await callQrl("PushTransaction", encodeBytes(1, signedTransaction)),
  );
  const errorCode = firstUint64(response, 1);
  if (errorCode !== 3n) {
    const description = repeatedBytes(response, 2)[0]?.toString() || "QRL rejected the transaction.";
    throw new Error(description);
  }
  return {
    transactionHash: firstBytes(response, 3).toString("hex"),
  };
}

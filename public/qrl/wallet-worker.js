/* global QRLLIB */

if (!self.window) self.window = self;
if (!self.document) self.document = { createElement: () => ({}) };

let initializePromise = null;

async function initializeQrllib() {
  if (initializePromise) return initializePromise;
  initializePromise = (async () => {
    const wasmResponse = await fetch("/qrl/web-libjsqrl.wasm", {
      cache: "force-cache",
      credentials: "same-origin",
    });
    if (!wasmResponse.ok) {
      throw new Error(`Unable to load QRL WASM (HTTP ${wasmResponse.status}).`);
    }
    const wasmBinary = new Uint8Array(await wasmResponse.arrayBuffer());
    self.Module = {
      wasmBinary,
      locateFile: (file) => `/qrl/${file.replace(/^\/+/, "")}`,
    };
    importScripts("/qrl/web-libjsqrl.js");
    await waitForQrllib();
  })();
  return initializePromise;
}

const HASH_FUNCTIONS = {
  SHAKE_128: "SHAKE_128",
  SHAKE_256: "SHAKE_256",
  SHA2_256: "SHA2_256",
};

function toUint8Vector(bytes) {
  const vector = new QRLLIB.Uint8Vector();
  bytes.forEach((byte) => vector.push_back(byte));
  return vector;
}

function vectorToBytes(vector) {
  const bytes = new Uint8Array(vector.size());
  for (let index = 0; index < vector.size(); index += 1) {
    bytes[index] = vector.get(index);
  }
  return bytes;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  return Uint8Array.from(
    hex.match(/.{1,2}/g) || [],
    (pair) => Number.parseInt(pair, 16),
  );
}

function hashFunction(name) {
  const value = QRLLIB.eHashFunction[name || HASH_FUNCTIONS.SHAKE_128];
  if (value === undefined) throw new Error("Unsupported QRL hash function.");
  return value;
}

function waitForQrllib(timeoutMs = 30000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (typeof QRLLIB !== "undefined" && typeof QRLLIB.Xmss !== "undefined") {
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        reject(new Error("QRL cryptography failed to initialize."));
      } else {
        setTimeout(poll, 50);
      }
    };
    poll();
  });
}

function details(xmss) {
  return {
    address: xmss.getAddress(),
    publicKey: xmss.getPK(),
    hexSeed: xmss.getHexSeed(),
    mnemonic: xmss.getMnemonic(),
    height: Number(xmss.getHeight()),
  };
}

self.onmessage = async (event) => {
  let xmss = null;
  try {
    await initializeQrllib();
    const data = event.data || {};
    if (data.type === "create") {
      const seed = Uint8Array.from(data.randomSeed);
      const seedVector = toUint8Vector(seed);
      xmss = new QRLLIB.Xmss.fromParameters(
        seedVector,
        data.height,
        hashFunction(data.hashFunction),
      );
      self.postMessage({
        ok: true,
        ...details(xmss),
        hashFunction: data.hashFunction,
      });
      seed.fill(0);
      return;
    }
    if (data.type === "open") {
      xmss = QRLLIB.Xmss.fromHexSeed(data.hexSeed);
      self.postMessage({
        ok: true,
        ...details(xmss),
        hashFunction: data.hashFunction,
      });
      return;
    }
    if (data.type === "sign") {
      xmss = QRLLIB.Xmss.fromHexSeed(data.hexSeed);
      xmss.setIndex(data.otsIndex);
      const hashable = toUint8Vector(Uint8Array.from(data.hashable));
      const digest = QRLLIB.sha2_256(hashable);
      const signature = vectorToBytes(xmss.sign(digest));
      const publicKey = hexToBytes(xmss.getPK());
      const transactionHashInput = toUint8Vector(
        new Uint8Array([...vectorToBytes(digest), ...signature, ...publicKey]),
      );
      const transactionHash = bytesToHex(
        vectorToBytes(QRLLIB.sha2_256(transactionHashInput)),
      );
      self.postMessage({
        ok: true,
        signatureHex: bytesToHex(signature),
        transactionHashHex: transactionHash,
      });
      signature.fill(0);
      publicKey.fill(0);
      return;
    }
    throw new Error("Unsupported QRL worker operation.");
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "QRL wallet operation failed.",
    });
  }
};

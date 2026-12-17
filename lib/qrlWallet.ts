import type { QrlWalletMaterial } from "@/app/components/wallet/secureWallet";

export type QrlGeneratedWallet = Omit<
  QrlWalletMaterial,
  "nextOtsIndex" | "reservations"
>;

type WorkerResponse =
  | ({ ok: true } & Record<string, unknown>)
  | { ok: false; error: string };

function runWorker(
  message: Record<string, unknown>,
  attempts = 1,
): Promise<WorkerResponse> {
  if (typeof Worker === "undefined") {
    throw new Error("QRL wallet support requires Web Worker support.");
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker("/qrl/wallet-worker.js");
    const timeout = window.setTimeout(() => {
      worker.terminate();
      if (attempts > 1) {
        window.setTimeout(() => {
          void runWorker(message, attempts - 1).then(resolve, reject);
        }, 250);
      } else {
        reject(new Error("QRL wallet operation timed out."));
      }
    }, 180_000);
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      window.clearTimeout(timeout);
      worker.terminate();
      if (!event.data.ok && attempts > 1) {
        window.setTimeout(() => {
          void runWorker(message, attempts - 1).then(resolve, reject);
        }, 250);
      } else {
        resolve(event.data);
      }
    };
    worker.onerror = (event) => {
      window.clearTimeout(timeout);
      worker.terminate();
      if (attempts > 1) {
        window.setTimeout(() => {
          void runWorker(message, attempts - 1).then(resolve, reject);
        }, 250);
      } else {
        reject(new Error(event.message || "QRL wallet worker failed."));
      }
    };
    worker.onmessageerror = () => {
      window.clearTimeout(timeout);
      worker.terminate();
      if (attempts > 1) {
        window.setTimeout(() => {
          void runWorker(message, attempts - 1).then(resolve, reject);
        }, 250);
      } else {
        reject(new Error("QRL wallet worker returned unreadable data."));
      }
    };
    worker.postMessage(message);
  });
}

export async function createQrlWallet(): Promise<QrlWalletMaterial> {
  const randomSeed = crypto.getRandomValues(new Uint8Array(48));
  try {
    const response = await runWorker({
      type: "create",
      randomSeed: Array.from(randomSeed),
      height: 10,
      hashFunction: "SHAKE_128",
    }, 2);
    randomSeed.fill(0);
    if (!response.ok) throw new Error(response.error);
    const generated = response as unknown as QrlGeneratedWallet & {
      hashFunction: QrlWalletMaterial["hashFunction"];
    };
    if (!generated.hexSeed || !generated.mnemonic || !generated.address) {
      throw new Error("QRL wallet generation returned incomplete recovery material.");
    }
    return {
      ...generated,
      nextOtsIndex: 0,
      reservations: [],
    };
  } finally {
    randomSeed.fill(0);
  }
}

export async function openQrlWallet(
  material: Pick<QrlWalletMaterial, "hexSeed" | "hashFunction">,
): Promise<QrlGeneratedWallet> {
  const response = await runWorker({
    type: "open",
    hexSeed: material.hexSeed,
    hashFunction: material.hashFunction,
  }, 2);
  if (!response.ok) throw new Error(response.error);
  return response as unknown as QrlGeneratedWallet;
}

export async function verifyQrlWallet(
  material: QrlWalletMaterial,
): Promise<boolean> {
  const reopened = await openQrlWallet({
    hexSeed: material.hexSeed,
    hashFunction: material.hashFunction,
  });
  return (
    reopened.address === material.address &&
    reopened.publicKey === material.publicKey &&
    reopened.mnemonic === material.mnemonic &&
    reopened.height === material.height
  );
}

export async function signQrlTransaction({
  hexSeed,
  otsIndex,
  hashable,
}: {
  hexSeed: string;
  otsIndex: number;
  hashable: Uint8Array;
}): Promise<{ signatureHex: string; transactionHashHex: string }> {
  const response = await runWorker({
    type: "sign",
    hexSeed,
    otsIndex,
    hashable: Array.from(hashable),
  });
  if (!response.ok) throw new Error(response.error);
  return response as unknown as {
    signatureHex: string;
    transactionHashHex: string;
  };
}

export function isValidQrlAddress(address: string): boolean {
  const normalized = address.trim();
  return (
    /^Q[0-9a-f]{78}$/i.test(normalized) ||
    /^q1[023456789acdefghjklmnpqrstuvwxyz]{6,}$/i.test(normalized)
  );
}

export function qrlAmountToShor(amount: string): bigint {
  if (!/^\d+(?:\.\d{1,9})?$/.test(amount)) {
    throw new Error("Invalid QRL amount. QRL supports up to 9 decimal places.");
  }
  const [whole, fraction = ""] = amount.split(".");
  const result = BigInt(whole) * 1_000_000_000n
    + BigInt(fraction.padEnd(9, "0") || "0");
  if (result <= 0n) throw new Error("Amount must be greater than zero.");
  return result;
}

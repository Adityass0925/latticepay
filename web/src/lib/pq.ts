/**
 * Post-quantum signing for the web app.
 *
 * LatticePayroll verifies ML-DSA-87 over QoreSign's message bytes:
 *   "qorechain-msg-v1|" + cosmosChainId + "|" + text
 * Two ways to produce that signature:
 *   1. QoreX: window.qorex.native.signArbitrary(chainId, qor1Address, text). The
 *      wallet shows the full text and signs with the account's ML-DSA-87 key.
 *   2. CLI fallback: `npm run payroll -- sign <role> <base64 text>` signs with the
 *      key in contracts/.env and prints the hex signature to paste here.
 * Either way the signature is checked here against the key registered on chain
 * before anything is sent.
 */
import { toQorAddress } from "@qorechain/evm";
import { messagePqSignBytes, pqVerify } from "@qorechain/qoresign";
import { hexToBytes, toHex, type Address, type Hex, type PublicClient } from "viem";

export const ML_DSA_87_SIGNATURE_LENGTH = 4627;

interface QorexNative {
  capabilities?: readonly string[];
  signArbitrary?: (chainId: string, signer: string, data: string | Uint8Array) => Promise<unknown>;
}

export function qorexNative(): QorexNative | undefined {
  return (window as unknown as { qorex?: { native?: QorexNative } }).qorex?.native;
}

export const hasQorex = () => qorexNative() !== undefined;

function decode(s: string): Uint8Array | undefined {
  try {
    if (/^0x[0-9a-fA-F]+$/.test(s)) return hexToBytes(s as Hex);
    if (/^[A-Za-z0-9+/=_-]+$/.test(s) && s.length > 64) {
      const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
      return Uint8Array.from(b, (c) => c.charCodeAt(0));
    }
  } catch {
    /* not this field */
  }
  return undefined;
}

/** Find the 4627-byte ML-DSA-87 signature inside whatever shape a wallet returns. */
export function findPqSignature(x: unknown, depth = 0): Uint8Array | undefined {
  if (depth > 5 || x == null) return undefined;
  if (x instanceof Uint8Array) return x.length === ML_DSA_87_SIGNATURE_LENGTH ? x : undefined;
  if (Array.isArray(x)) {
    if (x.length === ML_DSA_87_SIGNATURE_LENGTH && x.every((n) => typeof n === "number")) return Uint8Array.from(x);
    for (const v of x) {
      const f = findPqSignature(v, depth + 1);
      if (f) return f;
    }
    return undefined;
  }
  if (typeof x === "string") {
    const b = decode(x);
    if (b?.length === ML_DSA_87_SIGNATURE_LENGTH) return b;
    if (x.trim().startsWith("{")) {
      try {
        return findPqSignature(JSON.parse(x), depth + 1);
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
  if (typeof x === "object") {
    const o = x as Record<string, unknown>;
    // QoreSign MessageSignature: { pq: { signature: base64 } } - look there first.
    const preferred = [o.pq, o.pqc, o.pqSignature, o.pqcSignature, o.pqc_signature];
    for (const v of [...preferred, ...Object.values(o)]) {
      const f = findPqSignature(v, depth + 1);
      if (f) return f;
    }
  }
  return undefined;
}

export async function signWithQorex(cosmosChainId: string, signer: Address, text: string): Promise<Hex> {
  const native = qorexNative();
  if (!native?.signArbitrary) throw new Error("QoreX is not installed in this browser.");
  const result = await native.signArbitrary(cosmosChainId, toQorAddress(signer), text);
  const sig = findPqSignature(result);
  if (!sig) throw new Error("QoreX returned no ML-DSA-87 signature. Use the CLI signer below.");
  return toHex(sig);
}

export function cliSignCommand(role: "employer" | "employee", text: string): string {
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(text)));
  return `npm run payroll -- sign ${role} ${b64}`;
}

const KEY_STATUS_ABI = [
  {
    type: "function",
    name: "pqcKeyStatus",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [
      { name: "registered", type: "bool" },
      { name: "algorithmId", type: "uint8" },
      { name: "pubkey", type: "bytes" },
      { name: "possessionProven", type: "bool" },
    ],
  },
] as const;

/** Read `signer`'s registered ML-DSA-87 key (precompile 0x...0a02) and check `signature` locally. */
export async function verifyAgainstRegisteredKey(
  client: PublicClient,
  cosmosChainId: string,
  signer: Address,
  text: string,
  signature: Hex,
): Promise<{ ok: boolean; reason?: string }> {
  const [registered, , pubkey, proven] = await client.readContract({
    address: "0x0000000000000000000000000000000000000a02",
    abi: KEY_STATUS_ABI,
    functionName: "pqcKeyStatus",
    args: [signer],
  });
  if (!registered) return { ok: false, reason: "The signer has no ML-DSA-87 key registered on chain." };
  if (!proven) return { ok: false, reason: "The signer's key was registered without a proof of possession." };
  const ok = pqVerify(hexToBytes(pubkey), messagePqSignBytes(cosmosChainId, text), hexToBytes(signature));
  return ok ? { ok } : { ok, reason: "This signature was not made by the signer's registered ML-DSA-87 key." };
}

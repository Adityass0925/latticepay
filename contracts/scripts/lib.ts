/**
 * Shared helpers for the LatticePay CLI scripts (qore.ts, deploy.ts, payroll.ts).
 *
 * Roles and where their keys come from (.env, never committed):
 *   employer  QORE_MNEMONIC, or PRIVATE_KEY + QORE_PQC_RECOVERY_CODE (the kit's two options)
 *   employee  EMPLOYEE_MNEMONIC
 *
 * A mnemonic account uses the canonical ML-DSA-87 derivation
 * (SHAKE256("qorechain:pqc:v1|" + qor1 address + "|" + mnemonic)), the one the
 * QoreX wallet uses too, so the same 24 words imported into QoreX as an
 * Ethereum (coin type 60) account sign with the SAME post-quantum key.
 *
 * The native-lane signing code follows scripts/window.ts from the
 * create-qorechain-dapp Hardhat template (Apache-2.0).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import type { Registry } from "@cosmjs/proto-signing";
import { StargateClient } from "@cosmjs/stargate";
import { messagePqSignBytes, pqSign } from "@qorechain/qoresign";
import {
  EthNativeSigner,
  deriveUnifiedAccount,
  isValidRecoveryCode,
  unifiedAccountFromSeed,
  type UnifiedAccount,
} from "@qorechain/sdk";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  toHex,
  type Abi,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

// scripts/ runs as CommonJS (see scripts/package.json), so __dirname is available.
export const ROOT = resolve(__dirname, "..");

export const NET = {
  chainId: "qorechain-diana",
  evmChainId: 9800,
  rest: process.env.QORE_REST_URL?.trim() || "https://api-testnet.qore.host",
  rpc: process.env.QORE_RPC_URL?.trim() || "https://rpc-testnet.qore.host",
  evmRpc: process.env.QORE_EVM_RPC_URL?.trim() || "https://evm-testnet.qore.host",
  /** The fest's test stablecoin (6 decimals). Faucet pays it as a bank coin. */
  fUSD: "0x97143B771D34ddb9130b807b135Ae675A5a963CA" as Hex,
  explorer: "https://dashboard.qorechain.io/explorer",
} as const;

/** QoreChain testnet EVM (same values as `qorechainTestnet` in @qorechain/evm). */
export const chain = defineChain({
  id: NET.evmChainId,
  name: "QoreChain Testnet (diana)",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [NET.evmRpc] } },
});
export const pub = createPublicClient({ chain, transport: http(NET.evmRpc) });

// ------------------------------------------------------------------- accounts

export type Role = "employer" | "employee";

export async function account(role: Role): Promise<UnifiedAccount> {
  if (role === "employee") {
    const m = process.env.EMPLOYEE_MNEMONIC?.trim();
    if (!m) throw new Error("Set EMPLOYEE_MNEMONIC in .env (create one: npm run qore -- new-account employee)");
    return deriveUnifiedAccount(m, 0);
  }
  const mnemonic = process.env.QORE_MNEMONIC?.trim();
  if (mnemonic) return deriveUnifiedAccount(mnemonic, 0);
  const key = process.env.PRIVATE_KEY?.trim();
  const code = process.env.QORE_PQC_RECOVERY_CODE?.trim();
  if (key && /^0x[0-9a-fA-F]{64}$/.test(key) && !/^0x0+$/.test(key) && code && isValidRecoveryCode(code)) {
    return unifiedAccountFromSeed(Uint8Array.from(Buffer.from(key.slice(2), "hex")), { recoveryCode: code });
  }
  throw new Error(
    "Set QORE_MNEMONIC in .env for the employer (create one: npm run qore -- new-account employer), " +
      "or PRIVATE_KEY + QORE_PQC_RECOVERY_CODE.",
  );
}

export function wallet(acc: UnifiedAccount) {
  return createWalletClient({ account: privateKeyToAccount(acc.privateKey as Hex), chain, transport: http(NET.evmRpc) });
}

/** ML-DSA-87 signature over QoreSign's message bytes for `text`, as the contract expects. */
export function pqSignText(acc: UnifiedAccount, text: string): Hex {
  return toHex(pqSign(acc.pqc.secretKey, messagePqSignBytes(NET.chainId, text)));
}

// ------------------------------------------------------------- native lane

/** account_number and sequence over REST. */
export async function accountSequence(address: string): Promise<{ accountNumber: bigint; sequence: bigint }> {
  const res = await fetch(`${NET.rest}/cosmos/auth/v1beta1/accounts/${address}`);
  if (res.status === 404) throw new Error(`${address} does not exist on chain yet: send it some QOR first (faucet)`);
  if (!res.ok) throw new Error(`account query failed: HTTP ${res.status}`);
  const body = (await res.json()) as { account?: Record<string, unknown> };
  const acc = (body.account?.base_account ?? body.account ?? {}) as Record<string, string>;
  return { accountNumber: BigInt(acc.account_number ?? "0"), sequence: BigInt(acc.sequence ?? "0") };
}

type Messages = Parameters<EthNativeSigner["sign"]>[0]["messages"];

/** Sign (hybrid: secp256k1 + ML-DSA-87, or classical for key registration) and broadcast. */
export async function broadcastNative(
  acc: UnifiedAccount,
  mode: "hybrid" | "classical",
  messages: Messages,
  opts: { registry?: Registry; gas?: string; feeUqor?: string } = {},
): Promise<string> {
  const { accountNumber, sequence } = await accountSequence(acc.cosmos);
  const signer = new EthNativeSigner(acc, { signMode: mode, rest: NET.rest, registry: opts.registry });
  const transport = await StargateClient.connect(NET.rpc);
  try {
    const res = await signer.signAndBroadcast(transport, {
      chainId: NET.chainId,
      accountNumber,
      sequence,
      fee: { amount: [{ denom: "uqor", amount: opts.feeUqor ?? "100000" }], gas: opts.gas ?? "800000" },
      messages,
    });
    if (res.code !== 0) throw new Error(`refused (code ${res.code}): ${res.rawLog ?? ""}`);
    return res.transactionHash;
  } finally {
    transport.disconnect();
  }
}

export async function bankBalances(address: string): Promise<{ denom: string; amount: string }[]> {
  const res = await fetch(`${NET.rest}/cosmos/bank/v1beta1/balances/${address}`);
  if (!res.ok) return [];
  return ((await res.json()) as { balances?: { denom: string; amount: string }[] }).balances ?? [];
}

// ---------------------------------------------------------------- artifacts

export function artifact(name: "LatticePayroll" | "DemoUSD"): { abi: Abi; bytecode: Hex } {
  const dir = name === "DemoUSD" ? "demo/DemoUSD.sol" : "LatticePayroll.sol";
  const file = resolve(ROOT, "artifacts/contracts", dir, `${name}.json`);
  if (!existsSync(file)) throw new Error(`No artifact for ${name}: run npm run build first`);
  const a = JSON.parse(readFileSync(file, "utf8")) as { abi: Abi; bytecode: Hex };
  return { abi: a.abi, bytecode: a.bytecode };
}

export const ERC20_ABI = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ name: "o", type: "address" }, { name: "s", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "s", type: "address" }, { name: "v", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "mint", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "v", type: "uint256" }], outputs: [] },
] as const;

// --------------------------------------------------------------- deployment

export interface Deployment {
  network: string;
  evmChainId: number;
  cosmosChainId: string;
  payroll: Hex;
  token: Hex;
  tokenSymbol: string;
  tokenDecimals: number;
  employer: Hex;
  deployBlock: string;
  deployTx: Hex;
  deployedAt: string;
}

const DEPLOYMENT_FILE = resolve(ROOT, "deployments/testnet.json");
const WEB_DEPLOYMENT_FILE = resolve(ROOT, "../web/src/deployment.json");

export function saveDeployment(d: Deployment): void {
  for (const f of [DEPLOYMENT_FILE, WEB_DEPLOYMENT_FILE]) {
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify(d, null, 2) + "\n");
  }
}

export function loadDeployment(): Deployment {
  if (!existsSync(DEPLOYMENT_FILE)) throw new Error("No deployment yet: run npm run deploy");
  return JSON.parse(readFileSync(DEPLOYMENT_FILE, "utf8")) as Deployment;
}

export function hasDeployment(): boolean {
  return existsSync(DEPLOYMENT_FILE);
}

// ------------------------------------------------------------------- output

/** The revert reason (custom error name) or a short message. */
export function why(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) {
      const args = r.data?.args?.length ? `(${r.data.args.map(String).join(", ")})` : "";
      return (r.data?.errorName ?? r.reason ?? r.shortMessage) + args;
    }
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}

export function windowHint(msg: string): string {
  return /window|authori[sz]|nonce|4100|code 2[678]|invalid parameters/i.test(msg)
    ? "\n  (the account needs a live EVM window: npm run qore -- window scoped, then wait ~10 s)"
    : "";
}

export const txUrl = (hash: string) => `${NET.explorer}  (network: Testnet)  tx ${hash}`;

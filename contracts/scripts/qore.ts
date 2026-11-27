/**
 * qore.ts - accounts, post-quantum keys and EVM windows for LatticePay.
 *
 *   npm run qore -- new-account <employer|employee>   create a 24-word account, save it to .env
 *   npm run qore -- status [role]                     addresses, balances, PQC key, EVM window
 *   npm run qore -- register [role]                   register the account's ML-DSA-87 key (once)
 *   npm run qore -- send-qor <amount> [role|qor1..]   HYBRID-signed QOR transfer from the employer
 *   npm run qore -- window open [role]                 small unscoped window (for deploying)
 *   npm run qore -- window scoped [role]               window limited to the payroll + token contracts
 *   npm run qore -- convert-fusd <amount> [role]       faucet fUSD (bank coin) -> ERC-20 for the EVM
 *
 * Window and registration logic adapted from scripts/window.ts of the
 * create-qorechain-dapp Hardhat template (Apache-2.0).
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

import { evmWindowCost, evmWindowStatus } from "@qorechain/evm";
import {
  buildRegisterPqcKeyMsg,
  deriveUnifiedAccount,
  fetchPqcStatus,
  generateMnemonic,
  isRegisteredPqcKey,
  openEvmWindowMsg,
  qorechainRegistry,
  signProofOfPossession,
  toBase,
} from "@qorechain/sdk";
import { formatUnits } from "viem";

import {
  ERC20_ABI,
  NET,
  ROOT,
  account,
  bankBalances,
  broadcastNative,
  hasDeployment,
  loadDeployment,
  pub,
  type Role,
} from "./lib.js";

const asRole = (r: string | undefined): Role => (r === "employee" ? "employee" : "employer");

// ------------------------------------------------------------ new-account

async function newAccount(roleArg?: string): Promise<void> {
  const role = asRole(roleArg);
  const envVar = role === "employer" ? "QORE_MNEMONIC" : "EMPLOYEE_MNEMONIC";
  const mnemonic = generateMnemonic(256);
  const acc = await deriveUnifiedAccount(mnemonic, 0);

  const envFile = resolve(ROOT, ".env");
  const env = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
  const line = new RegExp(`^${envVar}=(.*)$`, "m");
  const current = env.match(line)?.[1]?.trim();
  if (current) {
    console.log(`${envVar} is already set in .env; not overwriting it. New (unsaved) account:`);
    console.log(`  ${mnemonic}`);
  } else {
    const next = line.test(env) ? env.replace(line, `${envVar}=${mnemonic}`) : `${env.trimEnd()}\n${envVar}=${mnemonic}\n`;
    writeFileSync(envFile, next);
    console.log(`Saved the ${role}'s 24 words to .env as ${envVar} (never commit .env).`);
  }
  console.log(`\n${role}:`);
  console.log(`  native  ${acc.cosmos}`);
  console.log(`  EVM     ${acc.evm}`);
  console.log("\nNext:");
  console.log(`  1. Faucet: https://dashboard.qorechain.io/faucet -> paste ${acc.cosmos}`);
  if (role === "employee") console.log("     (or: npm run qore -- send-qor 5 employee, from the employer)");
  console.log(`  2. npm run qore -- register ${role}`);
  if (role === "employer") {
    console.log("  3. Optional, for the web app: in QoreX, add an Ethereum (coin type 60) account from these");
    console.log("     24 words and switch QoreX to testnet. It then signs with the same ML-DSA-87 key.");
  }
}

// ------------------------------------------------------------------ status

async function status(roleArg?: string): Promise<void> {
  const role = asRole(roleArg);
  const acc = await account(role);
  console.log(`${role}`);
  console.log(`  native   ${acc.cosmos}`);
  console.log(`  EVM      ${acc.evm}`);

  const bank = await bankBalances(acc.cosmos);
  const qor = bank.find((b) => b.denom === "uqor")?.amount ?? "0";
  const fusdBank = bank.find((b) => b.denom === `erc20:${NET.fUSD}`)?.amount ?? "0";
  console.log(`  QOR      ${formatUnits(BigInt(qor), 6)}`);
  console.log(`  fUSD     ${formatUnits(BigInt(fusdBank), 6)} as bank coin (faucet form)`);
  try {
    const erc = await pub.readContract({ address: NET.fUSD, abi: ERC20_ABI, functionName: "balanceOf", args: [acc.evm as `0x${string}`] });
    console.log(`  fUSD     ${formatUnits(erc, 6)} as ERC-20 (usable by the payroll contract)`);
  } catch {
    /* the token may not answer; skip */
  }

  const pqc = await fetchPqcStatus({ rest: NET.rest, address: acc.cosmos });
  const mine = pqc.registered ? isRegisteredPqcKey(pqc, acc.pqc.publicKey) : false;
  const proven = pqc.possessionProven === undefined ? "" : pqc.possessionProven ? ", possession proven" : ", NOT proven";
  console.log(
    `  PQC key  ${pqc.registered ? (mine === false ? "registered, but NOT this key" : `ML-DSA-87 registered${proven}`) : `not registered (npm run qore -- register ${role})`}`,
  );
  const w = await evmWindowStatus({ rest: NET.rest, address: acc.cosmos });
  if (!w.found) console.log("  window   none");
  else {
    const scope = w.allowedTargets.length ? `, only to ${w.allowedTargets.join(", ")}` : ", any target";
    console.log(
      `  window   ${w.live ? "live" : "not usable"}: ${w.remainingBlocks} blocks, ${w.remainingTxs} txs, ${formatUnits(w.remainingValue, 6)} QOR left${scope}`,
    );
  }
}

// ---------------------------------------------------------------- register

async function register(roleArg?: string): Promise<void> {
  const role = asRole(roleArg);
  const acc = await account(role);
  const pqc = await fetchPqcStatus({ rest: NET.rest, address: acc.cosmos });
  if (pqc.registered) {
    console.log(`${role} ${acc.cosmos} already has a PQC key; nothing to do.`);
    return;
  }
  // The one message the chain accepts signed classically, with a proof of possession
  // (LatticePayroll refuses keys without one).
  const proofOfPossession = signProofOfPossession({ chainId: NET.chainId, account: acc.cosmos, keypair: acc.pqc });
  const msg = buildRegisterPqcKeyMsg(acc.cosmos, { pqcKeypair: acc.pqc, proofOfPossession });
  const hash = await broadcastNative(acc, "classical", [msg]);
  console.log(`registered ${role}'s ML-DSA-87 key: ${hash}`);
}

// ---------------------------------------------------------------- send-qor

async function sendQor(amount?: string, to?: string): Promise<void> {
  if (!amount) throw new Error("Usage: npm run qore -- send-qor <amount QOR> [employee|qor1...]");
  const from = await account("employer");
  const dest = !to || to === "employee" ? (await account("employee")).cosmos : to;
  const hash = await broadcastNative(from, "hybrid", [
    {
      typeUrl: "/cosmos.bank.v1beta1.MsgSend",
      value: { fromAddress: from.cosmos, toAddress: dest, amount: [{ denom: "uqor", amount: toBase(amount) }] },
    },
  ]);
  console.log(`sent ${amount} QOR to ${dest}`);
  console.log(`hybrid-signed (secp256k1 + ML-DSA-87) tx: ${hash}`);
  console.log(`check: ${NET.rest}/cosmos/tx/v1beta1/txs/${hash}  (look for pqc_hybrid_verify "verified")`);
}

// ------------------------------------------------------------------ window

async function window(kind?: string, roleArg?: string): Promise<void> {
  const role = asRole(roleArg);
  const acc = await account(role);
  if (kind !== "open" && kind !== "scoped") throw new Error("Usage: npm run qore -- window <open|scoped> [role]");

  let blocks = 600n;
  let maxTxs = 5n;
  let allowedTargets: string[] | undefined;
  if (kind === "scoped") {
    if (!hasDeployment()) throw new Error("Deploy first (npm run deploy); a scoped window needs the contract addresses.");
    const d = loadDeployment();
    allowedTargets = [d.payroll, d.token];
    blocks = BigInt(process.env.QORE_WINDOW_BLOCKS ?? "3000");
    maxTxs = BigInt(process.env.QORE_WINDOW_TXS ?? "25");
  }
  // Each admitted tx may consume value + gas limit x fee cap (1.5M gas at 250 gwei here).
  const perTx = evmWindowCost({ gas: 1_500_000n, maxFeePerGas: 250_000_000_000n });
  const maxValue = BigInt(process.env.QORE_WINDOW_MAX_UQOR ?? (perTx * maxTxs).toString());
  const msg = openEvmWindowMsg({ sender: acc.cosmos, blocks, maxTxs, maxValue, allowedTargets });
  const hash = await broadcastNative(acc, "hybrid", [msg]);
  console.log(`opened ${kind} EVM window for ${role}: ${hash}`);
  console.log(`  ${blocks} blocks, ${maxTxs} txs, ${formatUnits(maxValue, 6)} QOR of value + fees`);
  if (allowedTargets) console.log(`  only to: ${allowedTargets.join(", ")}`);
  console.log("  Wait ~10 s before the first EVM transaction (opening advanced the nonce).");
}

// ------------------------------------------------------------ convert-fusd

const MSG_CONVERT_COIN = "/cosmos.evm.erc20.v1.MsgConvertCoin";
interface ConvertCoin {
  coin: { denom: string; amount: string };
  receiver: string;
  sender: string;
}
const enc = new TextEncoder();
function varint(n: number): number[] {
  const out: number[] = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
  return out;
}
function lenField(no: number, bytes: Uint8Array): number[] {
  return [(no << 3) | 2, ...varint(bytes.length), ...bytes];
}
/** Minimal protobuf codec for cosmos.evm.erc20.v1.MsgConvertCoin (coin=1, receiver=2, sender=3). */
const ConvertCoinType = {
  encode(m: ConvertCoin) {
    const coin = Uint8Array.from([...lenField(1, enc.encode(m.coin.denom)), ...lenField(2, enc.encode(m.coin.amount))]);
    const bytes = Uint8Array.from([
      ...lenField(1, coin),
      ...lenField(2, enc.encode(m.receiver)),
      ...lenField(3, enc.encode(m.sender)),
    ]);
    return { finish: () => bytes };
  },
  decode(): ConvertCoin {
    throw new Error("decode not supported");
  },
  fromPartial(m: ConvertCoin): ConvertCoin {
    return m;
  },
};

async function convertFusd(amount?: string, roleArg?: string): Promise<void> {
  if (!amount) throw new Error("Usage: npm run qore -- convert-fusd <amount fUSD> [role]");
  const acc = await account(asRole(roleArg));
  const registry = qorechainRegistry([[MSG_CONVERT_COIN, ConvertCoinType as never]]);
  const value: ConvertCoin = {
    coin: { denom: `erc20:${NET.fUSD}`, amount: toBase(amount) }, // 6 decimals, like QOR
    receiver: acc.evm,
    sender: acc.cosmos,
  };
  const hash = await broadcastNative(acc, "hybrid", [{ typeUrl: MSG_CONVERT_COIN, value }], {
    registry,
    gas: "700000",
    feeUqor: "120000",
  });
  console.log(`converted ${amount} fUSD to ERC-20 for ${acc.evm}: ${hash}`);
}

// --------------------------------------------------------------------- main

const commands: Record<string, (...a: string[]) => Promise<void>> = {
  "new-account": newAccount,
  status,
  register,
  "send-qor": sendQor,
  window,
  "convert-fusd": convertFusd,
};
const [cmd = "status", ...args] = process.argv.slice(2);
const run = commands[cmd];
if (!run) {
  console.error(`Unknown command "${cmd}". Use: ${Object.keys(commands).join(" | ")}`);
  process.exit(1);
}
run(...args).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

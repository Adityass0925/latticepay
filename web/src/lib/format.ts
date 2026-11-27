import { BaseError, ContractFunctionRevertedError, formatUnits } from "viem";
import { classifyEvmWindowRejection } from "@qorechain/evm";

export const WAD = 10n ** 18n;

export function money(value: bigint, decimals: number, symbol: string, digits = 2): string {
  const n = Number(formatUnits(value, decimals));
  return `${n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${symbol}`;
}

export const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");

export function runway(seconds: bigint): string {
  if (seconds > 10n ** 30n) return "∞";
  const days = Number(seconds) / 86400;
  if (days >= 1) return `${days.toFixed(1)} days`;
  return `${(Number(seconds) / 3600).toFixed(1)} h`;
}

const WINDOW_REMEDY: Record<string, string> = {
  "no-pqc-key": "This account has no registered ML-DSA-87 key yet (npm run qore -- register).",
  "no-window": "No EVM window is open for this account. Approve the window QoreX proposes, or run npm run qore -- window scoped.",
  exhausted: "The EVM window ran out of blocks, transactions or value. Open a new one.",
  invalid: "The chain refused the window parameters.",
};

/** A short, human explanation of why a call or transaction failed. */
export function explain(e: unknown): string {
  const w = classifyEvmWindowRejection(e);
  if (w) return WINDOW_REMEDY[w] ?? w;
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError && r.data?.errorName) return r.data.errorName;
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}

const REASONS: Record<string, string> = {
  BadPqSignature: "the ML-DSA-87 signature does not match the signer's registered key",
  DailyLimitExceeded: "over the classical-key daily limit",
  InsufficientFreeBalance: "would touch employees' earned wages",
  NotEmployer: "only the employer's account may do this",
  Locked: "the payroll is in lockdown",
  PqKeyNotRegistered: "the signer has no ML-DSA-87 key on chain",
  PqKeyNotProven: "the signer's key has no proof of possession",
  SignatureExpired: "the signed authorisation expired",
};
export const reasonText = (name: string) => REASONS[name.replace(/\(.*$/, "")] ?? name;

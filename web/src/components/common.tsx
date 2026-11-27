import { useEffect, useState, type ReactNode } from "react";
import type { Abi, Address, Hash } from "viem";
import { useAccount, useWriteContract } from "wagmi";

import { EXPLORER, TESTNET_EVM_CHAIN_ID } from "../config";
import { WAD, explain, money } from "../lib/format";
import { usePublic, useRefreshPayroll } from "../lib/usePayroll";

/** Re-render every `ms` milliseconds (for streaming numbers). */
export function useNow(ms = 100): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** `base` plus what `rateWad` (base units x 1e18 per second) streamed since `since`. */
export function streamed(base: bigint, rateWad: bigint, since: number, now: number): bigint {
  return base + (rateWad * BigInt(Math.max(0, now - since))) / 1000n / WAD;
}

export function LiveAmount(props: { base: bigint; rateWad: bigint; since: number; decimals: number; symbol: string; digits?: number }) {
  const now = useNow(props.rateWad > 0n ? 100 : 60_000);
  return (
    <span className="mono">{money(streamed(props.base, props.rateWad, props.since, now), props.decimals, props.symbol, props.digits ?? 6)}</span>
  );
}

export function Card(props: { title?: ReactNode; badge?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${props.className ?? ""}`}>
      {(props.title || props.badge) && (
        <header className="card-head">
          <h3>{props.title}</h3>
          {props.badge}
        </header>
      )}
      {props.children}
    </section>
  );
}

export const PqBadge = () => <span className="badge badge-pq" title="Needs an ML-DSA-87 signature verified on chain">ML-DSA-87</span>;
export const ClassicalBadge = () => <span className="badge badge-classical" title="Classical secp256k1 key is enough">classical key</span>;

export function TxLink({ hash }: { hash: Hash }) {
  return (
    <a className="mono" href={EXPLORER} target="_blank" rel="noreferrer" title={`Explorer (set the network to Testnet) - tx ${hash}`}>
      {hash.slice(0, 10)}…
    </a>
  );
}

export interface SendState {
  busy?: string;
  ok?: string;
  err?: string;
  hash?: Hash;
}

export function Status({ s }: { s: SendState }) {
  if (s.busy) return <p className="status busy">⏳ {s.busy}… {s.hash && <TxLink hash={s.hash} />}</p>;
  if (s.err) return <p className="status bad">✖ {s.err}</p>;
  if (s.ok) return <p className="status ok">✔ {s.ok} {s.hash && <TxLink hash={s.hash} />}</p>;
  return null;
}

/** Simulate, send through the connected wallet (QoreX), wait, refresh. */
export function useSend() {
  const client = usePublic();
  const { address } = useAccount();
  const { writeContractAsync } = useWriteContract();
  const refresh = useRefreshPayroll();
  const [state, setState] = useState<SendState>({});

  async function send(
    label: string,
    req: { address: Address; abi: Abi | readonly unknown[]; functionName: string; args?: readonly unknown[] },
  ): Promise<boolean> {
    if (!address || !client) {
      setState({ err: "Connect QoreX first." });
      return false;
    }
    setState({ busy: label });
    try {
      const call = { ...req, abi: req.abi as Abi, args: req.args ?? [] };
      await client.simulateContract({ ...call, account: address } as never);
      const hash = await writeContractAsync({ ...call, chainId: TESTNET_EVM_CHAIN_ID } as never);
      setState({ busy: label, hash });
      const r = await client.waitForTransactionReceipt({ hash });
      setState(r.status === "success" ? { ok: label, hash } : { err: `${label}: reverted`, hash });
      refresh();
      return r.status === "success";
    } catch (e) {
      setState({ err: `${label}: ${explain(e)}` });
      return false;
    }
  }
  return { send, state, setState };
}

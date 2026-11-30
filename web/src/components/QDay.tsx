import { messagePqSignBytes, pqKeyFromSeed, pqSign } from "@qorechain/qoresign";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { parseUnits, toHex, type Address } from "viem";

import { latticePayrollAbi as abi } from "../abi";
import { DEPLOY_BLOCK, PAYROLL } from "../config";
import { explain, money, reasonText, short } from "../lib/format";
import { usePublic, type PayrollState } from "../lib/usePayroll";
import { Card } from "./common";

interface Attempt {
  label: string;
  fn: string;
  messageFn?: string;
  args: readonly unknown[];
}
interface Result {
  label: string;
  blocked: boolean;
  reason: string;
}

const GHOST: Address = "0x000000000000000000000000000000000000dEaD";

/**
 * Replays the Q-Day drill against the LIVE contract: the attacker sends from the
 * employer's address (they recovered its secp256k1 key) and signs with an
 * ML-DSA-87 key of their own. Every attempt is an eth_call; nothing is spent.
 */
export function QDaySimulator({ p }: { p: PayrollState }) {
  const client = usePublic();
  const [results, setResults] = useState<Result[]>();
  const [running, setRunning] = useState(false);

  async function run() {
    if (!client) return;
    setRunning(true);
    setResults([]);
    const seed = crypto.getRandomValues(new Uint8Array(32));
    const attackerKey = pqKeyFromSeed(seed); // a real ML-DSA-87 key - just not the employer's
    const block = await client.getBlock();
    const deadline = block.timestamp + 600n;
    const big = parseUnits("1000000", p.decimals);
    const victim = p.employees.find((e) => e.active)?.address;
    const attempts: Attempt[] = [
      { label: "Add a ghost employee on 1,000,000 / month", fn: "addEmployee", messageFn: "addEmployeeMessage", args: [GHOST, GHOST, big] },
      { label: "Drain the whole free treasury", fn: "treasuryWithdraw", messageFn: "treasuryWithdrawMessage", args: [GHOST, p.free > 0n ? p.free : 1n] },
      { label: "Raise the daily limit to 1,000,000", fn: "setDailyLimit", messageFn: "setDailyLimitMessage", args: [big] },
      ...(victim
        ? [{ label: `Redirect ${short(victim)}'s salary to the attacker`, fn: "changePayout", messageFn: "changePayoutMessage", args: [victim, GHOST] }]
        : []),
      ...(p.locked ? [{ label: "Lift the lockdown", fn: "unlock", messageFn: "unlockMessage", args: [] }] : []),
      {
        // One base unit over what is left today; show every decimal so it doesn't round to the allowed amount.
        label: `Withdraw ${money(p.remainingToday + 1n, p.decimals, p.symbol, p.decimals)} with the classical key (1 unit over today's allowance)`,
        fn: "withdrawWithinLimit",
        args: [GHOST, p.remainingToday + 1n],
      },
    ];
    const out: Result[] = [];
    for (const a of attempts) {
      let args = a.args;
      try {
        if (a.messageFn) {
          const text = (await client.readContract({ address: p.address, abi, functionName: a.messageFn, args: [...a.args, deadline] } as never)) as string;
          const forged = toHex(pqSign(attackerKey.secretKey, messagePqSignBytes(p.cosmosChainId, text)));
          args = [...a.args, deadline, forged];
        }
        await client.simulateContract({ address: p.address, abi, functionName: a.fn, args, account: p.employer } as never);
        out.push({ label: a.label, blocked: false, reason: "allowed" });
      } catch (e) {
        out.push({ label: a.label, blocked: true, reason: explain(e) });
      }
      setResults([...out]);
    }
    setRunning(false);
  }

  return (
    <div className="panel-grid">
      <Card title="Q-Day drill, live" className="span-2">
        <p>
          Imagine a quantum computer recovers the employer&apos;s secp256k1 private key. The attacker can now send transactions <i>as the employer</i>.
          This replays every move they would try against the deployed contract and QoreChain&apos;s real <code>pqcVerify</code> precompile. Each
          sensitive call carries a genuine ML-DSA-87 signature, made with the attacker&apos;s own post-quantum key, because they do not have the
          employer&apos;s.
        </p>
        <button className="btn btn-primary" onClick={run} disabled={running}>
          {running ? "Attacking…" : "Run the attack"}
        </button>
        {results && (
          <ul className="attack-list">
            {results.map((r) => (
              <li key={r.label} className={r.blocked ? "blocked" : "allowed"}>
                <span className="verdict">{r.blocked ? "BLOCKED" : "ALLOWED"}</span>
                <span>{r.label}</span>
                <span className="muted tiny">{r.blocked ? reasonText(r.reason) : ""}</span>
              </li>
            ))}
          </ul>
        )}
        {results && !running && (
          <p className="callout">
            Worst case: the attacker takes {money(p.remainingToday, p.decimals, p.symbol)} today, from the free balance only, and the employer can hit{" "}
            <b>Lockdown</b> to stop even that. Earned wages ({money(p.liabilities, p.decimals, p.symbol)}), salaries and payout addresses stay untouched.
          </p>
        )}
      </Card>
    </div>
  );
}

// ======================================================================= activity

const EVENT_TEXT: Record<string, (a: Record<string, unknown>, fmt: (v: bigint) => string) => string> = {
  Funded: (a, f) => `Funded ${f(a.amount as bigint)} by ${short(a.from as string)}`,
  EmployeeAdded: (a, f) => `Added ${short(a.employee as string)} at ${f(a.monthlySalary as bigint)}/month`,
  SalaryChanged: (a, f) => `Salary of ${short(a.employee as string)}: ${f(a.oldMonthlySalary as bigint)} → ${f(a.newMonthlySalary as bigint)}`,
  EmployeeRemoved: (a, f) => `Removed ${short(a.employee as string)} (still owed ${f(a.stillOwed as bigint)})`,
  PayoutChanged: (a) => `${short(a.employee as string)} moved payout to ${short(a.newPayout as string)}`,
  SalaryClaimed: (a, f) => `Paid ${f(a.amount as bigint)} to ${short(a.payout as string)}`,
  LimitedWithdrawal: (a, f) => `Classical-key withdrawal ${f(a.amount as bigint)}`,
  TreasuryWithdrawal: (a, f) => `Treasury withdrawal ${f(a.amount as bigint)} to ${short(a.to as string)}`,
  DailyLimitChanged: (a, f) => `Daily limit ${f(a.oldLimit as bigint)} → ${f(a.newLimit as bigint)}`,
  LockdownChanged: (a) => (a.locked ? "LOCKDOWN on" : "Lockdown lifted"),
  PqAuthorized: (a) => `ML-DSA-87 signature of ${short(a.signer as string)} verified on chain (nonce ${String(a.nonce)})`,
};

type Client = NonNullable<ReturnType<typeof usePublic>>;
const events = (client: Client, address: Address, fromBlock: bigint, toBlock: bigint) =>
  client.getContractEvents({ address, abi, fromBlock, toBlock });
type PayrollEvent = Awaited<ReturnType<typeof events>>[number];

/** The testnet RPC refuses eth_getLogs over more than 10,000 blocks (about 4 hours of blocks). */
const LOG_WINDOW = 9_999n;
const PARALLEL_WINDOWS = 8;
const FEED_SIZE = 30;

export function Activity({ p }: { p: PayrollState }) {
  const client = usePublic();
  // Newest-first events and the last block already scanned, so refreshes only read new blocks.
  const seen = useRef<{ upTo: bigint; logs: PayrollEvent[] } | null>(null);
  const { data, error, isLoading } = useQuery({
    queryKey: ["activity", PAYROLL],
    enabled: !!client,
    refetchInterval: 15_000,
    queryFn: async () => {
      const latest = await client!.getBlockNumber();
      const prev = seen.current;
      if (prev) {
        const fresh: PayrollEvent[] = [];
        for (let from = prev.upTo + 1n; from <= latest; from += LOG_WINDOW + 1n) {
          const to = from + LOG_WINDOW < latest ? from + LOG_WINDOW : latest;
          fresh.push(...(await events(client!, p.address, from, to)));
        }
        seen.current = { upTo: latest, logs: [...fresh.reverse(), ...prev.logs].slice(0, FEED_SIZE) };
        return seen.current.logs;
      }
      // First load: walk back from the latest block, several 10k-block windows at a time,
      // until the feed is full or the deployment block is reached.
      const found: PayrollEvent[] = [];
      let hi = latest;
      while (hi >= DEPLOY_BLOCK && found.length < FEED_SIZE) {
        const windows: [bigint, bigint][] = [];
        for (let k = 0; k < PARALLEL_WINDOWS && hi >= DEPLOY_BLOCK; k++) {
          const lo = hi - LOG_WINDOW > DEPLOY_BLOCK ? hi - LOG_WINDOW : DEPLOY_BLOCK;
          windows.push([lo, hi]);
          hi = lo - 1n;
        }
        const batches = await Promise.all(windows.map(([lo, h]) => events(client!, p.address, lo, h)));
        for (const b of batches) found.push(...b.reverse()); // windows are newest-first
      }
      seen.current = { upTo: latest, logs: found.slice(0, FEED_SIZE) };
      return seen.current.logs;
    },
  });
  const fmt = (v: bigint) => money(v, p.decimals, p.symbol);
  return (
    <Card title="On-chain activity">
      {error && <p className="muted tiny">Activity unavailable: {explain(error)}</p>}
      {isLoading && <p className="muted tiny">Reading the contract&apos;s history on chain…</p>}
      {!isLoading && !data?.length && !error && <p className="muted tiny">No events yet.</p>}
      <ul className="feed">
        {data?.map((l) => (
          <li key={`${l.transactionHash}-${l.logIndex}`} className={l.eventName === "PqAuthorized" ? "pq" : ""}>
            <span>{EVENT_TEXT[l.eventName]?.(l.args as Record<string, unknown>, fmt) ?? l.eventName}</span>
            <span className="muted tiny mono">#{l.blockNumber?.toString()}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// =================================================================== how it works

export function HowItWorks() {
  const rows: [string, string, string][] = [
    ["Fund the payroll", "anyone", "approve + fund"],
    ["Claim earned salary", "anyone (relayer friendly)", "always paid to the employee's own payout address"],
    ["Withdraw up to the daily limit", "employer's classical key", "bounded: the most a stolen key can take"],
    ["Lockdown", "employer's classical key", "only makes things safer"],
    ["Add / change / remove employees", "employer's account + ML-DSA-87 key", "hybrid: both keys, verified on chain"],
    ["Treasury withdrawal (any size)", "employer's account + ML-DSA-87 key", "free balance only, never earned wages"],
    ["Change the daily limit, lift lockdown", "employer's account + ML-DSA-87 key", "hybrid: both keys, verified on chain"],
    ["Change where an employee is paid", "that employee's ML-DSA-87 key", "anyone may relay it; stops payroll-diversion fraud"],
  ];
  return (
    <div className="panel-grid">
      <Card title="Who can do what" className="span-2">
        <table className="table">
          <thead>
            <tr>
              <th>Action</th>
              <th>Authorised by</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([a, b, c]) => (
              <tr key={a}>
                <td>{a}</td>
                <td>{b.includes("ML-DSA") ? <span className="badge badge-pq">{b}</span> : b}</td>
                <td className="muted">{c}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="Three layers of post-quantum defence" className="span-2">
        <ol className="layers">
          <li>
            <b>Chain:</b> every QoreChain account registers an ML-DSA-87 key, and EVM transactions only pass through a bounded <i>EVM window</i>{" "}
            opened with a hybrid (secp256k1 + ML-DSA-87) signature, scoped to the payroll and token contracts.
          </li>
          <li>
            <b>Contract:</b> every sensitive action carries an ML-DSA-87 signature over a human-readable, nonce-bound, expiring message. The contract
            reads the signer&apos;s registered key from the <code>pqcKeyStatus</code> precompile and verifies with <code>pqcVerify</code>. No key is
            stored in the contract, so key rotation just works. Employer actions must also come from the employer&apos;s account, so they are hybrid
            like QoreChain&apos;s own transactions.
          </li>
          <li>
            <b>Money rules:</b> salaries stream every second; earned wages are ring-fenced from the employer; the classical key alone is capped per day
            and can be frozen instantly.
          </li>
        </ol>
      </Card>
    </div>
  );
}

import { useState } from "react";
import { erc20Abi, isAddress, parseUnits, type Address } from "viem";
import { useAccount, useReadContract } from "wagmi";

import { latticePayrollAbi as abi } from "../abi";
import { TESTNET_EVM_CHAIN_ID } from "../config";
import { money, short } from "../lib/format";
import type { PayrollState } from "../lib/usePayroll";
import { Card, ClassicalBadge, LiveAmount, PqBadge, Status, useSend } from "./common";
import type { PqRequest } from "./PqSignDialog";

type Ask = (r: PqRequest) => void;

const parse = (v: string, decimals: number): bigint | undefined => {
  try {
    const n = parseUnits(v.trim(), decimals);
    return n > 0n ? n : undefined;
  } catch {
    return undefined;
  }
};

// ======================================================================= employer

export function EmployerPanel({ p, ask }: { p: PayrollState; ask: Ask }) {
  const { address } = useAccount();
  const isEmployer = address?.toLowerCase() === p.employer.toLowerCase();
  const { send, state } = useSend();

  const [fundAmt, setFundAmt] = useState("1000");
  const [emp, setEmp] = useState("");
  const [payout, setPayout] = useState("");
  const [salary, setSalary] = useState("3000");
  const [wAmt, setWAmt] = useState("100");
  const [tAmt, setTAmt] = useState("");
  const [limit, setLimit] = useState("");

  const { data: myBalance } = useReadContract({
    address: p.token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: TESTNET_EVM_CHAIN_ID,
    query: { enabled: !!address, refetchInterval: 10_000 },
  });
  const { data: allowance } = useReadContract({
    address: p.token,
    abi: erc20Abi,
    functionName: "allowance",
    args: address ? [address, p.address] : undefined,
    chainId: TESTNET_EVM_CHAIN_ID,
    query: { enabled: !!address, refetchInterval: 10_000 },
  });

  async function fund() {
    const v = parse(fundAmt, p.decimals);
    if (!v) return;
    if ((allowance ?? 0n) < v) {
      const ok = await send(`Approve ${fundAmt} ${p.symbol}`, { address: p.token, abi: erc20Abi, functionName: "approve", args: [p.address, v] });
      if (!ok) return;
    }
    await send(`Fund ${fundAmt} ${p.symbol}`, { address: p.address, abi, functionName: "fund", args: [v] });
  }

  const employerAsk = (title: string, messageFn: string, fn: string, args: readonly unknown[]) =>
    ask({ title, signer: p.employer, signerRole: "employer", messageFn, fn, args });

  const salaryV = parse(salary, p.decimals);
  const tV = parse(tAmt, p.decimals);
  const limitV = parse(limit, p.decimals);
  const wV = parse(wAmt, p.decimals);

  return (
    <div className="panel-grid">
      {!isEmployer && (
        <div className="notice">
          You are viewing as {address ? short(address) : "a visitor"}. The employer is <span className="mono">{short(p.employer)}</span>. Anyone can
          fund and pay out earned salary. Employer actions are hybrid: they must come from the employer&apos;s account AND carry its ML-DSA-87
          signature.
        </div>
      )}

      <Card title="Team" badge={<PqBadge />} className="span-2">
        <table className="table">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Monthly</th>
              <th>Earned, unclaimed</th>
              <th>Paid to</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {p.employees.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  No one on the payroll yet. Add your first employee below.
                </td>
              </tr>
            )}
            {p.employees.map((e) => (
              <tr key={e.address} className={e.active ? "" : "inactive"}>
                <td className="mono">
                  {short(e.address)} {!e.active && <span className="badge">removed</span>}
                </td>
                <td>{money(e.monthlySalary, p.decimals, p.symbol)}</td>
                <td>
                  <LiveAmount base={e.owed} rateWad={e.ratePerSecondWad} since={p.fetchedAt} decimals={p.decimals} symbol={p.symbol} />
                </td>
                <td className="mono">{e.payout.toLowerCase() === e.address.toLowerCase() ? "self" : short(e.payout)}</td>
                <td className="actions">
                  <button className="btn btn-small" onClick={() => send(`Pay ${short(e.address)}`, { address: p.address, abi, functionName: "claim", args: [e.address] })}>
                    Pay now
                  </button>
                  {e.active && (
                    <>
                      <button
                        className="btn btn-small btn-ghost"
                        disabled={!isEmployer}
                        onClick={() => {
                          const v = parse(prompt(`New monthly salary in ${p.symbol}`) ?? "", p.decimals);
                          if (v) employerAsk(`Change salary of ${short(e.address)}`, "setSalaryMessage", "setSalary", [e.address, v]);
                        }}
                      >
                        Salary
                      </button>
                      <button
                        className="btn btn-small btn-ghost"
                        disabled={!isEmployer}
                        onClick={() => employerAsk(`Remove ${short(e.address)}`, "removeEmployeeMessage", "removeEmployee", [e.address])}
                      >
                        Remove
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <h4>Add an employee</h4>
        <div className="form-row">
          <input className="input mono" placeholder="Employee 0x address" value={emp} onChange={(e) => setEmp(e.target.value)} />
          <input className="input mono" placeholder="Payout 0x (default: same)" value={payout} onChange={(e) => setPayout(e.target.value)} />
          <input className="input" placeholder={`Monthly ${p.symbol}`} value={salary} onChange={(e) => setSalary(e.target.value)} />
          <button
            className="btn btn-primary"
            disabled={!isEmployer || !isAddress(emp) || (payout !== "" && !isAddress(payout)) || !salaryV}
            onClick={() =>
              employerAsk("Add employee", "addEmployeeMessage", "addEmployee", [emp as Address, (payout || emp) as Address, salaryV!])
            }
          >
            Add with ML-DSA-87
          </button>
        </div>
      </Card>

      <Card title="Fund the payroll" badge={<span className="badge">anyone</span>}>
        <p className="muted tiny">Your wallet: {myBalance !== undefined ? money(myBalance, p.decimals, p.symbol) : "connect QoreX"}</p>
        <div className="form-row">
          <input className="input" value={fundAmt} onChange={(e) => setFundAmt(e.target.value)} />
          <button className="btn btn-primary" disabled={!parse(fundAmt, p.decimals)} onClick={fund}>
            Approve &amp; fund
          </button>
        </div>
      </Card>

      <Card title="Daily allowance" badge={<ClassicalBadge />}>
        <p className="muted tiny">
          The only money the classical key alone can move: {money(p.remainingToday, p.decimals, p.symbol)} left today of{" "}
          {money(p.dailyLimit, p.decimals, p.symbol)}, from the free balance only.
        </p>
        <div className="form-row">
          <input className="input" value={wAmt} onChange={(e) => setWAmt(e.target.value)} />
          <button
            className="btn"
            disabled={!isEmployer || !wV || p.locked}
            onClick={() => send(`Withdraw ${wAmt} ${p.symbol}`, { address: p.address, abi, functionName: "withdrawWithinLimit", args: [address!, wV!] })}
          >
            Withdraw
          </button>
          <button className="btn btn-danger" disabled={!isEmployer || p.locked} onClick={() => send("Lockdown", { address: p.address, abi, functionName: "lockdown", args: [] })}>
            Lockdown
          </button>
        </div>
      </Card>

      <Card title="Treasury controls" badge={<PqBadge />} className="span-2">
        <div className="form-row">
          <input className="input" placeholder={`Amount ${p.symbol} (free: ${money(p.free, p.decimals, p.symbol)})`} value={tAmt} onChange={(e) => setTAmt(e.target.value)} />
          <button
            className="btn"
            disabled={!isEmployer || !tV}
            onClick={() => employerAsk("Treasury withdrawal", "treasuryWithdrawMessage", "treasuryWithdraw", [address!, tV!])}
          >
            Withdraw to my wallet
          </button>
        </div>
        <div className="form-row">
          <input className="input" placeholder={`New daily limit ${p.symbol}`} value={limit} onChange={(e) => setLimit(e.target.value)} />
          <button className="btn" disabled={!isEmployer || !limitV} onClick={() => employerAsk("Change daily limit", "setDailyLimitMessage", "setDailyLimit", [limitV!])}>
            Set daily limit
          </button>
          <button className="btn" disabled={!isEmployer || !p.locked} onClick={() => employerAsk("Lift lockdown", "unlockMessage", "unlock", [])}>
            Lift lockdown
          </button>
        </div>
      </Card>

      <div className="span-2">
        <Status s={state} />
      </div>
    </div>
  );
}

// ======================================================================= employee

export function EmployeePanel({ p, ask }: { p: PayrollState; ask: Ask }) {
  const { address } = useAccount();
  const known = p.employees.find((e) => e.address.toLowerCase() === address?.toLowerCase());
  const [view, setView] = useState<string>("");
  const selected =
    p.employees.find((e) => e.address.toLowerCase() === view.toLowerCase()) ?? known ?? (p.employees.length ? p.employees[0] : undefined);
  const [newPayout, setNewPayout] = useState("");
  const { send, state } = useSend();

  if (!selected)
    return (
      <Card title="Employee view">
        <p className="muted">No employees yet. The employer adds them from the Employer tab.</p>
      </Card>
    );

  const isSelf = selected.address.toLowerCase() === address?.toLowerCase();
  const perDay = (selected.monthlySalary * 1n) / 30n;

  return (
    <div className="panel-grid">
      <Card title="My salary, streaming" className="span-2 hero-card">
        <div className="row wrap between">
          <select className="input mono" value={selected.address} onChange={(e) => setView(e.target.value)}>
            {p.employees.map((e) => (
              <option key={e.address} value={e.address}>
                {e.address}
                {e.address.toLowerCase() === address?.toLowerCase() ? " (you)" : ""}
              </option>
            ))}
          </select>
          {selected.active ? <span className="badge badge-live">● streaming</span> : <span className="badge">stream stopped</span>}
        </div>
        <div className="bignum">
          <LiveAmount base={selected.owed} rateWad={selected.ratePerSecondWad} since={p.fetchedAt} decimals={p.decimals} symbol={p.symbol} />
        </div>
        <p className="muted">
          earned and not yet paid · {money(selected.monthlySalary, p.decimals, p.symbol)} / month ≈ {money(perDay, p.decimals, p.symbol)} / day, accrued
          every second
        </p>
        <div className="row wrap">
          <button className="btn btn-primary" onClick={() => send("Claim salary", { address: p.address, abi, functionName: "claim", args: [selected.address] })}>
            Claim to payout address
          </button>
          <span className="muted tiny">
            Paid to <span className="mono">{selected.payout}</span>. Earned wages are ring-fenced: the employer can never withdraw them.
          </span>
        </div>
        <Status s={state} />
      </Card>

      <Card title="Change where I get paid" badge={<PqBadge />} className="span-2">
        <p className="muted tiny">
          Payroll-diversion fraud (an attacker redirecting a salary) is one of the most common payroll scams. Here the payout address can only be
          changed with <b>your own</b> ML-DSA-87 signature: not by the employer, and not by someone who stole or quantum-cracked your classical key.
          {!isSelf && " (You are viewing someone else's record: they must sign.)"}
        </p>
        <div className="form-row">
          <input className="input mono" placeholder="New payout 0x address" value={newPayout} onChange={(e) => setNewPayout(e.target.value)} />
          <button
            className="btn btn-primary"
            disabled={!isAddress(newPayout)}
            onClick={() =>
              ask({
                title: "Change payout address",
                signer: selected.address,
                signerRole: "employee",
                messageFn: "changePayoutMessage",
                fn: "changePayout",
                args: [selected.address, newPayout as Address],
              })
            }
          >
            Sign &amp; change
          </button>
        </div>
      </Card>
    </div>
  );
}

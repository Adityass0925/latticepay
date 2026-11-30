import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";

import { FAUCET, PAYROLL, TESTNET_EVM_CHAIN_ID } from "./config";
import { money, runway, short } from "./lib/format";
import { usePayroll, type PayrollState } from "./lib/usePayroll";
import { streamed, useNow } from "./components/common";
import { EmployeePanel, EmployerPanel } from "./components/Panels";
import { PqSignDialog, type PqRequest } from "./components/PqSignDialog";
import { Activity, HowItWorks, QDaySimulator } from "./components/QDay";

type Tab = "employer" | "employee" | "qday" | "how";
const TABS: Tab[] = ["employer", "employee", "qday", "how"];

/** The tab named in the URL hash (e.g. /#qday), so any tab can be linked to directly. */
function tabFromHash(): Tab {
  const h = window.location.hash.slice(1) as Tab;
  return TABS.includes(h) ? h : "employer";
}

function Stats({ p }: { p: PayrollState }) {
  const now = useNow(250);
  const liabilities = streamed(p.liabilities, p.totalRateWad, p.fetchedAt, now);
  const free = p.balance > liabilities ? p.balance - liabilities : 0n;
  const perMonth = (p.totalRateWad * 30n * 86400n) / 10n ** 18n;
  const f = (v: bigint, d = 2) => money(v, p.decimals, p.symbol, d);
  return (
    <div className="stats">
      <div className="stat">
        <span className="stat-label">Treasury</span>
        <span className="stat-value">{f(p.balance)}</span>
      </div>
      <div className="stat">
        <span className="stat-label">Earned wages · ring-fenced</span>
        <span className="stat-value mono">{f(liabilities, 4)}</span>
      </div>
      <div className="stat">
        <span className="stat-label">Free balance</span>
        <span className="stat-value mono">{f(free, 4)}</span>
      </div>
      <div className="stat">
        <span className="stat-label">Payroll / month · runway</span>
        <span className="stat-value">
          {f(perMonth, 0)} · {runway(p.runway)}
        </span>
      </div>
      <div className={`stat ${p.locked ? "stat-alert" : ""}`}>
        <span className="stat-label">Classical key today</span>
        <span className="stat-value">{p.locked ? "LOCKED" : `${f(p.remainingToday, 0)} left`}</span>
      </div>
    </div>
  );
}

function Setup() {
  const [addr, setAddr] = useState("");
  return (
    <section className="card setup">
      <h3>No payroll deployed yet</h3>
      <ol>
        <li>
          In <code>contracts/</code>: <code>npm run qore -- new-account employer</code>, get test QOR from the <a href={FAUCET}>faucet</a>, then{" "}
          <code>npm run qore -- register</code>
        </li>
        <li>
          <code>npm run qore -- window open</code> then <code>npm run deploy</code> (writes <code>web/src/deployment.json</code>)
        </li>
        <li>Reload this page.</li>
      </ol>
      <p className="muted">Or open an existing payroll:</p>
      <div className="form-row">
        <input className="input mono" placeholder="0x payroll address" value={addr} onChange={(e) => setAddr(e.target.value)} />
        <button className="btn btn-primary" onClick={() => (window.location.search = `?payroll=${addr.trim()}`)}>
          Open
        </button>
      </div>
    </section>
  );
}

export function App() {
  const { chainId, isConnected } = useAccount();
  const { data: p, error, isLoading } = usePayroll();
  const [tab, setTabState] = useState<Tab>(tabFromHash);
  const [pq, setPq] = useState<PqRequest | null>(null);
  const setTab = (t: Tab) => {
    setTabState(t);
    window.history.replaceState(null, "", `#${t}`);
  };
  useEffect(() => {
    const onHash = () => setTabState(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden>
            ◆
          </span>
          <div>
            <b>LatticePay</b>
            <span className="muted tiny">quantum-safe payroll</span>
          </div>
        </div>
        <div className="row">
          <span className="pill">QoreChain testnet · diana</span>
          <ConnectButton chainStatus="none" showBalance={false} />
        </div>
      </header>

      <section className="hero">
        <h1>
          Payroll that survives <span className="grad">Q-Day</span>.
        </h1>
        <p className="lede">
          Stream stablecoin salaries by the second. Every action that could steal money (adding staff, changing pay, moving the treasury, redirecting
          a paycheck) needs a post-quantum <b>ML-DSA-87</b> signature, verified on chain by QoreChain.
        </p>
        {isConnected && chainId !== TESTNET_EVM_CHAIN_ID && (
          <p className="notice">
            Switch QoreX to the testnet: in the extension popup, tap the version number at the bottom seven times to show Developer mode, then
            tap Switch to testnet (diana).
          </p>
        )}
      </section>

      {!PAYROLL && <Setup />}
      {PAYROLL && isLoading && <p className="muted center">Reading the payroll on chain…</p>}
      {PAYROLL && error && <p className="notice">Could not read payroll {short(PAYROLL)}: {error.message}</p>}

      {p && (
        <>
          <Stats p={p} />
          <nav className="tabs">
            {(
              [
                ["employer", "Employer"],
                ["employee", "Employee"],
                ["qday", "Q-Day drill"],
                ["how", "How it works"],
              ] as [Tab, string][]
            ).map(([t, label]) => (
              <button key={t} className={`tab ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
                {label}
              </button>
            ))}
          </nav>
          <main className="layout">
            <div>
              {tab === "employer" && <EmployerPanel p={p} ask={setPq} />}
              {tab === "employee" && <EmployeePanel p={p} ask={setPq} />}
              {tab === "qday" && <QDaySimulator p={p} />}
              {tab === "how" && <HowItWorks />}
            </div>
            <aside>
              <Activity p={p} />
              <section className="card">
                <h3>Contract</h3>
                <p className="mono tiny break">{p.address}</p>
                <p className="muted tiny">
                  Token {p.symbol} <span className="mono">{short(p.token)}</span> · employer <span className="mono">{short(p.employer)}</span>
                </p>
              </section>
            </aside>
          </main>
          {pq && <PqSignDialog req={pq} payroll={p} onClose={() => setPq(null)} />}
        </>
      )}

      <footer className="footer muted tiny">
        Built for QoreChain Build Before Q-Day · Apache-2.0 · testnet only, no real funds
      </footer>
    </div>
  );
}

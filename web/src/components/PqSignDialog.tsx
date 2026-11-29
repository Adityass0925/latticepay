import { useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { useAccount } from "wagmi";

import { latticePayrollAbi as abi } from "../abi";
import { explain, short } from "../lib/format";
import { cliSignCommand, hasQorex, signWithQorex, verifyAgainstRegisteredKey } from "../lib/pq";
import { usePublic, type PayrollState } from "../lib/usePayroll";
import { Status, useSend } from "./common";

export interface PqRequest {
  title: string;
  /** Whose registered ML-DSA-87 key must sign. */
  signer: Address;
  signerRole: "employer" | "employee";
  /** Contract view function that returns the text to sign (args..., deadline). */
  messageFn: string;
  /** Contract function to call (args..., deadline, signature). */
  fn: string;
  args: readonly unknown[];
}

type Verify = { state: "idle" | "checking" | "ok" | "bad"; reason?: string };

export function PqSignDialog({ req, payroll, onClose }: { req: PqRequest; payroll: PayrollState; onClose: () => void }) {
  const client = usePublic();
  const { address } = useAccount();
  const { send, state } = useSend();
  const [text, setText] = useState<string>();
  const [deadline, setDeadline] = useState<bigint>();
  const [sig, setSig] = useState<string>("");
  const [verify, setVerify] = useState<Verify>({ state: "idle" });
  const [err, setErr] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [done, setDone] = useState(false);

  // 1. Build the exact text on chain (it embeds the signer's current nonce and a deadline).
  useEffect(() => {
    if (!client) return;
    (async () => {
      try {
        const block = await client.getBlock();
        const d = block.timestamp + 15n * 60n;
        const t = (await client.readContract({
          address: payroll.address,
          abi,
          functionName: req.messageFn,
          args: [...req.args, d],
        } as never)) as string;
        setDeadline(d);
        setText(t);
      } catch (e) {
        setErr(explain(e));
      }
    })();
  }, [client, payroll.address, req]);

  // 2. Whenever a signature is present, check it against the key registered on chain.
  useEffect(() => {
    const s = sig.trim();
    if (!client || !text || !/^0x[0-9a-fA-F]{9254}$/.test(s)) {
      setVerify({ state: s ? "bad" : "idle", reason: s ? "Expecting a 0x-prefixed 4627-byte ML-DSA-87 signature." : undefined });
      return;
    }
    setVerify({ state: "checking" });
    verifyAgainstRegisteredKey(client, payroll.cosmosChainId, req.signer, text, s as Hex)
      .then((r) => setVerify({ state: r.ok ? "ok" : "bad", reason: r.reason }))
      .catch((e) => setVerify({ state: "bad", reason: explain(e) }));
  }, [sig, text, client, payroll.cosmosChainId, req.signer]);

  async function qorexSign() {
    if (!text) return;
    setErr(undefined);
    try {
      setSig(await signWithQorex(payroll.cosmosChainId, req.signer, text));
    } catch (e) {
      setErr(`QoreX: ${explain(e)}`);
    }
  }

  async function submit() {
    if (!deadline) return;
    const ok = await send(req.title, {
      address: payroll.address,
      abi,
      functionName: req.fn,
      args: [...req.args, deadline, sig.trim() as Hex],
    });
    if (ok) setDone(true);
  }

  const cmd = text ? cliSignCommand(req.signerRole, text) : "";
  const canQorexSign = hasQorex() && address?.toLowerCase() === req.signer.toLowerCase();
  // Employer actions are hybrid: the contract also requires msg.sender == employer.
  // An employee's signed payout change may be relayed by any account.
  const isHybrid = req.signerRole === "employer";
  const wrongSender = isHybrid && !!address && address.toLowerCase() !== req.signer.toLowerCase();

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={req.title}>
        <header className="modal-head">
          <div>
            <span className="badge badge-pq">ML-DSA-87</span>
            <h2>{req.title}</h2>
            <p className="muted">
              Needs the post-quantum signature of the <b>{req.signerRole}</b> ({short(req.signer)}), verified on chain by QoreChain&apos;s{" "}
              <code>pqcVerify</code> precompile against the key registered for that account.
            </p>
          </div>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        <h4>1 · What the key signs</h4>
        {text ? <pre className="signtext">{text}</pre> : <p className="muted">{err ?? "Building the message on chain…"}</p>}
        <p className="tiny muted">
          Signed bytes: <code>qorechain-msg-v1|{payroll.cosmosChainId}|</code> + this text (QoreSign message domain). The nonce makes it single-use;
          it expires in 15 minutes.
        </p>

        <h4>2 · Sign it</h4>
        <div className="row wrap">
          <button className="btn btn-primary" disabled={!text || !canQorexSign} onClick={qorexSign}>
            Sign with QoreX
          </button>
          {!canQorexSign && (
            <span className="tiny muted">
              {hasQorex() ? `Connect QoreX as the ${req.signerRole} (${short(req.signer)}) to sign in the wallet,` : "QoreX not detected,"} or use the CLI:
            </span>
          )}
        </div>
        {text && (
          <div className="cli">
            <code className="mono">{cmd.length > 120 ? `${cmd.slice(0, 117)}…` : cmd}</code>
            <button
              className="btn btn-ghost"
              onClick={() => {
                void navigator.clipboard.writeText(cmd);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy command"}
            </button>
          </div>
        )}
        <textarea
          className="input mono sig"
          placeholder="0x… ML-DSA-87 signature (4627 bytes)"
          value={sig}
          onChange={(e) => setSig(e.target.value)}
          rows={3}
        />
        <p className={`status ${verify.state === "ok" ? "ok" : verify.state === "bad" ? "bad" : ""}`}>
          {verify.state === "ok" && "✔ Matches the ML-DSA-87 key registered on chain for the signer."}
          {verify.state === "checking" && "Checking against the registered key…"}
          {verify.state === "bad" && `✖ ${verify.reason}`}
        </p>
        {err && <p className="status bad">✖ {err}</p>}

        <h4>3 · Submit</h4>
        <p className="tiny muted">
          {isHybrid
            ? `Employer actions are hybrid: the transaction must come from the employer's account (${short(req.signer)}) and carry this ML-DSA-87 signature.`
            : "Anyone may submit the employee's signed authorisation: the connected wallet only pays the gas."}
        </p>
        {wrongSender && <p className="status bad">✖ Connect QoreX as the employer ({short(req.signer)}) to submit this.</p>}
        <div className="row">
          {done ? (
            <button className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          ) : (
            <button className="btn btn-primary" disabled={verify.state !== "ok" || !address || wrongSender || !!state.busy} onClick={submit}>
              {address ? "Submit transaction" : "Connect QoreX to submit"}
            </button>
          )}
        </div>
        <Status s={state} />
      </div>
    </div>
  );
}

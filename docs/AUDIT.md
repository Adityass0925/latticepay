# Two-stage QCAI audit

LatticePayroll was reviewed with QoreChain's AI **Contract Auditor** (QCAIA) in two stages: audit the first draft, fix every finding with a
test, audit the final contract. An automated audit does not replace a human audit before mainnet.

Files:

- Stage 1 input: [`audit/LatticePayroll_v0_draft.sol`](audit/LatticePayroll_v0_draft.sol), the first complete draft
- Stage 2 input: [`../contracts/contracts/LatticePayroll.sol`](../contracts/contracts/LatticePayroll.sol), the final contract
- Reports: `audit/stage1-report.pdf`, `audit/stage2-report.pdf` (exported from the dashboard)

## How to run it

1. Sign in at [dashboard.qorechain.io](https://dashboard.qorechain.io) and open **AI Audit**.
2. Blockchain: **Ethereum (EVM/Solidity)** (the QoreChain setting is for CosmWasm contracts).
3. Paste the contract source. It imports OpenZeppelin and `IQorePqc`: if the auditor asks, paste the interface from
   `contracts/contracts/interfaces/IQorePqc.sol` above the contract.
4. Run, confirm, then **Export PDF** into `docs/audit/`.

The first audit each UTC day is free; extra audits on testnet cost test QOR.

## Stage 1: draft

_Date: 29 Nov 2026 · Score: **85 / 100** · Risk: MEDIUM · Quantum readiness: not scored for this setting · Findings: 4 (1 high, 1 medium,
1 low, 1 info) · Report: [`audit/stage1-report.pdf`](audit/stage1-report.pdf)_

Input: `IQorePqc.sol` followed by `LatticePayroll_v0_draft.sol`, pasted as one file (line numbers in the report count from the top of that
paste).

| # | Severity | Finding | Assessment | Fix | Test |
|---|---|---|---|---|---|
| 1 | High | Missing access control on `setDailyLimit` and `unlock` | Not exploitable in the draft: both call `_authorize(employer, …)`, so they already need the employer's ML-DSA-87 signature, checked on chain by `pqcVerify` against the key from `pqcKeyStatus`. Anyone could only *relay* a signature the employer made. We still took the hint as defence in depth. | Every employer action (`addEmployee`, `setSalary`, `removeEmployee`, `treasuryWithdraw`, `setDailyLimit`, `unlock`) is now `onlyEmployer` **and** PQ-signed: hybrid, like QoreChain's own transactions, so it stays safe while either secp256k1 or ML-DSA-87 holds. `changePayout` stays relayable on purpose (the employee's own ML-DSA-87 signature, no gas needed). | `employer actions are hybrid: the employer's account AND its ML-DSA-87 signature`; `lets anyone relay an employee's PQ-signed payout change` |
| 2 | Medium | Potential overflow / division by zero in `_ceilDiv` | False positive: `_ceilDiv` was internal and only ever called with the constant `WAD = 1e18`, and `(a - 1) / b + 1` cannot overflow for `a ≥ 1`. Solidity 0.8 would revert on a zero divisor anyway. | Replaced with OpenZeppelin's audited `Math.ceilDiv`, which reverts explicitly on a zero divisor. | `rounds earned wages UP when ring-fencing them, and zero stays zero` |
| 3 | Low | Front-running in `claim` | By design: `claim(employee)` pays exactly what the employee has earned, always to the payout address the employee chose with their own ML-DSA-87 key. The caller chooses neither the amount nor the recipient, so jumping ahead gains nothing. That is what makes it relayer friendly. | Documented in the NatSpec. | `front-running a claim gains the caller nothing` |
| 4 | Info | Unbounded `_employeeList` | No function loops over the list on chain (`employeeCount` / `employeeAt` are index lookups for the dashboard), so its length cannot make any call run out of gas. It only grows through an employer-signed `addEmployee`, and a returning employee is not pushed twice. | Documented in the NatSpec; no cap needed. | n/a |

The fixed contract was redeployed the same day (see the README) after `npm test` passed with 22 tests. The pre-audit deployment was retired
with a PQ-signed `removeEmployee` and `treasuryWithdraw`.

## Stage 2: final

_Date: TODO · Score: TODO / 100 · Risk: TODO · Findings: TODO_

Every Stage 1 finding is either fixed with a test, or explained below.

| # | Finding | Status / explanation |
|---|---|---|
| | | |

## Post-quantum design (why "quantum readiness" shows "Not scored")

For Solidity the auditor's quantum-readiness rating shows "Not scored". That is expected: on the EVM, the ML-DSA-87 check is done by the chain
through precompiles, not by Solidity code:

- `pqcKeyStatus(signer)` (`0x…0a02`): the contract requires the key to be registered, to be ML-DSA-87 (algorithm id 1) and to carry a proof of
  possession. No key is stored in the contract, so a rotated key is picked up automatically.
- `pqcVerify(pubkey, signature, message)` (`0x…0a01`) verifies the 4627-byte ML-DSA-87 signature over
  `"qorechain-msg-v1|" + cosmosChainId + "|" + text`.
- The text binds an action tag, the payroll address, both chain ids, the signer, a per-signer nonce, a deadline (at most 24 h ahead) and every
  argument. A signature works once, on one contract, on one chain.

## Design decisions reviewed before Stage 1

| Topic | Decision |
|---|---|
| Reentrancy | `nonReentrant` on every function that moves tokens; state is updated and events emitted before transfers; SafeERC20. |
| Replay | per-signer nonce + deadline + contract address + chain ids in every signed message. |
| Precompile inactive | a high-level call to an address without code returns empty data, and ABI decoding of `bool` then reverts: no silent success. |
| Employer insolvency | the employer can only withdraw `balance - earned wages`; claims pay what is available and keep the rest owed. |
| Rounding | rates are stored ×1e18; liabilities are tracked exactly in the same unit and rounded **up** when protecting wages. |
| Classical key compromise | bounded by the daily limit and the free balance; `lockdown` freezes it; only ML-DSA-87 can lift it. |
| Payroll diversion | `changePayout` needs the **employee's** own ML-DSA-87 signature; the employer cannot redirect wages. |
| Fee-on-transfer tokens | `fund` records the balance difference. |

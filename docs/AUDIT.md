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

_Date: 30 Nov 2026 · Score: **82 / 100** · Risk: MEDIUM · Quantum readiness: not scored for this setting · Findings: 5 (1 high, 2 medium,
1 low, 1 info) · Report: [`audit/stage2-report.pdf`](audit/stage2-report.pdf)_

Input: `IQorePqc.sol` followed by the final [`LatticePayroll.sol`](../contracts/contracts/LatticePayroll.sol), the exact source deployed at
`0x7f00df7369bec40d26a0f930e0a27a916e8a8cc8`. The run used the auditor's *Avalanche* EVM/Solidity setting (Stage 1 used *Ethereum*);
both review Solidity for the EVM. The executive summary credits "strong security measures including reentrancy guards, proper access
controls, and hybrid authentication".

**Stage 1 re-check.** None of the Stage 1 high, medium or low findings came back: access control on `setDailyLimit` / `unlock` (now hybrid),
`_ceilDiv` (now OpenZeppelin `Math.ceilDiv`) and front-running `claim` are gone. The unbounded employee list came back as low and is
answered again below. The auditor is a language model and each run reports a different set of concerns, so the two scores are not a
like-for-like trend; what matters is that every finding from either stage is fixed or answered with a test.

**Stage 2 findings.** None needed a change to the contract, so the deployed contract stays as it is; each one now has a test that shows the
behaviour the finding worried about (26 tests in total).

| # | Severity | Finding | Assessment | Test |
|---|---|---|---|---|
| 1 | High | Potential reentrancy via payout address manipulation | Not exploitable. Every function that moves tokens (`fund`, `claim`, `withdrawWithinLimit`, `treasuryWithdraw`) is `nonReentrant`, updates state and emits before the transfer (checks-effects-interactions) and uses SafeERC20. The payout address can only be set by the employee's own ML-DSA-87 signature, and a payout that cannot receive tokens only blocks that employee's own claim. | `cannot be re-entered by a hostile token or payout address while it pays out`: a test-only token ([`mocks/ReentrantToken.sol`](../contracts/contracts/mocks/ReentrantToken.sol)) calls `claim` again from inside the payout; the call reverts with `ReentrancyGuardReentrantCall` and nothing is paid twice. |
| 2 | Medium | Potential integer overflow in the rate calculation | Not exploitable. Solidity 0.8 arithmetic is checked: `monthlySalary * 1e18` reverts if it does not fit in 256 bits (salaries above ~1.16e59 token units), it never wraps. Such a salary can only be proposed by the employer's ML-DSA-87 signature, and the whole call, nonce included, reverts. | `refuses absurd salaries with checked arithmetic instead of wrapping` |
| 3 | Medium | Dependency on precompile availability | By design, fail-closed. A "fallback" that skips the ML-DSA-87 check when the precompiles are missing would be exactly the hole the contract exists to close. If `0x…0a01` / `0x…0a02` were unavailable, a call to an address without code returns no data and decoding reverts, so sensitive actions fail; funding, claims, the capped classical allowance and lockdown never touch the precompiles and keep working. On the testnet both precompiles are active (`npm run payroll -- selftest`). | `fails closed if the PQC precompiles vanish, while funding, claims and the capped key keep working` |
| 4 | Low | Potential DoS via a large employee list | Same as Stage 1 #4: nothing loops over the list on chain. `employeeCount` / `employeeAt(i)` already let the dashboard page through it, and it only grows through an employer-signed `addEmployee`. | Covered by every multi-employee test; no loop to test. |
| 5 | Info | No flash-loan protection | Nothing to protect: the contract has no prices, oracles, shares or balance-weighted votes. Borrowed or donated tokens sent to it only raise the employer's free balance, and only the employer (hybrid, or capped classical) can move free funds. | `gives a flash loan or donation nothing to extract: only the employer can move free funds` |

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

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

_Date: TODO · Score: TODO / 100 · Risk: TODO · Findings: TODO_

| # | Severity | Finding | Fix | Test |
|---|---|---|---|---|
| 1 | | | | |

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

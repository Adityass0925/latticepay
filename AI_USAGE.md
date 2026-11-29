# AI usage

LatticePay was built AI-natively, with **Claude Code** (Anthropic's coding agent) as a pair programmer. This file documents the workflow, what
the AI generated, and what the human did, as the Best AI-Native Build award asks.

## Workflow

1. **Research.** The agent read the fest rules, prize categories and QoreChain docs (precompiles, EVM windows, QoreSign, QoreX, faucet),
   cloned the official `build-before-qday` examples and read the installed SDK type definitions to confirm exact APIs before writing code.
2. **Idea and design.** Fintech + post-quantum: a payroll where every money-moving authority change needs ML-DSA-87, salaries stream, earned
   wages are ring-fenced, and the classical key is bounded. Category: Post-Quantum dApp.
3. **Implementation**, scaffolded with `create-qorechain-dapp` (hardhat and viem-wagmi templates): contract, tests, CLI, web app, docs.
4. **Verification loop.** The agent ran `npm test`, `tsc` and `vite build` after each change and fixed what failed (for example a test helper
   that mixed hex strings and byte arrays, and a viem type mismatch between two installed copies).
5. **Human testnet run, audit and demo** (below).

## What the AI generated

- `contracts/contracts/LatticePayroll.sol`, `IQorePqc.sol`, `MockQorePqc.sol`, `DemoUSD.sol`
- `contracts/test/LatticePayroll.ts` (22 tests)
- `contracts/scripts/*.ts` (accounts, keys, windows, deploy, payroll CLI, attack simulation, self-test); `window.ts` is the kit's own file
- `web/src/**` (dashboard, PQ signing dialog, Q-Day simulator, activity feed, styles)
- `README.md`, `docs/AUDIT.md`, `docs/HACKATHON_GUIDE.md`, this file

## What the human did

_TODO: fill in honestly before submitting. For example:_

- _Chose the fintech direction and approved the LatticePay idea and category._
- _Created and funded the testnet accounts, registered the keys, deployed, and ran every flow on the testnet._
- _Ran both QCAI audit stages and decided how to handle each finding._
- _Reviewed the code and changed: …_
- _Recorded and narrated the demo video, wrote the project page and build-in-public posts._

## Prompts (summary)

- "Help me build a fintech + blockchain project for the QoreChain Build Before Q-Day hackathon; research ideas; build locally on my Desktop;
  explain every step." (initial brief)
- _TODO: add your later prompts and decisions._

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
5. **Testnet run.** The agent drove the CLI against `qorechain-diana` (fUSD conversion, deploy, scoped window, every payroll action, the
   attack simulation) and recorded each transaction hash in the README; the human ran the same flows from the dashboard with QoreX.
6. **Two-stage audit loop.** The human ran QoreChain's AI auditor and handed over each report. Stage 1 (4 findings): the agent made every
   employer action hybrid (employer account AND ML-DSA-87 signature), switched to OpenZeppelin's `Math.ceilDiv`, added tests, and the fixed
   contract was redeployed. Stage 2 (5 findings): none needed a contract change, so the agent answered each with a test that shows the
   behaviour (a hostile re-entrant token, checked overflow, fail-closed precompiles, flash loans). Details in `docs/AUDIT.md`.
7. **Debugging the live app.** The on-chain activity feed went empty a few hours after deployment; the agent traced it to the testnet RPC's
   10,000-block limit on `eth_getLogs` and rewrote the feed to read history in windows. A stale README inside `node_modules` said QoreX could
   not sign messages; the agent checked the official docs, and the human confirmed on the testnet that QoreX signs with ML-DSA-87.

## What the AI generated

- `contracts/contracts/LatticePayroll.sol`, `IQorePqc.sol`, `MockQorePqc.sol`, `DemoUSD.sol`, `mocks/ReentrantToken.sol` (test only)
- `contracts/test/LatticePayroll.ts` (26 tests)
- `contracts/scripts/*.ts` (accounts, keys, windows, deploy, payroll CLI, attack simulation, self-test); `window.ts` is the kit's own file
- `web/src/**` (dashboard, PQ signing dialog, Q-Day simulator, activity feed, styles)
- `README.md`, `docs/AUDIT.md`, `docs/HACKATHON_GUIDE.md`, this file
- `docs/assets/` (the cover banners from HTML, the dashboard screenshots)

## What the human did

- Asked for a fintech + blockchain project, had the agent explain the whole hackathon from A to Z before anything was committed, and planned
  which work lands on which day.
- Ran every git commit and push, checking `git status` for secrets first; created the public GitHub repo and installed the QoreChain Build
  GitHub App.
- Created the testnet accounts, kept the recovery phrases offline, claimed the faucet each day, and ran the key registration commands.
- Ran both QCAI audit stages on the QoreChain dashboard and exported the reports.
- Tested the dashboard end to end in Brave with QoreX on the testnet: funding, adding an employee with QoreX's own ML-DSA-87 signature, a
  classical-key withdrawal, lockdown, the post-quantum unlock and the Q-Day drill. Reported that QoreX showed no testnet setting, which led
  to correcting the instructions (the switch is hidden behind the version number).
- Spotted that the cover banner was cropped on the project page and chose the final design.
- Recorded and narrated the [demo video](https://youtu.be/VyJs5n6WqrY), reshaping the agent's draft script to open with what LatticePay is
  and how it works, and added the new employee shown in it live on the testnet.

## Prompts (summary)

- "Help me build a fintech + blockchain project for the QoreChain Build Before Q-Day hackathon; research ideas; build locally on my Desktop;
  explain every step." (initial brief, 27 Nov)
- "Before committing anything, explain what we are supposed to do, the idea, and every step until the final selection, from A to Z."
- "Let's decide all the commits from today until submission day." Then: "Give me an MD file explaining everything about the hackathon."
- "Analyse the brief, the folder and the earlier sessions, and pick up from where the previous session left off." (29 Nov)
- "Here is the stage 1 report, save it and check." (led to hybrid employer actions and the redeploy)
- "Create a banner." Then: "The banner is cropped on the project page; make everything fit."
- "How should I check the website?" Then: "QoreX never lets me switch to testnet."
- "Audit stage 2." (report attached, 30 Nov)
- "Faucet top-up done, run LatticePay." (convert, fund, check the runway)
- "Let's start today's work." (1 Dec: video, project page, this file)

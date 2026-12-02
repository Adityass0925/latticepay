# LatticePay: the complete project log

Everything that was done for LatticePay, from the first idea to the final submission, in order.

- **Project:** LatticePay, quantum-safe stablecoin payroll on QoreChain
- **Hackathon:** QoreChain Developer Fest, "Build Before Q-Day"
- **Category:** Post-Quantum dApp (solo entry)
- **Deadline:** 2 Dec 2026, 23:59 UTC (05:29 IST on 3 Dec), when the project page locks
- **Built:** 27 Nov – 2 Dec 2026, AI-natively with Claude Code as pair programmer
- **Status:** ✅ submitted, all required parts in place

---

## Quick links

| What | Where |
|---|---|
| GitHub repo | <https://github.com/Adityass0925/latticepay> |
| Live dashboard | <https://adityass0925.github.io/latticepay/> (Q-Day drill: [`/#qday`](https://adityass0925.github.io/latticepay/#qday)) |
| Demo video | <https://youtu.be/VyJs5n6WqrY>, "LatticePay: payroll that survives Q-Day (QoreChain Build Before Q-Day)", Unlisted, 4:17 |
| Audit write-up | [`docs/AUDIT.md`](AUDIT.md), with the reports in [`docs/audit/`](audit/) |
| How AI was used | [`AI_USAGE.md`](../AI_USAGE.md) |
| Step-by-step guide | [`docs/HACKATHON_GUIDE.md`](HACKATHON_GUIDE.md) |

---

## 1. The idea

**The problem**
1. Payroll is a honeypot. Fraud usually abuses authority: a "ghost employee" gets added, or a real employee's pay is redirected.
2. On Q-Day, a quantum computer can recover the ECDSA (secp256k1) keys that guard every EVM treasury today.
3. Workers wait a month to be paid for work done on day one.

**The solution: three layers of post-quantum defence**

| Layer | What it does |
|---|---|
| Chain | Every account registers an ML-DSA-87 key with proof of possession. EVM transactions pass through a bounded EVM window opened with a hybrid (secp256k1 + ML-DSA-87) signature, scoped to the payroll and token contracts only. |
| Contract | Every sensitive action carries an ML-DSA-87 signature over a human-readable, nonce-bound, expiring message. The contract reads the signer's key from `pqcKeyStatus` (`0x…0a02`) and verifies with `pqcVerify` (`0x…0a01`). |
| Money rules | Salaries stream every second. Earned wages are ring-fenced from the employer. The classical key alone is capped per day and can be frozen instantly (Lockdown). |

**Who can do what**

| Action | Authorised by |
|---|---|
| Fund the payroll | anyone |
| Claim earned salary (always to the employee's payout address) | anyone |
| Withdraw up to the daily limit, free balance only | employer's classical key |
| Lockdown | employer's classical key |
| Add / change / remove employees, treasury withdrawal, change limit, unlock | employer's account **and** its ML-DSA-87 signature (hybrid) |
| Change where an employee is paid | that employee's own ML-DSA-87 signature (anyone may relay it) |

**Q-Day worst case:** an attacker with the employer's ECDSA key can take at most today's capped allowance, from the free balance only.
Ghost employees, treasury drains, raising the limit and redirecting salaries are all blocked.

---

## 2. What was built

| Part | Details |
|---|---|
| Smart contract | `contracts/contracts/LatticePayroll.sol`: Solidity 0.8, OpenZeppelin 5 (SafeERC20, ReentrancyGuard, Math), streaming salaries, ring-fenced wages, daily cap, lockdown, ML-DSA-87 authorisation through the PQC precompiles |
| Tests | `contracts/test/LatticePayroll.ts`: 26 tests, Hardhat 3 with node:test and viem, plus test-only mocks (`MockQorePqc`, `ReentrantToken`, `DemoUSD`) |
| CLI | `contracts/scripts/`: accounts, PQ key registration, hybrid-signed transfers, EVM windows, fUSD conversion, deploy, every payroll action, Q-Day attack simulation, live precompile self-test |
| Web app | `web/`: Vite + React + wagmi + RainbowKit + QoreX; live stat cards, team table, ML-DSA-87 signing dialog, Q-Day drill, on-chain activity feed, How it works tab |
| Hosting | GitHub Pages, deployed by `.github/workflows/pages.yml` on every push that changes `web/` |
| Docs | README, AUDIT, AI_USAGE, HACKATHON_GUIDE, cover banner, screenshots |

**QoreChain features used:** ML-DSA-87 account keys, `pqcVerify` and `pqcKeyStatus` precompiles, scoped EVM window, hybrid-signed
native transactions, QoreSign message domain (`qorechain-msg-v1`), QoreX wallet, fUSD test stablecoin.

**Kits used:** create-qorechain-dapp, QoreChain SDK (TypeScript), QoreSign, QoreX integrations (RainbowKit).

---

## 3. Day by day

### Fri 27 Nov: build day
- Research: fest rules, prize categories, QoreChain docs, the official examples and the installed SDK types.
- Idea chosen: fintech + post-quantum payroll, category Post-Quantum dApp.
- Scaffolded with `create-qorechain-dapp` (hardhat and viem-wagmi templates), Apache-2.0 licence.
- Wrote the contract, 19 tests (including the Q-Day drill and QoreSign compatibility), the CLI, the web dashboard and the docs.
- Testnet setup: employer account created, faucet claimed, employer's ML-DSA-87 key registered with proof of possession, demo
  employee account created.
- First hybrid-signed transaction: 5 QOR employer → employee with a 4,627-byte ML-DSA-87 signature (`023781FB…F9D2`).
- Wrote the hackathon brief markdown explaining everything from A to Z.
- **7 commits.**

### Sat 28 Nov
- No work (day missed).

### Sun 29 Nov: deploy, audit stage 1, GitHub, QoreX test
- Picked up from the earlier session (read the brief, the folder and the old transcripts).
- Converted faucet fUSD (a bank coin) into its ERC-20 form with a hand-built `MsgConvertCoin`.
- **First deployment** `0x2a20…2247` and a full CLI run: fund, add employee, claim, employee-signed payout change, classical withdrawal,
  lockdown, PQ unlock, attack simulation.
- GitHub repo `latticepay` created and pushed; QoreChain Build GitHub App installed.
- **Audit stage 1** (QCAI): 85/100, 4 findings. Fixes: every employer action became **hybrid** (`onlyEmployer` + ML-DSA-87), switched to
  OpenZeppelin `Math.ceilDiv`, documented front-running and the employee list. Tests 19 → 22.
- **Redeployed** the fixed contract `0x7f00…8cc8` (block 10,954,380) and retired the first one (employee removed and paid, 987.86 fUSD
  moved back, both PQ-signed).
- Fixed the Q-Day drill label to show the exact over-limit amount (490.000001, not 490.00).
- **Cover banner** created for the project page; redesigned so nothing is cropped (design B, "statement").
- **Website tested with QoreX in Brave** on testnet: found QoreX's hidden testnet switch (tap the version number 7 times) and added the
  employer as an Ethereum (coin 60) account. Fund, add employee with **QoreX's own ML-DSA-87 signature**, withdraw, lockdown, PQ unlock
  and the attack drill all worked on chain.
- **10 commits.**

### Mon 30 Nov: audit stage 2, more tests, feed fix
- **Audit stage 2** on the deployed contract: 82/100, 5 findings, none needed a contract change, so **no redeploy**.
- 4 new tests, one per finding: a hostile re-entrant token (`ReentrantToken` mock), checked overflow, precompiles failing closed, flash
  loans. Tests 22 → **26**.
- Fixed the empty on-chain activity feed: the testnet RPC limits `eth_getLogs` to 10,000 blocks, so the feed now reads history in windows
  and caches it.
- Linkable tabs (`/#qday`, `/#how`), dashboard screenshots, refreshed banner footer, video script in the guide.
- **Faucet top-up #1:** treasury 1,894.99 fUSD, runway 13.2 days.
- **5 commits.**

### Tue 1 Dec: docs and the live demo
- Health check: runway 12.3 days, ML-DSA-87 self-test passing, dashboard working.
- Guide: final project-page text with all addresses; whole-screen recording with Snipping Tool (Game Bar records one window only).
- `AI_USAGE.md`: workflow updated (testnet run, audit loop, live debugging) and the human section filled.
- **Live demo on GitHub Pages:** relative asset paths (`base: "./"`), removed an unused server proxy, added the deploy workflow, turned
  Pages on. Tested under a sub-path locally, then live: the Q-Day drill works with no wallet.
- From here on, Claude ran git (commit + push) directly.
- **4 commits.**

### Wed 2 Dec: video and submission
- **Faucet top-up #2:** treasury 2,894.99 fUSD, runway 18.8 days, enough to last through judging.
- Video script written. A terminal ML-DSA-87 key demo was built and tested, then dropped in favour of opening the video with what
  LatticePay is and how it works.
- YouTube thumbnail made in the banner's style (`docs/assets/thumbnail.png`, 1920×1080, kept local).
- **Video recorded and uploaded**, link added to the README and AI_USAGE; the temporary script was removed from the repo.
- Project page completed: description, how it's made, kits, network features, addresses, live link, video, AI-native box.
- Final check passed (section 9).
- This project log written and committed.
- **4 commits.**

---

## 4. Addresses on testnet (`qorechain-diana`, EVM chain id 9800)

| What | qor1 address | 0x address |
|---|---|---|
| **Payroll contract (current, audited)** | `qor10uqd7umfhmzq6f4qlycwpgn6j9hg4rxgdsvv7s` | `0x7f00df7369bec40d26a0f930e0a27a916e8a8cc8` |
| First contract (pre-audit, retired) | `qor19gsd7vrjm8aw95hxllvw0406r4fl6gj8qp2f0l` | `0x2a20df3072d9fae2d2e6ffd8e7d5fa1d53fd2247` |
| Employer | `qor1h25gm3plezr2773qa9mqppd5rs9j2s4w540zxe` | `0xBAa88dC43fC886af7a20e9760085b41c0B2542AE` |
| Demo employee | `qor189qmxejjgeaypxhmarhck85szehjgskafpa20l` | `0x3941b36652467a409AfBE8Ef8b1E90166f2442dd` |
| fUSD token (ERC-20, 6 decimals) | | `0x97143B771D34ddb9130b807b135Ae675A5a963CA` |
| `pqcVerify` precompile | | `0x0000000000000000000000000000000000000a01` |
| `pqcKeyStatus` precompile | | `0x0000000000000000000000000000000000000a02` |

**Employees on the payroll now:** `0x3941…42dd` at 3,000 fUSD/month (paid to `0x978e…d899`), `0x978e…d899` at 1,000 fUSD/month (added
with QoreX), `0x2607…AE71` at 500 fUSD/month (added in the video). Daily classical limit: 500 fUSD.

---

## 5. Key transactions

| When | What | Tx |
|---|---|---|
| 27 Nov | Hybrid-signed 5 QOR transfer, `pqc_hybrid_verify: verified` | `023781FB…F9D2` |
| 29 Nov | fUSD → ERC-20 conversion (hybrid-signed) | `5C33E135…F71E` |
| 29 Nov | Scoped EVM window, `allowedTargets = [payroll, fUSD]` | `7415B1C2…5308` |
| 29 Nov | Fund 900 fUSD (CLI) | `0xe79238b1…f872` |
| 29 Nov | Add employee, employer's ML-DSA-87 signature (CLI) | `0x242d013d…2e52` |
| 29 Nov | Claim salary | `0xfe04b696…4c67` |
| 29 Nov | Payout change, employee's ML-DSA-87 signature | `0x9bf357a3…3175` |
| 29 Nov | Classical withdrawal / lockdown / PQ unlock (CLI) | `0x553fee62…69c1`, `0x92bada74…7201`, `0xb9dc1f8d…fa21` |
| 29 Nov | Retire the first contract (remove employee, treasury withdrawal) | `0xedcea9d2…769b`, `0xc64e02f8…f5f7` |
| 29 Nov | QoreX: fund 10 fUSD | `0x12213746…a586` |
| 29 Nov | QoreX: add employee with QoreX's ML-DSA-87 signature | `0x7214e6e3…5cd5` |
| 29 Nov | QoreX: withdraw / lockdown / PQ unlock | `0x0525bf7f…03c9`, `0xdedba1e1…0823`, `0xf3993278…80e2` |
| 30 Nov | Top-up #1: convert / window / fund 1,000 fUSD | `5E3A1675…586E`, `79D020EE…BE77`, `0x6f4509b3…1cfb` |
| 2 Dec | Top-up #2: convert / window / fund 1,000 fUSD | `FAF8A5A2…B905`, `64BEDA33…B2BB`, `0xf0fd1eb0…171a` |

Full hashes for the 29 Nov runs are in the README's "Live on testnet" section.

---

## 6. The two-stage AI audit

| Stage | Date | Input | Score | Findings | Outcome |
|---|---|---|---|---|---|
| 1 | 29 Nov | first complete draft | **85/100** | 4 (1 high, 1 medium, 1 low, 1 info) | hybrid employer actions, `Math.ceilDiv`, NatSpec; redeployed |
| 2 | 30 Nov | the deployed contract | **82/100** | 5 (1 high, 2 medium, 1 low, 1 info) | none needed a contract change; 4 tests prove the behaviour |

Every finding from both stages is fixed or answered with a test. Details: [`docs/AUDIT.md`](AUDIT.md).

---

## 7. Tests: 26 passing

Streaming maths, the liabilities invariant, salary changes, removal, partial payment when the treasury is short, the daily cap,
ring-fencing, lockdown, signature binding (key, message, nonce, deadline), unregistered / unproven / wrong-algorithm keys, hybrid employer
actions, relayed payout changes, wage rounding, front-running a claim, a hostile re-entering token, overflowing salaries, missing
precompiles (fail closed), donated or flash-loaned funds, payroll diversion, a byte-for-byte check against QoreSign's message format with
a real ML-DSA-87 key, and the full Q-Day drill.

Hardhat's simulated EVM has no QoreChain precompiles, so the tests use a mock; real ML-DSA-87 verification through the live precompiles is
shown by `npm run payroll -- selftest` on the testnet.

---

## 8. Problems hit and how they were solved

| Problem | Fix |
|---|---|
| The SDK's ESM build hit a require cycle on Node 22.14 | CLI scripts run as CommonJS (`scripts/package.json`) |
| Faucet fUSD is a bank coin, not an ERC-20 | Hand-built `MsgConvertCoin`, hybrid-signed |
| Q-Day label showed "490.00" while the attack tried 490.000001 | Format with full decimals |
| Audit stage 1: access-control finding on `setDailyLimit` / `unlock` | All employer actions made hybrid; contract redeployed |
| Banner cropped on the project page | Redesigned with all content in the middle band |
| QoreX had no visible testnet setting | Hidden switch: tap the version number 7 times; employer added as a coin-60 account |
| An outdated README in `node_modules` said QoreX couldn't sign | Checked the official docs, then confirmed on testnet that QoreX signs ML-DSA-87 |
| Activity feed went empty after a few hours | RPC caps `eth_getLogs` at 10,000 blocks: read history in windows, cache the result |
| Signing dialog said "anyone may submit" after the hybrid change | Text updated; Submit disabled for the wrong sender |
| Game Bar records only one window | Snipping Tool, whole screen (`Win + Shift + R`) |
| Static hosting under `/latticepay/` | `base: "./"` in Vite; unused REST proxy removed |
| Treasury running low before judging | Faucet top-ups on 30 Nov and 2 Dec (runway 18.8 days on 2 Dec) |

---

## 9. Final check (2 Dec)

| Item | Status |
|---|---|
| Public GitHub repo, GitHub App installed | ✅ |
| Commits on several days | ✅ 30 commits on 5 days (27, 29, 30 Nov; 1, 2 Dec) |
| No secrets committed (`.env` never in any commit) | ✅ |
| Apache-2.0 `LICENSE`; README with addresses, video, live link, credits | ✅ |
| Contract on testnet; hybrid-signed tx in the README | ✅ |
| Two audit reports + `docs/AUDIT.md` | ✅ |
| `npm test` | ✅ 26 passing |
| Live site (GitHub Pages run green, page loads) | ✅ |
| Video link on the project page | ✅ (4:17, kept as is by choice) |
| Category, kits, network features, AI-native box, `AI_USAGE.md` | ✅ |
| Payroll runway covers judging (6–15 Dec) | ✅ about 16.7 days after the video's new employee |

---

## 10. All 30 commits

| # | Date | Commit | Message |
|---|---|---|---|
| 1 | 27 Nov | `68ad022` | chore: scaffold contracts and web with create-qorechain-dapp, add Apache-2.0 licence |
| 2 | 27 Nov | `d0f19a5` | feat(contracts): LatticePayroll with ML-DSA-87 authorisation via pqcVerify |
| 3 | 27 Nov | `2b32ee9` | test(contracts): 19 tests incl. Q-Day drill and QoreSign compatibility |
| 4 | 27 Nov | `ae92a86` | feat(cli): accounts, PQ keys, EVM windows, deploy and payroll commands |
| 5 | 27 Nov | `f20af61` | feat(web): dashboard with QoreX, PQ signing dialog, Q-Day simulator |
| 6 | 27 Nov | `bb429d7` | docs: README, audit plan, AI usage and hackathon guide |
| 7 | 27 Nov | `48881ff` | docs(readme): testnet accounts and verified hybrid-signed tx |
| 8 | 29 Nov | `eab2be1` | chore(deploy): deploy LatticePayroll to qorechain-diana testnet |
| 9 | 29 Nov | `4a2142d` | docs(readme): contract address and live testnet run |
| 10 | 29 Nov | `2842275` | fix(web): show the exact over-limit amount in the Q-Day drill |
| 11 | 29 Nov | `cadb858` | docs(audit): add stage 1 QCAI report and findings |
| 12 | 29 Nov | `9dda840` | fix(contracts): hybrid employer actions and OpenZeppelin ceilDiv (audit stage 1) |
| 13 | 29 Nov | `60408e5` | fix(web): show hybrid employer actions in the dashboard |
| 14 | 29 Nov | `881ec35` | chore(deploy): redeploy audited contract to qorechain-diana |
| 15 | 29 Nov | `f0fbd3b` | docs: audited contract address, live run and 22 tests |
| 16 | 29 Nov | `d79dc7a` | docs: add project cover banner |
| 17 | 29 Nov | `ad8ff51` | docs: QoreX-signed live run; fix(web): QoreX testnet steps and hybrid submission |
| 18 | 30 Nov | `72df060` | fix(web): load full on-chain activity history; linkable tabs |
| 19 | 30 Nov | `92c4ee0` | docs: dashboard screenshots and final video script |
| 20 | 30 Nov | `d31489a` | docs(audit): add stage 2 QCAI report and findings |
| 21 | 30 Nov | `abe09c8` | test(contracts): reentrancy, overflow, fail-closed precompiles and flash-loan tests (audit stage 2) |
| 22 | 30 Nov | `b86a257` | docs: audit scores, 26 tests, refreshed banners |
| 23 | 1 Dec | `cbe1471` | docs: final project-page text and whole-screen recording steps |
| 24 | 1 Dec | `565ec34` | docs(ai): human section, audit loop and live debugging in AI_USAGE |
| 25 | 1 Dec | `ef798c6` | ci(web): publish the dashboard to GitHub Pages |
| 26 | 1 Dec | `681255d` | docs: live dashboard link |
| 27 | 2 Dec | `e884983` | docs: video recording script |
| 28 | 2 Dec | `63845ac` | chore: remove the temporary video script |
| 29 | 2 Dec | `b203cc8` | docs: demo video link |
| 30 | 2 Dec | (this commit) | docs: project log |

---

## 11. Rules followed throughout

- The 24-word recovery phrases and `contracts/.env` were never shown, shared, recorded or committed.
- Testnet only: no real money anywhere.
- Every commit checked with `git status` so `.env` was never staged.
- Git only ever run inside the `latticepay` folder.
- Only real work done that day was committed.

---

## 12. What's next

- **6–15 Dec, People's Choice voting:** share the project page link (and an X post with #BuildBeforeQDay).
- **During judging:** don't change the contract or the testnet accounts; the live site and the video depend on them.
- **Roadmap (from the README):** a human audit before any mainnet use, ML-KEM-1024 encrypted payslips for each employee, an AI payroll
  agent that runs pay cycles inside on-chain spending limits, a multi-employer factory, and an off-ramp integration.

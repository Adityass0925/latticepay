# LatticePay: your step-by-step hackathon guide

Deadline: **2 December 2026, 23:59 UTC** (that is 05:29 on 3 December in India, IST). At that moment the project page becomes read-only and that
version is judged. There is no submit button. Aim to be finished on **1 December** and keep 2 December for fixes.

Category: **Post-Quantum dApp** (1st $1,500 · 2nd $750 · 3rd $500, teams of 1 to 3). Its listed requirements, and where LatticePay meets them:

| Requirement | Where |
|---|---|
| Scoped EVM window | `npm run qore -- window scoped` (allowed targets = payroll + token) |
| `pqcVerify` | every sensitive action in `LatticePayroll.sol` (`_authorize`) |
| Two-stage QCAI audit | `docs/AUDIT.md` + two PDF reports in `docs/audit/` (you run them, step 6) |
| Foundry or Hardhat tests | `contracts/test/LatticePayroll.ts`, 26 passing |

Also open to every project: **Best AI-Native Build** ($500: tick the AI-native box + `AI_USAGE.md`), **People's Choice**, **Top-Quality**
(jury score ≥ 70), **Regional** (pick your country on the form), and **Quantum Campus** ($500) if every team member is a verified student.

The judging rubric is not published. The jury scores each category against its own rubric. The organisers' own advice: commits across
**several days**, a **testnet deployment**, and a **demo video**.

---

## Day plan

| Day | Goal |
|---|---|
| **Fri 27 Nov** (today) | `git init` + first commit. Install QoreX. Create the employer account, faucet, register the key. Create the project page (name + description + plan). Optional: workshop 4 "submission clinic", 16:30 UTC. |
| **Sat 28 Nov** | Create the GitHub repo, push, install the QoreChain Build GitHub App. Convert fUSD, deploy, scoped window, self-test, run payroll + attack from the CLI. Commit. First X post. |
| **Sun 29 Nov** | Web app with QoreX. Stage 1 audit; fix findings with tests. Commit + push. |
| **Mon 30 Nov** | Stage 2 audit. Fill README addresses. Commit + push. X post. |
| **Tue 1 Dec** | Record and upload the video. Complete the project page. Fill the human part of `AI_USAGE.md`. Commit + push. |
| **Wed 2 Dec** | Final checklist (bottom of this file). Small fixes only. |

Commit at least once every day you work on it. The GitHub App shows commits in the fest feed once the repo is linked.

---

## Step 0: registration (if not done)

On [build.qorechain.io](https://build.qorechain.io), "My space": all four registration steps must be done (GitHub, X, QoreX testnet address).
You are solo, which is fine for this category (1 to 3).

## Step 1: QoreX wallet

1. Install QoreX from the official store listing:
   [Chrome / Edge / Brave](https://chromewebstore.google.com/detail/qorex/cflpnggbnnifibblifgbeobogdpfjpcg) or
   [Firefox](https://addons.mozilla.org/firefox/addon/qorex/).
2. In the QoreX extension popup, tap the **version number at the bottom 7 times** (this shows Developer mode), then **Switch to testnet (diana)**.
3. Write down its 24-word recovery phrase on paper. Deleting the extension deletes the keys.

## Step 2: accounts and keys (PowerShell, in `contracts/`)

```powershell
cd "$env:USERPROFILE\OneDrive\Desktop\latticepay\contracts"
npm run qore -- new-account employer
```

This creates a 24-word **testnet-only** account and saves it in `contracts/.env` (git-ignored, never commit it). It prints a `qor1…` address
and a `0x…` address.

1. Faucet: open <https://dashboard.qorechain.io/faucet>, sign in, paste the **qor1** address, click *Request Tokens* (100 QOR + 1,000 fUSD,
   once every 24 h).
2. Register the post-quantum key (one time, about 0.09 QOR):

```powershell
npm run qore -- register
npm run qore -- status
```

`status` should show `PQC key  ML-DSA-87 registered, possession proven`.

3. **Use the same account in QoreX**: in QoreX choose *Add an Ethereum account (coin type 60)* / import, and paste the employer's 24 words
   from `.env` (`QORE_MNEMONIC`). Per the QoreChain docs, QoreX derives the ML-DSA-87 key from the phrase and the address the same way the
   scripts do, so it should sign with the **same** key the contract checks. The web app's signing dialog verifies this against the
   on-chain key before sending anything, so you will know immediately if it does not match (then use the CLI signer).

## Step 3: deploy (Sat)

```powershell
npm run qore -- convert-fusd 1000     # faucet fUSD is a bank coin; the contract needs the ERC-20 form
npm run qore -- status                # "fUSD ... as ERC-20" should now be 1000
npm run qore -- window open           # opens a small EVM window; wait ~10 seconds
npm run deploy                        # deploys LatticePayroll with fUSD
npm run qore -- window scoped         # new window, limited to the payroll + fUSD contracts
npm run payroll -- selftest           # proves real ML-DSA-87 through the live precompiles
```

If `convert-fusd` fails, use the project's own test stablecoin instead: `npm run deploy -- demo` (it deploys dUSD and mints 100,000 to the
employer). Note in the README which token you used.

Every EVM transaction needs a live window. If something says *window* / *no-window* / *exhausted*, run
`npm run qore -- window scoped` again and wait ~10 s.

Copy from the deploy output into the README table: the **payroll address** (`0x…` and its `qor1…` form) and the employer address.

## Step 4: run the payroll from the CLI (Sat)

```powershell
npm run qore -- new-account employee
npm run qore -- send-qor 5 employee   # a HYBRID-signed transaction (secp256k1 + ML-DSA-87); save the hash for the README
npm run qore -- register employee

npm run payroll -- fund 1000
npm run payroll -- add employee 3000  # prints the exact text the employer's ML-DSA-87 key signs
npm run payroll -- status             # wait a minute and run it again: "owed" grows every second
npm run payroll -- claim employee
npm run payroll -- change-payout 0x000000000000000000000000000000000000bEEF   # signed by the EMPLOYEE's key
npm run payroll -- withdraw 100       # classical key, inside the daily limit
npm run payroll -- attack             # Q-Day simulation: every sensitive attempt BLOCKED
```

Check the hybrid signature of the `send-qor` transaction in a browser:
`https://api-testnet.qore.host/cosmos/tx/v1beta1/txs/<HASH>` should show `"code": 0` and a `pqc_hybrid_verify` event with status
`verified`.

## Step 5: web app (Sun)

```powershell
cd ..\web
npm run dev
```

Open <http://localhost:5173>, connect QoreX (employer account, testnet). Try: fund, add an employee (the ML-DSA-87 dialog shows the exact text),
watch the salary stream, the **Employee** tab, the **Q-Day drill** tab.

In the signing dialog, **Sign with QoreX** asks QoreX to sign the text. If your QoreX build refuses, click **Copy command**, run it in
`contracts/`, and paste the printed `0x…` signature. The page checks it against the key registered on chain before sending.

QoreX opens a per-transaction EVM window inside its approval screen. Read it and approve.

## Step 6: the two-stage QCAI audit (Sun → Mon)

1. **Stage 1:** dashboard → **AI Audit** → setting *Ethereum (EVM/Solidity)* → paste `docs/audit/LatticePayroll_v0_draft.sol` → run → Export
   PDF as `docs/audit/stage1-report.pdf`. Fill the Stage 1 table in `docs/AUDIT.md`.
2. Fix each real finding in `contracts/contracts/LatticePayroll.sol` and add a test for it (`npm test`). For findings you don't agree with,
   write one line explaining why. (You can ask me to do the fixes: paste the findings.)
3. **Stage 2:** audit the final `contracts/contracts/LatticePayroll.sol` the next UTC day (the first audit per day is free). Export as
   `docs/audit/stage2-report.pdf`, fill the Stage 2 table.
4. If you changed the contract, redeploy (`window open` → `deploy` → `window scoped`) and update the README addresses.

## Step 7: GitHub (Sat at the latest)

Create an empty **public** repository named `latticepay` on GitHub (no README, no licence: we already have them). Then:

```powershell
cd "$env:USERPROFILE\OneDrive\Desktop\latticepay"
git remote add origin https://github.com/<your-username>/latticepay.git
git push -u origin main
```

Then in **My space**, link the repo to the project and install the **QoreChain Build GitHub App** on it. Push after every working session.

Before every push, check that no secret is staged: `git status` must never list `.env`.

## Step 8: the project page

[New project](https://build.qorechain.io/projects/new). Text you can paste and adapt:

- **Name:** LatticePay
- **Category:** Post-Quantum dApp
- **Description:**
  Quantum-safe stablecoin payroll on QoreChain. Salaries stream to employees every second, and every action that could steal money (adding
  staff, changing pay, moving the treasury, redirecting a paycheck) needs an ML-DSA-87 signature verified on chain by QoreChain's pqcVerify
  precompile. If Q-Day hands an attacker the employer's ECDSA key, the most they can take is a capped daily allowance, and employees' earned
  wages and payout addresses stay untouchable.
- **How it's made:**
  Solidity 0.8 contract (Hardhat 3, OpenZeppelin) scaffolded with create-qorechain-dapp. Sensitive actions carry an ML-DSA-87 signature over a
  human-readable, nonce-bound, expiring message in QoreSign's message domain; the contract reads the signer's registered key from the
  pqcKeyStatus precompile and verifies with pqcVerify. Employer actions are hybrid, like QoreChain's own transactions: they need the
  employer's account AND its ML-DSA-87 signature. In the browser, QoreX signs those messages with the employer's post-quantum key.
  Transactions run through a scoped EVM window (payroll + token only). TypeScript CLI on @qorechain/sdk and QoreSign for key registration
  with proof of possession, hybrid-signed transfers, fUSD conversion and a live Q-Day attack simulation; React + wagmi + RainbowKit dashboard
  with QoreX. 26 Hardhat tests; two-stage QCAI audit (85/100, then 82/100), every finding fixed or answered with a test.
- **Kits used (only what is in the code):** create-qorechain-dapp, QoreChain SDK (TypeScript), QoreSign, QoreX integrations (RainbowKit).
- **Network features:** hybrid-signed transactions, ML-DSA-87 account keys, PQC precompiles (pqcVerify, pqcKeyStatus), scoped EVM window,
  QoreX wallet, fUSD.
- **Testnet addresses (qor1…):**
  - payroll contract `qor10uqd7umfhmzq6f4qlycwpgn6j9hg4rxgdsvv7s`
  - employer `qor1h25gm3plezr2773qa9mqppd5rs9j2s4w540zxe`
  - demo employee `qor189qmxejjgeaypxhmarhck85szehjgskafpa20l`
  - first contract, retired after audit stage 1 `qor19gsd7vrjm8aw95hxllvw0406r4fl6gj8qp2f0l`
- **Repository:** <https://github.com/Adityass0925/latticepay>
- **Live demo:** <https://adityass0925.github.io/latticepay/> (GitHub Pages; the Q-Day drill works without a wallet)
- **AI-native:** tick it; `AI_USAGE.md` is in the repo.
- **Cover image:** `docs/assets/cover.png` (1920×1080; its content sits in the middle band the page keeps). Upload it again if the one on the
  page still says "22 tests".
- **Video:** step 9.

## Step 9: the video (≤ 3 minutes)

Record the **whole screen** with your voice, 1080p, so QoreX's pop-up windows and the terminal are in the video:

- **Snipping Tool** (built into Windows 11): `Win + Shift + R` → drag over the whole screen → turn the **microphone** on in its toolbar →
  **Start**. Stop with the red button in the toolbar; it saves an MP4.
- or **OBS Studio** with a *Display Capture* source.

Not Game Bar (`Win + G`): it records one app window only, so the QoreX pop-ups and the terminal would be missing.

Upload to YouTube as *Unlisted*, title "LatticePay: payroll that survives Q-Day (QoreChain Build Before Q-Day)", and paste the link on the
project page and in the README.

**Before you press record**

- Close Notepad, `contracts\.env` and anything else that could show the 24 words. Never open QoreX's "Reveal recovery phrase".
- QoreX: TESTNET banner visible, the employer's Ethereum (coin 60) account `0xBAa8…42AE` selected, site already connected.
- `npm run dev` in `web`, browser at <http://localhost:5173/#employer>, zoom 110%, other tabs closed, notifications off.
- A second terminal open in `contracts` with `npm run payroll -- selftest` typed but not run.
- Copy the address you will add: `0x26077d02805955215F56Cc05660Aca1D1413AE71` (a third address from the demo employee's own phrase).
- Do one silent practice run of the "Add employee" signing so QoreX's popups are familiar.

**Shot list and words** (about 360 words, an easy pace for 3 minutes)

| Time | Show | Say |
|---|---|---|
| 0:00–0:15 | Dashboard top: headline and the five stat cards | "This is LatticePay, quantum-safe stablecoin payroll on QoreChain. Payroll is a honeypot, and on Q-Day a quantum computer can recover the ECDSA keys that guard it." |
| 0:15–0:35 | Point at Earned wages ticking, the Team table, Free balance | "Salaries stream every second, so people can claim what they've earned at any time. Earned wages are ring-fenced: even the employer can only withdraw the free balance." |
| 0:35–1:20 | Employer tab: paste the address, salary 500, **Add with ML-DSA-87** → dialog → **Sign with QoreX** → QoreX popup → approve → ✔ → **Submit transaction** → approve → new row appears | "Adding someone to payroll is exactly what fraudsters abuse, so it needs a post-quantum signature. The contract writes this text itself: the action, the salary, a nonce and a fifteen-minute deadline. QoreX signs it with my ML-DSA-87 key… the page checks it against the key registered on chain… and the contract verifies it again with QoreChain's pqcVerify precompile. Employer actions are hybrid: they need my account AND my post-quantum signature." |
| 1:20–1:35 | On-chain activity feed: "ML-DSA-87 signature … verified on chain" line | "Here's the verification, on chain. Every sensitive action leaves one of these." |
| 1:35–1:50 | Employee tab | "Only an employee's own post-quantum key can change where they're paid, which stops payroll-diversion fraud. Even the employer can't redirect a salary." |
| 1:50–2:25 | Q-Day drill tab → **Run the attack** | "Now Q-Day. Say an attacker recovers the employer's classical key. Ghost employee on a million a month: blocked. Drain the treasury: blocked. Raise the limit: blocked. Redirect a salary: blocked. The most they can take is today's capped allowance, from the free balance only, and one click on Lockdown stops even that." |
| 2:25–2:45 | Terminal: run `npm run payroll -- selftest`; then show `docs/AUDIT.md` scores | "Under the hood: a real ML-DSA-87 signature through the live precompiles returns true, and false when one bit changes. 26 Hardhat tests, and a two-stage QoreChain AI audit with every finding fixed or explained." |
| 2:45–3:00 | README on GitHub (cover banner, then the Live dashboard link) | "Scoped EVM windows, pqcVerify, pqcKeyStatus, QoreSign and QoreX. Try the drill yourself at the live link. LatticePay: payroll that survives Q-Day." |

If "Sign with QoreX" ever fails while recording, use **Copy command** in the dialog, run it in the `contracts` terminal and paste the
signature; the ✔ check and the rest are the same.

## Step 10: build in public

- Post updates from **My space** (a short note or a link to an X post).
- On X, with **#BuildBeforeQDay**: day 1 "starting", the attack simulation screenshot, the video.
- People's Choice voting runs 6 to 15 December with QoreX on mainnet: share the project link then.

## Final checklist (before 2 Dec 23:59 UTC)

- [ ] Public GitHub repo, linked, GitHub App installed, commits on several days
- [ ] `LICENSE` (Apache-2.0) and `README.md` with addresses, video link, credits
- [ ] No secrets in the repo (`.env` never committed)
- [ ] Contract deployed on testnet; addresses on the project page (qor1…)
- [ ] Hybrid-signed tx hash in the README
- [ ] Two audit reports + `docs/AUDIT.md` tables filled
- [ ] `npm test` passes
- [ ] Video ≤ 3 min, link on the project page
- [ ] Category, kits, network features, AI-native box ticked; `AI_USAGE.md` human section filled
- [ ] Description and How it's made updated to match the final project

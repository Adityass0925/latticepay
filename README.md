# LatticePay: payroll that survives Q-Day

![LatticePay: payroll that survives Q-Day. A Q-Day drill where every sensitive action is blocked and the classical key is capped.](docs/assets/cover.png)

**Quantum-safe stablecoin payroll on QoreChain.** Salaries stream to employees every second. Every action that could steal money (adding staff,
changing pay, moving the treasury, redirecting a paycheck) needs a post-quantum **ML-DSA-87** signature, verified **on chain** by QoreChain's
`pqcVerify` precompile against the signer's registered key.

> Category: **Post-Quantum dApp** · Network: QoreChain testnet `qorechain-diana` (EVM chain id 9800) · Licence: Apache-2.0

| | |
|---|---|
| Live dashboard | **<https://adityass0925.github.io/latticepay/>**: reads the deployed contract straight from the testnet, no wallet needed to look around. Try the [Q-Day drill](https://adityass0925.github.io/latticepay/#qday). Connect QoreX on testnet to act. |
| Demo video | **<https://youtu.be/VyJs5n6WqrY>**: what LatticePay is, how it works, adding an employee with a QoreX ML-DSA-87 signature verified on chain, and the Q-Day attack drill |
| Payroll contract (testnet) | `qor10uqd7umfhmzq6f4qlycwpgn6j9hg4rxgdsvv7s` / `0x7f00df7369bec40d26a0f930e0a27a916e8a8cc8` (audit stage 1 fixes; salaries in fUSD, daily limit 500 fUSD; deployed 29 Nov 2026 at block 10,954,380) |
| First deployment (pre-audit draft, retired) | `qor19gsd7vrjm8aw95hxllvw0406r4fl6gj8qp2f0l` / `0x2a20df3072d9fae2d2e6ffd8e7d5fa1d53fd2247`: employee removed and paid out, free balance moved back with a PQ-signed treasury withdrawal |
| Employer account | `qor1h25gm3plezr2773qa9mqppd5rs9j2s4w540zxe` / `0xBAa88dC43fC886af7a20e9760085b41c0B2542AE` (ML-DSA-87 key registered with proof of possession) |
| Demo employee account | `qor189qmxejjgeaypxhmarhck85szehjgskafpa20l` / `0x3941b36652467a409AfBE8Ef8b1E90166f2442dd` |
| Hybrid-signed tx | [`023781FB…F9D2`](https://api-testnet.qore.host/cosmos/tx/v1beta1/txs/023781FB4F5B16A1A92C973A8AE3AB999ACDE90B3EA70F552ED89CA28703F9D2): 5 QOR employer → employee, 4627-byte ML-DSA-87 signature, `pqc_hybrid_verify: verified` |
| Two-stage QCAI audit | [docs/AUDIT.md](docs/AUDIT.md): stage 1 on the draft 85/100 ([PDF](docs/audit/stage1-report.pdf)), stage 2 on the deployed contract 82/100 ([PDF](docs/audit/stage2-report.pdf)); every finding from both stages fixed or answered with a test |

### The dashboard

Live salary counters, ring-fenced wages, the classical key's daily allowance, and every ML-DSA-87 verification in the on-chain feed:

![LatticePay dashboard: treasury, earned wages, free balance, runway, the team table and the on-chain activity feed](docs/assets/screenshot-dashboard.png)

The **Q-Day drill** tab (`/#qday`) replays a quantum attacker holding the employer's secp256k1 key against the deployed contract:

![Q-Day drill: ghost employee, treasury drain, raising the limit and salary diversion are BLOCKED; withdrawing 1 unit over the daily allowance is BLOCKED](docs/assets/screenshot-qday-drill.png)

### Live on testnet (29 Nov 2026)

Everything below ran against the current (audited) contract on `qorechain-diana`, through a scoped EVM window limited to the payroll and
fUSD contracts. The same flow first ran on the pre-audit deployment the same morning.

| Step | Result | Tx |
|---|---|---|
| Faucet fUSD (bank coin) → ERC-20, `MsgConvertCoin`, hybrid-signed | 1,000 fUSD usable by contracts | [`5C33E135…F71E`](https://api-testnet.qore.host/cosmos/tx/v1beta1/txs/5C33E135B896AF1F8D1BEB979F5D5C79881F909C920E8BEFEAA41B497B8BF71E) |
| Scoped EVM window (hybrid-signed), `allowedTargets = [payroll, fUSD]` | 3,000 blocks, 25 txs | [`7415B1C2…5308`](https://api-testnet.qore.host/cosmos/tx/v1beta1/txs/7415B1C2EEAA59CCA4D25BCB4DB730C723666C5A48629EAF3B8988DA8E0D5308) |
| `selftest`: real ML-DSA-87 through the live precompiles | `pqcKeyStatus` registered + proven; `pqcVerify` true, 1 flipped bit → false | read only |
| Fund the payroll | 900 fUSD in the treasury | `0xe79238b1…f872` |
| Add employee at 3,000 fUSD/month: employer's account + **employer's ML-DSA-87 signature** (4,627 bytes) | salary streams every second | `0x242d013d…2e52` |
| Claim earned salary | paid to the employee's payout address | `0xfe04b696…4c67` |
| Change payout address, **employee's ML-DSA-87 signature**, relayed by the employer | payout redirected only by its owner | `0x9bf357a3…3175` |
| Classical-key withdrawal of 10 fUSD (under the daily limit) | allowed | `0x553fee62…69c1` |
| Lockdown (classical key) | classical withdrawals frozen; the next one is refused with `Locked` | `0x92bada74…7201` |
| Unlock: employer's account + **employer's ML-DSA-87 signature** | unfrozen | `0xb9dc1f8d…fa21` |
| `attack`: Q-Day simulation with the employer's classical key and a forged PQ key | ghost employee, treasury drain, raising the limit and salary diversion all **BLOCKED** (`BadPqSignature`); 490.000001 fUSD refused with `DailyLimitExceeded` | simulated, nothing spent |
| Retiring the first deployment: remove employee, then treasury withdrawal, both **employer's ML-DSA-87 signature** | stream stopped, wages paid, 987.86 fUSD moved back | `0xedcea9d2…769b`, `0xc64e02f8…f5f7` |

**From the web app with the QoreX wallet** (Brave, QoreX extension on testnet, employer imported as an Ethereum coin-60 account):

| Step | Result | Tx |
|---|---|---|
| Fund the payroll from the dashboard, sent by QoreX | 10 fUSD in | `0x12213746…a586` |
| Add employee at 1,000 fUSD/month: **QoreX's `signArbitrary` made the ML-DSA-87 signature** over the contract's text, the dashboard checked it against the registered key, then QoreX sent the transaction | `pqcVerify` accepted it on chain; second salary streams | `0x7214e6e3…5cd5` |
| Classical-key withdrawal of 5 fUSD | allowed, 485 fUSD left today | `0x0525bf7f…03c9` |
| Lockdown | classical withdrawals frozen | `0xdedba1e1…0823` |
| Lift lockdown, **ML-DSA-87 signature from QoreX** | unfrozen | `0xf3993278…80e2` |
| Q-Day drill tab, "Run the attack" | 4 × BLOCKED (`BadPqSignature`); 485.000001 fUSD refused (`DailyLimitExceeded`) | simulated, nothing spent |

Full addresses and the deploy tx are in [`contracts/deployments/testnet.json`](contracts/deployments/testnet.json).

---

## The problem

1. **Payroll is a honeypot.** A company treasury sits in one account, and payroll fraud usually doesn't break crypto. It abuses
   authority instead: a "ghost employee" gets added, or an attacker changes where a real employee is paid (*payroll diversion*).
2. **Q-Day breaks the keys that guard it.** Today every EVM wallet is protected by secp256k1 (ECDSA). A large enough quantum computer
   running Shor's algorithm can recover a private key from its public key, and every key that has ever signed a transaction has a public key on chain.
   A long-lived treasury is exactly what an attacker would target first.
3. **Workers wait a month to be paid** for work they did on day one.

## The solution

LatticePay is a payroll contract with three layers of post-quantum defence:

| Layer | What it does |
|---|---|
| **Chain** | Every account registers an ML-DSA-87 key (with proof of possession). EVM transactions only pass through a bounded **EVM window** opened with a hybrid (secp256k1 + ML-DSA-87) signature, which LatticePay scopes to the payroll and token contracts only. |
| **Contract** | Sensitive actions carry an ML-DSA-87 signature over a **human-readable, nonce-bound, expiring** message. The contract reads the signer's key from the `pqcKeyStatus` precompile (`0x…0a02`) and verifies with `pqcVerify` (`0x…0a01`). No key is stored, so key rotation just works. |
| **Money rules** | Salaries stream every second (earned-wage access). Earned wages are **ring-fenced** from the employer. The classical key alone is **capped per day** and can be **frozen instantly**. |

### Who can do what

| Action | Authorised by |
|---|---|
| Fund the payroll | anyone |
| Claim earned salary (always paid to the employee's payout address) | anyone (relayer friendly) |
| Withdraw up to the daily limit, from the free balance only | employer's **classical** key (bounded loss) |
| Lockdown (freeze classical withdrawals) | employer's **classical** key (only makes things safer) |
| Add / change / remove employees | employer's account **and** its **ML-DSA-87** signature (hybrid) |
| Treasury withdrawal of any size (free balance only) | employer's account **and** its **ML-DSA-87** signature (hybrid) |
| Change the daily limit, lift lockdown | employer's account **and** its **ML-DSA-87** signature (hybrid) |
| Change where an employee is paid | **that employee's** ML-DSA-87 signature (anyone may relay it, so the employee needs no gas) |

Employer actions are hybrid, like QoreChain's own transactions: a stolen classical key alone fails the ML-DSA-87 check, and a
leaked or broken ML-DSA-87 key alone fails the sender check.

**Q-Day worst case:** an attacker who recovers the employer's secp256k1 key can take at most the daily limit, from the free balance only, until
the employer locks the payroll. They cannot add ghost employees, change salaries, drain the treasury, raise the limit, or redirect a single
paycheck. This is tested (`Q-Day drill` test) and can be replayed live against the deployed contract (`npm run payroll -- attack`, or the
**Q-Day drill** tab in the app).

### What the signer sees

The contract builds the exact text, and the wallet (QoreX) or CLI signs it with ML-DSA-87 under QoreSign's message domain
(`"qorechain-msg-v1|qorechain-diana|" + text`):

```
LatticePay authorization
Action: Add employee
Payroll: 0x5FbDB2315678afecb367f032d93F642f64180aa3
Network: qorechain-diana (EVM 9800)
Signer: 0x70997970C51812dc3A010C7d01b50e0d17dc79C8
Nonce: 0
Valid until: 1764460800 (unix time)
Employee: 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
Payout address: 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
Monthly salary: 3000.000000 fUSD
```

## Architecture

```mermaid
sequenceDiagram
    participant E as Employer (QoreX / CLI)
    participant C as LatticePayroll (EVM)
    participant K as pqcKeyStatus 0x…0a02
    participant V as pqcVerify 0x…0a01
    E->>C: addEmployeeMessage(employee, payout, salary, deadline)
    C-->>E: human-readable text (with nonce)
    Note over E: ML-DSA-87 signs "qorechain-msg-v1|qorechain-diana|" + text
    E->>C: addEmployee(..., deadline, mlDsaSignature) (through a scoped EVM window)
    C->>K: pqcKeyStatus(employer)
    K-->>C: registered, ML-DSA-87, pubkey, possession proven
    C->>V: pqcVerify(pubkey, signature, signedBytes)
    V-->>C: true
    Note over C: nonce++, salary starts streaming every second
```

## QoreChain features used

- **ML-DSA-87 account keys**: registered with `MsgRegisterPQCKeyV2` and a proof of possession (`npm run qore -- register`).
- **`pqcVerify` and `pqcKeyStatus` precompiles**: on-chain post-quantum authorisation of every sensitive action.
- **Scoped EVM authorisation window**: `allowedTargets = [payroll, token]` (`npm run qore -- window scoped`).
- **Hybrid-signed native transactions** (secp256k1 + ML-DSA-87): QOR transfers, window opening, fUSD conversion.
- **QoreSign message domain** (`qorechain-msg-v1`): the same bytes from QoreX's `signArbitrary` and from the CLI.
- **QoreX wallet** via its RainbowKit connector.
- **fUSD**, the fest's test stablecoin (6 decimals), converted from bank coin to ERC-20 with `MsgConvertCoin`.

## Repository layout

```
contracts/                    Hardhat 3 project (from create-qorechain-dapp -t hardhat)
  contracts/LatticePayroll.sol    the payroll contract
  contracts/interfaces/IQorePqc.sol   QoreChain PQC precompile interface
  contracts/mocks/MockQorePqc.sol     test-only precompile stand-in
  contracts/demo/DemoUSD.sol          test-only stablecoin
  test/LatticePayroll.ts         26 tests (node:test + viem)
  scripts/qore.ts                accounts, PQ keys, hybrid txs, EVM windows, fUSD conversion
  scripts/deploy.ts              deploy to testnet
  scripts/payroll.ts             run the payroll, Q-Day attack simulation, live precompile self-test
web/                          Vite + React + wagmi + RainbowKit + QoreX (from create-qorechain-dapp -t viem-wagmi)
.github/workflows/pages.yml   builds web/ and publishes it to GitHub Pages (the live dashboard)
docs/AUDIT.md                 two-stage QCAI audit
docs/HACKATHON_GUIDE.md       step-by-step build, deploy, demo and submission guide
AI_USAGE.md                   how AI was used to build this
```

## Run it

Requirements: Node.js 22+, the [QoreX](https://chromewebstore.google.com/detail/qorex/cflpnggbnnifibblifgbeobogdpfjpcg) extension (testnet).

```sh
# 1. contracts: build and test locally (no keys needed)
cd contracts
npm install
npm run build
npm test                         # 26 passing

# 2. testnet setup (employer)
npm run qore -- new-account employer     # 24 words saved to .env, prints qor1/0x addresses
#   faucet: https://dashboard.qorechain.io/faucet  -> paste the qor1 address
npm run qore -- register                 # register the ML-DSA-87 key (with proof of possession)
npm run qore -- convert-fusd 1000        # faucet fUSD (bank coin) -> ERC-20
npm run qore -- window open              # small window for deploying
npm run deploy                           # or: npm run deploy -- demo  (own test stablecoin)
npm run qore -- window scoped            # window limited to payroll + token
npm run payroll -- selftest              # real ML-DSA-87 through the live precompiles

# 3. a demo employee
npm run qore -- new-account employee
npm run qore -- send-qor 5 employee      # hybrid-signed transfer
npm run qore -- register employee

# 4. run payroll
npm run payroll -- fund 1000
npm run payroll -- add employee 3000
npm run payroll -- status
npm run payroll -- claim employee
npm run payroll -- change-payout 0x...   # signed by the EMPLOYEE's ML-DSA-87 key
npm run payroll -- attack                # Q-Day simulation: everything sensitive is BLOCKED

# 5. web app
cd ../web
npm install
npm run dev                              # http://localhost:5173
npm run build                            # static site in web/dist (any static host)
```

The [live dashboard](https://adityass0925.github.io/latticepay/) is this same `web/` build, published to GitHub Pages by
[`.github/workflows/pages.yml`](.github/workflows/pages.yml) on every push to `main` that changes `web/`. It talks to the public EVM RPC
directly from the browser, so it needs no server of its own.

## Tests

`npm test` in `contracts/` runs 26 tests on Hardhat's simulated EVM: streaming maths, the liabilities invariant, salary changes, removal,
partial payment when the treasury is short, daily cap, ring-fencing, lockdown, signature binding to key, message, nonce and deadline,
unregistered / unproven / wrong-algorithm keys, hybrid employer actions (account + ML-DSA-87), relaying an employee's signed payout change, wage rounding, front-running a claim, a hostile re-entering token, overflowing salaries, missing precompiles (fail closed), donated or flash-loaned funds, payroll diversion, a byte-for-byte check against QoreSign's message format with a real
ML-DSA-87 key, and a full **Q-Day drill**.

The simulated EVM has no QoreChain precompiles, so the tests install a mock at `0x…0a01` / `0x…0a02`. Real ML-DSA-87 verification
through the live precompiles is shown by `npm run payroll -- selftest` on the testnet.

## Kits and libraries (credits)

- QoreChain: `create-qorechain-dapp` (hardhat and viem-wagmi templates), `@qorechain/sdk`, `@qorechain/evm`, `@qorechain/qoresign`
  (QoreSign), `@qorechain/qorex-rainbowkit` (QoreX). `scripts/qore.ts` adapts the EVM-window helper from the Hardhat template.
  The precompile interface and the mock-precompile testing approach follow the `build-before-qday` workshop-2 example.
- OpenZeppelin Contracts 5 (SafeERC20, ReentrancyGuard, Strings), Hardhat 3, viem, wagmi, RainbowKit, React, Vite.

## Limitations and roadmap

- Testnet only. The automated audit is not a substitute for a human audit before mainnet.
- If a QoreX build doesn't expose `signArbitrary` to web pages, the app falls back to a one-line CLI signer. The signature is checked against
  the registered key in the browser before anything is sent.
- Next: ML-KEM-1024 **encrypted payslips** for each employee, an **AI payroll agent** that runs pay cycles inside on-chain spending limits,
  multi-employer factory, and an off-ramp integration.

## Licence

[Apache-2.0](LICENSE). AI assistance is documented in [AI_USAGE.md](AI_USAGE.md).

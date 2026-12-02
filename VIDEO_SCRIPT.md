# LatticePay: video recording script (temporary, removed once the video is up)

Length: **under 3:00**. Record the **whole screen** with your voice. Upload to YouTube as **Unlisted**.

Flow: **what** LatticePay is → **how** it works → live demo (add an employee with ML-DSA-87) → the Q-Day attack → close.

---

## 1. Set up (10 minutes before)

**Safety first**
- Close Notepad, VS Code tabs with `.env`, and anything that could show the **24 words**. Never open "Reveal recovery phrase" in QoreX.
- Windows notifications off: `Win + N` → Do not disturb.

**Terminal A: the website** (leave it running, minimise it)
```powershell
cd "$env:USERPROFILE\OneDrive\Desktop\latticepay\web"
```
```powershell
npm run dev
```

**Terminal B: backup only, not filmed** (only needed if QoreX signing fails, see section 4)
```powershell
cd "$env:USERPROFILE\OneDrive\Desktop\latticepay\contracts"
```

**Brave**
- Tab 1: `http://localhost:5173/#employer`, zoom 110% (`Ctrl` `+`), scrolled to the top.
- Tab 2: `https://github.com/Adityass0925/latticepay` (README with the banner).
- QoreX: the **TESTNET** banner shows and the employer account **0xBAa8…42AE** (the Ethereum / coin 60 one) is selected. Click
  **Connect Wallet → QoreX** on the site once, so it's already connected.

**Copy these now**
- The address you'll add, on the clipboard:
  ```
  0x26077d02805955215F56Cc05660Aca1D1413AE71
  ```
- Salary: `500`
- Spare addresses for a second or third take (an address can only be added once):
  ```
  0x67245505B5d064638215C2C44204030e1A49ba15
  0x671b1e7B5773441607084679b529904BeCb391e4
  0x45b230107Ff5FE9F9a6d9D091902800E9169f5BC
  ```

**Practice once without recording**: paste a spare address → **Add with ML-DSA-87** → **Sign with QoreX** → approve → wait for the ✔,
then close the dialog with **✕** (don't press Submit, so nobody is added). Read the words below out loud once with a timer.

**Start recording**: `Win + Shift + R` → drag over the whole screen → **microphone on** → **Start**.

---

## 2. Shot list and words (about 3 minutes)

| Time | Do this | Say this |
|---|---|---|
| **0:00–0:20** · *What* | Tab 1, top of the dashboard: the headline "Payroll that survives Q-Day" and the stat cards. | "This is LatticePay: quantum-safe stablecoin payroll on QoreChain. Payroll is a honeypot. One stolen key can add ghost employees, drain the treasury or redirect salaries. And on Q-Day, a quantum computer can recover exactly those ECDSA keys." |
| **0:20–1:00** · *How* | Click the **How it works** tab. Move the mouse down the **Who can do what** table, then over **Three layers of post-quantum defence**. | "Here's how it works. Anyone can fund the payroll, and salaries stream to employees every second. Anything that could steal money, like adding staff, changing pay or moving the treasury, needs the employer's account AND an ML-DSA-87 post-quantum signature, so it's hybrid. Only an employee's own ML-DSA-87 key can change where they're paid. The classical key alone can only withdraw a capped amount per day, and Lockdown freezes even that. Three layers: QoreChain's registered post-quantum keys and scoped EVM windows, the contract checking every signature with the pqcVerify precompile, and money rules that ring-fence earned wages." |
| **1:00–1:15** · *Live* | Click the **Employer** tab. Point at **Earned wages** ticking up, the **Team** table, then **Free balance**. | "This is the live contract on QoreChain testnet. Two salaries are streaming right now. What people have earned is ring-fenced: even the employer can only withdraw the free balance." |
| **1:15–1:55** · *Add an employee* | *Add an employee*: paste the address, salary **500** → **Add with ML-DSA-87**. Point at the signed text → **Sign with QoreX** → approve in QoreX → wait for **✔ Matches the ML-DSA-87 key registered on chain** → **Submit transaction** → approve in QoreX → the new row appears in the Team table. | "Let's add someone. The contract writes this text itself: the action, the salary, a nonce and a fifteen-minute deadline. QoreX signs it with my ML-DSA-87 key… the page checks it against the key registered on chain… and the contract verifies it again with QoreChain's pqcVerify precompile. Done: a new employee, authorised by a post-quantum signature." |
| **1:55–2:10** · *Proof* | Scroll to **On-chain activity**: the top line "ML-DSA-87 signature of 0xBAa8…42AE verified on chain". | "And here's the verification, on chain. Every sensitive action leaves one of these." |
| **2:10–2:45** · *Q-Day* | Click the **Q-Day drill** tab → **Run the attack** → the five rows turn red. | "Now Q-Day. Say an attacker recovers the employer's classical key. Ghost employee on a million a month: blocked. Drain the treasury: blocked. Raise the limit: blocked. Redirect a salary: blocked. The most they can take is today's capped allowance, from the free balance only, and one click on Lockdown stops even that." |
| **2:45–3:00** · *Close* | Tab 2: the README banner, then point at the **Live dashboard** link. | "26 Hardhat tests and a two-stage QoreChain AI audit back it up. Try the drill yourself at the live link. LatticePay: payroll that survives Q-Day." |

Stop the recording with the red button in the Snipping Tool bar. It saves an MP4 (in `Videos\Screen Recordings`).

---

## 3. Where ML-DSA shows up in the video (if a judge only skims)

1. The **How it works** tab: the ML-DSA-87 badges in "Who can do what" and the three layers of defence.
2. The **ML-DSA-87** badge and the exact signed text in the Add-employee dialog.
3. QoreX signing with the post-quantum key, then **✔ Matches the key registered on chain**.
4. The on-chain feed line **"ML-DSA-87 signature … verified on chain"**.
5. The Q-Day drill: every forged ML-DSA-87 signature is refused by the contract.

---

## 4. If something goes wrong

| Problem | Fix |
|---|---|
| The QoreX pop-up doesn't appear | Click the QoreX icon in Brave's toolbar; the request is waiting there. |
| **Sign with QoreX** fails | In the same dialog click **Copy command**, paste it into Terminal B, press Enter, copy the long `0x…` signature it prints, and paste it into the dialog's box. The ✔ check and **Submit** work the same. |
| "already an employee" or similar | Use a spare address from section 1. |
| "Connect QoreX as the employer" | QoreX is on the wrong account: pick the Ethereum (coin 60) account 0xBAa8…42AE. |
| Running long | The *How* part is the easiest to shorten: drop the "Three layers" sentence. |
| Over 3:00 | Trim the start and end in **Clipchamp** (built into Windows) and export at 1080p. |

---

## 5. Upload

- YouTube → Create → Upload video → **Visibility: Unlisted**.
- Title: `LatticePay: payroll that survives Q-Day (QoreChain Build Before Q-Day)`
- Description:
  ```
  Quantum-safe stablecoin payroll on QoreChain. Every sensitive action needs an ML-DSA-87 signature, verified on chain by the
  pqcVerify precompile. Live demo: https://adityass0925.github.io/latticepay/
  Code: https://github.com/Adityass0925/latticepay
  #BuildBeforeQDay
  ```
- Paste the YouTube link on the **project page** (video field) before **05:29 IST (23:59 UTC)**.

---

## 6. After recording

- Each employee you add costs the payroll 500 fUSD a month. If practice takes added extra spare addresses, tell me which and I'll remove
  them so the runway still lasts through judging (6–15 Dec).
- This file is temporary: it is removed from the repo once the video is uploaded.

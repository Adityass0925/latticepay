/**
 * payroll.ts - run the deployed LatticePayroll on the testnet.
 *
 *   npm run payroll -- status
 *   npm run payroll -- fund <amount>                    employer approves + funds the payroll
 *   npm run payroll -- add [employee|0x..] <monthly> [payout]   PQ-signed by the employer
 *   npm run payroll -- salary [employee|0x..] <monthly>        PQ-signed by the employer
 *   npm run payroll -- remove [employee|0x..]                  PQ-signed by the employer
 *   npm run payroll -- claim [employee|0x..]            anyone; pays the employee's payout address
 *   npm run payroll -- withdraw <amount> [to]           classical key, capped by the daily limit
 *   npm run payroll -- treasury-withdraw <amount> [to]  PQ-signed by the employer
 *   npm run payroll -- limit <amount>                   PQ-signed by the employer
 *   npm run payroll -- lockdown | unlock                classical | PQ-signed
 *   npm run payroll -- change-payout <0x..>             PQ-signed by the EMPLOYEE, relayed by the employer
 *   npm run payroll -- attack                           Q-Day simulation: the employer's classical key
 *                                                       with a forged ML-DSA-87 key (nothing is spent)
 *   npm run payroll -- selftest                         real ML-DSA-87 through the live precompiles
 *   npm run payroll -- sign <role> <base64 text>        print an ML-DSA-87 signature (web app fallback)
 */
import { evmToQor, generatePqcKeypair } from "@qorechain/sdk";
import { messagePqSignBytes, pqSign } from "@qorechain/qoresign";
import { formatUnits, parseUnits, toBytes, toHex, type Abi, type Hex } from "viem";

import {
  ERC20_ABI,
  account,
  artifact,
  loadDeployment,
  pqSignText,
  pub,
  wallet,
  why,
  windowHint,
  type Role,
} from "./lib.js";

const d = (() => {
  try {
    return loadDeployment();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
})();
const abi: Abi = artifact("LatticePayroll").abi;
const PAYROLL = d.payroll;
const amt = (s: string) => parseUnits(s, d.tokenDecimals);
const fmt = (v: bigint) => `${formatUnits(v, d.tokenDecimals)} ${d.tokenSymbol}`;

const read = <T>(functionName: string, args: readonly unknown[] = []) =>
  pub.readContract({ address: PAYROLL, abi, functionName, args }) as Promise<T>;

async function resolveAddress(who: string | undefined): Promise<Hex> {
  if (!who || who === "employee") return (await account("employee")).evm as Hex;
  if (who === "employer") return (await account("employer")).evm as Hex;
  if (/^0x[0-9a-fA-F]{40}$/.test(who)) return who as Hex;
  throw new Error(`"${who}" is not "employee", "employer" or a 0x address`);
}

async function send(role: Role, functionName: string, args: readonly unknown[]): Promise<void> {
  const acc = await account(role);
  const w = wallet(acc);
  try {
    const gas = await pub.estimateContractGas({ address: PAYROLL, abi, functionName, args, account: w.account });
    const hash = await w.writeContract({ address: PAYROLL, abi, functionName, args, gas: (gas * 13n) / 10n });
    const r = await pub.waitForTransactionReceipt({ hash });
    console.log(`  ${r.status === "success" ? "OK" : "REVERTED"}  tx ${hash}  gas ${r.gasUsed}`);
  } catch (e) {
    const msg = why(e);
    console.log(`  REFUSED: ${msg}${windowHint(msg)}`);
    process.exitCode = 1;
  }
}

async function chainDeadline(): Promise<bigint> {
  const block = await pub.getBlock();
  return block.timestamp + 15n * 60n; // 15 minutes
}

/** Build the message on chain, sign it with `signer`'s ML-DSA-87 key, submit from `sender`. */
async function pqAction(opts: {
  signer: Role;
  sender?: Role;
  fn: string;
  messageFn: string;
  args: readonly unknown[];
}): Promise<void> {
  const deadline = await chainDeadline();
  const text = await read<string>(opts.messageFn, [...opts.args, deadline]);
  const signer = await account(opts.signer);
  const sig = pqSignText(signer, text);
  console.log(`${opts.signer} signs with ML-DSA-87 (${(sig.length - 2) / 2}-byte signature):`);
  console.log(text.replace(/^/gm, "  | "));
  await send(opts.sender ?? "employer", opts.fn, [...opts.args, deadline, sig]);
}

const commands: Record<string, (...a: string[]) => Promise<void>> = {
  async status() {
    const [balance, liabilities, free, runway, limit, remaining, locked, count] = await Promise.all([
      pub.readContract({ address: d.token, abi: ERC20_ABI, functionName: "balanceOf", args: [PAYROLL] }),
      read<bigint>("totalLiabilities"),
      read<bigint>("freeBalance"),
      read<bigint>("runwaySeconds"),
      read<bigint>("dailyLimit"),
      read<bigint>("remainingDailyAllowance"),
      read<boolean>("locked"),
      read<bigint>("employeeCount"),
    ]);
    const days = runway > 10n ** 30n ? "no salaries streaming" : `${(Number(runway) / 86400).toFixed(1)} days`;
    console.log(`LatticePayroll ${PAYROLL}  (${evmToQor(PAYROLL)})`);
    console.log(`  employer     ${d.employer}`);
    console.log(`  treasury     ${fmt(balance)}`);
    console.log(`  earned wages ${fmt(liabilities)}  (ring-fenced)`);
    console.log(`  free         ${fmt(free)}`);
    console.log(`  runway       ${days}`);
    console.log(`  daily limit  ${fmt(limit)} (${fmt(remaining)} left today)${locked ? "  LOCKED" : ""}`);
    for (let i = 0n; i < count; i++) {
      const who = await read<Hex>("employeeAt", [i]);
      const [, active, payout, monthly, , owed] = await read<[boolean, boolean, Hex, bigint, bigint, bigint]>("getEmployee", [who]);
      console.log(`  employee ${who} ${active ? "active" : "removed"}: ${fmt(monthly)}/month, owed ${fmt(owed)}, paid to ${payout}`);
    }
  },

  async fund(amount) {
    if (!amount) throw new Error("Usage: fund <amount>");
    const acc = await account("employer");
    const w = wallet(acc);
    const value = amt(amount);
    const allowance = await pub.readContract({ address: d.token, abi: ERC20_ABI, functionName: "allowance", args: [acc.evm as Hex, PAYROLL] });
    if (allowance < value) {
      const h = await w.writeContract({ address: d.token, abi: ERC20_ABI, functionName: "approve", args: [PAYROLL, value] });
      await pub.waitForTransactionReceipt({ hash: h });
      console.log(`approved ${fmt(value)}: ${h}`);
    }
    console.log(`funding ${fmt(value)}`);
    await send("employer", "fund", [value]);
  },

  async add(who, monthly, payout) {
    if (!monthly) throw new Error("Usage: add [employee|0x..] <monthly salary> [payout]");
    const employee = await resolveAddress(who);
    await pqAction({ signer: "employer", fn: "addEmployee", messageFn: "addEmployeeMessage", args: [employee, (payout as Hex) ?? employee, amt(monthly)] });
  },

  async salary(who, monthly) {
    if (!monthly) throw new Error("Usage: salary [employee|0x..] <monthly salary>");
    await pqAction({ signer: "employer", fn: "setSalary", messageFn: "setSalaryMessage", args: [await resolveAddress(who), amt(monthly)] });
  },

  async remove(who) {
    await pqAction({ signer: "employer", fn: "removeEmployee", messageFn: "removeEmployeeMessage", args: [await resolveAddress(who)] });
  },

  async claim(who) {
    const employee = await resolveAddress(who);
    console.log(`claiming for ${employee}: owed ${fmt(await read<bigint>("owedTo", [employee]))}`);
    await send("employer", "claim", [employee]);
  },

  async withdraw(amount, to) {
    if (!amount) throw new Error("Usage: withdraw <amount> [to]");
    console.log(`classical-key withdrawal of ${fmt(amt(amount))} (daily limit applies)`);
    await send("employer", "withdrawWithinLimit", [await resolveAddress(to ?? "employer"), amt(amount)]);
  },

  async "treasury-withdraw"(amount, to) {
    if (!amount) throw new Error("Usage: treasury-withdraw <amount> [to]");
    const dest = await resolveAddress(to ?? "employer");
    await pqAction({ signer: "employer", fn: "treasuryWithdraw", messageFn: "treasuryWithdrawMessage", args: [dest, amt(amount)] });
  },

  async limit(amount) {
    if (!amount) throw new Error("Usage: limit <amount>");
    await pqAction({ signer: "employer", fn: "setDailyLimit", messageFn: "setDailyLimitMessage", args: [amt(amount)] });
  },

  async lockdown() {
    await send("employer", "lockdown", []);
  },

  async unlock() {
    await pqAction({ signer: "employer", fn: "unlock", messageFn: "unlockMessage", args: [] });
  },

  async "change-payout"(newPayout) {
    if (!newPayout || !/^0x[0-9a-fA-F]{40}$/.test(newPayout)) throw new Error("Usage: change-payout <0x new payout address>");
    const employee = (await account("employee")).evm as Hex;
    // The employee signs; the employer relays (the employee needs no EVM window at all).
    await pqAction({ signer: "employee", sender: "employer", fn: "changePayout", messageFn: "changePayoutMessage", args: [employee, newPayout] });
  },

  async attack() {
    const employer = await account("employer");
    const attackerKey = generatePqcKeypair(); // NOT the employer's ML-DSA-87 key
    const deadline = await chainDeadline();
    const ghost = "0x000000000000000000000000000000000000dEaD" as Hex;
    let victim: Hex | undefined;
    if ((await read<bigint>("employeeCount")) > 0n) victim = await read<Hex>("employeeAt", [0n]);
    const forge = (text: string) => toHex(pqSign(attackerKey.secretKey, messagePqSignBytes(d.cosmosChainId, text)));
    const limit = await read<bigint>("remainingDailyAllowance");

    console.log("Q-DAY SIMULATION");
    console.log(`The attacker recovered the employer's secp256k1 key (${employer.evm}).`);
    console.log("They can send transactions, but they do not have the employer's ML-DSA-87 key.");
    console.log("Each attempt is simulated against the live contract and precompiles; nothing is spent.\n");

    const attempts: { what: string; fn: string; msgFn?: string; args: readonly unknown[] }[] = [
      { what: "Add a ghost employee on 1,000,000/month", fn: "addEmployee", msgFn: "addEmployeeMessage", args: [ghost, ghost, amt("1000000")] },
      { what: "Drain the treasury", fn: "treasuryWithdraw", msgFn: "treasuryWithdrawMessage", args: [ghost, await read<bigint>("freeBalance")] },
      { what: "Raise the daily limit to 1,000,000", fn: "setDailyLimit", msgFn: "setDailyLimitMessage", args: [amt("1000000")] },
      ...(victim ? [{ what: "Divert an employee's salary", fn: "changePayout", msgFn: "changePayoutMessage", args: [victim, ghost] }] : []),
      { what: `Withdraw over the daily limit (${fmt(limit + 1n)})`, fn: "withdrawWithinLimit", args: [ghost, limit + 1n] },
    ];
    for (const a of attempts) {
      let args = a.args;
      if (a.msgFn) {
        const text = await read<string>(a.msgFn, [...a.args, deadline]);
        args = [...a.args, deadline, forge(text)];
      }
      try {
        await pub.simulateContract({ address: PAYROLL, abi, functionName: a.fn, args, account: employer.evm as Hex });
        console.log(`  ALLOWED   ${a.what}   <- unexpected!`);
        process.exitCode = 1;
      } catch (e) {
        console.log(`  BLOCKED   ${a.what.padEnd(46)} ${why(e)}`);
      }
    }
    console.log(`\nMost the stolen classical key can take: ${fmt(limit)} today, and only from the free balance.`);
    console.log("Employees' earned wages and payout addresses stay untouchable.");
  },

  async selftest() {
    const employer = await account("employer");
    const KEYS = "0x0000000000000000000000000000000000000a02" as Hex;
    const VERIFY = "0x0000000000000000000000000000000000000a01" as Hex;
    const pqAbi = [
      { type: "function", name: "pqcKeyStatus", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "bool" }, { type: "uint8" }, { type: "bytes" }, { type: "bool" }] },
      { type: "function", name: "pqcVerify", stateMutability: "view", inputs: [{ name: "p", type: "bytes" }, { name: "s", type: "bytes" }, { name: "m", type: "bytes" }], outputs: [{ type: "bool" }] },
    ] as const;
    const [registered, alg, pubkey, proven] = await pub.readContract({ address: KEYS, abi: pqAbi, functionName: "pqcKeyStatus", args: [employer.evm as Hex] });
    const matches = pubkey.toLowerCase() === toHex(employer.pqc.publicKey).toLowerCase();
    console.log(`pqcKeyStatus(${employer.evm}): registered=${registered} algorithm=${alg} proven=${proven} key=${(pubkey.length - 2) / 2} bytes, matches local key: ${matches}`);

    const text = await read<string>("unlockMessage", [await chainDeadline()]);
    const message = await read<Hex>("pqSignBytes", [text]);
    const sig = pqSignText(employer, text);
    const ok = await pub.readContract({ address: VERIFY, abi: pqAbi, functionName: "pqcVerify", args: [pubkey, sig, message] });
    const tampered = toBytes(message);
    tampered[tampered.length - 1] ^= 1;
    const bad = await pub.readContract({ address: VERIFY, abi: pqAbi, functionName: "pqcVerify", args: [pubkey, sig, toHex(tampered)] });
    console.log(`pqcVerify(real ML-DSA-87 signature)            -> ${ok}`);
    console.log(`pqcVerify(same signature, 1 bit of msg flipped) -> ${bad}`);
    if (!(registered && proven && matches && ok && !bad)) process.exitCode = 1;
  },

  async sign(role, b64) {
    if (!b64) throw new Error("Usage: sign <employer|employee> <base64 text from the web app>");
    const text = Buffer.from(b64, "base64").toString("utf8");
    const acc = await account(role === "employee" ? "employee" : "employer");
    console.log(text.replace(/^/gm, "  | "));
    console.log("\nML-DSA-87 signature (paste it into the web app):\n");
    console.log(pqSignText(acc, text));
  },
};

const [cmd = "status", ...args] = process.argv.slice(2);
const run = commands[cmd];
if (!run) {
  console.error(`Unknown command "${cmd}". Use: ${Object.keys(commands).join(" | ")}`);
  process.exit(1);
}
run(...args).catch((e: unknown) => {
  console.error(why(e));
  process.exitCode = 1;
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { messagePqSignBytes, pqKeyFromSeed, pqSign, pqVerify } from "@qorechain/qoresign";
import { network } from "hardhat";
import { concat, encodeFunctionData, getAddress, keccak256, parseUnits, toBytes, toHex, type Address, type Hex } from "viem";

/**
 * LatticePayroll tests, on Hardhat's simulated network.
 *
 * Hardhat's EVM has no QoreChain precompiles, so MockQorePqc is copied to
 * 0x...0a01 (pqcVerify) and 0x...0a02 (pqcKeyStatus). A mock "signature" is
 * keccak256("mock-ml-dsa-87" ++ pubkey ++ signedBytes): it still proves the
 * contract binds the right KEY and the right MESSAGE. Real ML-DSA-87 runs on
 * the testnet: `npm run payroll -- selftest`.
 */

const PQC_VERIFY = "0x0000000000000000000000000000000000000a01";
const PQC_KEYS = "0x0000000000000000000000000000000000000a02";
const CHAIN_ID = "qorechain-diana";
const WAD = 10n ** 18n;
const MONTH = 30n * 24n * 3600n;
const usd = (n: string) => parseUnits(n, 6);

// Stand-ins for registered ML-DSA-87 public keys (any distinct bytes work with the mock).
const KEY = {
  employer: "0xe0e0e0e0e0e0e0e0" as Hex,
  alice: "0xa11ce0a11ce0a11c" as Hex,
  bob: "0xb0b0b0b0b0b0b0b0" as Hex,
  attacker: "0xbadbadbadbadbad0" as Hex,
};

/** QoreSign message domain: the bytes ML-DSA-87 signs for `text`. */
const signBytes = (text: string) => toBytes(`qorechain-msg-v1|${CHAIN_ID}|${text}`);
/** A signature the mock precompile accepts for `pubkey` over `text`. */
const mockSign = (pubkey: Hex, text: string) =>
  keccak256(concat([toBytes("mock-ml-dsa-87"), toBytes(pubkey), signBytes(text)]));

describe("LatticePayroll", async () => {
  const { viem, networkHelpers } = await network.create();
  const { time, loadFixture } = networkHelpers;
  const publicClient = await viem.getPublicClient();
  const testClient = await viem.getTestClient();
  const [, employerW, aliceW, bobW, malloryW] = await viem.getWalletClients();
  const employer = getAddress(employerW.account.address);
  const alice = getAddress(aliceW.account.address);
  const bob = getAddress(bobW.account.address);
  const mallory = getAddress(malloryW.account.address);
  const alicePayout = getAddress("0x00000000000000000000000000000000000a11ce");
  const ghost = getAddress("0x000000000000000000000000000000000000dEaD");

  async function deployFixture() {
    // Install the mock precompiles and register the keys.
    const impl = await viem.deployContract("MockQorePqc");
    const code = await publicClient.getCode({ address: impl.address });
    await testClient.setCode({ address: PQC_VERIFY, bytecode: code! });
    await testClient.setCode({ address: PQC_KEYS, bytecode: code! });
    const keys = await viem.getContractAt("MockQorePqc", PQC_KEYS);
    await keys.write.setKey([employer, true, 1, KEY.employer, true]);
    await keys.write.setKey([alice, true, 1, KEY.alice, true]);
    await keys.write.setKey([bob, true, 1, KEY.bob, true]);

    const token = await viem.deployContract("DemoUSD");
    const payroll = await viem.deployContract("LatticePayroll", [token.address, employer, CHAIN_ID, usd("500")]);
    const as = (w: typeof employerW) => ({
      payroll: viem.getContractAt("LatticePayroll", payroll.address, { client: { wallet: w } }),
      token: viem.getContractAt("DemoUSD", token.address, { client: { wallet: w } }),
    });
    const byEmployer = { payroll: await as(employerW).payroll, token: await as(employerW).token };
    const byMallory = { payroll: await as(malloryW).payroll };
    const byBob = { payroll: await as(bobW).payroll };

    await token.write.mint([employer, usd("100000")]);
    await byEmployer.token.write.approve([payroll.address, usd("100000")]);
    await byEmployer.payroll.write.fund([usd("10000")]);
    return { keys, token, payroll, byEmployer, byMallory, byBob };
  }

  const deadline = async () => BigInt(await time.latest()) + 3600n;

  /** Employer-signed addEmployee, submitted by `sender` (default: the employer). */
  async function addEmployee(
    f: Awaited<ReturnType<typeof deployFixture>>,
    employee: Address,
    payout: Address,
    monthly: bigint,
    opts: { signer?: Hex; sender?: typeof f.byEmployer.payroll } = {},
  ) {
    const d = await deadline();
    const text = await f.payroll.read.addEmployeeMessage([employee, payout, monthly, d]);
    const sig = mockSign(opts.signer ?? KEY.employer, text);
    return (opts.sender ?? f.byEmployer.payroll).write.addEmployee([employee, payout, monthly, d, sig]);
  }

  // ------------------------------------------------------------------ streaming

  it("streams salary every second and pays it to the payout address", async () => {
    const f = await loadFixture(deployFixture);
    await addEmployee(f, alice, alicePayout, usd("3000"));
    const start = BigInt(await time.latest());
    const rate = (usd("3000") * WAD) / MONTH;

    await time.setNextBlockTimestamp(start + 15n * 24n * 3600n);
    await f.byMallory.payroll.write.claim([alice]); // anyone may trigger it

    const expected = (rate * 15n * 24n * 3600n) / WAD;
    assert.equal(await f.token.read.balanceOf([alicePayout]), expected);
    assert.ok(expected > usd("1499.99") && expected <= usd("1500"));
    assert.equal(await f.payroll.read.owedTo([alice]), 0n);
  });

  it("keeps liabilities equal to what every employee is owed", async () => {
    const f = await loadFixture(deployFixture);
    await addEmployee(f, alice, alicePayout, usd("3000"));
    await addEmployee(f, bob, bob, usd("4500"));
    await time.increase(7 * 24 * 3600);
    await f.payroll.write.claim([alice]);
    await time.increase(3 * 24 * 3600);

    const owed = (await f.payroll.read.owedTo([alice])) + (await f.payroll.read.owedTo([bob]));
    const liabilities = await f.payroll.read.totalLiabilities();
    assert.ok(liabilities >= owed && liabilities - owed <= 2n, `liabilities ${liabilities} vs owed ${owed}`);
  });

  it("changes a salary from that moment on", async () => {
    const f = await loadFixture(deployFixture);
    await addEmployee(f, alice, alicePayout, usd("3000"));
    await time.increase(10 * 24 * 3600);
    const d = await deadline();
    const text = await f.payroll.read.setSalaryMessage([alice, usd("6000"), d]);
    await viem.assertions.emitWithArgs(
      f.byEmployer.payroll.write.setSalary([alice, usd("6000"), d, mockSign(KEY.employer, text)]),
      f.payroll,
      "SalaryChanged",
      [alice, usd("3000"), usd("6000")],
    );
    const [, , , monthly] = await f.payroll.read.getEmployee([alice]);
    assert.equal(monthly, usd("6000"));
    assert.equal(await f.payroll.read.totalRateWad(), (usd("6000") * WAD) / MONTH);
  });

  it("stops the stream on removal but keeps earned salary claimable", async () => {
    const f = await loadFixture(deployFixture);
    await addEmployee(f, alice, alicePayout, usd("3000"));
    await time.increase(10 * 24 * 3600);
    const d = await deadline();
    const text = await f.payroll.read.removeEmployeeMessage([alice, d]);
    await f.byEmployer.payroll.write.removeEmployee([alice, d, mockSign(KEY.employer, text)]);
    const owedAtRemoval = await f.payroll.read.owedTo([alice]);
    assert.ok(owedAtRemoval > usd("999"));

    await time.increase(10 * 24 * 3600);
    assert.equal(await f.payroll.read.owedTo([alice]), owedAtRemoval, "nothing accrues after removal");
    assert.equal(await f.payroll.read.totalRateWad(), 0n);
    await f.payroll.write.claim([alice]);
    assert.equal(await f.token.read.balanceOf([alicePayout]), owedAtRemoval);
  });

  it("pays what it can when the treasury runs short; the rest stays owed", async () => {
    const f = await loadFixture(deployFixture);
    await addEmployee(f, alice, alicePayout, usd("30000")); // treasury holds only 10,000
    await time.increase(15 * 24 * 3600);
    await f.payroll.write.claim([alice]);
    assert.equal(await f.token.read.balanceOf([alicePayout]), usd("10000"));
    assert.ok((await f.payroll.read.owedTo([alice])) > usd("4999"));
    assert.equal(await f.payroll.read.runwaySeconds(), 0n);
  });

  // ---------------------------------------------------- classical-key limits

  it("caps classical-key withdrawals per UTC day", async () => {
    const f = await loadFixture(deployFixture);
    await f.byEmployer.payroll.write.withdrawWithinLimit([employer, usd("300")]);
    await f.byEmployer.payroll.write.withdrawWithinLimit([employer, usd("200")]);
    await viem.assertions.revertWithCustomErrorWithArgs(
      f.byEmployer.payroll.write.withdrawWithinLimit([employer, usd("1")]),
      f.payroll,
      "DailyLimitExceeded",
      [0n],
    );
    await time.increase(24 * 3600);
    await f.byEmployer.payroll.write.withdrawWithinLimit([employer, usd("500")]);
    assert.equal(await f.payroll.read.remainingDailyAllowance(), 0n);
  });

  it("only the employer may use the daily allowance", async () => {
    const f = await loadFixture(deployFixture);
    await viem.assertions.revertWithCustomError(
      f.byMallory.payroll.write.withdrawWithinLimit([mallory, usd("1")]),
      f.payroll,
      "NotEmployer",
    );
  });

  it("ring-fences earned wages, even from a PQ-signed treasury withdrawal", async () => {
    const f = await loadFixture(deployFixture);
    await addEmployee(f, alice, alicePayout, usd("9000"));
    await time.increase(20 * 24 * 3600); // ~6,000 earned out of a 10,000 treasury
    const free = await f.payroll.read.freeBalance();
    assert.ok(free < usd("4001") && free > usd("3990"));

    const d = await deadline();
    const tooMuch = usd("5000");
    const text = await f.payroll.read.treasuryWithdrawMessage([employer, tooMuch, d]);
    await viem.assertions.revertWithCustomError(
      f.byEmployer.payroll.write.treasuryWithdraw([employer, tooMuch, d, mockSign(KEY.employer, text)]),
      f.payroll,
      "InsufficientFreeBalance",
    );
    // The free part can be withdrawn with the PQ key.
    const d2 = await deadline();
    const ok = await f.payroll.read.treasuryWithdrawMessage([employer, usd("3900"), d2]);
    await f.byEmployer.payroll.write.treasuryWithdraw([employer, usd("3900"), d2, mockSign(KEY.employer, ok)]);
  });

  it("lockdown freezes classical withdrawals until a PQ-signed unlock", async () => {
    const f = await loadFixture(deployFixture);
    await f.byEmployer.payroll.write.lockdown();
    await viem.assertions.revertWithCustomError(
      f.byEmployer.payroll.write.withdrawWithinLimit([employer, usd("1")]),
      f.payroll,
      "Locked",
    );
    const d = await deadline();
    const text = await f.payroll.read.unlockMessage([d]);
    await f.byEmployer.payroll.write.unlock([d, mockSign(KEY.employer, text)]);
    await f.byEmployer.payroll.write.withdrawWithinLimit([employer, usd("1")]);
  });

  // ------------------------------------------------- post-quantum authorisation

  it("needs the employer's ML-DSA-87 signature to add an employee", async () => {
    const f = await loadFixture(deployFixture);
    await viem.assertions.revertWithCustomError(
      addEmployee(f, ghost, ghost, usd("50000"), { signer: KEY.attacker }),
      f.payroll,
      "BadPqSignature",
    );
  });

  it("binds the signature to the exact employee and salary", async () => {
    const f = await loadFixture(deployFixture);
    const d = await deadline();
    const text = await f.payroll.read.addEmployeeMessage([alice, alicePayout, usd("3000"), d]);
    const sig = mockSign(KEY.employer, text);
    await viem.assertions.revertWithCustomError(
      f.byEmployer.payroll.write.addEmployee([alice, alicePayout, usd("30000"), d, sig]),
      f.payroll,
      "BadPqSignature",
    );
    await viem.assertions.revertWithCustomError(
      f.byEmployer.payroll.write.addEmployee([alice, ghost, usd("3000"), d, sig]),
      f.payroll,
      "BadPqSignature",
    );
    await f.byEmployer.payroll.write.addEmployee([alice, alicePayout, usd("3000"), d, sig]);
  });

  it("accepts a signature once (per-signer nonce)", async () => {
    const f = await loadFixture(deployFixture);
    const d = await deadline();
    const text = await f.payroll.read.setDailyLimitMessage([usd("1000"), d]);
    const sig = mockSign(KEY.employer, text);
    await f.byEmployer.payroll.write.setDailyLimit([usd("1000"), d, sig]);
    assert.equal(await f.payroll.read.pqNonce([employer]), 1n);
    await viem.assertions.revertWithCustomError(
      f.byEmployer.payroll.write.setDailyLimit([usd("1000"), d, sig]),
      f.payroll,
      "BadPqSignature",
    );
  });

  it("refuses expired signatures and deadlines too far ahead", async () => {
    const f = await loadFixture(deployFixture);
    const now = BigInt(await time.latest());
    const past = now - 1n;
    const tPast = await f.payroll.read.unlockMessage([past]);
    await viem.assertions.revertWithCustomErrorWithArgs(
      f.byEmployer.payroll.write.unlock([past, mockSign(KEY.employer, tPast)]),
      f.payroll,
      "SignatureExpired",
      [past],
    );
    const far = now + 3n * 24n * 3600n;
    const tFar = await f.payroll.read.unlockMessage([far]);
    await viem.assertions.revertWithCustomErrorWithArgs(
      f.byEmployer.payroll.write.unlock([far, mockSign(KEY.employer, tFar)]),
      f.payroll,
      "DeadlineTooFar",
      [far],
    );
  });

  it("refuses signers whose key is missing, unproven or not ML-DSA-87", async () => {
    const f = await loadFixture(deployFixture);
    const tryUnlock = async () => {
      const d = await deadline();
      const text = await f.payroll.read.unlockMessage([d]);
      return f.byEmployer.payroll.write.unlock([d, mockSign(KEY.employer, text)]);
    };
    await f.keys.write.setKey([employer, false, 1, "0x", false]);
    await viem.assertions.revertWithCustomErrorWithArgs(tryUnlock(), f.payroll, "PqKeyNotRegistered", [employer]);
    await f.keys.write.setKey([employer, true, 1, KEY.employer, false]);
    await viem.assertions.revertWithCustomErrorWithArgs(tryUnlock(), f.payroll, "PqKeyNotProven", [employer]);
    await f.keys.write.setKey([employer, true, 2, KEY.employer, true]);
    await viem.assertions.revertWithCustomErrorWithArgs(tryUnlock(), f.payroll, "UnsupportedPqAlgorithm", [2]);
  });

  // Audit stage 1, finding 1: setDailyLimit / unlock "missing access control".
  it("employer actions are hybrid: the employer's account AND its ML-DSA-87 signature", async () => {
    const f = await loadFixture(deployFixture);
    // A VALID employer signature is refused when someone else submits it...
    await viem.assertions.revertWithCustomError(
      addEmployee(f, alice, alicePayout, usd("3000"), { sender: f.byBob.payroll }),
      f.payroll,
      "NotEmployer",
    );
    const d = await deadline();
    const limitText = await f.payroll.read.setDailyLimitMessage([usd("1000000"), d]);
    await viem.assertions.revertWithCustomError(
      f.byMallory.payroll.write.setDailyLimit([usd("1000000"), d, mockSign(KEY.employer, limitText)]),
      f.payroll,
      "NotEmployer",
    );
    await f.byEmployer.payroll.write.lockdown();
    const unlockText = await f.payroll.read.unlockMessage([d]);
    await viem.assertions.revertWithCustomError(
      f.byMallory.payroll.write.unlock([d, mockSign(KEY.employer, unlockText)]),
      f.payroll,
      "NotEmployer",
    );
    const treasuryText = await f.payroll.read.treasuryWithdrawMessage([mallory, usd("1"), d]);
    await viem.assertions.revertWithCustomError(
      f.byMallory.payroll.write.treasuryWithdraw([mallory, usd("1"), d, mockSign(KEY.employer, treasuryText)]),
      f.payroll,
      "NotEmployer",
    );
    // ...nothing changed, and no nonce was used up...
    assert.equal(await f.payroll.read.dailyLimit(), usd("500"));
    assert.equal(await f.payroll.read.locked(), true);
    assert.equal(await f.payroll.read.pqNonce([employer]), 0n);
    // ...and the same signatures work from the employer's own account.
    await f.byEmployer.payroll.write.unlock([d, mockSign(KEY.employer, unlockText)]);
    assert.equal(await f.payroll.read.locked(), false);
  });

  it("lets anyone relay an employee's PQ-signed payout change (the employee needs no gas)", async () => {
    const f = await loadFixture(deployFixture);
    await addEmployee(f, alice, alicePayout, usd("3000"));
    const d = await deadline();
    const newPayout = getAddress("0x00000000000000000000000000000000000b0a75");
    const text = await f.payroll.read.changePayoutMessage([alice, newPayout, d]);
    await f.byBob.payroll.write.changePayout([alice, newPayout, d, mockSign(KEY.alice, text)]);
    const [, , payout] = await f.payroll.read.getEmployee([alice]);
    assert.equal(payout, newPayout);
  });

  // Audit stage 1, finding 2: "_ceilDiv" (now OpenZeppelin Math.ceilDiv).
  it("rounds earned wages UP when ring-fencing them, and zero stays zero", async () => {
    const f = await loadFixture(deployFixture);
    const treasury = usd("10000");
    assert.equal(await f.payroll.read.totalLiabilities(), 0n);
    assert.equal(await f.payroll.read.freeBalance(), treasury);

    await addEmployee(f, alice, alicePayout, usd("3000"));
    await time.increase(1); // one second of a 3,000/month salary = 1157.407... base units
    assert.equal(await f.payroll.read.owedTo([alice]), 1157n); // the employee is owed the floor
    assert.equal(await f.payroll.read.totalLiabilities(), 1158n); // the employer must keep the ceiling
    assert.equal(await f.payroll.read.freeBalance(), treasury - 1158n);
  });

  // Audit stage 1, finding 3: "front-running in claim".
  it("front-running a claim gains the caller nothing", async () => {
    const f = await loadFixture(deployFixture);
    await addEmployee(f, alice, alicePayout, usd("3000"));
    await time.increase(10 * 24 * 3600);
    const before = await f.token.read.balanceOf([f.payroll.address]);

    await f.byMallory.payroll.write.claim([alice]); // Mallory jumps in before Alice
    const paid = await f.token.read.balanceOf([alicePayout]);
    assert.ok(paid > usd("999"));
    assert.equal(await f.token.read.balanceOf([mallory]), 0n);
    assert.equal(before - (await f.token.read.balanceOf([f.payroll.address])), paid);
  });

  it("puts a human-readable, nonce-bound text in front of the signer", async () => {
    const f = await loadFixture(deployFixture);
    const text = await f.payroll.read.addEmployeeMessage([alice, alicePayout, usd("3000.5"), 1700000000n]);
    assert.match(text, /^LatticePay authorization\nAction: Add employee\n/);
    assert.match(text, /Network: qorechain-diana \(EVM \d+\)\n/);
    assert.match(text, /Nonce: 0\n/);
    assert.match(text, /Monthly salary: 3000\.500000 dUSD$/);
    assert.ok(text.includes(`Employee: ${alice}`));
  });

  it("signs exactly the bytes QoreSign / QoreX sign (real ML-DSA-87, off chain)", async () => {
    const f = await loadFixture(deployFixture);
    const text = await f.payroll.read.changePayoutMessage([alice, alicePayout, 1700000000n]);
    const onChain = await f.payroll.read.pqSignBytes([text]);
    assert.equal(onChain, toHex(messagePqSignBytes(CHAIN_ID, text)));

    const key = pqKeyFromSeed(new Uint8Array(32).fill(7));
    const sig = pqSign(key.secretKey, messagePqSignBytes(CHAIN_ID, text));
    assert.equal(sig.length, 4627);
    assert.ok(pqVerify(key.publicKey, toBytes(onChain), sig));
    assert.ok(!pqVerify(key.publicKey, signBytes(text + " "), sig));
  });

  // ---------------------------------------------------- payroll diversion fraud

  it("only the employee's own PQ key can change where they are paid", async () => {
    const f = await loadFixture(deployFixture);
    await addEmployee(f, alice, alicePayout, usd("3000"));
    const d = await deadline();
    const text = await f.payroll.read.changePayoutMessage([alice, ghost, d]);

    // The employer cannot redirect Alice's salary...
    await viem.assertions.revertWithCustomError(
      f.byEmployer.payroll.write.changePayout([alice, ghost, d, mockSign(KEY.employer, text)]),
      f.payroll,
      "BadPqSignature",
    );
    // ...and neither can a thief holding Alice's classical key.
    const byAlice = await viem.getContractAt("LatticePayroll", f.payroll.address, { client: { wallet: aliceW } });
    await viem.assertions.revertWithCustomError(
      byAlice.write.changePayout([alice, ghost, d, mockSign(KEY.attacker, text)]),
      f.payroll,
      "BadPqSignature",
    );

    // Alice herself can, with her ML-DSA-87 key; later claims follow.
    const newPayout = getAddress("0x00000000000000000000000000000000000b0a75");
    const ok = await f.payroll.read.changePayoutMessage([alice, newPayout, d]);
    await byAlice.write.changePayout([alice, newPayout, d, mockSign(KEY.alice, ok)]);
    await time.increase(24 * 3600);
    await f.payroll.write.claim([alice]);
    assert.ok((await f.token.read.balanceOf([newPayout])) > usd("99"));
    assert.equal(await f.token.read.balanceOf([ghost]), 0n);
  });

  // ------------------------------------------------------ audit stage 2 findings

  // Finding 1: "reentrancy via payout address".
  it("cannot be re-entered by a hostile token or payout address while it pays out", async () => {
    await loadFixture(deployFixture); // installs the mock precompiles and keys
    const token = await viem.deployContract("ReentrantToken");
    const payroll = await viem.deployContract("LatticePayroll", [token.address, employer, CHAIN_ID, usd("500")]);
    const asEmployer = await viem.getContractAt("LatticePayroll", payroll.address, { client: { wallet: employerW } });
    const tokenAsEmployer = await viem.getContractAt("ReentrantToken", token.address, { client: { wallet: employerW } });
    await token.write.mint([employer, usd("10000")]);
    await tokenAsEmployer.write.approve([payroll.address, usd("10000")]);
    await asEmployer.write.fund([usd("10000")]);
    const d = await deadline();
    const text = await payroll.read.addEmployeeMessage([alice, alicePayout, usd("3000"), d]);
    await asEmployer.write.addEmployee([alice, alicePayout, usd("3000"), d, mockSign(KEY.employer, text)]);
    await time.increase(10 * 24 * 3600);

    // When the payout lands, the token calls claim(alice) again from inside the transfer.
    const reenter = encodeFunctionData({ abi: payroll.abi, functionName: "claim", args: [alice] });
    await token.write.arm([alicePayout, payroll.address, reenter]);
    await viem.assertions.revertWithCustomError(payroll.write.claim([alice]), payroll, "ReentrancyGuardReentrantCall");
    assert.equal(await token.read.balanceOf([alicePayout]), 0n); // nothing paid twice, nothing paid at all
    assert.equal(await token.read.balanceOf([payroll.address]), usd("10000"));
  });

  // Finding 2: "integer overflow in the rate calculation".
  it("refuses absurd salaries with checked arithmetic instead of wrapping", async () => {
    const f = await loadFixture(deployFixture);
    const absurd = (2n ** 256n - 1n) / WAD + 1n; // monthlySalary * 1e18 no longer fits in 256 bits
    await assert.rejects(addEmployee(f, alice, alicePayout, absurd), /overflow/i);
    assert.equal(await f.payroll.read.totalRateWad(), 0n);
    assert.equal(await f.payroll.read.pqNonce([employer]), 0n); // the whole call reverted
  });

  // Finding 3: "dependency on precompile availability".
  it("fails closed if the PQC precompiles vanish, while funding, claims and the capped key keep working", async () => {
    const f = await loadFixture(deployFixture);
    await addEmployee(f, alice, alicePayout, usd("3000"));
    await testClient.setCode({ address: PQC_VERIFY, bytecode: "0x" });
    await testClient.setCode({ address: PQC_KEYS, bytecode: "0x" });

    // Sensitive actions are refused: no "graceful" path that skips the post-quantum check.
    await assert.rejects(addEmployee(f, bob, bob, usd("1000")));
    const d = await deadline();
    const t = await f.payroll.read.setDailyLimitMessage([usd("1000000"), d]);
    await assert.rejects(f.byEmployer.payroll.write.setDailyLimit([usd("1000000"), d, mockSign(KEY.employer, t)]));
    assert.equal(await f.payroll.read.dailyLimit(), usd("500"));

    // Everything that cannot steal money degrades gracefully and keeps working.
    await time.increase(24 * 3600);
    await f.byEmployer.payroll.write.fund([usd("1")]);
    await f.byMallory.payroll.write.claim([alice]);
    assert.ok((await f.token.read.balanceOf([alicePayout])) > usd("99"));
    await f.byEmployer.payroll.write.withdrawWithinLimit([employer, usd("1")]);
    await f.byEmployer.payroll.write.lockdown();
    assert.equal(await f.payroll.read.locked(), true);
  });

  // Finding 5: "no flash-loan protection".
  it("gives a flash loan or donation nothing to extract: only the employer can move free funds", async () => {
    const f = await loadFixture(deployFixture);
    const tokenAsMallory = await viem.getContractAt("DemoUSD", f.token.address, { client: { wallet: malloryW } });
    const before = await f.payroll.read.freeBalance();
    await f.token.write.mint([mallory, usd("50000")]); // stands in for borrowed funds
    await tokenAsMallory.write.transfer([f.payroll.address, usd("50000")]);
    assert.equal(await f.payroll.read.freeBalance(), before + usd("50000")); // no price, share or vote moves

    await viem.assertions.revertWithCustomError(
      f.byMallory.payroll.write.withdrawWithinLimit([mallory, usd("1")]),
      f.payroll,
      "NotEmployer",
    );
    const d = await deadline();
    const t = await f.payroll.read.treasuryWithdrawMessage([mallory, usd("50000"), d]);
    await viem.assertions.revertWithCustomError(
      f.byMallory.payroll.write.treasuryWithdraw([mallory, usd("50000"), d, mockSign(KEY.employer, t)]),
      f.payroll,
      "NotEmployer",
    );
  });

  // ------------------------------------------------------------- Q-Day drill

  it("Q-Day drill: an attacker with every classical key loses the company at most the daily limit", async () => {
    const f = await loadFixture(deployFixture);
    await addEmployee(f, alice, alicePayout, usd("3000"));
    const treasuryBefore = await f.token.read.balanceOf([f.payroll.address]);
    const attacker = f.byEmployer.payroll; // the attacker recovered the employer's secp256k1 key
    const d = await deadline();
    const forge = (text: string) => mockSign(KEY.attacker, text);

    // 1. Ghost employee on a huge salary: refused.
    const t1 = await f.payroll.read.addEmployeeMessage([ghost, ghost, usd("1000000"), d]);
    await viem.assertions.revertWithCustomError(
      attacker.write.addEmployee([ghost, ghost, usd("1000000"), d, forge(t1)]),
      f.payroll,
      "BadPqSignature",
    );
    // 2. Drain the treasury: refused.
    const t2 = await f.payroll.read.treasuryWithdrawMessage([ghost, usd("9000"), d]);
    await viem.assertions.revertWithCustomError(
      attacker.write.treasuryWithdraw([ghost, usd("9000"), d, forge(t2)]),
      f.payroll,
      "BadPqSignature",
    );
    // 3. Raise the daily limit: refused.
    const t3 = await f.payroll.read.setDailyLimitMessage([usd("1000000"), d]);
    await viem.assertions.revertWithCustomError(
      attacker.write.setDailyLimit([usd("1000000"), d, forge(t3)]),
      f.payroll,
      "BadPqSignature",
    );
    // 4. Divert Alice's salary: refused.
    const t4 = await f.payroll.read.changePayoutMessage([alice, ghost, d]);
    await viem.assertions.revertWithCustomError(
      attacker.write.changePayout([alice, ghost, d, forge(t4)]),
      f.payroll,
      "BadPqSignature",
    );
    // 5. The classical allowance: capped at the daily limit.
    await attacker.write.withdrawWithinLimit([ghost, usd("500")]);
    await viem.assertions.revertWithCustomError(
      attacker.write.withdrawWithinLimit([ghost, usd("1")]),
      f.payroll,
      "DailyLimitExceeded",
    );

    const lost = treasuryBefore - (await f.token.read.balanceOf([f.payroll.address]));
    assert.equal(lost, usd("500"));
    assert.equal(await f.token.read.balanceOf([ghost]), usd("500"));
    const [, active, payout] = await f.payroll.read.getEmployee([alice]);
    assert.deepEqual([active, payout], [true, alicePayout]);
  });
});

/**
 * deploy.ts - deploy LatticePayroll to the qorechain-diana testnet.
 *
 *   npm run deploy                 salaries in the fest's fUSD (default)
 *   npm run deploy -- demo         deploy a demo stablecoin (dUSD) too and mint 100,000 to the employer
 *   npm run deploy -- 0x...        any ERC-20
 *   DAILY_LIMIT=500 in .env        what the employer's classical key alone may withdraw per day (tokens)
 *
 * The employer (deployer) needs a registered ML-DSA-87 key and a live EVM
 * window first: npm run qore -- register, then npm run qore -- window open.
 * Writes deployments/testnet.json and web/src/deployment.json.
 */
import { evmToQor } from "@qorechain/sdk";
import { parseUnits, type Hex } from "viem";

import { ERC20_ABI, NET, account, artifact, pub, saveDeployment, wallet, why, windowHint } from "./lib.js";

async function main(): Promise<void> {
  const employer = await account("employer");
  const w = wallet(employer);
  console.log(`deployer / employer ${employer.evm} (${employer.cosmos})`);

  const choice = (process.argv[2] ?? process.env.TOKEN ?? "fusd").trim();
  let token: Hex;
  if (choice === "demo") {
    const demo = artifact("DemoUSD");
    const hash = await w.deployContract({ abi: demo.abi, bytecode: demo.bytecode, args: [] });
    const r = await pub.waitForTransactionReceipt({ hash });
    if (!r.contractAddress) throw new Error("DemoUSD deployment failed");
    token = r.contractAddress;
    console.log(`DemoUSD (dUSD)      ${token}`);
    const mint = await w.writeContract({ address: token, abi: ERC20_ABI, functionName: "mint", args: [employer.evm as Hex, parseUnits("100000", 6)] });
    await pub.waitForTransactionReceipt({ hash: mint });
    console.log("minted 100,000 dUSD to the employer");
  } else if (choice === "fusd") {
    token = NET.fUSD;
  } else if (/^0x[0-9a-fA-F]{40}$/.test(choice)) {
    token = choice as Hex;
  } else {
    throw new Error('TOKEN must be "fusd", "demo" or a 0x address');
  }

  const [decimals, symbol] = await Promise.all([
    pub.readContract({ address: token, abi: ERC20_ABI, functionName: "decimals" }),
    pub.readContract({ address: token, abi: ERC20_ABI, functionName: "symbol" }),
  ]);
  const dailyLimit = parseUnits(process.env.DAILY_LIMIT ?? "500", decimals);

  const payroll = artifact("LatticePayroll");
  const hash = await w.deployContract({
    abi: payroll.abi,
    bytecode: payroll.bytecode,
    args: [token, employer.evm as Hex, NET.chainId, dailyLimit],
  });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success" || !r.contractAddress) throw new Error(`LatticePayroll deployment reverted: ${hash}`);
  console.log(`LatticePayroll      ${r.contractAddress}  (${evmToQor(r.contractAddress)})`);
  console.log(`  token ${symbol} (${decimals} decimals) ${token}, daily limit ${process.env.DAILY_LIMIT ?? "500"} ${symbol}`);
  console.log(`  tx ${hash}, block ${r.blockNumber}, gas ${r.gasUsed}`);

  saveDeployment({
    network: "qorechain-testnet",
    evmChainId: NET.evmChainId,
    cosmosChainId: NET.chainId,
    payroll: r.contractAddress,
    token,
    tokenSymbol: symbol,
    tokenDecimals: decimals,
    employer: employer.evm as Hex,
    deployBlock: r.blockNumber.toString(),
    deployTx: hash,
    deployedAt: new Date().toISOString(),
  });
  console.log("saved deployments/testnet.json and web/src/deployment.json");
  console.log("\nNext: npm run qore -- window scoped   (a window limited to the payroll + token)");
}

main().catch((e: unknown) => {
  const msg = why(e);
  console.error(`deploy failed: ${msg}${windowHint(msg)}`);
  process.exitCode = 1;
});

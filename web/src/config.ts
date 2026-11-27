import type { Address } from "viem";

import deployment from "./deployment.json";

/** The payroll to show: `?payroll=0x...` in the URL, else the last `npm run deploy`. */
const fromUrl = new URLSearchParams(window.location.search).get("payroll");
export const PAYROLL: Address | null =
  fromUrl && /^0x[0-9a-fA-F]{40}$/.test(fromUrl) ? (fromUrl as Address) : ((deployment.payroll as Address | null) ?? null);

export const DEPLOY_BLOCK = BigInt(deployment.deployBlock ?? "0");
export const TESTNET_EVM_CHAIN_ID = 9800;
export const EXPLORER = "https://dashboard.qorechain.io/explorer";
export const FAUCET = "https://dashboard.qorechain.io/faucet";

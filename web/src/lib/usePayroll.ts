import { useQuery, useQueryClient } from "@tanstack/react-query";
import { erc20Abi, type Address } from "viem";
import { usePublicClient } from "wagmi";

import { latticePayrollAbi as abi } from "../abi";
import { PAYROLL, TESTNET_EVM_CHAIN_ID } from "../config";

export interface EmployeeRow {
  address: Address;
  active: boolean;
  payout: Address;
  monthlySalary: bigint;
  ratePerSecondWad: bigint;
  owed: bigint;
}

export interface PayrollState {
  address: Address;
  token: Address;
  employer: Address;
  decimals: number;
  symbol: string;
  cosmosChainId: string;
  balance: bigint;
  liabilities: bigint;
  free: bigint;
  runway: bigint;
  totalRateWad: bigint;
  dailyLimit: bigint;
  remainingToday: bigint;
  locked: boolean;
  employees: EmployeeRow[];
  /** Date.now() when read, to animate streaming amounts between refreshes. */
  fetchedAt: number;
}

export function usePublic() {
  return usePublicClient({ chainId: TESTNET_EVM_CHAIN_ID });
}

export function usePayroll() {
  const client = usePublic();
  return useQuery({
    queryKey: ["payroll", PAYROLL],
    enabled: PAYROLL !== null && client !== undefined,
    refetchInterval: 8000,
    queryFn: async (): Promise<PayrollState> => {
      const address = PAYROLL!;
      const c = client!;
      const base = { address, abi } as const;
      const [token, employer, decimals, symbol, cosmosChainId, liabilities, free, runway, totalRateWad, dailyLimit, remainingToday, locked, count] =
        await Promise.all([
          c.readContract({ ...base, functionName: "token" }),
          c.readContract({ ...base, functionName: "employer" }),
          c.readContract({ ...base, functionName: "tokenDecimals" }),
          c.readContract({ ...base, functionName: "tokenSymbol" }),
          c.readContract({ ...base, functionName: "cosmosChainId" }),
          c.readContract({ ...base, functionName: "totalLiabilities" }),
          c.readContract({ ...base, functionName: "freeBalance" }),
          c.readContract({ ...base, functionName: "runwaySeconds" }),
          c.readContract({ ...base, functionName: "totalRateWad" }),
          c.readContract({ ...base, functionName: "dailyLimit" }),
          c.readContract({ ...base, functionName: "remainingDailyAllowance" }),
          c.readContract({ ...base, functionName: "locked" }),
          c.readContract({ ...base, functionName: "employeeCount" }),
        ]);
      const balance = await c.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      const employees = await Promise.all(
        Array.from({ length: Number(count) }, async (_, i) => {
          const who = await c.readContract({ ...base, functionName: "employeeAt", args: [BigInt(i)] });
          const [, active, payout, monthlySalary, ratePerSecondWad, owed] = await c.readContract({
            ...base,
            functionName: "getEmployee",
            args: [who],
          });
          return { address: who, active, payout, monthlySalary, ratePerSecondWad, owed };
        }),
      );
      return {
        address,
        token,
        employer,
        decimals,
        symbol,
        cosmosChainId,
        balance,
        liabilities,
        free,
        runway,
        totalRateWad,
        dailyLimit,
        remainingToday,
        locked,
        employees,
        fetchedAt: Date.now(),
      };
    },
  });
}

export function useRefreshPayroll() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["payroll"] });
    void qc.invalidateQueries({ queryKey: ["activity"] });
  };
}

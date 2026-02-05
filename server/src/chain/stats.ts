import { createPublicClient, http, formatEther } from "viem";
import { CONTRACTS, MONAD_RPC, NADFUN_API } from "../constants.js";

const LENS_ABI = [
  {
    inputs: [{ name: "token", type: "address" }],
    name: "getProgress",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "token", type: "address" }],
    name: "isGraduated",
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [
      { name: "token", type: "address" },
      { name: "amountIn", type: "uint256" },
      { name: "isBuy", type: "bool" },
    ],
    name: "getAmountOut",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
] as const;

const client = createPublicClient({
  transport: http(MONAD_RPC),
});

// Cache token stats for 30 seconds
let cachedStats: any = null;
let cacheTime = 0;
const CACHE_TTL = 30_000;

export interface TokenStats {
  address: string;
  name: string;
  symbol: string;
  price: number;
  priceChange24h: number;
  marketCap: number;
  holders: number;
  bondingCurveProgress: number;
  isGraduated: boolean;
  volume24h: number;
}

export async function getTokenStats(): Promise<TokenStats | null> {
  const tokenAddress = process.env.TOKEN_ADDRESS;
  if (!tokenAddress) return null;

  const now = Date.now();
  if (cachedStats && now - cacheTime < CACHE_TTL) {
    return cachedStats;
  }

  try {
    // On-chain data
    const [progress, graduated] = await Promise.all([
      client.readContract({
        address: CONTRACTS.LENS as `0x${string}`,
        abi: LENS_ABI,
        functionName: "getProgress",
        args: [tokenAddress as `0x${string}`],
      }),
      client.readContract({
        address: CONTRACTS.LENS as `0x${string}`,
        abi: LENS_ABI,
        functionName: "isGraduated",
        args: [tokenAddress as `0x${string}`],
      }),
    ]);

    // Off-chain data from nad.fun API
    let apiData: any = {};
    try {
      const res = await fetch(`${NADFUN_API}/token/${tokenAddress}`);
      if (res.ok) {
        apiData = await res.json();
      }
    } catch {
      // API might be unavailable
    }

    const bondingProgress = Number(progress) / 100; // Assuming progress is in basis points

    const stats: TokenStats = {
      address: tokenAddress,
      name: apiData.name || "PROPHET",
      symbol: apiData.symbol || "PRPH",
      price: apiData.price || 0,
      priceChange24h: apiData.priceChange24h || 0,
      marketCap: apiData.marketCap || 0,
      holders: apiData.holders || 0,
      bondingCurveProgress: Math.min(bondingProgress, 100),
      isGraduated: graduated as boolean,
      volume24h: apiData.volume24h || 0,
    };

    cachedStats = stats;
    cacheTime = now;
    return stats;
  } catch (err) {
    console.error("Error fetching token stats:", err);
    return cachedStats; // Return stale cache on error
  }
}

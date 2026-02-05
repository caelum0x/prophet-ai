import {
  createWalletClient,
  createPublicClient,
  http,
  parseEther,
  formatEther,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CONTRACTS, MONAD_RPC } from "../constants.js";

const BONDING_CURVE_ROUTER_ABI = [
  {
    inputs: [
      { name: "token", type: "address" },
      { name: "amountOutMin", type: "uint256" },
    ],
    name: "buy",
    outputs: [],
    stateMutability: "payable",
    type: "function",
  },
  {
    inputs: [
      { name: "token", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "amountOutMin", type: "uint256" },
    ],
    name: "sell",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
] as const;

const LENS_ABI = [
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

// Monad chain definition
const monad = {
  id: 143,
  name: "Monad",
  nativeCurrency: { name: "MON", symbol: "MON", decimals: 18 },
  rpcUrls: { default: { http: [MONAD_RPC] } },
} as const;

function getWalletClient() {
  const pk = process.env.PRIVATE_KEY;
  if (!pk) throw new Error("PRIVATE_KEY not set");
  const account = privateKeyToAccount(pk as `0x${string}`);
  return createWalletClient({
    account,
    chain: monad,
    transport: http(MONAD_RPC),
  });
}

const publicClient = createPublicClient({
  transport: http(MONAD_RPC),
});

export async function getQuote(
  tokenAddress: string,
  amountIn: bigint,
  isBuy: boolean
): Promise<bigint> {
  const amountOut = await publicClient.readContract({
    address: CONTRACTS.LENS as `0x${string}`,
    abi: LENS_ABI,
    functionName: "getAmountOut",
    args: [tokenAddress as `0x${string}`, amountIn, isBuy],
  });
  return amountOut;
}

export async function buyToken(
  tokenAddress: string,
  monAmount: string,
  slippageBps = 500 // 5% default slippage
): Promise<string> {
  const wallet = getWalletClient();
  const value = parseEther(monAmount);

  // Get quote
  const expectedOut = await getQuote(tokenAddress, value, true);
  const minOut = (expectedOut * BigInt(10000 - slippageBps)) / BigInt(10000);

  const hash = await wallet.writeContract({
    address: CONTRACTS.BONDING_CURVE_ROUTER as `0x${string}`,
    abi: BONDING_CURVE_ROUTER_ABI,
    functionName: "buy",
    args: [tokenAddress as `0x${string}`, minOut],
    value,
  });

  return hash;
}

export async function sellToken(
  tokenAddress: string,
  tokenAmount: bigint,
  slippageBps = 500
): Promise<string> {
  const wallet = getWalletClient();

  // Get quote
  const expectedOut = await getQuote(tokenAddress, tokenAmount, false);
  const minOut = (expectedOut * BigInt(10000 - slippageBps)) / BigInt(10000);

  const hash = await wallet.writeContract({
    address: CONTRACTS.BONDING_CURVE_ROUTER as `0x${string}`,
    abi: BONDING_CURVE_ROUTER_ABI,
    functionName: "sell",
    args: [tokenAddress as `0x${string}`, tokenAmount, minOut],
  });

  return hash;
}

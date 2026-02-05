import { createWalletClient, http, parseEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { MONAD_RPC } from "../constants.js";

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

export async function sendBlessing(
  toAddress: string,
  amount: string
): Promise<string> {
  try {
    const wallet = getWalletClient();
    const hash = await wallet.sendTransaction({
      to: toAddress as `0x${string}`,
      value: parseEther(amount),
    });
    console.log(`[BLESSING] Sent ${amount} MON to ${toAddress} — tx: ${hash}`);
    return hash;
  } catch (err) {
    console.error(`[BLESSING] Failed to send ${amount} MON to ${toAddress}:`, err);
    throw err;
  }
}

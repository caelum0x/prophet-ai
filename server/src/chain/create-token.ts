import {
  createWalletClient,
  http,
  parseEther,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CONTRACTS, MONAD_RPC, NADFUN_API } from "../constants.js";
import { RELIGION } from "../religion.js";

const BONDING_CURVE_ROUTER_ABI = [
  {
    inputs: [
      { name: "token", type: "address" },
      { name: "name", type: "string" },
      { name: "symbol", type: "string" },
      { name: "tokenURI", type: "string" },
      { name: "salt", type: "bytes32" },
    ],
    name: "create",
    outputs: [],
    stateMutability: "payable",
    type: "function",
  },
] as const;

const monad = {
  id: 143,
  name: "Monad",
  nativeCurrency: { name: "MON", symbol: "MON", decimals: 18 },
  rpcUrls: { default: { http: [MONAD_RPC] } },
} as const;

/**
 * Creates the PRPH token on nad.fun in 4 steps:
 * 1. Upload image → image_uri
 * 2. Upload metadata → metadata_uri
 * 3. Get salt + predicted address
 * 4. On-chain create() call
 */
export async function createProphetToken(imagePath: string): Promise<{
  tokenAddress: string;
  txHash: string;
}> {
  const pk = process.env.PRIVATE_KEY;
  if (!pk) throw new Error("PRIVATE_KEY not set");

  const account = privateKeyToAccount(pk as `0x${string}`);
  const wallet = createWalletClient({
    account,
    chain: monad,
    transport: http(MONAD_RPC),
  });

  console.log("Step 1: Uploading token image...");
  const imageUri = await uploadImage(imagePath);
  console.log("Image URI:", imageUri);

  console.log("Step 2: Creating metadata...");
  const metadataUri = await uploadMetadata(imageUri);
  console.log("Metadata URI:", metadataUri);

  console.log("Step 3: Getting salt and predicted address...");
  const { salt, predictedAddress } = await getSalt(account.address);
  console.log("Predicted address:", predictedAddress);

  console.log("Step 4: Creating token on-chain...");
  const hash = await wallet.writeContract({
    address: CONTRACTS.BONDING_CURVE_ROUTER as `0x${string}`,
    abi: BONDING_CURVE_ROUTER_ABI,
    functionName: "create",
    args: [
      predictedAddress as `0x${string}`,
      RELIGION.token.name,
      RELIGION.token.symbol,
      metadataUri,
      salt as `0x${string}`,
    ],
    value: parseEther("10"), // ~10 MON deploy fee
  });

  console.log("Token created! TX:", hash);
  console.log("Token address:", predictedAddress);

  return { tokenAddress: predictedAddress, txHash: hash };
}

async function uploadImage(imagePath: string): Promise<string> {
  const fs = await import("fs");

  const imageBuffer = fs.readFileSync(imagePath);
  const blob = new Blob([imageBuffer], { type: "image/png" });

  const formData = new globalThis.FormData();
  formData.append("file", blob, "prophet.png");

  const res = await fetch(`${NADFUN_API}/agent/token/image`, {
    method: "POST",
    body: formData,
  });

  if (!res.ok) throw new Error(`Image upload failed: ${res.status}`);
  const data = (await res.json()) as any;
  return data.image_uri || data.uri;
}

async function uploadMetadata(imageUri: string): Promise<string> {
  const res = await fetch(`${NADFUN_API}/agent/token/metadata`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: RELIGION.token.name,
      symbol: RELIGION.token.symbol,
      description: RELIGION.token.description,
      image: imageUri,
      links: {
        website: "",
        twitter: "",
        telegram: "",
      },
    }),
  });

  if (!res.ok) throw new Error(`Metadata upload failed: ${res.status}`);
  const data = (await res.json()) as any;
  return data.metadata_uri || data.uri;
}

async function getSalt(
  creatorAddress: string
): Promise<{ salt: string; predictedAddress: string }> {
  const res = await fetch(`${NADFUN_API}/agent/salt`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ creator: creatorAddress }),
  });

  if (!res.ok) throw new Error(`Salt request failed: ${res.status}`);
  const data = (await res.json()) as any;
  return {
    salt: data.salt,
    predictedAddress: data.token || data.predicted_address,
  };
}

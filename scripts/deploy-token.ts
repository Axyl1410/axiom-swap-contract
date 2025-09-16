import { network } from "hardhat";
import fs from "node:fs";
import path from "path";

async function main() {
  const { viem } = await network.connect();
  const publicClient = await viem.getPublicClient();

  let tokenAddress: string | undefined;
  try {
    const token = await viem.deployContract("Token");
    console.log("Token deployed to:", token.address);
    tokenAddress = token.address;
  } catch (error) {
    console.error("Error deploying token:", error);
    process.exit(1);
  }

  const outDir = path.join(process.cwd(), "deployments");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const netName = "target";
  const artifact = {
    network: netName,
    token: tokenAddress,
    timestamp: new Date().toISOString(),
  };
  const filePath = path.join(outDir, `target-token.json`);
  fs.writeFileSync(filePath, JSON.stringify(artifact, null, 2));
  console.log("Deployment saved:", filePath);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

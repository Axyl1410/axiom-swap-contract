import { mkdirSync, writeFileSync } from "fs";
import { network } from "hardhat";
import { join } from "path";

/*
 Deploy script for PioneDream DEX with 2 custom tokens and test swapping.

 This script will:
 1. Deploy 2 custom tokens (TokenA and TokenB)
 2. Deploy DEX contracts (Factory, Router)
 3. Create trading pair between the 2 tokens
 4. Add initial liquidity
 5. Test swapping between the tokens

 Usage example:
   npx hardhat run scripts/deploy-swap-with-tokens.ts --network local
*/

async function main() {
  const { viem } = await network.connect();
  const wallets = await viem.getWalletClients();
  if (wallets.length === 0) throw new Error("No wallet clients available");

  const deployer = wallets[0];
  const deployerAddr = deployer.account.address;
  const publicClient = await viem.getPublicClient();

  console.log("Deploying DEX with 2 custom tokens...");
  console.log("Deployer:", deployerAddr);

  // 1. Deploy 2 custom tokens
  console.log("\n1. Deploying custom tokens...");

  const tokenA = await viem.deployContract("Token", []);
  console.log("TokenA deployed at:", tokenA.address);

  const tokenB = await viem.deployContract("Token", []);
  console.log("TokenB deployed at:", tokenB.address);

  // 2. Deploy DEX contracts
  console.log("\n2. Deploying DEX contracts...");

  const factory = await viem.deployContract("PioneDreamFactory", [
    deployerAddr,
  ]);
  console.log("Factory deployed at:", factory.address);

  // For this demo, we'll use TokenA as "WETH" (wrapped token)
  const router = await viem.deployContract("PioneDreamRouter", [
    factory.address,
    tokenA.address, // Using TokenA as WETH equivalent
  ]);
  console.log("Router deployed at:", router.address);

  // 3. Mint tokens for testing
  console.log("\n3. Minting tokens for testing...");

  const mintAmount = 1000000n * 10n ** 18n; // 1M tokens each

  // Mint TokenA
  const mintTokenAHash = await deployer.writeContract({
    address: tokenA.address,
    abi: tokenA.abi,
    functionName: "mint",
    args: [deployerAddr, mintAmount],
  });
  console.log("Mint TokenA tx:", mintTokenAHash);
  await publicClient.waitForTransactionReceipt({ hash: mintTokenAHash });

  // Mint TokenB
  const mintTokenBHash = await deployer.writeContract({
    address: tokenB.address,
    abi: tokenB.abi,
    functionName: "mint",
    args: [deployerAddr, mintAmount],
  });
  console.log("Mint TokenB tx:", mintTokenBHash);
  await publicClient.waitForTransactionReceipt({ hash: mintTokenBHash });

  // 4. Create trading pair
  console.log("\n4. Creating TokenA/TokenB pair...");

  const createPairHash = await deployer.writeContract({
    address: factory.address,
    abi: factory.abi,
    functionName: "createPair",
    args: [tokenA.address, tokenB.address],
  });
  console.log("Create pair tx:", createPairHash);
  await publicClient.waitForTransactionReceipt({ hash: createPairHash });

  const pairAddress = await publicClient.readContract({
    address: factory.address,
    abi: factory.abi,
    functionName: "getPair",
    args: [tokenA.address, tokenB.address],
  });
  console.log("Pair created at:", pairAddress);

  // 5. Add initial liquidity
  console.log("\n5. Adding initial liquidity...");

  // Set initial price: 1 TokenA = 10 TokenB
  const tokenAAmount = 1000n * 10n ** 18n; // 1000 TokenA
  const tokenBAmount = 10000n * 10n ** 18n; // 10000 TokenB (1:10 ratio)

  console.log(`Initial price: 1 TokenA = 10 TokenB`);
  console.log(
    `Adding liquidity: ${tokenAAmount / 10n ** 18n} TokenA + ${
      tokenBAmount / 10n ** 18n
    } TokenB`
  );

  // Approve router to spend tokens
  const approveTokenAHash = await deployer.writeContract({
    address: tokenA.address,
    abi: tokenA.abi,
    functionName: "approve",
    args: [router.address, tokenAAmount],
  });
  console.log("Approve TokenA tx:", approveTokenAHash);
  await publicClient.waitForTransactionReceipt({ hash: approveTokenAHash });

  const approveTokenBHash = await deployer.writeContract({
    address: tokenB.address,
    abi: tokenB.abi,
    functionName: "approve",
    args: [router.address, tokenBAmount],
  });
  console.log("Approve TokenB tx:", approveTokenBHash);
  await publicClient.waitForTransactionReceipt({ hash: approveTokenBHash });

  // Add liquidity
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200); // 20 minutes

  const addLiquidityHash = await deployer.writeContract({
    address: router.address,
    abi: router.abi,
    functionName: "addLiquidity",
    args: [
      tokenA.address,
      tokenB.address,
      tokenAAmount,
      tokenBAmount,
      (tokenAAmount * 95n) / 100n, // 5% slippage
      (tokenBAmount * 95n) / 100n, // 5% slippage
      deployerAddr,
      deadline,
    ],
  });
  console.log("Add liquidity tx:", addLiquidityHash);
  await publicClient.waitForTransactionReceipt({ hash: addLiquidityHash });

  // 6. Check initial reserves
  console.log("\n6. Checking initial reserves...");

  const reserves = await publicClient.readContract({
    address: pairAddress,
    abi: [
      {
        name: "getReserves",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [
          { name: "reserve0", type: "uint112" },
          { name: "reserve1", type: "uint112" },
          { name: "blockTimestampLast", type: "uint32" },
        ],
      },
    ],
    functionName: "getReserves",
  });

  console.log("Initial reserves:");
  console.log(`Reserve0: ${reserves[0].toString()}`);
  console.log(`Reserve1: ${reserves[1].toString()}`);
  console.log(`Initial price: 1 TokenA = ${reserves[1] / reserves[0]} TokenB`);

  // 7. Test swapping TokenA -> TokenB
  console.log("\n7. Testing swap TokenA -> TokenB...");

  const swapAmount = 100n * 10n ** 18n; // 100 TokenA
  console.log(`Swapping ${swapAmount / 10n ** 18n} TokenA for TokenB...`);

  // Calculate expected output
  const expectedOutput = await publicClient.readContract({
    address: router.address,
    abi: router.abi,
    functionName: "getAmountOut",
    args: [swapAmount, reserves[0], reserves[1]],
  });

  console.log(`Expected output: ${expectedOutput / 10n ** 18n} TokenB`);

  // Approve router to spend TokenA for swap
  const approveSwapHash = await deployer.writeContract({
    address: tokenA.address,
    abi: tokenA.abi,
    functionName: "approve",
    args: [router.address, swapAmount],
  });
  console.log("Approve swap tx:", approveSwapHash);
  await publicClient.waitForTransactionReceipt({ hash: approveSwapHash });

  // Execute swap
  const swapHash = await deployer.writeContract({
    address: router.address,
    abi: router.abi,
    functionName: "swapExactTokensForTokens",
    args: [
      swapAmount,
      (expectedOutput * 95n) / 100n, // 5% slippage
      [tokenA.address, tokenB.address],
      deployerAddr,
      deadline,
    ],
  });
  console.log("Swap tx:", swapHash);
  const swapReceipt = await publicClient.waitForTransactionReceipt({
    hash: swapHash,
  });
  console.log("Swap confirmed in block:", swapReceipt.blockNumber);

  // 8. Check reserves after swap
  console.log("\n8. Checking reserves after swap...");

  const newReserves = await publicClient.readContract({
    address: pairAddress,
    abi: [
      {
        name: "getReserves",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [
          { name: "reserve0", type: "uint112" },
          { name: "reserve1", type: "uint112" },
          { name: "blockTimestampLast", type: "uint32" },
        ],
      },
    ],
    functionName: "getReserves",
  });

  console.log("Reserves after swap:");
  console.log(`Reserve0: ${newReserves[0].toString()}`);
  console.log(`Reserve1: ${newReserves[1].toString()}`);
  console.log(
    `New price: 1 TokenA = ${newReserves[1] / newReserves[0]} TokenB`
  );

  // 9. Test reverse swap TokenB -> TokenA
  console.log("\n9. Testing reverse swap TokenB -> TokenA...");

  const reverseSwapAmount = 500n * 10n ** 18n; // 500 TokenB
  console.log(
    `Swapping ${reverseSwapAmount / 10n ** 18n} TokenB for TokenA...`
  );

  // Calculate expected output for reverse swap
  const expectedReverseOutput = await publicClient.readContract({
    address: router.address,
    abi: router.abi,
    functionName: "getAmountOut",
    args: [reverseSwapAmount, newReserves[1], newReserves[0]],
  });

  console.log(`Expected output: ${expectedReverseOutput / 10n ** 18n} TokenA`);

  // Approve router to spend TokenB for reverse swap
  const approveReverseHash = await deployer.writeContract({
    address: tokenB.address,
    abi: tokenB.abi,
    functionName: "approve",
    args: [router.address, reverseSwapAmount],
  });
  console.log("Approve reverse swap tx:", approveReverseHash);
  await publicClient.waitForTransactionReceipt({ hash: approveReverseHash });

  // Execute reverse swap
  const reverseSwapHash = await deployer.writeContract({
    address: router.address,
    abi: router.abi,
    functionName: "swapExactTokensForTokens",
    args: [
      reverseSwapAmount,
      (expectedReverseOutput * 95n) / 100n, // 5% slippage
      [tokenB.address, tokenA.address],
      deployerAddr,
      deadline,
    ],
  });
  console.log("Reverse swap tx:", reverseSwapHash);
  const reverseSwapReceipt = await publicClient.waitForTransactionReceipt({
    hash: reverseSwapHash,
  });
  console.log(
    "Reverse swap confirmed in block:",
    reverseSwapReceipt.blockNumber
  );

  // 10. Final reserves and summary
  console.log("\n10. Final reserves and summary...");

  const finalReserves = await publicClient.readContract({
    address: pairAddress,
    abi: [
      {
        name: "getReserves",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [
          { name: "reserve0", type: "uint112" },
          { name: "reserve1", type: "uint112" },
          { name: "blockTimestampLast", type: "uint32" },
        ],
      },
    ],
    functionName: "getReserves",
  });

  console.log("Final reserves:");
  console.log(`Reserve0: ${finalReserves[0].toString()}`);
  console.log(`Reserve1: ${finalReserves[1].toString()}`);
  console.log(
    `Final price: 1 TokenA = ${finalReserves[1] / finalReserves[0]} TokenB`
  );

  // 11. Display deployment summary
  console.log("\n11. Deployment Summary:");
  console.log("=====================");
  console.log("Factory:", factory.address);
  console.log("Router:", router.address);
  console.log("TokenA:", tokenA.address);
  console.log("TokenB:", tokenB.address);
  console.log("Pair:", pairAddress);
  console.log("Deployer:", deployerAddr);

  console.log("\n✅ DEX deployment and testing completed successfully!");
  console.log("\nTest Results:");
  console.log(`- Initial price: 1 TokenA = 10 TokenB`);
  console.log(`- Swapped: 100 TokenA → TokenB`);
  console.log(`- Swapped: 500 TokenB → TokenA`);
  console.log(
    `- Final price: 1 TokenA = ${finalReserves[1] / finalReserves[0]} TokenB`
  );
  console.log("\nPrice changes due to AMM mechanics and trading fees!");

  // 12. Save addresses to JSON file
  console.log("\n12. Saving addresses to JSON file...");

  const deploymentData = {
    network: "local", // You can change this based on your network
    timestamp: new Date().toISOString(),
    deployer: deployerAddr,
    contracts: {
      factory: factory.address,
      router: router.address,
      tokenA: tokenA.address,
      tokenB: tokenB.address,
      pair: pairAddress,
    },
    initialLiquidity: {
      tokenAAmount: tokenAAmount.toString(),
      tokenBAmount: tokenBAmount.toString(),
      ratio: "1:10", // 1 TokenA = 10 TokenB
    },
    testSwaps: {
      swap1: {
        direction: "TokenA -> TokenB",
        amount: "100 TokenA",
        expectedOutput: expectedOutput.toString(),
      },
      swap2: {
        direction: "TokenB -> TokenA",
        amount: "500 TokenB",
        expectedOutput: expectedReverseOutput.toString(),
      },
    },
    finalState: {
      reserve0: finalReserves[0].toString(),
      reserve1: finalReserves[1].toString(),
      finalPrice: `${finalReserves[1] / finalReserves[0]} TokenB per TokenA`,
    },
    usage: {
      swapPath: [tokenA.address, tokenB.address],
      reverseSwapPath: [tokenB.address, tokenA.address],
      deadline: deadline.toString(),
      slippage: "5%",
    },
  };

  // Create deployments directory if it doesn't exist
  const deploymentsDir = join(process.cwd(), "deployments");
  try {
    mkdirSync(deploymentsDir, { recursive: true });
  } catch (e) {
    // Directory already exists
  }

  const fileName = `deployment-${Date.now()}.json`;
  const filePath = join(deploymentsDir, fileName);

  writeFileSync(filePath, JSON.stringify(deploymentData, null, 2));
  console.log(`Addresses saved to: ${filePath}`);

  // Also save a latest.json for easy access
  const latestPath = join(deploymentsDir, "latest.json");
  writeFileSync(latestPath, JSON.stringify(deploymentData, null, 2));
  console.log(`Latest deployment saved to: ${latestPath}`);

  console.log("\n📄 Deployment Data Summary:");
  console.log("==========================");
  console.log(`Factory: ${factory.address}`);
  console.log(`Router: ${router.address}`);
  console.log(`TokenA: ${tokenA.address}`);
  console.log(`TokenB: ${tokenB.address}`);
  console.log(`Pair: ${pairAddress}`);
  console.log(`\nFiles created:`);
  console.log(`- ${filePath}`);
  console.log(`- ${latestPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

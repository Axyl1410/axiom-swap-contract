import { network } from "hardhat";

/*
 Deploy script for PioneDream DEX contracts.

 Hardcoded addresses for demo:
   WETH_ADDRESS     = 0x5fbdb2315678afecb367f032d93f642f64180aa3 (example WETH)
   TOKEN_ADDRESS    = 0xe7f1725e7734ce288f8367e1bb143e90bb3f0512 (example token)

 Usage example:
   npx hardhat run scripts/deploy-swap.ts --network local
*/

async function main() {
  // Hardcoded addresses for demo
  const wethAddr = "0x5fbdb2315678afecb367f032d93f642f64180aa3";
  const tokenAddr = "0xe7f1725e7734ce288f8367e1bb143e90bb3f0512";

  const { viem } = await network.connect();
  const wallets = await viem.getWalletClients();
  if (wallets.length === 0) throw new Error("No wallet clients available");

  const deployer = wallets[0];
  const deployerAddr = deployer.account.address;

  console.log("Deploying swap contracts with deployer:", deployerAddr);
  console.log("WETH address:", wethAddr);
  console.log("Token address:", tokenAddr);

  // 1. Deploy PioneDreamFactory
  console.log("\n1. Deploying PioneDreamFactory...");
  const factory = await viem.deployContract("PioneDreamFactory", [
    deployerAddr,
  ]);
  console.log("Factory deployed at:", factory.address);

  // 2. Deploy PioneDreamRouter
  console.log("\n2. Deploying PioneDreamRouter...");
  const router = await viem.deployContract("PioneDreamRouter", [
    factory.address,
    wethAddr,
  ]);
  console.log("Router deployed at:", router.address);

  // 3. Use existing Token (already deployed)
  console.log("\n3. Using existing Token...");
  const token = await viem.getContractAt("Token", tokenAddr);
  console.log("Using Token at:", token.address);

  // 4. Create WETH/Token pair
  console.log("\n4. Creating WETH/Token pair...");
  const createPairHash = await deployer.writeContract({
    address: factory.address,
    abi: factory.abi,
    functionName: "createPair",
    args: [wethAddr, token.address],
  });
  console.log("Create pair tx:", createPairHash);

  const publicClient = await viem.getPublicClient();
  await publicClient.waitForTransactionReceipt({ hash: createPairHash });

  const pairAddress = await publicClient.readContract({
    address: factory.address,
    abi: factory.abi,
    functionName: "getPair",
    args: [wethAddr, token.address],
  });
  console.log("Pair created at:", pairAddress);

  // 5. Add initial liquidity (WETH + Token)
  console.log("\n5. Adding initial liquidity...");

  // Check token balance first
  const erc20Abi = [
    {
      name: "balanceOf",
      type: "function",
      stateMutability: "view",
      inputs: [{ name: "account", type: "address" }],
      outputs: [{ type: "uint256" }],
    },
    {
      name: "mint",
      type: "function",
      stateMutability: "nonpayable",
      inputs: [
        { name: "to", type: "address" },
        { name: "amount", type: "uint256" },
      ],
      outputs: [],
    },
    {
      name: "approve",
      type: "function",
      stateMutability: "nonpayable",
      inputs: [
        { name: "spender", type: "address" },
        { name: "amount", type: "uint256" },
      ],
      outputs: [{ type: "bool" }],
    },
  ] as const;

  const tokenBalance = await publicClient.readContract({
    address: token.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [deployerAddr],
  });
  console.log("Current token balance:", tokenBalance.toString());

  // Try to mint tokens if possible (may fail if not owner)
  const mintAmount = 1000000n * 10n ** 18n; // 1M tokens
  try {
    const mintHash = await deployer.writeContract({
      address: token.address,
      abi: erc20Abi,
      functionName: "mint",
      args: [deployerAddr, mintAmount],
    });
    console.log("Mint tokens tx:", mintHash);
    await publicClient.waitForTransactionReceipt({ hash: mintHash });
  } catch (error) {
    console.log(
      "Cannot mint tokens (not owner or function not available):",
      error
    );
    console.log("Using existing token balance for liquidity");
  }

  // Approve router to spend tokens
  const approveTokenHash = await deployer.writeContract({
    address: token.address,
    abi: erc20Abi,
    functionName: "approve",
    args: [router.address, mintAmount],
  });
  console.log("Approve token tx:", approveTokenHash);
  await publicClient.waitForTransactionReceipt({ hash: approveTokenHash });

  // Add liquidity: 10 WETH + 10000 Token
  const wethAmount = 10n * 10n ** 18n; // 10 WETH
  const tokenAmount = 10000n * 10n ** 18n; // 10000 Token
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200); // 20 minutes

  const addLiquidityHash = await deployer.writeContract({
    address: router.address,
    abi: router.abi,
    functionName: "addLiquidity",
    args: [
      wethAddr,
      token.address,
      wethAmount,
      tokenAmount,
      (wethAmount * 95n) / 100n, // 5% slippage
      (tokenAmount * 95n) / 100n, // 5% slippage
      deployerAddr,
      deadline,
    ],
  });
  console.log("Add liquidity tx:", addLiquidityHash);
  await publicClient.waitForTransactionReceipt({ hash: addLiquidityHash });

  // 6. Test swap: WETH -> Token
  console.log("\n6. Testing swap WETH -> Token...");

  // First, we need to wrap some ETH to WETH (simulate bridge minting)
  // For demo, we'll use a simple WETH interface
  const wethAbi = [
    {
      name: "deposit",
      type: "function",
      stateMutability: "payable",
      inputs: [],
      outputs: [],
    },
    {
      name: "approve",
      type: "function",
      stateMutability: "nonpayable",
      inputs: [
        { name: "spender", type: "address" },
        { name: "amount", type: "uint256" },
      ],
      outputs: [{ type: "bool" }],
    },
  ] as const;

  // Wrap 1 ETH to WETH
  const wrapHash = await deployer.writeContract({
    address: wethAddr,
    abi: wethAbi,
    functionName: "deposit",
    value: 1n * 10n ** 18n, // 1 ETH
  });
  console.log("Wrap ETH tx:", wrapHash);
  await publicClient.waitForTransactionReceipt({ hash: wrapHash });

  // Approve router to spend WETH
  const approveWethHash = await deployer.writeContract({
    address: wethAddr,
    abi: wethAbi,
    functionName: "approve",
    args: [router.address, 1n * 10n ** 18n],
  });
  console.log("Approve WETH tx:", approveWethHash);
  await publicClient.waitForTransactionReceipt({ hash: approveWethHash });

  // Swap 0.5 WETH for Token
  const swapAmount = 5n * 10n ** 17n; // 0.5 WETH
  const swapHash = await deployer.writeContract({
    address: router.address,
    abi: router.abi,
    functionName: "swapExactTokensForTokens",
    args: [
      swapAmount,
      0n, // Accept any amount of tokens
      [wethAddr, token.address],
      deployerAddr,
      deadline,
    ],
  });
  console.log("Swap tx:", swapHash);
  const swapReceipt = await publicClient.waitForTransactionReceipt({
    hash: swapHash,
  });
  console.log("Swap confirmed in block:", swapReceipt.blockNumber);

  // 7. Display final state
  console.log("\n7. Final deployment summary:");
  console.log("========================");
  console.log("Factory:", factory.address);
  console.log("Router:", router.address);
  console.log("Token:", token.address);
  console.log("WETH:", wethAddr);
  console.log("Pair:", pairAddress);
  console.log("Deployer:", deployerAddr);

  // Check reserves
  const pairAbi = [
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
  ] as const;

  const reserves = await publicClient.readContract({
    address: pairAddress,
    abi: pairAbi,
    functionName: "getReserves",
  });

  console.log("\nPool reserves:");
  console.log("Reserve0:", reserves[0].toString());
  console.log("Reserve1:", reserves[1].toString());
  console.log("Block timestamp:", reserves[2].toString());

  console.log("\n✅ DEX deployment and test completed successfully!");
  console.log("\nTo test swapping:");
  console.log(`- Use Router at: ${router.address}`);
  console.log(`- WETH/Token pair at: ${pairAddress}`);
  console.log(`- Swap path: [${wethAddr}, ${token.address}]`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

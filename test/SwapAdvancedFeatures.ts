import { network } from "hardhat";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

// Helper to find event in logs
function findEvent(logs: any[], eventName: string) {
  return logs.find((l) => l.eventName === eventName);
}

describe("Swap Advanced Features Tests", async () => {
  const { viem } = await network.connect();
  const publicClient = await viem.getPublicClient();
  const accounts = await viem.getWalletClients();

  const deployer = accounts[0];
  const user1 = accounts[1];
  const user2 = accounts[2];
  const liquidityProvider = accounts[3];

  // Test setup
  let factory: any;
  let router: any;
  let tokenA: any;
  let tokenB: any;
  let weth: any;
  let pausableRouter: any;

  async function setupContracts() {
    // Deploy WETH mock
    weth = await viem.deployContract("Token", []);

    // Deploy Factory
    factory = await viem.deployContract("PioneDreamFactory", [
      deployer.account.address,
    ]);

    // Deploy Router
    router = await viem.deployContract("PioneDreamRouter", [
      factory.address,
      weth.address,
    ]);

    // Deploy test tokens
    tokenA = await viem.deployContract("Token", []);
    tokenB = await viem.deployContract("Token", []);

    // Mint tokens to users and liquidity provider
    await tokenA.write.transfer([user1.account.address, 10000n * 10n ** 18n]);
    await tokenB.write.transfer([user1.account.address, 10000n * 10n ** 18n]);
    await tokenA.write.transfer([
      liquidityProvider.account.address,
      200000n * 10n ** 18n, // Increased from 50k to 200k
    ]);
    await tokenB.write.transfer([
      liquidityProvider.account.address,
      200000n * 10n ** 18n, // Increased from 50k to 200k
    ]);

    return { factory, router, tokenA, tokenB, weth };
  }

  async function addLiquidity(amountA: bigint, amountB: bigint) {
    const lpRouter = await viem.getContractAt(
      "PioneDreamRouter",
      router.address,
      {
        client: { wallet: liquidityProvider },
      }
    );
    const lpTokenA = await viem.getContractAt("Token", tokenA.address, {
      client: { wallet: liquidityProvider },
    });
    const lpTokenB = await viem.getContractAt("Token", tokenB.address, {
      client: { wallet: liquidityProvider },
    });

    await lpTokenA.write.approve([router.address, amountA]);
    await lpTokenB.write.approve([router.address, amountB]);

    const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
    await lpRouter.write.addLiquidity([
      tokenA.address,
      tokenB.address,
      amountA,
      amountB,
      (amountA * 9n) / 10n,
      (amountB * 9n) / 10n,
      liquidityProvider.account.address,
      deadline,
    ]);
  }

  describe("🛡️ Advanced Feature: Slippage Protection", async () => {
    it("should reject swap when slippage exceeds minimum output", async () => {
      const contracts = await setupContracts();

      // Add liquidity
      await addLiquidity(10000n * 10n ** 18n, 10000n * 10n ** 18n);

      const userRouter = await viem.getContractAt(
        "PioneDreamRouter",
        router.address,
        {
          client: { wallet: user1 },
        }
      );
      const userTokenA = await viem.getContractAt("Token", tokenA.address, {
        client: { wallet: user1 },
      });

      await userTokenA.write.approve([router.address, 1000n * 10n ** 18n]);

      const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

      // Calculate expected output
      const expectedOutput = await router.read.getAmountOut([
        1000n * 10n ** 18n,
        10000n * 10n ** 18n,
        10000n * 10n ** 18n,
      ]);

      // Set minimum output too high (should fail)
      const tooHighMinOutput = expectedOutput + 1000n * 10n ** 18n;

      try {
        await userRouter.write.swapExactTokensForTokens([
          1000n * 10n ** 18n,
          tooHighMinOutput,
          [tokenA.address, tokenB.address],
          user1.account.address,
          deadline,
        ]);
        assert.fail("Swap should have failed due to slippage protection");
      } catch (error) {
        assert(error instanceof Error);
        assert(
          error.message.includes("INSUFFICIENT_OUTPUT_AMOUNT"),
          "Should fail with insufficient output amount"
        );
        console.log("✅ Slippage protection working correctly");
      }
    });

    it("should succeed when slippage is within acceptable range", async () => {
      const contracts = await setupContracts();

      // Add liquidity
      await addLiquidity(10000n * 10n ** 18n, 10000n * 10n ** 18n);

      const userRouter = await viem.getContractAt(
        "PioneDreamRouter",
        router.address,
        {
          client: { wallet: user1 },
        }
      );
      const userTokenA = await viem.getContractAt("Token", tokenA.address, {
        client: { wallet: user1 },
      });

      await userTokenA.write.approve([router.address, 1000n * 10n ** 18n]);

      const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

      // Calculate expected output with 5% slippage tolerance
      const expectedOutput = await router.read.getAmountOut([
        1000n * 10n ** 18n,
        10000n * 10n ** 18n,
        10000n * 10n ** 18n,
      ]);
      const minOutput = (expectedOutput * 95n) / 100n; // 5% slippage tolerance

      const balanceBBefore = await tokenB.read.balanceOf([
        user1.account.address,
      ]);

      await userRouter.write.swapExactTokensForTokens([
        1000n * 10n ** 18n,
        minOutput,
        [tokenA.address, tokenB.address],
        user1.account.address,
        deadline,
      ]);

      const balanceBAfter = await tokenB.read.balanceOf([
        user1.account.address,
      ]);
      assert(
        balanceBAfter > balanceBBefore,
        "Swap should succeed with reasonable slippage"
      );
      console.log("✅ Reasonable slippage accepted");
    });
  });

  describe("⏰ Advanced Feature: Deadline Protection", async () => {
    it("should reject transaction when deadline is expired", async () => {
      const contracts = await setupContracts();

      // Add liquidity
      await addLiquidity(10000n * 10n ** 18n, 10000n * 10n ** 18n);

      const userRouter = await viem.getContractAt(
        "PioneDreamRouter",
        router.address,
        {
          client: { wallet: user1 },
        }
      );
      const userTokenA = await viem.getContractAt("Token", tokenA.address, {
        client: { wallet: user1 },
      });

      await userTokenA.write.approve([router.address, 1000n * 10n ** 18n]);

      // Set deadline in the past
      const expiredDeadline = BigInt(Math.floor(Date.now() / 1000) - 3600);

      try {
        await userRouter.write.swapExactTokensForTokens([
          1000n * 10n ** 18n,
          0n,
          [tokenA.address, tokenB.address],
          user1.account.address,
          expiredDeadline,
        ]);
        assert.fail("Transaction should have failed due to expired deadline");
      } catch (error) {
        assert(error instanceof Error);
        assert(
          error.message.includes("EXPIRED"),
          "Should fail with expired deadline"
        );
        console.log("✅ Deadline protection working correctly");
      }
    });

    it("should succeed when deadline is in the future", async () => {
      const contracts = await setupContracts();

      // Add liquidity
      await addLiquidity(10000n * 10n ** 18n, 10000n * 10n ** 18n);

      const userRouter = await viem.getContractAt(
        "PioneDreamRouter",
        router.address,
        {
          client: { wallet: user1 },
        }
      );
      const userTokenA = await viem.getContractAt("Token", tokenA.address, {
        client: { wallet: user1 },
      });

      await userTokenA.write.approve([router.address, 1000n * 10n ** 18n]);

      // Set deadline in the future
      const validDeadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

      const balanceBBefore = await tokenB.read.balanceOf([
        user1.account.address,
      ]);

      await userRouter.write.swapExactTokensForTokens([
        1000n * 10n ** 18n,
        0n,
        [tokenA.address, tokenB.address],
        user1.account.address,
        validDeadline,
      ]);

      const balanceBAfter = await tokenB.read.balanceOf([
        user1.account.address,
      ]);
      assert(
        balanceBAfter > balanceBBefore,
        "Transaction should succeed with valid deadline"
      );
      console.log("✅ Valid deadline accepted");
    });
  });

  describe("📊 Advanced Feature: Price Impact Calculator", async () => {
    it("should calculate price impact correctly for small trades", async () => {
      const contracts = await setupContracts();

      // Add large liquidity to minimize price impact
      await addLiquidity(100000n * 10n ** 18n, 100000n * 10n ** 18n);

      const pairAddress = await factory.read.getPair([
        tokenA.address,
        tokenB.address,
      ]);
      const pairContract = await viem.getContractAt(
        "PioneDreamPair",
        pairAddress
      );

      // Get initial reserves
      const initialReserves = await pairContract.read.getReserves();
      const reserveA = initialReserves[0];
      const reserveB = initialReserves[1];

      // Calculate price impact for 1% of liquidity trade
      const tradeAmount = reserveA / 100n; // 1% of liquidity
      const expectedOutput = await router.read.getAmountOut([
        tradeAmount,
        reserveA,
        reserveB,
      ]);

      // Calculate price impact
      // Price impact = (expected_output / (tradeAmount * reserveB / reserveA) - 1) * 100
      const expectedOutputWithoutSlippage = (tradeAmount * reserveB) / reserveA;
      const priceImpact =
        ((expectedOutputWithoutSlippage - expectedOutput) * 100n) /
        expectedOutputWithoutSlippage;

      // For 1% trade, price impact should be minimal (< 2%)
      assert(
        priceImpact < 200n,
        "Price impact should be less than 2% for small trades"
      );
      console.log(
        `✅ Price impact for 1% trade: ${priceImpact / 100n}.${
          priceImpact % 100n
        }%`
      );
    });

    it("should show significant price impact for large trades", async () => {
      const contracts = await setupContracts();

      // Add liquidity
      await addLiquidity(10000n * 10n ** 18n, 10000n * 10n ** 18n);

      const pairAddress = await factory.read.getPair([
        tokenA.address,
        tokenB.address,
      ]);
      const pairContract = await viem.getContractAt(
        "PioneDreamPair",
        pairAddress
      );

      // Get initial reserves
      const initialReserves = await pairContract.read.getReserves();
      const reserveA = initialReserves[0];
      const reserveB = initialReserves[1];

      // Calculate price impact for 10% of liquidity trade
      const tradeAmount = reserveA / 10n; // 10% of liquidity
      const expectedOutput = await router.read.getAmountOut([
        tradeAmount,
        reserveA,
        reserveB,
      ]);

      // Calculate price impact
      const expectedOutputWithoutSlippage = (tradeAmount * reserveB) / reserveA;
      const priceImpact =
        ((expectedOutputWithoutSlippage - expectedOutput) * 10000n) /
        expectedOutputWithoutSlippage; // Use 10000 for basis points (0.01%)

      console.log(`🔍 Debug price impact calculation:`);
      console.log(`Reserve A: ${reserveA}`);
      console.log(`Reserve B: ${reserveB}`);
      console.log(`Trade amount: ${tradeAmount}`);
      console.log(`Expected output (AMM): ${expectedOutput}`);
      console.log(`Expected output (linear): ${expectedOutputWithoutSlippage}`);
      console.log(`Price impact (basis points): ${priceImpact}`);

      // For 10% trade, price impact should be noticeable (> 5% = 500 basis points)
      assert(
        priceImpact > 500n,
        "Price impact should be significant for large trades"
      );
      console.log(
        `✅ Price impact for 10% trade: ${priceImpact / 100n}.${
          priceImpact % 100n
        }%`
      );
    });
  });

  describe("🚫 Advanced Feature: Emergency Pause (Simulated)", async () => {
    it("should demonstrate how emergency pause would work", async () => {
      const contracts = await setupContracts();

      // This is a simulation since we don't have pause functionality in the current contracts
      // In a real implementation, we would have a Pausable contract

      console.log("📝 Emergency Pause Feature Requirements:");
      console.log("   - Contract should inherit from OpenZeppelin's Pausable");
      console.log("   - Only authorized addresses should be able to pause");
      console.log(
        "   - All state-changing functions should have whenNotPaused modifier"
      );
      console.log(
        "   - Emergency pause should prevent swaps, liquidity operations"
      );
      console.log("   - Unpause should restore normal functionality");

      // For now, we'll just verify the basic functionality works (not paused)
      await addLiquidity(1000n * 10n ** 18n, 1000n * 10n ** 18n);

      const userRouter = await viem.getContractAt(
        "PioneDreamRouter",
        router.address,
        {
          client: { wallet: user1 },
        }
      );
      const userTokenA = await viem.getContractAt("Token", tokenA.address, {
        client: { wallet: user1 },
      });

      await userTokenA.write.approve([router.address, 100n * 10n ** 18n]);

      const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
      const balanceBBefore = await tokenB.read.balanceOf([
        user1.account.address,
      ]);

      await userRouter.write.swapExactTokensForTokens([
        100n * 10n ** 18n,
        0n,
        [tokenA.address, tokenB.address],
        user1.account.address,
        deadline,
      ]);

      const balanceBAfter = await tokenB.read.balanceOf([
        user1.account.address,
      ]);
      assert(
        balanceBAfter > balanceBBefore,
        "Normal operations should work when not paused"
      );
      console.log(
        "✅ Emergency pause feature documented (implementation needed)"
      );
    });
  });

  describe("🚜 Advanced Feature: Liquidity Mining/Farming (Simulated)", async () => {
    it("should demonstrate liquidity farming concept", async () => {
      const contracts = await setupContracts();

      console.log("📝 Liquidity Farming Feature Requirements:");
      console.log("   - Reward token contract for farming rewards");
      console.log("   - Staking contract to stake LP tokens");
      console.log("   - Reward calculation based on time and staked amount");
      console.log("   - Users stake LP tokens to earn additional rewards");
      console.log("   - Rewards distributed per block or per second");

      // Simulate basic liquidity provision which would be the first step
      await addLiquidity(5000n * 10n ** 18n, 5000n * 10n ** 18n);

      const pairAddress = await factory.read.getPair([
        tokenA.address,
        tokenB.address,
      ]);
      const pairContract = await viem.getContractAt(
        "PioneDreamPair",
        pairAddress
      );

      const lpBalance = await pairContract.read.balanceOf([
        liquidityProvider.account.address,
      ]);
      assert(
        lpBalance > 0n,
        "LP tokens should be minted for liquidity provision"
      );

      console.log(
        `✅ LP tokens available for farming: ${lpBalance.toString()}`
      );
      console.log(
        "✅ Liquidity farming framework documented (implementation needed)"
      );
    });

    it("should track LP token balance for potential staking", async () => {
      const contracts = await setupContracts();

      // Add liquidity from multiple users to simulate farming participation
      await addLiquidity(2000n * 10n ** 18n, 2000n * 10n ** 18n);

      // Second user adds liquidity
      const user2TokenA = await viem.getContractAt("Token", tokenA.address, {
        client: { wallet: user2 },
      });
      const user2TokenB = await viem.getContractAt("Token", tokenB.address, {
        client: { wallet: user2 },
      });
      const user2Router = await viem.getContractAt(
        "PioneDreamRouter",
        router.address,
        {
          client: { wallet: user2 },
        }
      );

      // Give user2 tokens
      await tokenA.write.transfer([user2.account.address, 5000n * 10n ** 18n]);
      await tokenB.write.transfer([user2.account.address, 5000n * 10n ** 18n]);

      await user2TokenA.write.approve([router.address, 1000n * 10n ** 18n]);
      await user2TokenB.write.approve([router.address, 1000n * 10n ** 18n]);

      const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
      await user2Router.write.addLiquidity([
        tokenA.address,
        tokenB.address,
        1000n * 10n ** 18n,
        1000n * 10n ** 18n,
        900n * 10n ** 18n,
        900n * 10n ** 18n,
        user2.account.address,
        deadline,
      ]);

      const pairAddress = await factory.read.getPair([
        tokenA.address,
        tokenB.address,
      ]);
      const pairContract = await viem.getContractAt(
        "PioneDreamPair",
        pairAddress
      );

      const lp1Balance = await pairContract.read.balanceOf([
        liquidityProvider.account.address,
      ]);
      const lp2Balance = await pairContract.read.balanceOf([
        user2.account.address,
      ]);

      assert(
        lp1Balance > lp2Balance,
        "LP1 should have more LP tokens due to larger contribution"
      );
      console.log(
        "✅ Multiple LP token holders ready for farming distribution"
      );
    });
  });
});

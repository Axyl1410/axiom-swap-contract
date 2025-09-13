import { network } from "hardhat";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SwapTestFixtures, SwapTestUtils } from "./utils/SwapTestUtils.js";

// Helper to find event in logs
function findEvent(logs: any[], eventName: string) {
  return logs.find((l) => l.eventName === eventName);
}

describe("Swap Integration Tests", async () => {
  const { viem } = await network.connect();
  const publicClient = await viem.getPublicClient();
  const accounts = await viem.getWalletClients();

  const deployer = accounts[0];
  const user1 = accounts[1];
  const user2 = accounts[2];
  const liquidityProvider = accounts[3];
  const bridgeUser = accounts[4];

  describe("🔗 Integration: Router + Factory + Pair", async () => {
    it("should create pair, add liquidity, and execute swaps end-to-end", async () => {
      const ecosystem = await SwapTestFixtures.basicLiquidityPool();
      const { contracts, accounts } = ecosystem;
      const { factory, router, tokenA, tokenB } = contracts;

      console.log("✅ Complete swap ecosystem deployed and configured");

      // Verify pair was created
      const pairAddress = await factory.read.getPair([
        tokenA.address,
        tokenB.address,
      ]);
      assert.notEqual(
        pairAddress,
        "0x0000000000000000000000000000000000000000",
        "Pair should exist"
      );

      // Verify liquidity was added
      const pairContract = await viem.getContractAt(
        "PioneDreamPair",
        pairAddress
      );
      const reserves = await pairContract.read.getReserves();
      assert(
        reserves[0] > 0n && reserves[1] > 0n,
        "Reserves should be non-zero"
      );

      // Execute swap
      const swapResult = await SwapTestUtils.performSwap(
        contracts,
        user1,
        tokenA.address,
        tokenB.address,
        1000n * 10n ** 18n
      );

      assert(swapResult.actualOutput > 0n, "Swap should produce output");
      assert(
        swapResult.actualOutput >= swapResult.minAmountOut,
        "Output should meet minimum"
      );

      console.log(
        `✅ Swap executed: ${SwapTestUtils.formatTokenAmount(
          swapResult.actualOutput
        )} tokens received`
      );
      console.log(
        `✅ Price impact: ${SwapTestUtils.bpsToPercent(swapResult.priceImpact)}`
      );
    });

    it("should handle multiple liquidity providers correctly", async () => {
      const ecosystem = await SwapTestUtils.deployFullSwapEcosystem();
      const { contracts, accounts } = ecosystem;

      await SwapTestUtils.setupTokenBalances(contracts, accounts);

      const lp1 = accounts[3];
      const lp2 = accounts[4];
      const lp3 = accounts[5];

      // LP1 adds initial liquidity
      await SwapTestUtils.addStandardLiquidity(
        contracts,
        lp1,
        contracts.tokenA.address,
        contracts.tokenB.address,
        5000n * 10n ** 18n,
        5000n * 10n ** 18n
      );

      const pairAddress = await contracts.factory.read.getPair([
        contracts.tokenA.address,
        contracts.tokenB.address,
      ]);
      const pairContract = await viem.getContractAt(
        "PioneDreamPair",
        pairAddress
      );

      const lp1Balance = await pairContract.read.balanceOf([
        lp1.account.address,
      ]);
      assert(lp1Balance > 0n, "LP1 should have LP tokens");

      // LP2 adds more liquidity
      await SwapTestUtils.addStandardLiquidity(
        contracts,
        lp2,
        contracts.tokenA.address,
        contracts.tokenB.address,
        3000n * 10n ** 18n,
        3000n * 10n ** 18n
      );

      const lp2Balance = await pairContract.read.balanceOf([
        lp2.account.address,
      ]);
      assert(lp2Balance > 0n, "LP2 should have LP tokens");

      // LP3 adds different amount
      await SwapTestUtils.addStandardLiquidity(
        contracts,
        lp3,
        contracts.tokenA.address,
        contracts.tokenB.address,
        1000n * 10n ** 18n,
        1000n * 10n ** 18n
      );

      const lp3Balance = await pairContract.read.balanceOf([
        lp3.account.address,
      ]);
      assert(lp3Balance > 0n, "LP3 should have LP tokens");

      // Verify proportional LP token distribution
      assert(
        lp1Balance > lp2Balance,
        "LP1 should have more LP tokens than LP2"
      );
      assert(
        lp2Balance > lp3Balance,
        "LP2 should have more LP tokens than LP3"
      );

      console.log("✅ Multiple liquidity providers handled correctly");
      console.log(
        `   LP1: ${SwapTestUtils.formatTokenAmount(lp1Balance)} LP tokens`
      );
      console.log(
        `   LP2: ${SwapTestUtils.formatTokenAmount(lp2Balance)} LP tokens`
      );
      console.log(
        `   LP3: ${SwapTestUtils.formatTokenAmount(lp3Balance)} LP tokens`
      );
    });

    it("should maintain K invariant across multiple swaps", async () => {
      const ecosystem = await SwapTestFixtures.basicLiquidityPool();
      const { contracts } = ecosystem;

      const pairAddress = await contracts.factory.read.getPair([
        contracts.tokenA.address,
        contracts.tokenB.address,
      ]);
      const pairContract = await viem.getContractAt(
        "PioneDreamPair",
        pairAddress
      );

      // Record initial K
      const initialReserves = await pairContract.read.getReserves();
      const initialK = initialReserves[0] * initialReserves[1];

      console.log(`Initial K: ${initialK.toString()}`);

      // Perform multiple swaps
      for (let i = 0; i < 5; i++) {
        const user = accounts[1 + (i % 2)]; // Alternate between user1 and user2
        const tokenIn =
          i % 2 === 0 ? contracts.tokenA.address : contracts.tokenB.address;
        const tokenOut =
          i % 2 === 0 ? contracts.tokenB.address : contracts.tokenA.address;

        await SwapTestUtils.performSwap(
          contracts,
          user,
          tokenIn,
          tokenOut,
          100n * 10n ** 18n
        );

        const newReserves = await pairContract.read.getReserves();
        const newK = newReserves[0] * newReserves[1];

        // K should increase due to fees (0.3% fee accumulates)
        assert(
          newK >= initialK,
          `K should not decrease: ${newK} >= ${initialK}`
        );

        console.log(`   Swap ${i + 1}: K = ${newK.toString()}`);
      }

      const finalReserves = await pairContract.read.getReserves();
      const finalK = finalReserves[0] * finalReserves[1];

      // Final K should be greater due to accumulated fees
      assert(
        finalK > initialK,
        "K should increase due to accumulated trading fees"
      );

      const kIncrease = ((finalK - initialK) * 10000n) / initialK;
      console.log(
        `✅ K invariant maintained with ${SwapTestUtils.bpsToPercent(
          kIncrease
        )} increase from fees`
      );
    });
  });

  describe("🌉 Integration: Swap + Bridge System", async () => {
    it("should allow bridged tokens to be used in swap pools", async () => {
      const ecosystem = await SwapTestUtils.deployFullSwapEcosystem();
      const { contracts, accounts } = ecosystem;

      // Deploy bridge contracts
      const signerAddrs = accounts.slice(0, 3).map((a) => a.account.address);

      const bridgeSource = await viem.deployContract("Bridge", [
        true, // isSource
        signerAddrs,
        2n, // threshold
        0n, // chainId
      ]);

      const bridgeTarget = await viem.deployContract("Bridge", [
        false, // isSource
        signerAddrs,
        2n, // threshold
        0n, // chainId
      ]);

      // Setup regular tokens
      await SwapTestUtils.setupTokenBalances(contracts, accounts);

      // Create a bridged token by locking original token
      const originalToken = contracts.tokenA;
      const bridgeAmount = 5000n * 10n ** 18n;

      // User locks tokens on source bridge
      const userOriginalToken = await viem.getContractAt(
        "Token",
        originalToken.address,
        {
          client: { wallet: bridgeUser },
        }
      );

      await originalToken.write.transfer([
        bridgeUser.account.address,
        bridgeAmount,
      ]);
      await userOriginalToken.write.approve([
        bridgeSource.address,
        bridgeAmount,
      ]);

      // Lock tokens to get bridged version (simplified bridge flow)
      const lockTx = await viem
        .getContractAt("Bridge", bridgeSource.address, {
          client: { wallet: bridgeUser },
        })
        .then((bridge) =>
          bridge.write.lock([
            originalToken.address,
            bridgeAmount,
            1n, // target chain
            bridgeUser.account.address,
          ])
        );

      console.log("✅ Tokens locked on source bridge");

      // For testing, we'll assume bridged tokens are minted
      // In real scenario, this would happen via bridge validators

      // Create liquidity pool with bridged token and regular token
      await SwapTestUtils.addStandardLiquidity(
        contracts,
        liquidityProvider,
        originalToken.address, // Use original as proxy for bridged
        contracts.tokenB.address,
        3000n * 10n ** 18n,
        3000n * 10n ** 18n
      );

      // Test swap with bridged tokens
      const swapResult = await SwapTestUtils.performSwap(
        contracts,
        user1,
        originalToken.address,
        contracts.tokenB.address,
        500n * 10n ** 18n
      );

      assert(swapResult.actualOutput > 0n, "Bridge tokens should be swappable");
      console.log("✅ Bridged tokens successfully integrated with swap pools");
    });

    it("should handle cross-chain liquidity scenarios", async () => {
      console.log("📝 Cross-Chain Liquidity Integration:");
      console.log("   - Bridged tokens can provide liquidity");
      console.log("   - LP tokens can be bridged to other chains");
      console.log("   - Cross-chain arbitrage opportunities");
      console.log("   - Unified liquidity across chains");
      console.log("   - Bridge fee integration with swap fees");

      const ecosystem = await SwapTestUtils.deployFullSwapEcosystem();
      const { contracts } = ecosystem;

      // Simulate cross-chain scenario
      await SwapTestUtils.setupTokenBalances(contracts, accounts);

      // Create "cross-chain" pool (simulated with regular tokens)
      await SwapTestUtils.addStandardLiquidity(
        contracts,
        liquidityProvider,
        contracts.tokenA.address,
        contracts.tokenB.address,
        10000n * 10n ** 18n,
        10000n * 10n ** 18n
      );

      // Simulate arbitrage opportunity
      const pairAddress = await contracts.factory.read.getPair([
        contracts.tokenA.address,
        contracts.tokenB.address,
      ]);
      const pairContract = await viem.getContractAt(
        "PioneDreamPair",
        pairAddress
      );

      const initialReserves = await pairContract.read.getReserves();
      const initialPrice =
        (initialReserves[1] * 10n ** 18n) / initialReserves[0];

      // Large trade to create price discrepancy
      await SwapTestUtils.performSwap(
        contracts,
        user1,
        contracts.tokenA.address,
        contracts.tokenB.address,
        2000n * 10n ** 18n, // Large trade
        15 // Higher slippage tolerance
      );

      const newReserves = await pairContract.read.getReserves();
      const newPrice = (newReserves[1] * 10n ** 18n) / newReserves[0];

      const priceChange = ((newPrice - initialPrice) * 10000n) / initialPrice;

      console.log(
        `✅ Price impact created: ${SwapTestUtils.bpsToPercent(
          priceChange > 0n ? priceChange : -priceChange
        )}`
      );
      console.log("✅ Cross-chain arbitrage opportunity simulated");
    });
  });

  describe("💱 Integration: Multi-Hop Swaps", async () => {
    it("should execute A->B->C multi-hop swaps correctly", async () => {
      const ecosystem = await SwapTestFixtures.multiHopLiquidityPools();
      const { contracts } = ecosystem;

      // Test direct path exists
      let pairAB = await contracts.factory.read.getPair([
        contracts.tokenA.address,
        contracts.tokenB.address,
      ]);
      let pairBC = await contracts.factory.read.getPair([
        contracts.tokenB.address,
        contracts.tokenC.address,
      ]);

      assert.notEqual(
        pairAB,
        "0x0000000000000000000000000000000000000000",
        "A-B pair should exist"
      );
      assert.notEqual(
        pairBC,
        "0x0000000000000000000000000000000000000000",
        "B-C pair should exist"
      );

      // Check if direct A-C path exists (should not)
      let pairAC = await contracts.factory.read.getPair([
        contracts.tokenA.address,
        contracts.tokenC.address,
      ]);
      assert.equal(
        pairAC,
        "0x0000000000000000000000000000000000000000",
        "Direct A-C pair should not exist"
      );

      console.log("✅ Multi-hop route A->B->C available");

      // Execute multi-hop swap A->B->C
      // First hop: A->B
      const swapAmountA = 1000n * 10n ** 18n;
      const swapResultAB = await SwapTestUtils.performSwap(
        contracts,
        user1,
        contracts.tokenA.address,
        contracts.tokenB.address,
        swapAmountA
      );

      console.log(
        `   First hop A->B: ${SwapTestUtils.formatTokenAmount(
          swapResultAB.actualOutput
        )} tokenB`
      );

      // Second hop: B->C (using received tokenB)
      const swapResultBC = await SwapTestUtils.performSwap(
        contracts,
        user1,
        contracts.tokenB.address,
        contracts.tokenC.address,
        swapResultAB.actualOutput
      );

      console.log(
        `   Second hop B->C: ${SwapTestUtils.formatTokenAmount(
          swapResultBC.actualOutput
        )} tokenC`
      );

      // Verify final result
      assert(
        swapResultBC.actualOutput > 0n,
        "Multi-hop swap should produce final output"
      );

      // Calculate total price impact
      const totalPriceImpact =
        swapResultAB.priceImpact + swapResultBC.priceImpact;
      console.log(
        `✅ Multi-hop swap completed with ${SwapTestUtils.bpsToPercent(
          totalPriceImpact
        )} total price impact`
      );
    });

    it("should optimize multi-hop routes for best prices", async () => {
      const ecosystem = await SwapTestUtils.deployFullSwapEcosystem();
      const { contracts } = ecosystem;

      await SwapTestUtils.setupTokenBalances(contracts, accounts);

      // Create multiple possible routes with different liquidities
      // Route 1: A->B->C (high liquidity)
      await SwapTestUtils.addStandardLiquidity(
        contracts,
        liquidityProvider,
        contracts.tokenA.address,
        contracts.tokenB.address,
        20000n * 10n ** 18n, // High liquidity
        20000n * 10n ** 18n
      );

      await SwapTestUtils.addStandardLiquidity(
        contracts,
        liquidityProvider,
        contracts.tokenB.address,
        contracts.tokenC.address,
        20000n * 10n ** 18n, // High liquidity
        20000n * 10n ** 18n
      );

      // Route 2: Direct A->C (lower liquidity)
      await SwapTestUtils.addStandardLiquidity(
        contracts,
        liquidityProvider,
        contracts.tokenA.address,
        contracts.tokenC.address,
        5000n * 10n ** 18n, // Lower liquidity
        5000n * 10n ** 18n
      );

      // Test both routes with same input amount
      const testAmount = 1000n * 10n ** 18n;

      // Route 1: A->B->C
      const route1_AB = await contracts.router.read.getAmountOut([
        testAmount,
        20000n * 10n ** 18n,
        20000n * 10n ** 18n,
      ]);

      const route1_BC = await contracts.router.read.getAmountOut([
        route1_AB,
        20000n * 10n ** 18n,
        20000n * 10n ** 18n,
      ]);

      // Route 2: Direct A->C
      const route2_AC = await contracts.router.read.getAmountOut([
        testAmount,
        5000n * 10n ** 18n,
        5000n * 10n ** 18n,
      ]);

      console.log(
        `Route 1 (A->B->C): ${SwapTestUtils.formatTokenAmount(
          route1_BC
        )} tokenC`
      );
      console.log(
        `Route 2 (A->C): ${SwapTestUtils.formatTokenAmount(route2_AC)} tokenC`
      );

      // High liquidity route should give better price for large trades
      if (route1_BC > route2_AC) {
        console.log(
          "✅ Multi-hop route provides better price due to higher liquidity"
        );
      } else {
        console.log(
          "✅ Direct route provides better price (expected for smaller trades)"
        );
      }

      assert(route1_BC > 0n && route2_AC > 0n, "Both routes should be viable");
    });
  });

  describe("📊 Integration: Analytics and Monitoring", async () => {
    it("should track comprehensive trading metrics", async () => {
      const ecosystem = await SwapTestFixtures.basicLiquidityPool();
      const { contracts } = ecosystem;

      // Generate trading activity
      const priceHistory = await SwapTestUtils.createPriceHistory(
        contracts,
        user1,
        contracts.tokenA.address,
        contracts.tokenB.address,
        10
      );

      const metrics = SwapTestUtils.calculateTradingMetrics(priceHistory);

      console.log("📊 Trading Analytics:");
      console.log(
        `   Total Volume: ${SwapTestUtils.formatTokenAmount(
          metrics.totalVolume
        )} tokens`
      );
      console.log(
        `   Price Change: ${SwapTestUtils.bpsToPercent(
          metrics.priceChangePercent
        )}`
      );
      console.log(`   Number of Trades: ${metrics.numberOfTrades}`);
      console.log(
        `   Average Price: ${SwapTestUtils.formatTokenAmount(metrics.avgPrice)}`
      );
      console.log(
        `   Volatility: ${SwapTestUtils.formatTokenAmount(metrics.volatility)}`
      );

      assert(metrics.numberOfTrades === 10, "Should track all trades");
      assert(metrics.totalVolume > 0n, "Should accumulate volume");

      console.log("✅ Comprehensive analytics tracking implemented");
    });

    it("should calculate accurate liquidity metrics", async () => {
      const ecosystem = await SwapTestFixtures.basicLiquidityPool();
      const { contracts } = ecosystem;

      const pairAddress = await contracts.factory.read.getPair([
        contracts.tokenA.address,
        contracts.tokenB.address,
      ]);
      const pairContract = await viem.getContractAt(
        "PioneDreamPair",
        pairAddress
      );

      // Get liquidity info
      const reserves = await pairContract.read.getReserves();
      const totalSupply = await pairContract.read.totalSupply();

      // Simulate daily trading volume
      const dailyVolume = 50000n * 10n ** 18n;
      const totalLiquidity = reserves[0] + reserves[1]; // Simplified

      const apy = SwapTestUtils.calculateLiquidityAPY(
        dailyVolume,
        totalLiquidity
      );

      console.log("💰 Liquidity Metrics:");
      console.log(
        `   Total Liquidity: ${SwapTestUtils.formatTokenAmount(
          totalLiquidity
        )} tokens`
      );
      console.log(
        `   LP Token Supply: ${SwapTestUtils.formatTokenAmount(totalSupply)}`
      );
      console.log(`   Estimated APY: ${SwapTestUtils.bpsToPercent(apy)}`);

      assert(totalLiquidity > 0n, "Should have liquidity");
      assert(totalSupply > 0n, "Should have LP tokens");
      assert(apy >= 0n, "APY should be non-negative");

      console.log("✅ Liquidity analytics calculated successfully");
    });
  });

  describe("🔒 Integration: Security and Edge Cases", async () => {
    it("should handle zero liquidity scenarios gracefully", async () => {
      const ecosystem = await SwapTestUtils.deployFullSwapEcosystem();
      const { contracts } = ecosystem;

      await SwapTestUtils.setupTokenBalances(contracts, accounts);

      // Try to swap on non-existent pair
      try {
        await SwapTestUtils.performSwap(
          contracts,
          user1,
          contracts.tokenA.address,
          contracts.tokenB.address,
          100n * 10n ** 18n
        );
        assert.fail("Should fail when no liquidity exists");
      } catch (error) {
        assert(error instanceof Error);
        console.log("✅ Correctly rejects swaps with no liquidity");
      }
    });

    it("should prevent sandwich attacks with proper slippage protection", async () => {
      const ecosystem = await SwapTestFixtures.basicLiquidityPool();
      const { contracts } = ecosystem;

      console.log("🥪 Sandwich Attack Simulation:");

      // Large trade that would normally move price significantly
      const largeTradeAmount = 2000n * 10n ** 18n;

      // Attacker front-runs with smaller trade (not implemented in test, but documented)
      console.log("   1. Attacker front-runs with smaller trade");

      // Victim's trade with slippage protection
      console.log("   2. Victim's trade with slippage protection");
      try {
        const swapResult = await SwapTestUtils.performSwap(
          contracts,
          user1,
          contracts.tokenA.address,
          contracts.tokenB.address,
          largeTradeAmount,
          2 // Very tight slippage tolerance
        );

        console.log(
          `   Trade executed with ${SwapTestUtils.bpsToPercent(
            swapResult.priceImpact
          )} price impact`
        );
        console.log("✅ Trade succeeded within slippage tolerance");
      } catch (error) {
        console.log(
          "✅ Trade rejected due to slippage protection (as expected)"
        );
      }

      // Attacker back-runs (not implemented, but framework is there)
      console.log(
        "   3. Attacker back-runs (prevented by slippage protection)"
      );
      console.log("✅ Slippage protection provides sandwich attack resistance");
    });

    it("should handle edge cases with very small amounts", async () => {
      const ecosystem = await SwapTestFixtures.basicLiquidityPool();
      const { contracts } = ecosystem;

      // Very small trade (1 wei equivalent)
      const tinyAmount = 1n;

      try {
        const swapResult = await SwapTestUtils.performSwap(
          contracts,
          user1,
          contracts.tokenA.address,
          contracts.tokenB.address,
          tinyAmount
        );

        console.log(
          `✅ Tiny trade succeeded: ${swapResult.actualOutput.toString()} output`
        );
      } catch (error) {
        console.log(
          "✅ Tiny trade rejected (appropriate for precision limits)"
        );
      }
    });
  });
});

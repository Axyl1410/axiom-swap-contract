import { network } from "hardhat";

/**
 * Test Utilities for Swap Contract Testing
 * Provides helper functions for common testing operations
 */

export class SwapTestUtils {
  public viem: any;
  public publicClient: any;
  public accounts: any[];

  constructor() {
    this.initialize();
  }

  private async initialize() {
    const { viem } = await network.connect();
    this.viem = viem;
    this.publicClient = await viem.getPublicClient();
    this.accounts = await viem.getWalletClients();
  }

  /**
   * Deploy all necessary contracts for testing
   */
  static async deployFullSwapEcosystem() {
    const { viem } = await network.connect();
    const accounts = await viem.getWalletClients();
    const deployer = accounts[0];

    // Deploy WETH mock
    const weth = await viem.deployContract("Token", []);

    // Deploy Factory
    const factory = await viem.deployContract("PioneDreamFactory", [
      deployer.account.address,
    ]);

    // Deploy Router
    const router = await viem.deployContract("PioneDreamRouter", [
      factory.address,
      weth.address,
    ]);

    // Deploy test tokens
    const tokenA = await viem.deployContract("Token", []);
    const tokenB = await viem.deployContract("Token", []);
    const tokenC = await viem.deployContract("Token", []);

    return {
      viem,
      accounts,
      contracts: {
        factory,
        router,
        weth,
        tokenA,
        tokenB,
        tokenC,
      },
    };
  }

  /**
   * Setup tokens with predefined balances for testing
   */
  static async setupTokenBalances(contracts: any, accounts: any[]) {
    const { tokenA, tokenB, tokenC } = contracts;
    const [deployer, user1, user2, liquidityProvider, ...otherUsers] = accounts;

    // Standard test balances
    const userBalance = 10000n * 10n ** 18n;
    const lpBalance = 100000n * 10n ** 18n;

    // Distribute tokenA
    await tokenA.write.transfer([user1.account.address, userBalance]);
    await tokenA.write.transfer([user2.account.address, userBalance]);
    await tokenA.write.transfer([liquidityProvider.account.address, lpBalance]);

    // Distribute tokenB
    await tokenB.write.transfer([user1.account.address, userBalance]);
    await tokenB.write.transfer([user2.account.address, userBalance]);
    await tokenB.write.transfer([liquidityProvider.account.address, lpBalance]);

    // Distribute tokenC
    await tokenC.write.transfer([user1.account.address, userBalance]);
    await tokenC.write.transfer([user2.account.address, userBalance]);
    await tokenC.write.transfer([liquidityProvider.account.address, lpBalance]);

    // Give other users some tokens too
    for (let i = 0; i < Math.min(otherUsers.length, 5); i++) {
      await tokenA.write.transfer([
        otherUsers[i].account.address,
        userBalance / 2n,
      ]);
      await tokenB.write.transfer([
        otherUsers[i].account.address,
        userBalance / 2n,
      ]);
      await tokenC.write.transfer([
        otherUsers[i].account.address,
        userBalance / 2n,
      ]);
    }

    return {
      userBalance,
      lpBalance,
      recipients: [user1, user2, liquidityProvider, ...otherUsers.slice(0, 5)],
    };
  }

  /**
   * Add liquidity to a pair with standard settings
   */
  static async addStandardLiquidity(
    contracts: any,
    liquidityProvider: any,
    tokenA: string,
    tokenB: string,
    amountA: bigint,
    amountB: bigint,
    slippageTolerance: number = 5 // 5% default
  ) {
    const { router } = contracts;
    const { viem } = await network.connect();

    const lpRouter = await viem.getContractAt(
      "PioneDreamRouter",
      router.address,
      {
        client: { wallet: liquidityProvider },
      }
    );
    const lpTokenA = await viem.getContractAt("Token", tokenA, {
      client: { wallet: liquidityProvider },
    });
    const lpTokenB = await viem.getContractAt("Token", tokenB, {
      client: { wallet: liquidityProvider },
    });

    // Approve tokens
    await lpTokenA.write.approve([router.address, amountA]);
    await lpTokenB.write.approve([router.address, amountB]);

    // Calculate minimum amounts with slippage tolerance
    const minAmountA = (amountA * BigInt(100 - slippageTolerance)) / 100n;
    const minAmountB = (amountB * BigInt(100 - slippageTolerance)) / 100n;

    const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

    const tx = await lpRouter.write.addLiquidity([
      tokenA,
      tokenB,
      amountA,
      amountB,
      minAmountA,
      minAmountB,
      liquidityProvider.account.address,
      deadline,
    ]);

    return { tx, minAmountA, minAmountB, deadline };
  }

  /**
   * Perform a standard token swap
   */
  static async performSwap(
    contracts: any,
    user: any,
    tokenIn: string,
    tokenOut: string,
    amountIn: bigint,
    slippageTolerance: number = 5
  ) {
    const { router, factory } = contracts;
    const { viem } = await network.connect();

    const userRouter = await viem.getContractAt(
      "PioneDreamRouter",
      router.address,
      {
        client: { wallet: user },
      }
    );
    const userTokenIn = await viem.getContractAt("Token", tokenIn, {
      client: { wallet: user },
    });

    // Approve token
    await userTokenIn.write.approve([router.address, amountIn]);

    // Get pair reserves for price calculation
    const pairAddress = await factory.read.getPair([tokenIn, tokenOut]);
    if (pairAddress === "0x0000000000000000000000000000000000000000") {
      throw new Error("Pair does not exist");
    }

    const pairContract = await viem.getContractAt(
      "PioneDreamPair",
      pairAddress
    );
    const reserves = await pairContract.read.getReserves();

    // Determine reserve order
    const [reserveIn, reserveOut] =
      tokenIn < tokenOut
        ? [reserves[0], reserves[1]]
        : [reserves[1], reserves[0]];

    // Calculate expected output
    const expectedOutput = await router.read.getAmountOut([
      amountIn,
      reserveIn,
      reserveOut,
    ]);
    const minAmountOut =
      (expectedOutput * BigInt(100 - slippageTolerance)) / 100n;

    const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

    const balanceBefore = await viem
      .getContractAt("Token", tokenOut)
      .then((contract) => contract.read.balanceOf([user.account.address]));

    const tx = await userRouter.write.swapExactTokensForTokens([
      amountIn,
      minAmountOut,
      [tokenIn, tokenOut],
      user.account.address,
      deadline,
    ]);

    const balanceAfter = await viem
      .getContractAt("Token", tokenOut)
      .then((contract) => contract.read.balanceOf([user.account.address]));

    const actualOutput = balanceAfter - balanceBefore;

    return {
      tx,
      expectedOutput,
      actualOutput,
      minAmountOut,
      balanceBefore,
      balanceAfter,
      priceImpact: this.calculatePriceImpact(
        amountIn,
        actualOutput,
        reserveIn,
        reserveOut
      ),
    };
  }

  /**
   * Calculate price impact of a trade
   */
  static calculatePriceImpact(
    amountIn: bigint,
    amountOut: bigint,
    reserveIn: bigint,
    reserveOut: bigint
  ): bigint {
    // Price without slippage
    const priceWithoutSlippage = (amountIn * reserveOut) / reserveIn;

    // Actual price impact percentage (in basis points)
    if (priceWithoutSlippage === 0n) return 0n;

    const impact =
      ((priceWithoutSlippage - amountOut) * 10000n) / priceWithoutSlippage;
    return impact; // Returns impact in basis points (100 = 1%)
  }

  /**
   * Calculate APY for liquidity provision
   */
  static calculateLiquidityAPY(
    dailyVolume: bigint,
    totalLiquidity: bigint,
    feeRate: bigint = 3n // 0.3% in basis points
  ): bigint {
    // Daily fees = (dailyVolume * feeRate) / 1000
    const dailyFees = (dailyVolume * feeRate) / 1000n;

    // Daily yield = dailyFees / totalLiquidity
    const dailyYield = (dailyFees * 10000n) / totalLiquidity; // in basis points

    // APY approximation = dailyYield * 365
    const apy = dailyYield * 365n;

    return apy; // APY in basis points
  }

  /**
   * Time travel for testing time-dependent features
   */
  static async timeTravel(seconds: number) {
    const { viem } = await network.connect();
    const publicClient = await viem.getPublicClient();

    // Increase time
    await publicClient.request({
      method: "evm_increaseTime" as any,
      params: [seconds],
    });

    // Mine a new block
    await publicClient.request({
      method: "evm_mine" as any,
      params: [],
    });
  }

  /**
   * Get current block timestamp
   */
  static async getCurrentTimestamp() {
    const { viem } = await network.connect();
    const publicClient = await viem.getPublicClient();
    const block = await publicClient.getBlock();
    return Number(block.timestamp);
  }

  /**
   * Create multiple price points for charting data
   */
  static async createPriceHistory(
    contracts: any,
    trader: any,
    tokenA: string,
    tokenB: string,
    numberOfTrades: number = 10
  ) {
    const priceHistory: Array<{
      timestamp: number;
      price: bigint;
      volume: bigint;
      reserves: [bigint, bigint];
    }> = [];

    const { viem } = await network.connect();
    const { factory } = contracts;

    const pairAddress = await factory.read.getPair([tokenA, tokenB]);
    const pairContract = await viem.getContractAt(
      "PioneDreamPair",
      pairAddress
    );

    for (let i = 0; i < numberOfTrades; i++) {
      // Varying trade sizes
      const tradeSize = (100n + BigInt(i) * 50n) * 10n ** 18n;

      // Perform swap
      const swapResult = await this.performSwap(
        contracts,
        trader,
        tokenA,
        tokenB,
        tradeSize,
        10 // 10% slippage tolerance for large trades
      );

      // Get new reserves
      const reserves = await pairContract.read.getReserves();
      const [reserveA, reserveB] =
        tokenA < tokenB
          ? [reserves[0], reserves[1]]
          : [reserves[1], reserves[0]];

      // Calculate price (tokenB per tokenA)
      const price = reserveA > 0n ? (reserveB * 10n ** 18n) / reserveA : 0n;

      priceHistory.push({
        timestamp: await this.getCurrentTimestamp(),
        price,
        volume: tradeSize,
        reserves: [reserveA, reserveB],
      });

      // Small time gap between trades
      await this.timeTravel(60); // 1 minute
    }

    return priceHistory;
  }

  /**
   * Calculate various trading metrics
   */
  static calculateTradingMetrics(
    priceHistory: Array<{
      timestamp: number;
      price: bigint;
      volume: bigint;
    }>
  ) {
    if (priceHistory.length < 2) {
      throw new Error("Need at least 2 price points to calculate metrics");
    }

    // Total volume
    const totalVolume = priceHistory.reduce(
      (sum, point) => sum + point.volume,
      0n
    );

    // Price change
    const firstPrice = priceHistory[0].price;
    const lastPrice = priceHistory[priceHistory.length - 1].price;
    const priceChange = lastPrice - firstPrice;
    const priceChangePercent =
      firstPrice > 0n
        ? (priceChange * 10000n) / firstPrice // in basis points
        : 0n;

    // Volatility (simplified standard deviation)
    const prices = priceHistory.map((p) => p.price);
    const avgPrice =
      prices.reduce((sum, price) => sum + price, 0n) / BigInt(prices.length);

    let varianceSum = 0n;
    for (const price of prices) {
      const diff = price > avgPrice ? price - avgPrice : avgPrice - price;
      varianceSum += diff * diff;
    }
    const variance = varianceSum / BigInt(prices.length);

    return {
      totalVolume,
      priceChange,
      priceChangePercent,
      firstPrice,
      lastPrice,
      avgPrice,
      volatility: variance,
      numberOfTrades: priceHistory.length,
    };
  }

  /**
   * Verify token balances match expected amounts
   */
  static async verifyBalances(
    tokenAddress: string,
    expectedBalances: Array<{ address: string; balance: bigint }>
  ) {
    const { viem } = await network.connect();
    const token = await viem.getContractAt("Token", tokenAddress);

    const results = [];

    for (const expected of expectedBalances) {
      const actual = await token.read.balanceOf([expected.address]);
      const matches = actual === expected.balance;

      results.push({
        address: expected.address,
        expected: expected.balance,
        actual,
        matches,
        difference: actual - expected.balance,
      });
    }

    return results;
  }

  /**
   * Helper to find events in transaction logs
   */
  static findEvent(logs: any[], eventName: string, contractAddress?: string) {
    return logs.filter((log) => {
      const matchesEvent = log.eventName === eventName;
      const matchesAddress =
        !contractAddress ||
        log.address.toLowerCase() === contractAddress.toLowerCase();
      return matchesEvent && matchesAddress;
    });
  }

  /**
   * Generate deadline timestamp
   */
  static getDeadline(minutesFromNow: number = 60): bigint {
    return BigInt(Math.floor(Date.now() / 1000) + minutesFromNow * 60);
  }

  /**
   * Convert basis points to percentage
   */
  static bpsToPercent(bps: bigint): string {
    const percent = Number(bps) / 100;
    return `${percent}%`;
  }

  /**
   * Format token amount for display
   */
  static formatTokenAmount(amount: bigint, decimals: number = 18): string {
    const divisor = 10n ** BigInt(decimals);
    const whole = amount / divisor;
    const fraction = amount % divisor;

    if (fraction === 0n) {
      return whole.toString();
    }

    // Show up to 6 decimal places
    const fractionStr = fraction.toString().padStart(decimals, "0");
    const trimmedFraction = fractionStr.replace(/0+$/, "").substring(0, 6);

    return trimmedFraction ? `${whole}.${trimmedFraction}` : whole.toString();
  }
}

/**
 * Test fixture for common swap scenarios
 */
export class SwapTestFixtures {
  /**
   * Setup a basic 50-50 liquidity pool
   */
  static async basicLiquidityPool() {
    const ecosystem = await SwapTestUtils.deployFullSwapEcosystem();
    const { contracts, accounts } = ecosystem;

    await SwapTestUtils.setupTokenBalances(contracts, accounts);

    const liquidityProvider = accounts[3];
    await SwapTestUtils.addStandardLiquidity(
      contracts,
      liquidityProvider,
      contracts.tokenA.address,
      contracts.tokenB.address,
      10000n * 10n ** 18n,
      10000n * 10n ** 18n
    );

    return ecosystem;
  }

  /**
   * Setup multiple liquidity pools for multi-hop testing
   */
  static async multiHopLiquidityPools() {
    const ecosystem = await SwapTestUtils.deployFullSwapEcosystem();
    const { contracts, accounts } = ecosystem;

    await SwapTestUtils.setupTokenBalances(contracts, accounts);

    const liquidityProvider = accounts[3];

    // A-B pool
    await SwapTestUtils.addStandardLiquidity(
      contracts,
      liquidityProvider,
      contracts.tokenA.address,
      contracts.tokenB.address,
      10000n * 10n ** 18n,
      10000n * 10n ** 18n
    );

    // B-C pool
    await SwapTestUtils.addStandardLiquidity(
      contracts,
      liquidityProvider,
      contracts.tokenB.address,
      contracts.tokenC.address,
      10000n * 10n ** 18n,
      10000n * 10n ** 18n
    );

    return ecosystem;
  }

  /**
   * Setup unbalanced pool for price impact testing
   */
  static async unbalancedLiquidityPool() {
    const ecosystem = await SwapTestUtils.deployFullSwapEcosystem();
    const { contracts, accounts } = ecosystem;

    await SwapTestUtils.setupTokenBalances(contracts, accounts);

    const liquidityProvider = accounts[3];

    // 2:1 ratio pool for price impact testing
    await SwapTestUtils.addStandardLiquidity(
      contracts,
      liquidityProvider,
      contracts.tokenA.address,
      contracts.tokenB.address,
      20000n * 10n ** 18n, // 2x more tokenA
      10000n * 10n ** 18n,
      10 // Higher slippage tolerance for unbalanced pools
    );

    return ecosystem;
  }
}

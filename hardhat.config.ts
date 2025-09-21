import type { HardhatUserConfig } from "hardhat/config";

import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import { configVariable } from "hardhat/config";

import hardhatAbiExporter from "@solidstate/hardhat-abi-exporter";

const normalizePk = (pk?: string) => {
  if (!pk) return undefined;
  return pk.startsWith("0x") ? pk : `0x${pk}`;
};

const DEFAULT_TEST_PK =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const LOCAL_PK = normalizePk(process.env.PRIVATE_KEY) || DEFAULT_TEST_PK;

const config: HardhatUserConfig = {
  plugins: [hardhatToolboxViemPlugin, hardhatAbiExporter],
  abiExporter: {
    format: "typescript",
    runOnCompile: true,
    clear: true,
    path: "./types/abi",
  },
  solidity: {
    profiles: {
      default: {
        version: "0.8.28",
        settings: {
          optimizer: {
            enabled: true,
            runs: 1000, // Increase runs for deployment size optimization
          },
          // Enable IR for better optimization
          viaIR: true,
          // Metadata optimization
          metadata: {
            bytecodeHash: "none", // Reduces bytecode size
          },
        },
      },
      production: {
        version: "0.8.28",
        settings: {
          optimizer: {
            enabled: true,
            runs: 2000, // Higher runs for production
          },
          viaIR: true,
          metadata: {
            bytecodeHash: "none",
          },
        },
      },
    },
  },
  networks: {
    localSource: {
      type: "http",
      chainType: "l1",
      url: process.env.LOCAL_SOURCE_RPC || "http://127.0.0.1:8545",
      chainId: Number(process.env.LOCAL_SOURCE_CHAIN_ID || 5001),
      accounts: [LOCAL_PK],
    },
    localTarget: {
      type: "http",
      chainType: "l1",
      url: process.env.LOCAL_TARGET_RPC || "http://127.0.0.1:9545",
      chainId: Number(process.env.LOCAL_TARGET_CHAIN_ID || 5002),
      accounts: [LOCAL_PK],
    },
    hardhatMainnet: {
      type: "edr-simulated",
      chainType: "l1",
    },
    hardhatOp: {
      type: "edr-simulated",
      chainType: "op",
    },
    sepolia: {
      type: "http",
      chainType: "l1",
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },
  },
};

export default config;

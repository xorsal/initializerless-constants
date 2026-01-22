import { type Wallet } from "@aztec/aztec.js/wallet";
import { AztecAddress } from "@aztec/aztec.js/addresses";
import { createAztecNodeClient, waitForNode } from "@aztec/aztec.js/node";
import { type ContractFunctionInteractionCallIntent } from "@aztec/aztec.js/authorization";
import {
  registerInitialLocalNetworkAccountsInWallet,
  TestWallet,
} from "@aztec/test-wallet/server";
import {
  Benchmark,
  type BenchmarkContext,
} from "@defi-wonderland/aztec-benchmark";
import { Fr } from "@aztec/aztec.js/fields";

import { ConstantsContractContract } from "../src/artifacts/ConstantsContract.js";
import {
  deployMixedUsageContract,
  type Constants,
} from "../src/ts/constants-utils.js";

/**
 * Benchmark context for the ConstantsContract
 *
 * Extends BenchmarkContext with contract-specific state
 */
interface ConstantsBenchmarkContext extends BenchmarkContext {
  wallet: Wallet;
  deployer: AztecAddress;
  accounts: AztecAddress[];
  constantsContract: ConstantsContractContract;
}

/**
 * ConstantsContract Benchmark
 *
 * Benchmarks the ConstantsContract using the mixed usage pattern (constants + storage).
 *
 * NOTE: Pure initializerless deployment benchmarking is not yet supported E2E.
 * The constants pattern gate cost can be measured in Noir unit tests via TXE.
 * This benchmark measures the storage operations for baseline comparison.
 *
 * Benchmark methods:
 * - increment_counter: Public storage write operation
 * - get_counter: Public storage read operation
 */
export default class ConstantsContractBenchmark extends Benchmark {
  /**
   * Sets up the benchmark environment for the ConstantsContract.
   *
   * Uses the mixed usage deployment pattern:
   * 1. Creates wallet and accounts
   * 2. Deploys contract with initializer (storage) and capsule (constants)
   */
  async setup(): Promise<ConstantsBenchmarkContext> {
    const aztecNode = createAztecNodeClient("http://localhost:8080");
    await waitForNode(aztecNode);

    const wallet: TestWallet = await TestWallet.create(aztecNode);
    const accounts: AztecAddress[] =
      await registerInitialLocalNetworkAccountsInWallet(wallet);

    const [deployer] = accounts;

    // Define test constants for benchmarking
    const constants: Constants = {
      signingKeyX: new Fr(0xdeadbeef1234n),
      signingKeyY: new Fr(0xcafebabe5678n),
    };

    // Deploy using mixed usage pattern (constants + storage)
    const constantsContract = await deployMixedUsageContract(
      wallet,
      constants,
      0n, // initial counter
    );

    return { wallet, deployer, accounts, constantsContract };
  }

  /**
   * Returns the list of ConstantsContract methods to be benchmarked.
   *
   * Benchmarks storage operations for baseline comparison:
   * - increment_counter: Public function that writes to storage
   */
  getMethods(
    context: ConstantsBenchmarkContext,
  ): ContractFunctionInteractionCallIntent[] {
    const { constantsContract, wallet, deployer } = context;

    const methods: ContractFunctionInteractionCallIntent[] = [
      {
        caller: deployer,
        action: constantsContract
          .withWallet(wallet)
          .methods.increment_counter(),
      },
    ];

    return methods;
  }
}

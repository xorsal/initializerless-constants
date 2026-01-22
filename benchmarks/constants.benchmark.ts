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
  deployConstantsContract,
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
 * Measures gate count for accessing constants via Constants::load_and_verify().
 *
 * The key metric is the gate count for `get_signing_key()`, which internally calls
 * Constants::load_and_verify(). This should be comparable to storage access costs
 * (target: within 2000 gates of storage read per NFR-001).
 *
 * Benchmark methods:
 * - get_signing_key: Reads constants from capsule, verifies against initialization_hash
 */
export default class ConstantsContractBenchmark extends Benchmark {
  /**
   * Sets up the benchmark environment for the ConstantsContract.
   *
   * Uses the initializerless deployment pattern:
   * 1. Creates wallet and accounts
   * 2. Deploys contract with constants committed to initialization_hash
   * 3. Pushes constants to capsule storage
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

    // Deploy using initializerless pattern
    const constantsContract = await deployConstantsContract(wallet, constants);

    return { wallet, deployer, accounts, constantsContract };
  }

  /**
   * Returns the list of ConstantsContract methods to be benchmarked.
   *
   * Benchmarks:
   * - get_signing_key: Private function that loads and verifies constants
   *   - Measures: Constants::load_and_verify() cost
   *   - Includes: capsule load, poseidon2_hash, get_contract_instance, assert_eq
   */
  getMethods(
    context: ConstantsBenchmarkContext,
  ): ContractFunctionInteractionCallIntent[] {
    const { constantsContract, wallet, deployer } = context;

    const methods: ContractFunctionInteractionCallIntent[] = [
      {
        caller: deployer,
        action: constantsContract.withWallet(wallet).methods.get_signing_key(),
      },
    ];

    return methods;
  }
}

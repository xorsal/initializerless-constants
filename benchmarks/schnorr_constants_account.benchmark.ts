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

import { SchnorrConstantsAccountContract } from "../src/artifacts/SchnorrConstantsAccount.js";
import {
  deploySchnorrConstantsAccount,
  createSigningKeyCapsule,
  type SigningPublicKey,
} from "../src/ts/schnorr-constants-account-utils.js";

/**
 * Benchmark context for the SchnorrConstantsAccount
 *
 * Extends BenchmarkContext with contract-specific state
 */
interface SchnorrConstantsAccountBenchmarkContext extends BenchmarkContext {
  wallet: Wallet;
  deployer: AztecAddress;
  accounts: AztecAddress[];
  accountContract: SchnorrConstantsAccountContract;
  signingKey: SigningPublicKey;
}

/**
 * SchnorrConstantsAccount Benchmark
 *
 * Benchmarks the SchnorrConstantsAccount contract using the initializerless constants pattern.
 *
 * This contract stores the signing public key committed via `initialization_hash` rather than
 * in private immutable storage. This pattern enables:
 * - No initializer required for deployment
 * - Key cryptographically bound to the contract address
 * - Simpler deployment without private note delivery
 *
 * Benchmark methods:
 * - get_signing_public_key: Loads and verifies constants from capsule storage
 */
export default class SchnorrConstantsAccountBenchmark extends Benchmark {
  /**
   * Sets up the benchmark environment for the SchnorrConstantsAccount.
   *
   * Uses the initializerless constants deployment pattern:
   * 1. Creates wallet and accounts
   * 2. Computes initialization_hash = poseidon2_hash(signing_key_x, signing_key_y)
   * 3. Deploys contract with this hash committed to the address
   * 4. Stores signing key in capsule storage for runtime access
   */
  async setup(): Promise<SchnorrConstantsAccountBenchmarkContext> {
    const aztecNode = createAztecNodeClient("http://localhost:8080");
    await waitForNode(aztecNode);

    const wallet: TestWallet = await TestWallet.create(aztecNode);
    const accounts: AztecAddress[] =
      await registerInitialLocalNetworkAccountsInWallet(wallet);

    const deployer = accounts[0]!;

    // Define test signing key for benchmarking
    // Using arbitrary valid field values (not actual curve points)
    const signingKey: SigningPublicKey = {
      x: new Fr(0xdeadbeefcafebabe1234n),
      y: new Fr(0xfeedface5678abcdn),
    };

    // Deploy using initializerless constants pattern
    const accountContract = await deploySchnorrConstantsAccount(
      wallet,
      signingKey,
    );

    return { wallet, deployer, accounts, accountContract, signingKey };
  }

  /**
   * Returns the list of SchnorrConstantsAccount methods to be benchmarked.
   *
   * Benchmarks the constants pattern:
   * - get_signing_public_key: Private function that loads constants from capsule,
   *   verifies against initialization_hash, and returns the signing key coordinates.
   *   This measures the cost of the initializerless constants pattern.
   */
  getMethods(
    context: SchnorrConstantsAccountBenchmarkContext,
  ): ContractFunctionInteractionCallIntent[] {
    const { accountContract, wallet, deployer, signingKey } = context;

    // Create capsule with signing key data for the benchmark call
    const capsule = createSigningKeyCapsule(accountContract.address, signingKey);

    const methods: ContractFunctionInteractionCallIntent[] = [
      {
        caller: deployer,
        action: accountContract
          .withWallet(wallet)
          .methods.get_signing_public_key()
          .with({ capsules: [capsule] }),
      },
    ];

    return methods;
  }
}

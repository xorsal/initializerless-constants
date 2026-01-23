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

import { SchnorrAccountContract } from "../src/artifacts/SchnorrAccount.js";
import {
  deploySchnorrAccount,
  type SigningPublicKey,
} from "../src/ts/schnorr-account-utils.js";

/**
 * Benchmark context for the SchnorrAccount (standard pattern)
 *
 * Extends BenchmarkContext with contract-specific state
 */
interface SchnorrAccountBenchmarkContext extends BenchmarkContext {
  wallet: Wallet;
  deployer: AztecAddress;
  accounts: AztecAddress[];
  accountContract: SchnorrAccountContract;
  signingKey: SigningPublicKey;
}

/**
 * SchnorrAccount Benchmark (Standard Pattern)
 *
 * Benchmarks the standard SchnorrAccount contract using SinglePrivateImmutable storage.
 *
 * This contract stores the signing public key in private immutable storage via
 * an initializer. This is the traditional pattern that requires:
 * - An initializer transaction to store the key
 * - Note delivery to the account owner
 * - Private state tree access to read the key
 *
 * ## Comparison with SchnorrConstantsAccount
 *
 * | Feature | This Contract | SchnorrConstantsAccount |
 * |---------|---------------|------------------------|
 * | Storage | SinglePrivateImmutable | Capsule storage |
 * | Initializer | Required (constructor) | Not required |
 * | Key read | From private state tree | From capsule + verify hash |
 *
 * Benchmark methods:
 * - get_signing_public_key: Reads the key from SinglePrivateImmutable storage
 */
export default class SchnorrAccountBenchmark extends Benchmark {
  /**
   * Sets up the benchmark environment for the SchnorrAccount.
   *
   * Uses the proper account deployment pattern:
   * 1. Creates wallet and registers local network accounts
   * 2. Generates secret key and derives signing key
   * 3. Pre-registers account with PXE (required for note delivery)
   * 4. Deploys contract with initializer that stores key in SinglePrivateImmutable
   */
  async setup(): Promise<SchnorrAccountBenchmarkContext> {
    const aztecNode = createAztecNodeClient("http://localhost:8080");
    await waitForNode(aztecNode);

    const wallet: TestWallet = await TestWallet.create(aztecNode);
    const accounts: AztecAddress[] =
      await registerInitialLocalNetworkAccountsInWallet(wallet);

    const deployer = accounts[0]!;

    // Deploy using proper account deployment pattern
    // This handles secret key derivation, PXE registration, and initializer
    const { contract: accountContract, signingPublicKey: signingKey } =
      await deploySchnorrAccount(wallet);

    return { wallet, deployer, accounts, accountContract, signingKey };
  }

  /**
   * Returns the list of SchnorrAccount methods to be benchmarked.
   *
   * Benchmarks the standard storage pattern:
   * - get_signing_public_key: Private function that reads the signing key from
   *   SinglePrivateImmutable storage. This measures the cost of the standard
   *   storage pattern for comparison with the constants pattern.
   */
  getMethods(
    context: SchnorrAccountBenchmarkContext,
  ): ContractFunctionInteractionCallIntent[] {
    const { accountContract, wallet, deployer } = context;

    const methods: ContractFunctionInteractionCallIntent[] = [
      {
        caller: deployer,
        action: accountContract
          .withWallet(wallet)
          .methods.get_signing_public_key(),
      },
    ];

    return methods;
  }
}

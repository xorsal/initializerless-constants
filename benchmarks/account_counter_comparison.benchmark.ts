/**
 * SchnorrConstantsAccount Benchmark
 *
 * Benchmarks the initializerless constants pattern for account contracts.
 *
 * ## What This Measures
 *
 * The `get_signing_public_key()` function:
 * - Loads the signing key from capsule storage
 * - Verifies it against initialization_hash (poseidon2 hash)
 * - Returns the key coordinates
 *
 * This measures the cost of the constants pattern for key storage/verification.
 *
 * ## Why No Standard Account Comparison?
 *
 * The standard SchnorrAccount requires complex setup:
 * 1. Account must be pre-registered with PXE for note delivery
 * 2. AccountManager handles encryption key registration
 * 3. Constructor must deliver notes via CONSTRAINED_ONCHAIN
 *
 * The SDK's SchnorrAccountContract also doesn't expose `get_signing_public_key()`,
 * making a direct comparison impossible without significant modifications.
 *
 * ## Expected Results
 *
 * Constants pattern: ~7,000-8,000 gates for:
 * - capsule.load() - unconstrained oracle
 * - get_contract_instance() - to get initialization_hash
 * - poseidon2_hash() - to verify constants
 * - assert_eq() - to check hash matches
 */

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

import { SchnorrConstantsAccountContract } from "../src/artifacts/SchnorrConstantsAccount.js";
import {
  deploySchnorrConstantsAccount,
  createSigningKeyCapsule,
  type SigningPublicKey,
} from "../src/ts/schnorr-constants-account-utils.js";
import { Fr } from "@aztec/aztec.js/fields";

/**
 * Benchmark context
 */
interface AccountComparisonBenchmarkContext extends BenchmarkContext {
  wallet: TestWallet;
  deployer: AztecAddress;
  constantsAccount: {
    contract: SchnorrConstantsAccountContract;
    address: AztecAddress;
    signingKey: SigningPublicKey;
  };
}

/**
 * SchnorrConstantsAccount Key Loading Benchmark
 */
export default class AccountComparisonBenchmark extends Benchmark {
  /**
   * Sets up the benchmark environment
   */
  async setup(): Promise<AccountComparisonBenchmarkContext> {
    const aztecNode = createAztecNodeClient("http://localhost:8080");
    await waitForNode(aztecNode);

    const wallet: TestWallet = await TestWallet.create(aztecNode);
    const accounts: AztecAddress[] =
      await registerInitialLocalNetworkAccountsInWallet(wallet);

    const deployer = accounts[0]!;

    // Deploy SchnorrConstantsAccount
    console.log("Deploying SchnorrConstantsAccount...");
    const signingKey: SigningPublicKey = {
      x: new Fr(0xdeadbeefcafebabe1234n),
      y: new Fr(0xfeedface5678abcdn),
    };
    const constantsContract = await deploySchnorrConstantsAccount(wallet, signingKey);
    console.log(`SchnorrConstantsAccount deployed at: ${constantsContract.address}`);

    return {
      wallet,
      deployer,
      constantsAccount: {
        contract: constantsContract,
        address: constantsContract.address,
        signingKey,
      },
    };
  }

  /**
   * Returns the benchmark methods
   */
  getMethods(
    context: AccountComparisonBenchmarkContext,
  ): ContractFunctionInteractionCallIntent[] {
    const { wallet, deployer, constantsAccount } = context;

    // Create capsule for constants account calls
    const capsule = createSigningKeyCapsule(
      constantsAccount.address,
      constantsAccount.signingKey,
    );

    const methods: ContractFunctionInteractionCallIntent[] = [
      // SchnorrConstantsAccount: get_signing_public_key reads from capsule + verifies hash
      {
        caller: deployer,
        action: constantsAccount.contract
          .withWallet(wallet)
          .methods.get_signing_public_key()
          .with({ capsules: [capsule] }),
      },
    ];

    return methods;
  }
}

/**
 * SchnorrConstantsAccount Wallet Integration
 *
 * This module provides utilities to deploy SchnorrConstantsAccount and integrate
 * it with TestWallet so it can sign transactions and interact with other contracts.
 *
 * ## The Challenge
 *
 * The standard AccountManager flow computes initialization_hash based on constructor
 * args, but SchnorrConstantsAccount uses a different formula:
 * - Standard: hash(selector, args_hash)
 * - Constants: hash(signing_key_x, signing_key_y)
 *
 * This module provides a custom deployment path that:
 * 1. Computes the correct initialization_hash for the constants pattern
 * 2. Deploys the contract with this custom hash
 * 3. Creates the Account object for signing
 * 4. Registers everything with the wallet
 */

import { AccountWithSecretKey } from "@aztec/aztec.js/account";
import type { TestWallet } from "@aztec/test-wallet/server";
import { Fr, GrumpkinScalar } from "@aztec/aztec.js/fields";
import { Schnorr } from "@aztec/foundation/crypto";
import { AztecAddress } from "@aztec/stdlib/aztec-address";
import { deriveKeys } from "@aztec/stdlib/keys";
import {
  computeContractAddressFromInstance,
  getContractClassFromArtifact,
  CompleteAddress,
} from "@aztec/stdlib/contract";
import type { ContractInstance, ContractInstanceWithAddress } from "@aztec/stdlib/contract";
import { publishContractClass, publishInstance } from "@aztec/aztec.js/deployment";

import {
  SchnorrConstantsAccountContract,
  SchnorrConstantsAccountContractArtifact,
} from "../artifacts/SchnorrConstantsAccount.js";
import {
  SchnorrConstantsAccountContract as SchnorrConstantsAccountContractClass,
  type SigningPublicKey,
} from "./schnorr-constants-account-contract.js";
import {
  computeSigningKeyHash,
  createSigningKeyCapsule as createCapsule,
  CONSTANTS_SLOT,
} from "./schnorr-constants-account-utils.js";

export { CONSTANTS_SLOT };

/**
 * Result of deploying a SchnorrConstantsAccount for wallet integration
 */
export interface DeployedSchnorrConstantsAccount {
  contract: SchnorrConstantsAccountContract;
  address: AztecAddress;
  secretKey: Fr;
  signingPrivateKey: GrumpkinScalar;
  signingPublicKey: SigningPublicKey;
  instance: ContractInstanceWithAddress;
}

/**
 * Deploys SchnorrConstantsAccount and registers it with TestWallet for signing.
 *
 * This function handles the full lifecycle:
 * 1. Derives signing keys from secret
 * 2. Computes initialization_hash = poseidon2_hash(signing_key_x, signing_key_y)
 * 3. Creates contract instance with this hash
 * 4. Publishes the contract class and instance
 * 5. Creates Account object with SchnorrAuthWitnessProvider
 * 6. Registers the account with TestWallet
 *
 * @param wallet - TestWallet to deploy with and register to
 * @param options - Optional deployment configuration
 * @returns The deployed account details
 */
export async function deployAndRegisterSchnorrConstantsAccount(
  wallet: TestWallet,
  options?: {
    secretKey?: Fr;
    salt?: Fr;
    skipClassPublication?: boolean;
  },
): Promise<DeployedSchnorrConstantsAccount> {
  const secretKey = options?.secretKey ?? Fr.random();
  const salt = options?.salt ?? Fr.random();

  // Derive signing keys
  const signingPrivateKey = GrumpkinScalar.fromHighLow(Fr.ZERO, secretKey);
  const schnorr = new Schnorr();
  const signingKey = await schnorr.computePublicKey(signingPrivateKey);
  // Convert to Fr - signingKey.x/y may already be Fr or bigint depending on package version
  const signingPublicKey: SigningPublicKey = {
    x: new Fr(typeof signingKey.x === 'bigint' ? signingKey.x : signingKey.x.toBigInt()),
    y: new Fr(typeof signingKey.y === 'bigint' ? signingKey.y : signingKey.y.toBigInt()),
  };

  // Derive public keys for the contract instance
  const { publicKeys } = await deriveKeys(secretKey);

  // Compute initialization_hash = poseidon2_hash(signing_key_x, signing_key_y)
  const initializationHash = await computeSigningKeyHash(signingPublicKey);

  // Get contract class
  const contractClass = await getContractClassFromArtifact(
    SchnorrConstantsAccountContractArtifact,
  );

  // Create contract instance
  const instance: ContractInstance = {
    version: 1,
    salt,
    deployer: AztecAddress.ZERO,
    currentContractClassId: contractClass.id,
    originalContractClassId: contractClass.id,
    initializationHash,
    publicKeys,
  };

  const address = await computeContractAddressFromInstance(instance);
  const instanceWithAddress: ContractInstanceWithAddress = { ...instance, address };

  // Create capsule with signing key
  const capsule = createCapsule(address, signingPublicKey);

  // Get deployer address
  const accounts = await wallet.getAccounts();
  const deployerAddress = accounts[0]!.item;

  // Register the contract with the wallet
  await wallet.registerContract(
    instanceWithAddress,
    SchnorrConstantsAccountContractArtifact,
    secretKey,
  );

  // Publish contract class if needed
  if (!options?.skipClassPublication) {
    const metadata = await wallet.getContractClassMetadata(contractClass.id);
    if (!metadata.isContractClassPubliclyRegistered) {
      const publishClassInteraction = await publishContractClass(
        wallet,
        SchnorrConstantsAccountContractArtifact,
      );
      await publishClassInteraction.send({ from: deployerAddress }).wait();
    }
  }

  // Publish the contract instance with capsule
  const publishInstanceInteraction = await publishInstance(wallet, instanceWithAddress);
  await publishInstanceInteraction
    .with({ capsules: [capsule] })
    .send({ from: deployerAddress })
    .wait();

  // Create AccountContract and Account for signing
  const accountContract = new SchnorrConstantsAccountContractClass(
    signingPrivateKey,
    signingPublicKey,
  );

  // Create CompleteAddress for the account interface
  const completeAddress = await CompleteAddress.fromSecretKeyAndInstance(
    secretKey,
    instanceWithAddress,
  );

  // Get chain info and create account interface
  const chainInfo = await wallet.getChainInfo();
  const accountInterface = accountContract.getInterface(completeAddress, chainInfo);
  const account = new AccountWithSecretKey(accountInterface, secretKey, salt);

  // Register the account with the wallet for signing
  // Access the internal accounts map through a workaround
  // @ts-ignore - accessing protected member for benchmark purposes
  if (wallet.accounts) {
    // @ts-ignore
    wallet.accounts.set(address.toString(), account);
  }

  // Get the contract instance
  const contract = await SchnorrConstantsAccountContract.at(address, wallet);

  return {
    contract,
    address,
    secretKey,
    signingPrivateKey,
    signingPublicKey,
    instance: instanceWithAddress,
  };
}

// Re-export createSigningKeyCapsule from utils
export { createSigningKeyCapsule } from "./schnorr-constants-account-utils.js";

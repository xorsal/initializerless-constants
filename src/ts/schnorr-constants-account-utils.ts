/**
 * SchnorrConstantsAccount Deployment Utilities
 *
 * This module provides utilities for deploying and interacting with the
 * SchnorrConstantsAccount contract, which uses the initializerless constants
 * pattern for storing the signing public key.
 *
 * ## Usage
 *
 * ```typescript
 * // Generate or load a signing key pair
 * const signingKey = generateSchnorrKeyPair();
 *
 * // Deploy the account contract
 * const account = await deploySchnorrConstantsAccount(wallet, signingKey.publicKey);
 *
 * // Read the public key back
 * const capsule = createSigningKeyCapsule(account.address, signingKey.publicKey);
 * const result = await account.methods
 *   .get_signing_public_key()
 *   .with({ capsules: [capsule] })
 *   .simulate({ from: caller });
 * ```
 */

import { Fr } from "@aztec/aztec.js/fields";
import { poseidon2Hash } from "@aztec/foundation/crypto";
import { Capsule } from "@aztec/stdlib/tx";
import { AztecAddress } from "@aztec/stdlib/aztec-address";
import { PublicKeys } from "@aztec/stdlib/keys";
import {
  computeContractAddressFromInstance,
  getContractClassFromArtifact,
} from "@aztec/stdlib/contract";
import type {
  ContractInstance,
  ContractInstanceWithAddress,
} from "@aztec/stdlib/contract";
import type { Wallet } from "@aztec/aztec.js/wallet";
import {
  SchnorrConstantsAccountContract,
  SchnorrConstantsAccountContractArtifact,
} from "../artifacts/SchnorrConstantsAccount.js";
import {
  publishContractClass,
  publishInstance,
} from "@aztec/aztec.js/deployment";

/**
 * Constants slot - must match CONSTANTS_SLOT in Noir contract
 * This is where constants are stored in the capsule database
 */
export const CONSTANTS_SLOT = new Fr(0x31415926535n);

/**
 * Signing public key type (Grumpkin curve point coordinates)
 */
export interface SigningPublicKey {
  x: Fr;
  y: Fr;
}

/**
 * Serializes the signing public key to Fr array (matches Noir serialization)
 */
export function serializeSigningKey(key: SigningPublicKey): Fr[] {
  return [key.x, key.y];
}

/**
 * Computes the initialization hash from the signing public key.
 * This must match the Noir: poseidon2_hash(constants.serialize())
 */
export async function computeSigningKeyHash(
  key: SigningPublicKey,
): Promise<Fr> {
  const serialized = serializeSigningKey(key);
  // Use explicit any cast to handle cross-package Fr type compatibility
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result = await poseidon2Hash(serialized as any);
  return new Fr(result.toBigInt());
}

/**
 * Creates a Capsule containing the signing key for a given contract address.
 * This capsule must be passed with any call that reads the signing key.
 */
export function createSigningKeyCapsule(
  contractAddress: AztecAddress,
  key: SigningPublicKey,
): Capsule {
  const data = serializeSigningKey(key);
  return new Capsule(contractAddress, CONSTANTS_SLOT, data);
}

/**
 * Creates a contract instance with the signing key hash as initialization_hash.
 *
 * @param signingKey - The signing public key to commit
 * @param options - Optional deployment options (salt, publicKeys, deployer)
 * @returns The contract instance with address
 */
export async function createSchnorrAccountInstance(
  signingKey: SigningPublicKey,
  options?: {
    salt?: Fr;
    publicKeys?: PublicKeys;
    deployer?: AztecAddress;
  },
): Promise<ContractInstanceWithAddress> {
  const salt = options?.salt ?? Fr.random();
  const publicKeys = options?.publicKeys ?? PublicKeys.default();
  const deployer = options?.deployer ?? AztecAddress.ZERO;

  const contractClass = await getContractClassFromArtifact(
    SchnorrConstantsAccountContractArtifact,
  );

  // Compute initialization_hash = poseidon2Hash(signing_key_x, signing_key_y)
  const initializationHash = await computeSigningKeyHash(signingKey);

  const instance: ContractInstance = {
    version: 1,
    salt,
    deployer,
    currentContractClassId: contractClass.id,
    originalContractClassId: contractClass.id,
    initializationHash,
    publicKeys,
  };

  const address = await computeContractAddressFromInstance(instance);
  return { ...instance, address };
}

/**
 * Deploys the SchnorrConstantsAccount contract with the given signing key.
 *
 * This handles the initializerless deployment pattern:
 * 1. Computes initialization_hash = poseidon2Hash(signing_key_x, signing_key_y)
 * 2. Creates contract instance with this hash
 * 3. Registers and publishes the contract
 * 4. Sends capsule containing the signing key
 *
 * @param wallet - The wallet to deploy with
 * @param signingKey - The signing public key to commit
 * @param options - Optional deployment options
 * @returns The deployed contract instance
 */
export async function deploySchnorrConstantsAccount(
  wallet: Wallet,
  signingKey: SigningPublicKey,
  options?: {
    salt?: Fr;
    deployer?: AztecAddress;
    skipClassPublication?: boolean;
  },
): Promise<SchnorrConstantsAccountContract> {
  const deployerAddress = (await wallet.getAccounts())[0]!.item;
  const salt = options?.salt ?? Fr.random();
  const deployer = options?.deployer ?? AztecAddress.ZERO;

  // Create contract instance with signing key hash
  const instance = await createSchnorrAccountInstance(signingKey, {
    salt,
    deployer,
  });

  // Create capsule with signing key for the contract address
  const capsule = createSigningKeyCapsule(instance.address, signingKey);

  // Register the contract with the wallet
  await wallet.registerContract(
    instance,
    SchnorrConstantsAccountContractArtifact,
  );

  // Publish the contract class if not skipped
  if (!options?.skipClassPublication) {
    const contractClass = await getContractClassFromArtifact(
      SchnorrConstantsAccountContractArtifact,
    );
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
  const publishInstanceInteraction = await publishInstance(wallet, instance);
  await publishInstanceInteraction
    .with({ capsules: [capsule] })
    .send({ from: deployerAddress })
    .wait();

  return SchnorrConstantsAccountContract.at(instance.address, wallet);
}

/**
 * Computes the contract address for a given signing key without deploying.
 *
 * Useful for pre-computing addresses before deployment.
 *
 * @param signingKey - The signing public key
 * @param options - Optional address computation options
 * @returns The contract address that would be deployed
 */
export async function computeSchnorrAccountAddress(
  signingKey: SigningPublicKey,
  options?: {
    salt?: Fr;
    publicKeys?: PublicKeys;
    deployer?: AztecAddress;
  },
): Promise<AztecAddress> {
  const instance = await createSchnorrAccountInstance(signingKey, options);
  return instance.address;
}

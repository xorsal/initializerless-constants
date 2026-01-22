import { Fr } from "@aztec/aztec.js/fields";
import { poseidon2Hash } from "@aztec/foundation/crypto/poseidon";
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
  ConstantsContractContract,
  ConstantsContractContractArtifact,
} from "../artifacts/ConstantsContract.js";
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
 * Constants type matching the Noir struct
 */
export interface Constants {
  signingKeyX: Fr;
  signingKeyY: Fr;
}

/**
 * Serializes Constants to Fr array (matches Noir serialization order)
 */
export function serializeConstants(constants: Constants): Fr[] {
  return [constants.signingKeyX, constants.signingKeyY];
}

/**
 * Computes the initialization hash from constants
 * This must match the Noir: poseidon2_hash(constants.serialize())
 */
export async function computeConstantsHash(constants: Constants): Promise<Fr> {
  const serialized = serializeConstants(constants);
  return poseidon2Hash(serialized);
}

/**
 * Creates a Capsule containing the constants for a given contract address
 */
export function createConstantsCapsule(
  contractAddress: AztecAddress,
  constants: Constants,
): Capsule {
  const data = serializeConstants(constants);
  return new Capsule(contractAddress, CONSTANTS_SLOT, data);
}

/**
 * Creates a contract instance with a custom initialization hash for initializerless deployment.
 *
 * @param artifact - The contract artifact
 * @param initializationHash - The custom initialization hash (e.g., poseidon2Hash of constants)
 * @param options - Optional deployment options (salt, publicKeys, deployer)
 * @returns The contract instance with address
 */
export async function createInitializerlessInstance(
  initializationHash: Fr,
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
    ConstantsContractContractArtifact,
  );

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
 * Deploys the ConstantsContract with the given constants using the initializerless pattern.
 *
 * This handles the initializerless deployment pattern:
 * 1. Computes initialization_hash = poseidon2Hash(serialized_constants)
 * 2. Creates contract instance with this hash
 * 3. Registers and publishes the contract
 * 4. Sends capsule containing the constants
 *
 * @param wallet - The wallet to deploy with
 * @param constants - The constants to commit to the contract address
 * @param options - Optional deployment options (salt, deployer)
 * @returns The deployed contract instance
 */
export async function deployConstantsContract(
  wallet: Wallet,
  constants: Constants,
  options?: {
    salt?: Fr;
    deployer?: AztecAddress;
    skipClassPublication?: boolean;
  },
): Promise<ConstantsContractContract> {
  const deployerAddress = (await wallet.getAccounts())[0]!.item;
  const salt = options?.salt ?? Fr.random();
  const deployer = options?.deployer ?? AztecAddress.ZERO;

  // Compute initialization hash from constants
  const initializationHash = await computeConstantsHash(constants);

  // Create contract instance with custom initialization hash
  const instance = await createInitializerlessInstance(initializationHash, {
    salt,
    deployer,
  });

  // Create capsule with constants for the contract address
  const capsule = createConstantsCapsule(instance.address, constants);

  // Register the contract with the wallet
  await wallet.registerContract(instance, ConstantsContractContractArtifact);

  // Publish the contract class if not skipped
  if (!options?.skipClassPublication) {
    const contractClass = await getContractClassFromArtifact(
      ConstantsContractContractArtifact,
    );
    const metadata = await wallet.getContractClassMetadata(contractClass.id);

    if (!metadata.isContractClassPubliclyRegistered) {
      const publishClassInteraction = await publishContractClass(
        wallet,
        ConstantsContractContractArtifact,
      );
      await publishClassInteraction.send({ from: deployerAddress }).wait();
    }
  }

  // Publish the contract instance
  const publishInstanceInteraction = await publishInstance(wallet, instance);
  await publishInstanceInteraction
    .with({ capsules: [capsule] })
    .send({ from: deployerAddress })
    .wait();

  return ConstantsContractContract.at(instance.address, wallet);
}

/**
 * Deploys the ConstantsContract using the standard initializer pattern.
 *
 * This is for mixed usage scenarios where:
 * - The contract has both constants AND mutable storage
 * - The initializer sets up storage
 * - Constants are passed via capsule
 *
 * Note: This deployment computes initialization_hash from the initializer args only,
 * NOT including the constants. This means constants verification will fail.
 * For production mixed usage, a custom initialization_hash computation that includes
 * both initializer args AND constants would be needed.
 *
 * @param wallet - The wallet to deploy with
 * @param constants - The constants to pass via capsule
 * @param initialCounter - The initial counter value for storage
 * @returns The deployed contract instance
 */
export async function deployMixedUsageContract(
  wallet: Wallet,
  constants: Constants,
  initialCounter: bigint,
): Promise<ConstantsContractContract> {
  const deployerAddress = (await wallet.getAccounts())[0]!.item;

  // Deploy using standard method with initializer
  const deployMethod = ConstantsContractContract.deploy(wallet, initialCounter);

  // Get the deployment address before sending to create capsule
  const instance = await deployMethod.getInstance();
  const capsule = createConstantsCapsule(instance.address, constants);

  // Deploy with capsule attached
  const tx = deployMethod.send({
    capsules: [capsule],
    from: deployerAddress,
  });
  const contract = await tx.deployed();

  return contract;
}

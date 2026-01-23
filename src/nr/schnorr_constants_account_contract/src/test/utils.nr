//! Test utilities for SchnorrConstantsAccount
//!
//! Provides helper functions for deploying and testing the account contract.

use crate::SchnorrConstantsAccount::{Constants, CONSTANTS_SLOT};
use dep::aztec::{
    oracle::capsules,
    protocol_types::{address::AztecAddress, traits::Serialize},
    test::helpers::{test_environment::TestEnvironment, txe_oracles},
};

/// Deploys the SchnorrConstantsAccount with the given constants.
///
/// This function:
/// 1. Serializes the constants
/// 2. Deploys the contract with serialized constants as args (becomes initialization_hash)
/// 3. Stores the constants in the capsule at the deployed address
///
/// The args get hashed via poseidon2_hash to become initialization_hash.
pub unconstrained fn deploy_with_constants(
    env: &mut TestEnvironment,
    constants: Constants,
) -> AztecAddress {
    // Serialize constants - this will be used both for initialization_hash and capsule
    let serialized = constants.serialize();

    // Deploy without calling any initializer but with serialized constants as args
    // The args get hashed to become initialization_hash via poseidon2_hash
    // Use empty string for initializer name to skip calling any initializer function
    let instance = txe_oracles::deploy(
        "SchnorrConstantsAccount", // contract path
        "", // no initializer
        serialized, // args become initialization_hash via hashing
        0, // secret (for address derivation)
    );

    let contract_address = instance.to_address();

    // Store constants in capsule at the deployed address
    // We use utility_context_at to execute in the context of the deployed contract
    env.utility_context_at(contract_address, |_context| {
        capsules::store(contract_address, CONSTANTS_SLOT, constants);
    });

    contract_address
}

/// Creates test constants with a valid Grumpkin curve point.
///
/// NOTE: These are the generator point coordinates for the Grumpkin curve,
/// which is a valid point on the curve suitable for testing.
/// For production, use actual key derivation.
pub unconstrained fn create_test_constants() -> Constants {
    // Grumpkin generator point (a known valid point on the curve)
    // This is used by aztec for various cryptographic operations
    Constants {
        signing_key_x: 1,
        signing_key_y: 0x2cf135e7506a45d632d270d45f1181294833fc48d823f272c,
    }
}

/// Creates test constants with custom values.
///
/// WARNING: Arbitrary (x, y) values may not be valid curve points.
/// Use this only when you don't need actual signature verification.
pub unconstrained fn create_custom_constants(x: Field, y: Field) -> Constants {
    Constants { signing_key_x: x, signing_key_y: y }
}

/// Setup function for tests - creates environment and deploys contract with test constants.
///
/// Returns:
/// - env: The test environment (mutable reference)
/// - contract_address: The deployed contract address
/// - caller: A light account that can be used for calls
/// - constants: The constants that were used for deployment
pub unconstrained fn setup_with_constants() -> (
    &mut TestEnvironment,
    AztecAddress,
    AztecAddress,
    Constants,
) {
    let mut env = TestEnvironment::new();
    let caller = env.create_light_account();

    let constants = create_test_constants();
    let contract_address = deploy_with_constants(&mut env, constants);

    (&mut env, contract_address, caller, constants)
}

/// Setup function with custom constants.
pub unconstrained fn setup_with_custom_constants(
    constants: Constants,
) -> (&mut TestEnvironment, AztecAddress, AztecAddress) {
    let mut env = TestEnvironment::new();
    let caller = env.create_light_account();

    let contract_address = deploy_with_constants(&mut env, constants);

    (&mut env, contract_address, caller)
}

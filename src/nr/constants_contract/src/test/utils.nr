use crate::ConstantsContract;
use crate::ConstantsContract::{Constants, CONSTANTS_SLOT};
use dep::aztec::{
    oracle::capsules,
    protocol_types::{address::AztecAddress, traits::Serialize},
    test::helpers::{test_environment::TestEnvironment, txe_oracles},
};

/// Deploys the ConstantsContract with the given constants.
///
/// This function:
/// 1. Serializes the constants
/// 2. Deploys the contract with serialized constants as args (becomes initialization_hash)
/// 3. Stores the constants in the capsule at the deployed address using utility_context_at
///
/// The key insight is that txe_oracles::deploy with empty initializer name "" but with args
/// uses those args to compute initialization_hash = poseidon2_hash(args).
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
        "ConstantsContract", // contract path
        "", // no initializer - empty string means don't call any initializer
        serialized, // args become initialization_hash via hashing
        0, // secret (for address derivation)
    );

    let contract_address = instance.to_address();

    // Store constants in capsule at the deployed address
    // We use utility_context_at to execute in the context of the deployed contract,
    // which allows us to store to its capsule (capsule access is per-contract)
    env.utility_context_at(contract_address, |_context| {
        // Store the constants struct in the capsule at the designated slot
        // This makes them available for Constants::load_and_verify to fetch
        capsules::store(contract_address, CONSTANTS_SLOT, constants);
    });

    contract_address
}

/// Creates test constants with sample signing key values
/// These are example values - not real cryptographic keys
pub unconstrained fn create_test_constants() -> Constants {
    Constants {
        // Sample x-coordinate (within Field range)
        signing_key_x: 0x1234567890abcdef1234567890abcdef,
        // Sample y-coordinate (within Field range)
        signing_key_y: 0xfedcba0987654321fedcba0987654321,
    }
}

/// Setup function for tests - creates environment and deploys contract with test constants
///
/// Returns:
/// - env: The test environment (mutable reference)
/// - contract_address: The deployed contract address
/// - caller: A light account that can be used for calls
/// - constants: The constants that were used for deployment
pub unconstrained fn setup_with_constants() -> (&mut TestEnvironment, AztecAddress, AztecAddress, Constants) {
    let mut env = TestEnvironment::new();
    let caller = env.create_light_account();

    let constants = create_test_constants();
    let contract_address = deploy_with_constants(&mut env, constants);

    (&mut env, contract_address, caller, constants)
}

/// Setup function with custom constants
///
/// Returns:
/// - env: The test environment (mutable reference)
/// - contract_address: The deployed contract address
/// - caller: A light account that can be used for calls
pub unconstrained fn setup_with_custom_constants(
    constants: Constants,
) -> (&mut TestEnvironment, AztecAddress, AztecAddress) {
    let mut env = TestEnvironment::new();
    let caller = env.create_light_account();

    let contract_address = deploy_with_constants(&mut env, constants);

    (&mut env, contract_address, caller)
}

/// Deploys the ConstantsContract with storage initialized (for mixed usage tests).
///
/// This deployment:
/// 1. Calls the `initialize` function with the initial counter value
/// 2. Also sets up constants in capsule (though TXE limitation applies)
///
/// Note: Due to TXE limitations, the initialization_hash will be computed from
/// the initialize() args (initial_counter), NOT from the constants. This means
/// the constants verification will fail in TXE but would work in production.
pub unconstrained fn deploy_with_storage(
    env: &mut TestEnvironment,
    constants: Constants,
    initial_counter: u64,
    caller: AztecAddress,
) -> AztecAddress {
    // Deploy with the initialize function using proper TXE pattern
    let initializer_call_interface = ConstantsContract::interface().initialize(initial_counter);
    let contract_address = env
        .deploy("ConstantsContract")
        .with_public_initializer(caller, initializer_call_interface);

    // Store constants in capsule at the deployed address
    env.utility_context_at(contract_address, |_context| {
        capsules::store(contract_address, CONSTANTS_SLOT, constants);
    });

    contract_address
}

/// Setup function for mixed usage tests (constants + storage)
///
/// Returns:
/// - env: The test environment (mutable reference)
/// - contract_address: The deployed contract address
/// - caller: A light account that can be used for calls
/// - constants: The constants that were used
/// - initial_counter: The initial counter value used
pub unconstrained fn setup_mixed_usage() -> (&mut TestEnvironment, AztecAddress, AztecAddress, Constants, u64) {
    let mut env = TestEnvironment::new();
    let caller = env.create_light_account();

    let constants = create_test_constants();
    let initial_counter: u64 = 42;
    let contract_address = deploy_with_storage(&mut env, constants, initial_counter, caller);

    (&mut env, contract_address, caller, constants, initial_counter)
}

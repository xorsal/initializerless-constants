use crate::{ConstantsContract, ConstantsContract::Constants, test::utils};

/// Test that constants loading fails with hash mismatch due to TXE limitation.
///
/// IMPORTANT: This test documents a known limitation of the TXE test environment.
/// The "initializerless constants" pattern requires deploying a contract where
/// initialization_hash = poseidon2_hash(serialized_constants), but TXE always
/// sets initialization_hash = 0 when no initializer function is called.
///
/// This test is marked as expected to fail to document this behavior.
/// When TXE is updated to support custom initialization_hash for contracts
/// without initializers, this test should be updated to expect success.
#[test(should_fail_with = "Constants do not match initialization hash")]
unconstrained fn test_constants_load_fails_due_to_txe_limitation() {
    let (env, contract_address, caller, _expected_constants) = utils::setup_with_constants();

    // This call will fail because:
    // 1. TXE deploys with initialization_hash = 0 (no initializer)
    // 2. The contract computes poseidon2_hash(constants) which is non-zero
    // 3. The assertion fails: constants_commitment != initialization_hash
    let (_key_x, _key_y) = env.call_private(
        caller,
        ConstantsContract::at(contract_address).get_signing_key(),
    );
}

/// Test with custom constants - also fails due to TXE limitation.
/// See test_constants_load_fails_due_to_txe_limitation for explanation.
#[test(should_fail_with = "Constants do not match initialization hash")]
unconstrained fn test_custom_constants_fails_due_to_txe_limitation() {
    let custom_constants = Constants { signing_key_x: 42, signing_key_y: 1337 };

    let (env, contract_address, caller) = utils::setup_with_custom_constants(custom_constants);

    // This call will also fail due to the same TXE limitation
    let (_key_x, _key_y) = env.call_private(
        caller,
        ConstantsContract::at(contract_address).get_signing_key(),
    );
}

// =============================================================================
// MIXED USAGE TESTS - Constants coexisting with Storage
// =============================================================================

/// Test that storage works correctly when deployed with initializer.
/// This test verifies the storage side of mixed usage.
#[test]
unconstrained fn test_storage_initialized_correctly() {
    let (env, contract_address, _caller, _constants, initial_counter) = utils::setup_mixed_usage();

    // Read counter via public view function
    let counter: u64 = env.view_public(ConstantsContract::at(contract_address).get_counter());

    // Verify initial counter was set correctly by initializer
    assert_eq(counter, initial_counter, "Counter should equal initial value");
}

/// Test that storage can be mutated via increment.
/// Demonstrates that storage remains mutable while constants are immutable.
#[test]
unconstrained fn test_storage_increment() {
    let (env, contract_address, caller, _constants, initial_counter) = utils::setup_mixed_usage();

    // Increment the counter via public function
    env.call_public(caller, ConstantsContract::at(contract_address).increment_counter());

    // Read updated counter
    let counter: u64 = env.view_public(ConstantsContract::at(contract_address).get_counter());

    // Verify counter was incremented
    assert_eq(counter, initial_counter + 1, "Counter should be incremented");
}

/// Test that constants verification fails in mixed usage due to TXE limitation.
///
/// When using both constants and storage:
/// - TXE computes initialization_hash from initialize() args (initial_counter)
/// - Constants::load_and_verify computes hash from constants
/// - These don't match, so verification fails
///
/// This documents that in TXE, you can use EITHER constants OR storage with
/// proper verification, but not both simultaneously verified.
/// In production, a custom deployment could compute initialization_hash from
/// both the initializer args AND constants.
#[test(should_fail_with = "Constants do not match initialization hash")]
unconstrained fn test_constants_fail_in_mixed_usage_due_to_txe() {
    let (env, contract_address, caller, _constants, _initial_counter) = utils::setup_mixed_usage();

    // This will fail because:
    // 1. initialization_hash = poseidon2_hash([initial_counter]) (computed by TXE)
    // 2. Constants::load_and_verify computes poseidon2_hash(constants)
    // 3. These don't match
    let (_key_x, _key_y) = env.call_private(
        caller,
        ConstantsContract::at(contract_address).get_signing_key(),
    );
}

/// Test verify_constants_and_increment function fails due to TXE limitation.
///
/// This function combines private constants verification with public storage mutation.
/// Due to the same TXE limitation, the constants verification step fails.
///
/// In production with proper initialization_hash computation, this function would:
/// 1. Verify constants in private context
/// 2. Enqueue a public call to increment storage
#[test(should_fail_with = "Constants do not match initialization hash")]
unconstrained fn test_verify_constants_and_increment_fails_due_to_txe() {
    let (env, contract_address, caller, _constants, _initial_counter) = utils::setup_mixed_usage();

    // This will fail at the Constants::load_and_verify step
    // because initialization_hash doesn't match constants hash
    env.call_private(
        caller,
        ConstantsContract::at(contract_address).verify_constants_and_increment(),
    );
}

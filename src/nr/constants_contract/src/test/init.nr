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

//! Tests for SchnorrConstantsAccount
//!
//! ## TXE Limitation Notice
//!
//! These tests document a known limitation of the TXE (Test Execution Environment).
//! The initializerless constants pattern requires:
//!   initialization_hash = poseidon2_hash(serialized_constants)
//!
//! However, TXE's `txe_oracles::deploy` doesn't properly compute initialization_hash
//! from the args when no initializer function is called. This causes the constants
//! verification to fail in TXE.
//!
//! **These tests are marked as expected to fail** to document this behavior.
//! The TypeScript E2E tests provide authoritative verification of the pattern,
//! since they use the full deployment flow with proper initialization_hash computation.

use crate::{SchnorrConstantsAccount, SchnorrConstantsAccount::Constants, test::utils};
use dep::aztec::protocol_types::traits::{Deserialize, Serialize};
use dep::aztec::test::helpers::test_environment::TestEnvironment;

/// Test that constants loading fails due to TXE limitation.
///
/// This test documents that TXE doesn't properly support the initializerless pattern.
/// In production (TypeScript E2E tests), this works correctly.
#[test(should_fail_with = "Constants do not match initialization hash")]
unconstrained fn test_constants_load_fails_due_to_txe_limitation() {
    let (env, contract_address, caller, _expected_constants) = utils::setup_with_constants();

    // This call will fail because TXE doesn't compute initialization_hash correctly
    // for contracts deployed without an initializer function.
    let (_key_x, _key_y): (Field, Field) = env.call_private(
        caller,
        SchnorrConstantsAccount::at(contract_address).get_signing_public_key(),
    );
}

/// Test with custom constants - also fails due to TXE limitation.
#[test(should_fail_with = "Constants do not match initialization hash")]
unconstrained fn test_custom_constants_fails_due_to_txe_limitation() {
    let custom_constants = Constants { signing_key_x: 42, signing_key_y: 1337 };

    let (env, contract_address, caller) = utils::setup_with_custom_constants(custom_constants);

    let (_key_x, _key_y): (Field, Field) = env.call_private(
        caller,
        SchnorrConstantsAccount::at(contract_address).get_signing_public_key(),
    );
}

/// Test that constants to_public_key conversion works correctly.
///
/// This test DOES pass because it doesn't involve TXE deployment -
/// it just tests the pure Noir struct method.
#[test]
unconstrained fn test_constants_to_public_key() {
    let constants = Constants { signing_key_x: 12345, signing_key_y: 67890 };

    let pub_key = constants.to_public_key();

    assert_eq(pub_key.x, 12345, "Public key x should match");
    assert_eq(pub_key.y, 67890, "Public key y should match");
    assert(!pub_key.is_infinite, "Public key should not be at infinity");
}

/// Test serialization works correctly.
///
/// This verifies the Serialize derive works as expected.
#[test]
unconstrained fn test_constants_serialization() {
    let constants = Constants { signing_key_x: 111, signing_key_y: 222 };

    let serialized = constants.serialize();

    // Serialization should be [x, y]
    assert_eq(serialized[0], 111, "First element should be x");
    assert_eq(serialized[1], 222, "Second element should be y");
}

/// Test deserialization works correctly.
///
/// This verifies the Deserialize derive works as expected.
#[test]
unconstrained fn test_constants_deserialization() {
    let data: [Field; 2] = [333, 444];
    let constants = Constants::deserialize(data);

    assert_eq(constants.signing_key_x, 333, "x should be 333");
    assert_eq(constants.signing_key_y, 444, "y should be 444");
}

/// Test serialization roundtrip.
#[test]
unconstrained fn test_constants_serialization_roundtrip() {
    let original = Constants { signing_key_x: 999, signing_key_y: 888 };

    let serialized = original.serialize();
    let deserialized = Constants::deserialize(serialized);

    assert_eq(deserialized.signing_key_x, original.signing_key_x, "x roundtrip failed");
    assert_eq(deserialized.signing_key_y, original.signing_key_y, "y roundtrip failed");
}

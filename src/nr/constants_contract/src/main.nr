use aztec::macros::aztec;
pub mod test;

/// Initializerless Constants Contract
///
/// This contract demonstrates the "initializerless constants" pattern where immutable
/// values are committed in the contract address via initialization_hash rather than
/// being stored in contract storage.
///
/// Key benefits:
/// - No initializer function required - contract is "initializerless"
/// - Constants are verified against initialization_hash at runtime
/// - More gas efficient than storage-based immutables
/// - Constants are part of the contract's identity (baked into address)
#[aztec]
pub contract ConstantsContract {
    use dep::aztec::{
        macros::functions::external,
        oracle::{capsules, get_contract_instance::get_contract_instance},
    };
    use dep::aztec::protocol_types::{
        address::AztecAddress,
        hash::poseidon2_hash,
        traits::{Deserialize, Serialize},
    };

    /// Constants slot - magic number to avoid collisions with other capsule uses
    /// This is where the constants struct is stored in the capsule database
    pub global CONSTANTS_SLOT: Field = 0x31415926535;

    /// Developer-defined constants struct.
    /// For this demo, we use a simple signing public key represented as (x, y) coordinates.
    /// This struct MUST derive Serialize and Deserialize for capsule storage and hash computation.
    #[derive(Serialize, Deserialize)]
    pub struct Constants {
        pub signing_key_x: Field,
        pub signing_key_y: Field,
    }

    impl Constants {
        /// Loads and verifies constants from capsule storage.
        ///
        /// This function:
        /// 1. Loads constants from capsule storage (unconstrained via oracle)
        /// 2. Gets the contract instance to access initialization_hash
        /// 3. Recomputes the hash from loaded constants
        /// 4. Verifies the hash matches what was committed in the contract address
        ///
        /// The verification ensures that the constants loaded from the capsule are
        /// exactly what was committed when the contract was deployed.
        ///
        /// # Arguments
        /// * `address` - The contract address to load constants for
        ///
        /// # Safety
        /// The constants are loaded from an unconstrained oracle but verified against
        /// the initialization_hash committed in the contract address.
        pub fn load_and_verify(address: AztecAddress) -> Constants {
            // Safety: verified against initialization_hash committed in contract address
            let constants: Constants = unsafe {
                capsules::load(address, CONSTANTS_SLOT).unwrap()
            };

            // Get contract instance to access initialization_hash
            let instance = get_contract_instance(address);

            // Recompute commitment from loaded constants
            let serialized_constants = constants.serialize();
            let constants_commitment = poseidon2_hash(serialized_constants);

            // Verify loaded constants match what was committed in address
            assert_eq(
                constants_commitment,
                instance.initialization_hash,
                "Constants do not match initialization hash",
            );

            constants
        }
    }

    /// Example private function that uses constants.
    /// This demonstrates how to access constants in a private function.
    /// The constants are loaded and verified on each call.
    #[external("private")]
    fn get_signing_key() -> pub (Field, Field) {
        let constants = Constants::load_and_verify(self.address);
        (constants.signing_key_x, constants.signing_key_y)
    }
}

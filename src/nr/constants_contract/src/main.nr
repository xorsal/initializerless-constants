use aztec::macros::aztec;
pub mod test;

/// Constants Contract with Mixed Usage
///
/// This contract demonstrates both the "initializerless constants" pattern AND
/// traditional #[storage] coexisting in the same contract.
///
/// Constants Pattern:
/// - Immutable values committed in the contract address via initialization_hash
/// - Verified against initialization_hash at runtime via capsule loading
/// - More gas efficient than storage-based immutables
/// - Constants are part of the contract's identity (baked into address)
///
/// Storage Pattern:
/// - Traditional mutable storage using #[storage] macro
/// - Initialized via #[initializer] function
/// - Can be read and updated throughout contract lifetime
///
/// Key insight: Both patterns can coexist because:
/// - Constants use initialization_hash for verification (computed from constants)
/// - Storage initializer contributes to initialization_hash separately
/// - The final initialization_hash is computed from BOTH components
#[aztec]
pub contract ConstantsContract {
    use aztec::{
        macros::{functions::{external, initializer, view}, storage::storage},
        oracle::{capsules, get_contract_instance::get_contract_instance},
        protocol_types::{
            address::AztecAddress,
            hash::poseidon2_hash,
            traits::{Deserialize, Serialize},
        },
        state_vars::PublicMutable,
    };

    /// Contract storage - demonstrates coexistence with constants pattern
    #[storage]
    struct Storage<Context> {
        /// A simple counter to demonstrate mutable storage
        counter: PublicMutable<u64, Context>,
    }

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

    // =========================================================================
    // MIXED USAGE FUNCTIONS - Storage coexisting with Constants
    // =========================================================================

    /// Initializer function for storage.
    /// This sets up mutable storage while constants are handled separately via capsules.
    ///
    /// Note: Even with an initializer, the constants pattern still works because:
    /// - Constants verification uses initialization_hash from contract instance
    /// - The deployer must compute initialization_hash from BOTH the initializer args
    ///   AND the constants struct
    #[external("public")]
    #[initializer]
    fn initialize(initial_counter: u64) {
        self.storage.counter.write(initial_counter);
    }

    /// Get the current counter value from storage.
    #[external("public")]
    #[view]
    fn get_counter() -> u64 {
        self.storage.counter.read()
    }

    /// Increment the counter in storage.
    /// Demonstrates that storage remains mutable while constants are immutable.
    #[external("public")]
    fn increment_counter() {
        let current = self.storage.counter.read();
        self.storage.counter.write(current + 1);
    }

    /// Read both constants and storage by enqueuing a public call.
    /// This demonstrates that both systems can coexist and be accessed together.
    ///
    /// Note: Since public storage cannot be directly read from private context,
    /// we enqueue a public call that can read storage. The constants are still
    /// verified in the private function before enqueuing.
    #[external("private")]
    fn verify_constants_and_increment() {
        // Load and verify constants from capsule (this happens in private context)
        let _constants = Constants::load_and_verify(self.address);

        // Enqueue a public call to interact with storage
        // This demonstrates that after verifying constants privately,
        // we can still interact with public storage
        self.enqueue_self.increment_counter();
    }
}

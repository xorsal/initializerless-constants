import { describe, it, expect, beforeAll } from "vitest";
import {
  registerInitialLocalNetworkAccountsInWallet,
  TestWallet,
} from "@aztec/test-wallet/server";
import { createAztecNodeClient } from "@aztec/aztec.js/node";
import { AztecAddress } from "@aztec/stdlib/aztec-address";
import { Fr } from "@aztec/aztec.js/fields";
import {
  deployConstantsContract,
  deployMixedUsageContract,
  createConstantsCapsule,
  type Constants,
  computeConstantsHash,
} from "./constants-utils.js";

describe("Constants Contract - Initializerless Pattern", () => {
  let wallet: TestWallet;
  let alice: AztecAddress;

  beforeAll(async () => {
    const aztecNode = await createAztecNodeClient("http://localhost:8080", {});
    wallet = await TestWallet.create(
      aztecNode,
      {
        dataDirectory: "pxe-constants-test",
        proverEnabled: false,
      },
      {},
    );

    // Local network starts with predeployed funded accounts; register them in PXE for private execution.
    [alice] = await registerInitialLocalNetworkAccountsInWallet(wallet);
  });

  // These tests demonstrate the full initializerless pattern for pure constant contracts.
  // The pattern works via publishInstance (no initializer tx needed) combined with:
  // - #[noinitcheck] attribute on functions that read constants
  // - Constants verification against initialization_hash provides equivalent security
  it("should deploy contract with constants and read them back", async () => {
    // Define test constants
    const constants: Constants = {
      signingKeyX: new Fr(0x1234567890abcdefn),
      signingKeyY: new Fr(0xfedcba0987654321n),
    };

    // Deploy the contract with constants
    const contract = await deployConstantsContract(wallet, constants);

    // Verify contract was deployed
    expect(contract.address).toBeDefined();
    expect(contract.address.toString()).not.toBe(AztecAddress.ZERO.toString());

    // Create capsule for the call (capsules must be passed with each call that reads them)
    const capsule = createConstantsCapsule(contract.address, constants);

    // Call the private function that reads constants
    const result = await contract.methods
      .get_signing_key()
      .with({ capsules: [capsule] })
      .simulate({
        from: alice,
      });

    // Verify the returned values match what we deployed with
    expect(result[0]).toEqual(constants.signingKeyX.toBigInt());
    expect(result[1]).toEqual(constants.signingKeyY.toBigInt());
  });

  it("should deploy with different constants values", async () => {
    // Use different values to ensure it's not cached/static
    const constants: Constants = {
      signingKeyX: new Fr(42n),
      signingKeyY: new Fr(1337n),
    };

    const contract = await deployConstantsContract(wallet, constants);

    // Create capsule for the call
    const capsule = createConstantsCapsule(contract.address, constants);

    const result = await contract.methods
      .get_signing_key()
      .with({ capsules: [capsule] })
      .simulate({
        from: alice,
      });

    expect(result[0]).toEqual(42n);
    expect(result[1]).toEqual(1337n);
  });

  it("should compute correct initialization hash", async () => {
    const constants: Constants = {
      signingKeyX: new Fr(1n),
      signingKeyY: new Fr(2n),
    };

    const hash = await computeConstantsHash(constants);

    // Hash should be non-zero
    expect(hash.toBigInt()).not.toBe(0n);

    // Same constants should produce same hash
    const hash2 = await computeConstantsHash(constants);
    expect(hash.toBigInt()).toBe(hash2.toBigInt());

    // Different constants should produce different hash
    const differentConstants: Constants = {
      signingKeyX: new Fr(3n),
      signingKeyY: new Fr(4n),
    };
    const differentHash = await computeConstantsHash(differentConstants);
    expect(hash.toBigInt()).not.toBe(differentHash.toBigInt());
  });
});

describe("Constants Contract - Mixed Usage (Constants + Storage)", () => {
  let wallet: TestWallet;
  let alice: AztecAddress;

  beforeAll(async () => {
    const aztecNode = await createAztecNodeClient("http://localhost:8080", {});
    wallet = await TestWallet.create(
      aztecNode,
      {
        dataDirectory: "pxe-mixed-usage-test",
        proverEnabled: false,
      },
      {},
    );

    [alice] = await registerInitialLocalNetworkAccountsInWallet(wallet);
  });

  it("should deploy contract with storage initialized", async () => {
    const constants: Constants = {
      signingKeyX: new Fr(111n),
      signingKeyY: new Fr(222n),
    };
    const initialCounter = 42n;

    // Deploy using standard initializer pattern
    const contract = await deployMixedUsageContract(
      wallet,
      constants,
      initialCounter,
    );

    // Verify contract was deployed
    expect(contract.address).toBeDefined();
    expect(contract.address.toString()).not.toBe(AztecAddress.ZERO.toString());

    // Read counter via public function - should return initial value
    const counter = await contract.methods.get_counter().simulate({
      from: alice,
    });
    expect(counter).toEqual(initialCounter);
  });

  it("should allow storage mutation via increment", async () => {
    const constants: Constants = {
      signingKeyX: new Fr(333n),
      signingKeyY: new Fr(444n),
    };
    const initialCounter = 10n;

    const contract = await deployMixedUsageContract(
      wallet,
      constants,
      initialCounter,
    );

    // Increment counter via public function
    await contract.methods.increment_counter().send({ from: alice }).wait();

    // Read counter - should be incremented
    const counter = await contract.methods.get_counter().simulate({
      from: alice,
    });
    expect(counter).toEqual(initialCounter + 1n);
  });

  it("should fail constants verification in mixed usage (expected behavior)", async () => {
    // This test documents that in mixed usage with standard deployment,
    // constants verification will fail because initialization_hash is
    // computed from initializer args only, not including constants.
    const constants: Constants = {
      signingKeyX: new Fr(555n),
      signingKeyY: new Fr(666n),
    };
    const initialCounter = 100n;

    const contract = await deployMixedUsageContract(
      wallet,
      constants,
      initialCounter,
    );

    // Storage still works
    const counter = await contract.methods.get_counter().simulate({
      from: alice,
    });
    expect(counter).toEqual(initialCounter);

    // Create capsule for the call
    const capsule = createConstantsCapsule(contract.address, constants);

    // But constants verification fails because:
    // - initialization_hash = hash(initializer_args) = hash([100])
    // - Constants::load_and_verify computes hash([555, 666])
    // - These don't match
    await expect(
      contract.methods
        .get_signing_key()
        .with({ capsules: [capsule] })
        .simulate({ from: alice }),
    ).rejects.toThrow("Constants do not match initialization hash");
  });

  it("should fail verify_constants_and_increment due to hash mismatch (expected behavior)", async () => {
    // This tests the combined private+public function that:
    // 1. Verifies constants in private context
    // 2. Enqueues a public call to increment storage
    // Due to mixed usage, the constants verification step fails.
    const constants: Constants = {
      signingKeyX: new Fr(777n),
      signingKeyY: new Fr(888n),
    };
    const initialCounter = 50n;

    const contract = await deployMixedUsageContract(
      wallet,
      constants,
      initialCounter,
    );

    // Create capsule for the call
    const capsule = createConstantsCapsule(contract.address, constants);

    // The private function fails at Constants::load_and_verify
    // because initialization_hash doesn't include constants
    await expect(
      contract.methods
        .verify_constants_and_increment()
        .with({ capsules: [capsule] })
        .simulate({ from: alice }),
    ).rejects.toThrow("Constants do not match initialization hash");

    // Storage should remain unchanged since the call failed
    const counter = await contract.methods.get_counter().simulate({
      from: alice,
    });
    expect(counter).toEqual(initialCounter);
  });
});

/**
 * E2E Tests for SchnorrConstantsAccount
 *
 * These tests verify the initializerless constants pattern for an account contract
 * that stores a signing public key committed via initialization_hash.
 *
 * Unlike Noir TXE tests, these E2E tests have full control over deployment and
 * properly verify the constants pattern works end-to-end.
 */

import { describe, it, expect, beforeAll } from "vitest";
import {
  registerInitialLocalNetworkAccountsInWallet,
  TestWallet,
} from "@aztec/test-wallet/server";
import { createAztecNodeClient } from "@aztec/aztec.js/node";
import { AztecAddress } from "@aztec/stdlib/aztec-address";
import { Fr } from "@aztec/aztec.js/fields";
import {
  deploySchnorrConstantsAccount,
  createSigningKeyCapsule,
  computeSigningKeyHash,
  computeSchnorrAccountAddress,
  type SigningPublicKey,
} from "./constant-account/schnorr-constants-account-utils.js";

describe("SchnorrConstantsAccount - Initializerless Constants Pattern", () => {
  let wallet: TestWallet;
  let alice: AztecAddress;

  beforeAll(async () => {
    const aztecNode = await createAztecNodeClient("http://localhost:8080", {});
    wallet = await TestWallet.create(
      aztecNode,
      {
        dataDirectory: "pxe-test-schnorr-constants",
        proverEnabled: false,
      },
      {},
    );

    // Local network starts with predeployed funded accounts; register them in PXE
    [alice] = await registerInitialLocalNetworkAccountsInWallet(wallet);
  });

  it("should deploy account with signing key and read it back", async () => {
    // Define test signing key (arbitrary valid Grumpkin point coordinates for testing)
    const signingKey: SigningPublicKey = {
      x: new Fr(0x1234567890abcdefn),
      y: new Fr(0xfedcba0987654321n),
    };

    // Deploy the account contract
    const contract = await deploySchnorrConstantsAccount(wallet, signingKey);

    // Verify contract was deployed
    expect(contract.address).toBeDefined();
    expect(contract.address.toString()).not.toBe(AztecAddress.ZERO.toString());

    // Create capsule for the call (capsules must be passed with each call that reads them)
    const capsule = createSigningKeyCapsule(contract.address, signingKey);

    // Call the private function that reads the signing key
    const result = await contract.methods
      .get_signing_public_key()
      .with({ capsules: [capsule] })
      .simulate({
        from: alice,
      });

    // Verify the returned values match what we deployed with
    expect(result[0]).toEqual(signingKey.x.toBigInt());
    expect(result[1]).toEqual(signingKey.y.toBigInt());
  });

  it("should deploy with different signing keys", async () => {
    // Use different values to ensure it's not cached/static
    const signingKey: SigningPublicKey = {
      x: new Fr(42n),
      y: new Fr(1337n),
    };

    const contract = await deploySchnorrConstantsAccount(wallet, signingKey);

    // Create capsule for the call
    const capsule = createSigningKeyCapsule(contract.address, signingKey);

    const result = await contract.methods
      .get_signing_public_key()
      .with({ capsules: [capsule] })
      .simulate({
        from: alice,
      });

    expect(result[0]).toEqual(42n);
    expect(result[1]).toEqual(1337n);
  });

  it("should produce different addresses for different signing keys", async () => {
    const signingKey1: SigningPublicKey = {
      x: new Fr(111n),
      y: new Fr(222n),
    };
    const signingKey2: SigningPublicKey = {
      x: new Fr(333n),
      y: new Fr(444n),
    };

    // Compute addresses with fixed salts for determinism
    const fixedSalt = new Fr(12345n);

    const address1 = await computeSchnorrAccountAddress(signingKey1, {
      salt: fixedSalt,
    });
    const address2 = await computeSchnorrAccountAddress(signingKey2, {
      salt: fixedSalt,
    });

    // Different signing keys should produce different addresses
    expect(address1.toString()).not.toBe(address2.toString());
  });

  it("should produce consistent addresses for same signing key and salt", async () => {
    const signingKey: SigningPublicKey = {
      x: new Fr(999n),
      y: new Fr(888n),
    };
    const fixedSalt = new Fr(54321n);

    const address1 = await computeSchnorrAccountAddress(signingKey, {
      salt: fixedSalt,
    });
    const address2 = await computeSchnorrAccountAddress(signingKey, {
      salt: fixedSalt,
    });

    // Same key and salt should produce same address
    expect(address1.toString()).toBe(address2.toString());
  });

  it("should compute correct initialization hash", async () => {
    const signingKey: SigningPublicKey = {
      x: new Fr(1n),
      y: new Fr(2n),
    };

    const hash = await computeSigningKeyHash(signingKey);

    // Hash should be non-zero
    expect(hash.toBigInt()).not.toBe(0n);

    // Same key should produce same hash
    const hash2 = await computeSigningKeyHash(signingKey);
    expect(hash.toBigInt()).toBe(hash2.toBigInt());

    // Different key should produce different hash
    const differentKey: SigningPublicKey = {
      x: new Fr(3n),
      y: new Fr(4n),
    };
    const differentHash = await computeSigningKeyHash(differentKey);
    expect(hash.toBigInt()).not.toBe(differentHash.toBigInt());
  });

  it("should fail with wrong capsule data", async () => {
    // Deploy with one signing key
    const deployKey: SigningPublicKey = {
      x: new Fr(0xaaaaaaaaaaaan),
      y: new Fr(0xbbbbbbbbbbbbn),
    };

    const contract = await deploySchnorrConstantsAccount(wallet, deployKey);

    // Try to call with a different (wrong) signing key in capsule
    const wrongKey: SigningPublicKey = {
      x: new Fr(0xcccccccccccn),
      y: new Fr(0xddddddddddddn),
    };
    const wrongCapsule = createSigningKeyCapsule(contract.address, wrongKey);

    // This should fail because the capsule data doesn't match initialization_hash
    await expect(
      contract.methods
        .get_signing_public_key()
        .with({ capsules: [wrongCapsule] })
        .simulate({ from: alice }),
    ).rejects.toThrow("Constants do not match initialization hash");
  });

  it("should deploy multiple accounts with different keys", async () => {
    const keys: SigningPublicKey[] = [
      { x: new Fr(1000n), y: new Fr(2000n) },
      { x: new Fr(3000n), y: new Fr(4000n) },
      { x: new Fr(5000n), y: new Fr(6000n) },
    ];

    const contracts = await Promise.all(
      keys.map((key) =>
        deploySchnorrConstantsAccount(wallet, key, {
          skipClassPublication: true, // Class already published
        }),
      ),
    );

    // Verify all addresses are unique
    const addresses = contracts.map((c) => c.address.toString());
    const uniqueAddresses = new Set(addresses);
    expect(uniqueAddresses.size).toBe(keys.length);

    // Verify each contract returns its correct key
    for (let i = 0; i < contracts.length; i++) {
      const capsule = createSigningKeyCapsule(contracts[i]!.address, keys[i]!);
      const result = await contracts[i]!.methods.get_signing_public_key()
        .with({ capsules: [capsule] })
        .simulate({ from: alice });

      expect(result[0]).toEqual(keys[i]!.x.toBigInt());
      expect(result[1]).toEqual(keys[i]!.y.toBigInt());
    }
  });
});

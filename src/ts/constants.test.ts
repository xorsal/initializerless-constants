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

    // Call the private function that reads constants
    const result = await contract.methods.get_signing_key().simulate({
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

    const result = await contract.methods.get_signing_key().simulate({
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

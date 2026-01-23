/**
 * E2E Test: Initializerless Account with Dripper FPC
 *
 * This test validates the initializerless constants pattern by demonstrating
 * that a SchnorrConstantsAccount (no initializer, key committed in address)
 * can successfully receive private token transfers via the Dripper faucet.
 *
 * ## Problem Being Solved
 *
 * When creating a new account in Aztec:
 * - Traditional accounts require initialization which creates an init nullifier
 * - The account being created has no fee juice to pay for initialization
 * - This creates a chicken-and-egg problem for account bootstrapping
 *
 * ## Solution
 *
 * The initializerless constants pattern:
 * - No initialization method required
 * - Key is committed to the contract address via initialization_hash
 * - No on-chain tx required to "initialize" the account
 * - Account can immediately receive tokens and transact
 *
 * ## Test Flow
 *
 * 1. Deploy Dripper contract (faucet)
 * 2. Deploy Token contract with Dripper as minter
 * 3. Deploy SchnorrConstantsAccount (initializerless)
 * 4. Deploy standard SchnorrAccount for comparison
 * 5. Use drip_to_private from both accounts
 * 6. Verify both accounts received tokens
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
  deployAndRegisterSchnorrConstantsAccount,
  createSigningKeyCapsule,
} from "./schnorr-constants-account-wallet-integration.js";
import { deploySchnorrAccount } from "./schnorr-account-utils.js";

// Import Token and Dripper from aztec-standards
// Note: Path goes up from src/ts/ to workspace root, then to aztec-standards
import { TokenContract } from "../../../aztec-standards/artifacts/Token.js";
import { DripperContract } from "../../../aztec-standards/artifacts/Dripper.js";

describe("Initializerless Account with Dripper FPC", () => {
  let wallet: TestWallet;
  let deployerAddress: AztecAddress;

  // Contracts
  let token: TokenContract;
  let dripper: DripperContract;

  // Test configuration
  const DRIP_AMOUNT = 1000n; // Amount to drip to each account

  beforeAll(async () => {
    // Connect to local Aztec node
    const aztecNode = await createAztecNodeClient("http://localhost:8080", {});
    wallet = await TestWallet.create(
      aztecNode,
      {
        dataDirectory: "pxe-test-initializerless-dripper",
        proverEnabled: false,
      },
      {},
    );

    // Register the predeployed funded accounts
    [deployerAddress] = await registerInitialLocalNetworkAccountsInWallet(wallet);

    // Deploy Dripper contract (faucet)
    console.log("Deploying Dripper contract...");
    dripper = await DripperContract.deploy(wallet)
      .send({ from: deployerAddress })
      .deployed();
    console.log(`Dripper deployed at: ${dripper.address}`);

    // Deploy Token contract with Dripper as minter
    console.log("Deploying Token contract with Dripper as minter...");
    token = await TokenContract.deployWithOpts(
      { wallet, method: "constructor_with_minter" },
      "TestToken", // name
      "TST", // symbol
      18n, // decimals
      dripper.address, // minter = Dripper contract
      AztecAddress.ZERO, // upgrade_authority (not upgradeable)
    )
      .send({ from: deployerAddress })
      .deployed();
    console.log(`Token deployed at: ${token.address}`);
  }, 300000); // 5 minute timeout for setup

  it("should drip to private balance of initializerless account", async () => {
    // Deploy SchnorrConstantsAccount (initializerless pattern)
    console.log("Deploying SchnorrConstantsAccount (initializerless)...");
    const constantsAccount = await deployAndRegisterSchnorrConstantsAccount(wallet, {
      secretKey: Fr.random(),
    });
    console.log(`SchnorrConstantsAccount deployed at: ${constantsAccount.address}`);

    // Call drip_to_private from the constants account
    // This proves the account can:
    // 1. Sign transactions (AuthWitness provider works)
    // 2. Be identified as msg_sender by the Dripper
    // 3. Receive private token notes
    console.log("Calling drip_to_private from constants account...");

    // IMPORTANT: The SchnorrConstantsAccount needs its capsule for EVERY transaction
    // because the entrypoint calls `valid_fn` which reads the signing key via capsules::load()
    const capsule = createSigningKeyCapsule(constantsAccount.address, constantsAccount.signingPublicKey);

    const tx = await dripper.methods
      .drip_to_private(token.address, DRIP_AMOUNT)
      .with({ capsules: [capsule] })
      .send({ from: constantsAccount.address })
      .wait();

    expect(tx.status).toBe("success");
    console.log(`drip_to_private succeeded for constants account, tx: ${tx.txHash}`);

    // Check private balance using unconstrained function
    // Note: balance_of_private is an unconstrained function that reads from PXE state
    const balance = await token.methods
      .balance_of_private(constantsAccount.address)
      .simulate({ from: deployerAddress });

    expect(balance).toEqual(DRIP_AMOUNT);
    console.log(`Constants account private balance: ${balance}`);
  }, 120000);

  it("should drip to private balance of standard schnorr account", async () => {
    // Deploy standard SchnorrAccount for comparison
    console.log("Deploying standard SchnorrAccount...");
    const standardAccount = await deploySchnorrAccount(wallet, {
      secretKey: Fr.random(),
    });
    console.log(`Standard SchnorrAccount deployed at: ${standardAccount.contract.address}`);

    // Call drip_to_private from the standard account
    console.log("Calling drip_to_private from standard account...");
    const tx = await dripper.methods
      .drip_to_private(token.address, DRIP_AMOUNT)
      .send({ from: standardAccount.contract.address })
      .wait();

    expect(tx.status).toBe("success");
    console.log(`drip_to_private succeeded for standard account, tx: ${tx.txHash}`);

    // Check private balance
    const balance = await token.methods
      .balance_of_private(standardAccount.contract.address)
      .simulate({ from: deployerAddress });

    expect(balance).toEqual(DRIP_AMOUNT);
    console.log(`Standard account private balance: ${balance}`);
  }, 120000);

  it("should demonstrate both accounts working side by side", async () => {
    // Deploy both account types
    const constantsAccount = await deployAndRegisterSchnorrConstantsAccount(wallet, {
      secretKey: Fr.random(),
    });
    const standardAccount = await deploySchnorrAccount(wallet, {
      secretKey: Fr.random(),
    });

    console.log(`Constants account: ${constantsAccount.address}`);
    console.log(`Standard account: ${standardAccount.contract.address}`);

    // Create capsule for the constants account (needed for every transaction)
    const capsule = createSigningKeyCapsule(constantsAccount.address, constantsAccount.signingPublicKey);

    // Drip to both accounts in sequence
    const constantsTx = await dripper.methods
      .drip_to_private(token.address, DRIP_AMOUNT)
      .with({ capsules: [capsule] })
      .send({ from: constantsAccount.address })
      .wait();

    const standardTx = await dripper.methods
      .drip_to_private(token.address, DRIP_AMOUNT)
      .send({ from: standardAccount.contract.address })
      .wait();

    expect(constantsTx.status).toBe("success");
    expect(standardTx.status).toBe("success");

    // Verify both received tokens
    const constantsBalance = await token.methods
      .balance_of_private(constantsAccount.address)
      .simulate({ from: deployerAddress });

    const standardBalance = await token.methods
      .balance_of_private(standardAccount.contract.address)
      .simulate({ from: deployerAddress });

    expect(constantsBalance).toEqual(DRIP_AMOUNT);
    expect(standardBalance).toEqual(DRIP_AMOUNT);

    console.log("Both account types successfully received private tokens!");
    console.log(`  Constants account balance: ${constantsBalance}`);
    console.log(`  Standard account balance: ${standardBalance}`);
  }, 180000);
});

import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import {
  AttestationRegistry,
  AttestationRegistry__factory,
  ConfidentialRWAVault,
  ConfidentialRWAVault__factory,
  IssuerRegistry,
  IssuerRegistry__factory,
} from "../types";

type Signers = {
  admin: HardhatEthersSigner;
  operator: HardhatEthersSigner;
  issuerA: HardhatEthersSigner;
  alice: HardhatEthersSigner; // EU-allowlisted, accredited, sanctions-clear
  bob: HardhatEthersSigner; // CN, sanctioned
  carol: HardhatEthersSigner; // UK, accredited, sanctions-clear
  outsider: HardhatEthersSigner;
};

const ISO_USA = 840;
const ISO_UK = 826;
const ISO_DE = 276;
const ISO_CN = 156;
const ISO_RU = 643;

// Demo tranche: cap 1_000_000, min 1_000, max-per-investor 500_000.
// Compliance: not sanctioned, accreditation ≥ 2, jurisdiction ∈ {USA, UK, DE}, blocking {CN, RU}.
const CAP = 1_000_000n;
const MIN = 1_000n;
const MAX_PER_INVESTOR = 500_000n;

const REQS = {
  requireSanctionsClear: true,
  minAgeTier: 2,
  minAccreditationTier: 2,
  allowedJurisdictions: [ISO_USA, ISO_UK, ISO_DE],
  blockedJurisdictions: [ISO_CN, ISO_RU],
};

const TRANCHE_OPERATOR_ROLE = ethers.id("TRANCHE_OPERATOR_ROLE");

async function deployStack(adminAddr: string) {
  const issuerFactory = (await ethers.getContractFactory(
    "IssuerRegistry",
  )) as IssuerRegistry__factory;
  const issuerRegistry = (await issuerFactory.deploy(adminAddr)) as IssuerRegistry;

  const attFactory = (await ethers.getContractFactory(
    "AttestationRegistry",
  )) as AttestationRegistry__factory;
  const attestation = (await attFactory.deploy(
    adminAddr,
    await issuerRegistry.getAddress(),
  )) as AttestationRegistry;
  const attestationAddr = await attestation.getAddress();

  return { issuerRegistry, attestation, attestationAddr };
}

async function deployVault(
  adminAddr: string,
  attestationAddr: string,
  reqs = REQS,
  cap = CAP,
  min = MIN,
  max = MAX_PER_INVESTOR,
  openAt = 0n,
  closeAt = 0n,
) {
  const f = (await ethers.getContractFactory(
    "ConfidentialRWAVault",
  )) as ConfidentialRWAVault__factory;
  const vault = (await f.deploy(
    adminAddr,
    attestationAddr,
    "Tranche A — Demo RWA Senior Notes",
    cap,
    min,
    max,
    openAt,
    closeAt,
    reqs,
  )) as ConfidentialRWAVault;
  return { vault, vaultAddr: await vault.getAddress() };
}

async function issueAttestation(
  attestation: AttestationRegistry,
  attestationAddr: string,
  issuer: HardhatEthersSigner,
  user: HardhatEthersSigner,
  jurisdiction: number,
  ageTier: number,
  accredTier: number,
  sanctionsClear: boolean,
  validityDays = 365,
) {
  const enc = await fhevm
    .createEncryptedInput(attestationAddr, issuer.address)
    .add16(jurisdiction)
    .add8(ageTier)
    .add8(accredTier)
    .addBool(sanctionsClear)
    .encrypt();
  await attestation
    .connect(issuer)
    .issueAttestation(
      user.address,
      enc.handles[0],
      enc.handles[1],
      enc.handles[2],
      enc.handles[3],
      enc.inputProof,
      validityDays,
    );
}

async function subscribe(
  vault: ConfidentialRWAVault,
  vaultAddr: string,
  user: HardhatEthersSigner,
  amount: bigint,
) {
  const enc = await fhevm
    .createEncryptedInput(vaultAddr, user.address)
    .add64(amount)
    .encrypt();
  return vault.connect(user).subscribe(enc.handles[0], enc.inputProof);
}

async function decryptBalance(
  vault: ConfidentialRWAVault,
  vaultAddr: string,
  user: HardhatEthersSigner,
): Promise<bigint> {
  const handle = await vault.getEncryptedBalance(user.address);
  if (handle === ethers.ZeroHash) return 0n;
  return fhevm.userDecryptEuint(FhevmType.euint64, handle, vaultAddr, user);
}

describe("ConfidentialRWAVault", function () {
  let signers: Signers;
  let issuerRegistry: IssuerRegistry;
  let attestation: AttestationRegistry;
  let attestationAddr: string;
  let vault: ConfidentialRWAVault;
  let vaultAddr: string;

  before(async function () {
    if (!fhevm.isMock) {
      console.warn("Vault tests require the FHEVM mock environment");
      this.skip();
    }
    const all = await ethers.getSigners();
    signers = {
      admin: all[0],
      operator: all[1],
      issuerA: all[2],
      alice: all[3],
      bob: all[4],
      carol: all[5],
      outsider: all[6],
    };
  });

  beforeEach(async function () {
    ({ issuerRegistry, attestation, attestationAddr } = await deployStack(signers.admin.address));
    await issuerRegistry
      .connect(signers.admin)
      .addIssuer(signers.issuerA.address, "Acme KYC", ISO_USA, 365);

    // alice: USA, age 2, accred 2, sanctions-clear → fully compliant
    await issueAttestation(
      attestation,
      attestationAddr,
      signers.issuerA,
      signers.alice,
      ISO_USA,
      2,
      2,
      true,
    );
    // bob: CN, age 0, accred 0, NOT sanctions-clear → fails everything
    await issueAttestation(
      attestation,
      attestationAddr,
      signers.issuerA,
      signers.bob,
      ISO_CN,
      0,
      0,
      false,
    );
    // carol: UK, age 2, accred 2, sanctions-clear → fully compliant
    await issueAttestation(
      attestation,
      attestationAddr,
      signers.issuerA,
      signers.carol,
      ISO_UK,
      2,
      2,
      true,
    );

    ({ vault, vaultAddr } = await deployVault(signers.admin.address, attestationAddr));
  });

  describe("construction", function () {
    it("reverts on zero admin", async function () {
      const f = (await ethers.getContractFactory(
        "ConfidentialRWAVault",
      )) as ConfidentialRWAVault__factory;
      await expect(
        f.deploy(ethers.ZeroAddress, attestationAddr, "x", CAP, MIN, MAX_PER_INVESTOR, 0n, 0n, REQS),
      ).to.be.revertedWithCustomError(vault, "ZeroAddress");
    });

    it("reverts on zero registry", async function () {
      const f = (await ethers.getContractFactory(
        "ConfidentialRWAVault",
      )) as ConfidentialRWAVault__factory;
      await expect(
        f.deploy(signers.admin.address, ethers.ZeroAddress, "x", CAP, MIN, MAX_PER_INVESTOR, 0n, 0n, REQS),
      ).to.be.revertedWithCustomError(vault, "ZeroAddress");
    });

    it("reverts on zero cap / zero min / max < min", async function () {
      const f = (await ethers.getContractFactory(
        "ConfidentialRWAVault",
      )) as ConfidentialRWAVault__factory;
      await expect(
        f.deploy(signers.admin.address, attestationAddr, "x", 0n, MIN, MAX_PER_INVESTOR, 0n, 0n, REQS),
      ).to.be.revertedWithCustomError(vault, "ZeroCap");
      await expect(
        f.deploy(signers.admin.address, attestationAddr, "x", CAP, 0n, MAX_PER_INVESTOR, 0n, 0n, REQS),
      ).to.be.revertedWithCustomError(vault, "ZeroMin");
      await expect(
        f.deploy(signers.admin.address, attestationAddr, "x", CAP, 100n, 50n, 0n, 0n, REQS),
      ).to.be.revertedWithCustomError(vault, "MaxBelowMin");
    });

    it("admin gets DEFAULT_ADMIN and TRANCHE_OPERATOR roles", async function () {
      const ADMIN_ROLE = "0x" + "0".repeat(64);
      expect(await vault.hasRole(ADMIN_ROLE, signers.admin.address)).to.equal(true);
      expect(await vault.hasRole(TRANCHE_OPERATOR_ROLE, signers.admin.address)).to.equal(true);
    });
  });

  describe("subscribe — compliant path", function () {
    it("alice's compliant subscription updates her balance and total", async function () {
      await subscribe(vault, vaultAddr, signers.alice, 100_000n);
      expect(await decryptBalance(vault, vaultAddr, signers.alice)).to.equal(100_000n);
      expect(await vault.uniqueAttempters()).to.equal(1n);
    });

    it("multiple subscriptions accumulate", async function () {
      await subscribe(vault, vaultAddr, signers.alice, 50_000n);
      await subscribe(vault, vaultAddr, signers.alice, 30_000n);
      expect(await decryptBalance(vault, vaultAddr, signers.alice)).to.equal(80_000n);
      expect(await vault.uniqueAttempters()).to.equal(1n); // alice subscribed twice but counts once
    });

    it("two compliant investors both succeed", async function () {
      await subscribe(vault, vaultAddr, signers.alice, 100_000n);
      await subscribe(vault, vaultAddr, signers.carol, 200_000n);
      expect(await decryptBalance(vault, vaultAddr, signers.alice)).to.equal(100_000n);
      expect(await decryptBalance(vault, vaultAddr, signers.carol)).to.equal(200_000n);
      expect(await vault.uniqueAttempters()).to.equal(2n);
    });

    it("emits SubscriptionRecorded", async function () {
      const enc = await fhevm
        .createEncryptedInput(vaultAddr, signers.alice.address)
        .add64(50_000n)
        .encrypt();
      await expect(
        vault.connect(signers.alice).subscribe(enc.handles[0], enc.inputProof),
      ).to.emit(vault, "SubscriptionRecorded").withArgs(signers.alice.address);
    });
  });

  describe("subscribe — gating (silent zeroing via FHE.select)", function () {
    it("bob (sanctioned, blocked jurisdiction) → balance stays 0", async function () {
      await subscribe(vault, vaultAddr, signers.bob, 50_000n);
      expect(await decryptBalance(vault, vaultAddr, signers.bob)).to.equal(0n);
      // attempt counter still increments — we count attempts, not successes
      expect(await vault.uniqueAttempters()).to.equal(1n);
    });

    it("amount below min → silently zeroed", async function () {
      await subscribe(vault, vaultAddr, signers.alice, 500n);
      expect(await decryptBalance(vault, vaultAddr, signers.alice)).to.equal(0n);
    });

    it("amount above per-investor max → silently zeroed", async function () {
      await subscribe(vault, vaultAddr, signers.alice, 600_000n);
      expect(await decryptBalance(vault, vaultAddr, signers.alice)).to.equal(0n);
    });

    it("subscription that would overflow cap → silently zeroed; previous stay", async function () {
      // alice fills 400k; carol's 700k would push total to 1.1M > cap → zeroed
      await subscribe(vault, vaultAddr, signers.alice, 400_000n);
      await subscribe(vault, vaultAddr, signers.carol, 700_000n);
      expect(await decryptBalance(vault, vaultAddr, signers.alice)).to.equal(400_000n);
      expect(await decryptBalance(vault, vaultAddr, signers.carol)).to.equal(0n);
    });

    it("user without any attestation → silently zeroed (revoked or never issued)", async function () {
      // outsider has no attestation
      // checkAllRequirements reverts with AttestationExpiredErr — caught at subscribe level
      await expect(subscribe(vault, vaultAddr, signers.outsider, 50_000n))
        .to.be.revertedWithCustomError(attestation, "AttestationExpiredErr");
    });
  });

  describe("tranche timing", function () {
    async function blockTime(): Promise<bigint> {
      const blk = await ethers.provider.getBlock("latest");
      return BigInt(blk!.timestamp);
    }

    it("subscribe reverts before openAt", async function () {
      const future = (await blockTime()) + 3600n;
      const { vault: v, vaultAddr: va } = await deployVault(
        signers.admin.address,
        attestationAddr,
        REQS,
        CAP,
        MIN,
        MAX_PER_INVESTOR,
        future,
        0n,
      );
      const enc = await fhevm
        .createEncryptedInput(va, signers.alice.address)
        .add64(50_000n)
        .encrypt();
      await expect(
        v.connect(signers.alice).subscribe(enc.handles[0], enc.inputProof),
      ).to.be.revertedWithCustomError(v, "TrancheClosed");
    });

    it("subscribe reverts after closeAt", async function () {
      const now = await blockTime();
      const { vault: v, vaultAddr: va } = await deployVault(
        signers.admin.address,
        attestationAddr,
        REQS,
        CAP,
        MIN,
        MAX_PER_INVESTOR,
        0n,
        now + 100n,
      );
      await ethers.provider.send("evm_increaseTime", [200]);
      await ethers.provider.send("evm_mine", []);
      const enc = await fhevm
        .createEncryptedInput(va, signers.alice.address)
        .add64(50_000n)
        .encrypt();
      await expect(
        v.connect(signers.alice).subscribe(enc.handles[0], enc.inputProof),
      ).to.be.revertedWithCustomError(v, "TrancheClosed");
    });
  });

  describe("reveal flow (self-relay public decryption)", function () {
    it("revealTotal sets pendingRevealHandle and emits", async function () {
      await subscribe(vault, vaultAddr, signers.alice, 250_000n);
      await expect(vault.connect(signers.admin).revealTotal()).to.emit(vault, "RevealRequested");
      const handle = await vault.pendingRevealHandle();
      expect(handle).to.not.equal(ethers.ZeroHash);
    });

    it("revealTotal reverts for non-operator", async function () {
      await subscribe(vault, vaultAddr, signers.alice, 250_000n);
      await expect(vault.connect(signers.outsider).revealTotal()).to.be.revertedWithCustomError(
        vault,
        "AccessControlUnauthorizedAccount",
      );
    });

    it("submitRevealedTotal reverts when no pending reveal", async function () {
      await expect(
        vault.connect(signers.admin).submitRevealedTotal(123n, "0x"),
      ).to.be.revertedWithCustomError(vault, "NoPendingReveal");
    });

    it("end-to-end: subscribe, reveal, decrypt via relayer, post back, fillBps reflects", async function () {
      await subscribe(vault, vaultAddr, signers.alice, 250_000n);
      await subscribe(vault, vaultAddr, signers.carol, 150_000n);

      await vault.connect(signers.admin).revealTotal();
      const handle = await vault.pendingRevealHandle();

      // Off-chain: relayer (mock) decrypts the now-publicly-decryptable handle
      const decrypted = await fhevm.publicDecryptEuint(FhevmType.euint64, handle);
      expect(decrypted).to.equal(400_000n);

      const fullResults = await fhevm.publicDecrypt([handle]);

      // On-chain: post back the cleartext + KMS proof
      await expect(
        vault
          .connect(signers.outsider)
          .submitRevealedTotal(decrypted, fullResults.decryptionProof),
      ).to.emit(vault, "TotalRevealed");

      expect(await vault.lastRevealedTotal()).to.equal(400_000n);
      expect(await vault.lastRevealedAt()).to.be.gt(0n);
      // 400_000 / 1_000_000 = 40% = 4000 bps
      expect(await vault.trancheFillBps()).to.equal(4000);
    });
  });

  describe("setComplianceReqs", function () {
    it("operator can update reqs", async function () {
      const newReqs = { ...REQS, minAccreditationTier: 3 };
      await vault.connect(signers.admin).setComplianceReqs(newReqs);
      const stored = await vault.getComplianceReqs();
      expect(stored.minAccreditationTier).to.equal(3);
    });

    it("non-operator cannot update", async function () {
      await expect(
        vault.connect(signers.outsider).setComplianceReqs(REQS),
      ).to.be.revertedWithCustomError(vault, "AccessControlUnauthorizedAccount");
    });
  });
});

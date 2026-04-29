import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import {
  AttestationRegistry,
  AttestationRegistry__factory,
  ComplianceProbe,
  ComplianceProbe__factory,
  IssuerRegistry,
  IssuerRegistry__factory,
} from "../types";

type Signers = {
  admin: HardhatEthersSigner;
  issuerA: HardhatEthersSigner;
  issuerB: HardhatEthersSigner;
  alice: HardhatEthersSigner; // KYC subject
  bob: HardhatEthersSigner; // another KYC subject
  consumer: HardhatEthersSigner; // simulated consuming-protocol signer
  outsider: HardhatEthersSigner;
};

// USA ISO 3166-1 numeric. Other codes used: 826 = UK, 826 = UK, 156 = CN, 643 = RU.
const ISO_USA = 840;
const ISO_UK = 826;
const ISO_CN = 156;
const ISO_RU = 643;

// Age tiers: 0=under18, 1=18-21, 2=21+, 3=accredited-age
// Accreditation tiers: 0=none, 1=retail, 2=accredited, 3=qualified-institutional

async function deployAll(adminAddr: string) {
  const issuerFactory = (await ethers.getContractFactory(
    "IssuerRegistry",
  )) as IssuerRegistry__factory;
  const issuerRegistry = (await issuerFactory.deploy(adminAddr)) as IssuerRegistry;
  const issuerRegistryAddr = await issuerRegistry.getAddress();

  const attFactory = (await ethers.getContractFactory(
    "AttestationRegistry",
  )) as AttestationRegistry__factory;
  const attestation = (await attFactory.deploy(adminAddr, issuerRegistryAddr)) as AttestationRegistry;
  const attestationAddr = await attestation.getAddress();

  const probeFactory = (await ethers.getContractFactory(
    "ComplianceProbe",
  )) as ComplianceProbe__factory;
  const probe = (await probeFactory.deploy(attestationAddr)) as ComplianceProbe;
  const probeAddr = await probe.getAddress();

  return { issuerRegistry, issuerRegistryAddr, attestation, attestationAddr, probe, probeAddr };
}

async function issue(
  attestation: AttestationRegistry,
  attestationAddr: string,
  issuer: HardhatEthersSigner,
  user: HardhatEthersSigner,
  jurisdiction: number,
  ageTier: number,
  accredTier: number,
  sanctionsClear: boolean,
  validityDays: number,
) {
  const enc = await fhevm
    .createEncryptedInput(attestationAddr, issuer.address)
    .add16(jurisdiction)
    .add8(ageTier)
    .add8(accredTier)
    .addBool(sanctionsClear)
    .encrypt();
  const tx = await attestation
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
  return tx.wait();
}

describe("AttestationRegistry", function () {
  let signers: Signers;
  let issuerRegistry: IssuerRegistry;
  let attestation: AttestationRegistry;
  let attestationAddr: string;
  let probe: ComplianceProbe;
  let probeAddr: string;

  before(async function () {
    if (!fhevm.isMock) {
      console.warn("This suite must run against the FHEVM mock environment");
      this.skip();
    }
    const all = await ethers.getSigners();
    signers = {
      admin: all[0],
      issuerA: all[1],
      issuerB: all[2],
      alice: all[3],
      bob: all[4],
      consumer: all[5],
      outsider: all[6],
    };
  });

  beforeEach(async function () {
    ({ issuerRegistry, attestation, attestationAddr, probe, probeAddr } = await deployAll(
      signers.admin.address,
    ));
    // Approve issuerA in the IssuerRegistry, default 365-day validity
    await issuerRegistry
      .connect(signers.admin)
      .addIssuer(signers.issuerA.address, "Acme KYC", ISO_USA, 365);
  });

  describe("issuance", function () {
    it("approved issuer can issue, public data is set, hasValidAttestation=true", async function () {
      await issue(attestation, attestationAddr, signers.issuerA, signers.alice, ISO_USA, 2, 2, true, 365);
      expect(await attestation.hasValidAttestation(signers.alice.address)).to.equal(true);
      const data = await attestation.getPublicData(signers.alice.address);
      expect(data.issuer).to.equal(signers.issuerA.address);
      expect(data.issuedAt).to.be.gt(0n);
      expect(data.expiresAt).to.equal(data.issuedAt + BigInt(365 * 86400));
    });

    it("emits AttestationIssued", async function () {
      const enc = await fhevm
        .createEncryptedInput(attestationAddr, signers.issuerA.address)
        .add16(ISO_USA)
        .add8(2)
        .add8(2)
        .addBool(true)
        .encrypt();
      await expect(
        attestation
          .connect(signers.issuerA)
          .issueAttestation(
            signers.alice.address,
            enc.handles[0],
            enc.handles[1],
            enc.handles[2],
            enc.handles[3],
            enc.inputProof,
            365,
          ),
      ).to.emit(attestation, "AttestationIssued");
    });

    it("falls back to issuer's defaultValidityDays when validityDays=0", async function () {
      await issue(attestation, attestationAddr, signers.issuerA, signers.alice, ISO_USA, 2, 2, true, 0);
      const data = await attestation.getPublicData(signers.alice.address);
      // issuer's default is 365 days
      expect(data.expiresAt - data.issuedAt).to.equal(BigInt(365 * 86400));
    });

    it("rejects unapproved issuer", async function () {
      const enc = await fhevm
        .createEncryptedInput(attestationAddr, signers.issuerB.address)
        .add16(ISO_USA)
        .add8(2)
        .add8(2)
        .addBool(true)
        .encrypt();
      await expect(
        attestation
          .connect(signers.issuerB)
          .issueAttestation(
            signers.alice.address,
            enc.handles[0],
            enc.handles[1],
            enc.handles[2],
            enc.handles[3],
            enc.inputProof,
            365,
          ),
      )
        .to.be.revertedWithCustomError(attestation, "NotApprovedIssuer")
        .withArgs(signers.issuerB.address);
    });

    it("rejects zero-address user", async function () {
      const enc = await fhevm
        .createEncryptedInput(attestationAddr, signers.issuerA.address)
        .add16(ISO_USA)
        .add8(2)
        .add8(2)
        .addBool(true)
        .encrypt();
      await expect(
        attestation
          .connect(signers.issuerA)
          .issueAttestation(
            ethers.ZeroAddress,
            enc.handles[0],
            enc.handles[1],
            enc.handles[2],
            enc.handles[3],
            enc.inputProof,
            365,
          ),
      ).to.be.revertedWithCustomError(attestation, "InvalidUser");
    });

    it("re-issuance overwrites attributes and updates timestamps", async function () {
      await issue(attestation, attestationAddr, signers.issuerA, signers.alice, ISO_USA, 1, 1, true, 365);
      const dataBefore = await attestation.getPublicData(signers.alice.address);

      // Wait at least 1 second so issuedAt changes (mock chain auto-mines on tx)
      await ethers.provider.send("evm_increaseTime", [10]);
      await ethers.provider.send("evm_mine", []);

      await issue(attestation, attestationAddr, signers.issuerA, signers.alice, ISO_UK, 2, 2, true, 180);
      const dataAfter = await attestation.getPublicData(signers.alice.address);
      expect(dataAfter.issuedAt).to.be.gt(dataBefore.issuedAt);
      expect(dataAfter.expiresAt - dataAfter.issuedAt).to.equal(BigInt(180 * 86400));
    });
  });

  describe("ACL on encrypted attributes", function () {
    beforeEach(async function () {
      await issue(attestation, attestationAddr, signers.issuerA, signers.alice, ISO_USA, 2, 2, true, 365);
    });

    it("user (alice) can decrypt own jurisdiction, age, accreditation, sanctions-clear", async function () {
      const jurH = await attestation.getEncryptedJurisdiction(signers.alice.address);
      const ageH = await attestation.getEncryptedAgeTier(signers.alice.address);
      const accredH = await attestation.getEncryptedAccreditationTier(signers.alice.address);
      const sanctH = await attestation.getEncryptedSanctionsClear(signers.alice.address);

      expect(
        await fhevm.userDecryptEuint(FhevmType.euint16, jurH, attestationAddr, signers.alice),
      ).to.equal(BigInt(ISO_USA));
      expect(
        await fhevm.userDecryptEuint(FhevmType.euint8, ageH, attestationAddr, signers.alice),
      ).to.equal(2n);
      expect(
        await fhevm.userDecryptEuint(FhevmType.euint8, accredH, attestationAddr, signers.alice),
      ).to.equal(2n);
      expect(
        await fhevm.userDecryptEbool(sanctH, attestationAddr, signers.alice),
      ).to.equal(true);
    });

    it("an outsider cannot decrypt alice's jurisdiction", async function () {
      const jurH = await attestation.getEncryptedJurisdiction(signers.alice.address);
      await expect(
        fhevm.userDecryptEuint(FhevmType.euint16, jurH, attestationAddr, signers.outsider),
      ).to.be.rejected;
    });
  });

  describe("revocation", function () {
    beforeEach(async function () {
      await issue(attestation, attestationAddr, signers.issuerA, signers.alice, ISO_USA, 2, 2, true, 365);
    });

    it("issuing issuer can revoke", async function () {
      await expect(attestation.connect(signers.issuerA).revokeAttestation(signers.alice.address))
        .to.emit(attestation, "AttestationRevoked")
        .withArgs(signers.alice.address, signers.issuerA.address);
      expect(await attestation.hasValidAttestation(signers.alice.address)).to.equal(false);
    });

    it("attestation admin can revoke", async function () {
      await attestation.connect(signers.admin).revokeAttestation(signers.alice.address);
      expect(await attestation.hasValidAttestation(signers.alice.address)).to.equal(false);
    });

    it("non-issuer outsider cannot revoke", async function () {
      await expect(
        attestation.connect(signers.outsider).revokeAttestation(signers.alice.address),
      ).to.be.revertedWithCustomError(attestation, "NotAuthorizedToRevoke");
    });

    it("a different approved issuer cannot revoke another issuer's attestation", async function () {
      await issuerRegistry
        .connect(signers.admin)
        .addIssuer(signers.issuerB.address, "B", ISO_UK, 365);
      await expect(
        attestation.connect(signers.issuerB).revokeAttestation(signers.alice.address),
      ).to.be.revertedWithCustomError(attestation, "NotAuthorizedToRevoke");
    });

    it("cannot revoke a non-existent attestation", async function () {
      await expect(
        attestation.connect(signers.issuerA).revokeAttestation(signers.bob.address),
      ).to.be.revertedWithCustomError(attestation, "NoAttestation");
    });
  });

  describe("expiry", function () {
    it("hasValidAttestation flips to false after expiry timestamp", async function () {
      await issue(attestation, attestationAddr, signers.issuerA, signers.alice, ISO_USA, 2, 2, true, 1);
      expect(await attestation.hasValidAttestation(signers.alice.address)).to.equal(true);
      await ethers.provider.send("evm_increaseTime", [86400 + 1]);
      await ethers.provider.send("evm_mine", []);
      expect(await attestation.hasValidAttestation(signers.alice.address)).to.equal(false);
    });

    it("compliance check reverts after expiry", async function () {
      await issue(attestation, attestationAddr, signers.issuerA, signers.alice, ISO_USA, 2, 2, true, 1);
      await ethers.provider.send("evm_increaseTime", [86400 + 1]);
      await ethers.provider.send("evm_mine", []);
      await expect(
        probe.connect(signers.consumer).probeAgeTier(signers.alice.address, 2),
      )
        .to.be.revertedWithCustomError(attestation, "AttestationExpiredErr")
        .withArgs(signers.alice.address);
    });
  });

  describe("compliance checks", function () {
    beforeEach(async function () {
      // alice: USA, age 21+, accredited, sanctions-clear
      await issue(attestation, attestationAddr, signers.issuerA, signers.alice, ISO_USA, 2, 2, true, 365);
      // bob: CN, under-18, no-accred, NOT sanctions-clear
      await issue(attestation, attestationAddr, signers.issuerA, signers.bob, ISO_CN, 0, 0, false, 365);
    });

    async function probeAndDecrypt(
      caller: HardhatEthersSigner,
      probeFn: () => Promise<unknown>,
    ): Promise<boolean> {
      await probeFn();
      const handle = await probe.lastResult();
      return fhevm.userDecryptEbool(handle, probeAddr, caller);
    }

    it("isOverAgeTier: alice@2 ≥ 2 → true; bob@0 ≥ 2 → false", async function () {
      expect(
        await probeAndDecrypt(signers.consumer, () =>
          probe.connect(signers.consumer).probeAgeTier(signers.alice.address, 2),
        ),
      ).to.equal(true);
      expect(
        await probeAndDecrypt(signers.consumer, () =>
          probe.connect(signers.consumer).probeAgeTier(signers.bob.address, 2),
        ),
      ).to.equal(false);
    });

    it("isAccreditedAtLeast: alice@2 ≥ 2 → true; alice@2 ≥ 3 → false", async function () {
      expect(
        await probeAndDecrypt(signers.consumer, () =>
          probe.connect(signers.consumer).probeAccreditation(signers.alice.address, 2),
        ),
      ).to.equal(true);
      expect(
        await probeAndDecrypt(signers.consumer, () =>
          probe.connect(signers.consumer).probeAccreditation(signers.alice.address, 3),
        ),
      ).to.equal(false);
    });

    it("isNotSanctioned: alice→true, bob→false", async function () {
      expect(
        await probeAndDecrypt(signers.consumer, () =>
          probe.connect(signers.consumer).probeNotSanctioned(signers.alice.address),
        ),
      ).to.equal(true);
      expect(
        await probeAndDecrypt(signers.consumer, () =>
          probe.connect(signers.consumer).probeNotSanctioned(signers.bob.address),
        ),
      ).to.equal(false);
    });

    it("isJurisdictionInList: alice (USA) in [USA,UK] → true; bob (CN) in [USA,UK] → false", async function () {
      expect(
        await probeAndDecrypt(signers.consumer, () =>
          probe.connect(signers.consumer).probeJurisdictionInList(signers.alice.address, [ISO_USA, ISO_UK]),
        ),
      ).to.equal(true);
      expect(
        await probeAndDecrypt(signers.consumer, () =>
          probe.connect(signers.consumer).probeJurisdictionInList(signers.bob.address, [ISO_USA, ISO_UK]),
        ),
      ).to.equal(false);
    });

    it("isJurisdictionNotInList: alice (USA) blocking [CN,RU] → true; bob (CN) blocking [CN,RU] → false", async function () {
      expect(
        await probeAndDecrypt(signers.consumer, () =>
          probe.connect(signers.consumer).probeJurisdictionNotInList(signers.alice.address, [ISO_CN, ISO_RU]),
        ),
      ).to.equal(true);
      expect(
        await probeAndDecrypt(signers.consumer, () =>
          probe.connect(signers.consumer).probeJurisdictionNotInList(signers.bob.address, [ISO_CN, ISO_RU]),
        ),
      ).to.equal(false);
    });

    it("isJurisdictionInList reverts on empty list", async function () {
      await expect(
        probe.connect(signers.consumer).probeJurisdictionInList(signers.alice.address, []),
      ).to.be.revertedWithCustomError(attestation, "EmptyList");
    });
  });

  describe("checkAllRequirements composite", function () {
    beforeEach(async function () {
      // alice: USA, age 21+, accredited, sanctions-clear
      await issue(attestation, attestationAddr, signers.issuerA, signers.alice, ISO_USA, 2, 2, true, 365);
      // bob: CN, under-18, no-accred, NOT sanctions-clear
      await issue(attestation, attestationAddr, signers.issuerA, signers.bob, ISO_CN, 0, 0, false, 365);
    });

    async function checkComposite(
      user: string,
      reqs: {
        requireSanctionsClear: boolean;
        minAgeTier: number;
        minAccreditationTier: number;
        allowedJurisdictions: number[];
        blockedJurisdictions: number[];
      },
    ): Promise<boolean> {
      await probe.connect(signers.consumer).probeAllRequirements(user, reqs);
      const handle = await probe.lastResult();
      return fhevm.userDecryptEbool(handle, probeAddr, signers.consumer);
    }

    it("empty requirements → true (no constraints)", async function () {
      const result = await checkComposite(signers.alice.address, {
        requireSanctionsClear: false,
        minAgeTier: 0,
        minAccreditationTier: 0,
        allowedJurisdictions: [],
        blockedJurisdictions: [],
      });
      expect(result).to.equal(true);
    });

    it("all requirements pass for alice", async function () {
      const result = await checkComposite(signers.alice.address, {
        requireSanctionsClear: true,
        minAgeTier: 2,
        minAccreditationTier: 2,
        allowedJurisdictions: [ISO_USA, ISO_UK],
        blockedJurisdictions: [ISO_CN, ISO_RU],
      });
      expect(result).to.equal(true);
    });

    it("composite fails for bob (sanctioned, wrong jurisdiction, underage, no accred)", async function () {
      const result = await checkComposite(signers.bob.address, {
        requireSanctionsClear: true,
        minAgeTier: 2,
        minAccreditationTier: 2,
        allowedJurisdictions: [ISO_USA, ISO_UK],
        blockedJurisdictions: [ISO_CN, ISO_RU],
      });
      expect(result).to.equal(false);
    });

    it("composite isolates: alice with stricter accred (3) fails", async function () {
      const result = await checkComposite(signers.alice.address, {
        requireSanctionsClear: true,
        minAgeTier: 2,
        minAccreditationTier: 3,
        allowedJurisdictions: [],
        blockedJurisdictions: [],
      });
      expect(result).to.equal(false);
    });
  });
});

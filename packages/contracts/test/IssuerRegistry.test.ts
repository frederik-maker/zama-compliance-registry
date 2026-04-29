import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers } from "hardhat";
import { IssuerRegistry, IssuerRegistry__factory } from "../types";

type Signers = {
  admin: HardhatEthersSigner;
  issuerOps: HardhatEthersSigner;
  issuerA: HardhatEthersSigner;
  issuerB: HardhatEthersSigner;
  issuerC: HardhatEthersSigner;
  outsider: HardhatEthersSigner;
};

const ISSUER_ADMIN_ROLE = ethers.id("ISSUER_ADMIN_ROLE");
const DEFAULT_ADMIN_ROLE = "0x" + "0".repeat(64);

async function deployFixture(adminAddr: string) {
  const factory = (await ethers.getContractFactory("IssuerRegistry")) as IssuerRegistry__factory;
  const registry = (await factory.deploy(adminAddr)) as IssuerRegistry;
  return { registry, address: await registry.getAddress() };
}

describe("IssuerRegistry", function () {
  let signers: Signers;
  let registry: IssuerRegistry;

  before(async function () {
    const all = await ethers.getSigners();
    signers = {
      admin: all[0],
      issuerOps: all[1],
      issuerA: all[2],
      issuerB: all[3],
      issuerC: all[4],
      outsider: all[5],
    };
  });

  beforeEach(async function () {
    ({ registry } = await deployFixture(signers.admin.address));
  });

  describe("constructor", function () {
    it("grants admin and issuer-admin roles to deployer-supplied admin", async function () {
      expect(await registry.hasRole(DEFAULT_ADMIN_ROLE, signers.admin.address)).to.equal(true);
      expect(await registry.hasRole(ISSUER_ADMIN_ROLE, signers.admin.address)).to.equal(true);
    });

    it("reverts on zero-address admin", async function () {
      const factory = (await ethers.getContractFactory(
        "IssuerRegistry",
      )) as IssuerRegistry__factory;
      await expect(factory.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(
        registry,
        "InvalidIssuerAddress",
      );
    });
  });

  describe("addIssuer", function () {
    it("adds an issuer and emits IssuerAdded", async function () {
      await expect(
        registry
          .connect(signers.admin)
          .addIssuer(signers.issuerA.address, "Acme KYC", 840, 365),
      )
        .to.emit(registry, "IssuerAdded")
        .withArgs(signers.issuerA.address, "Acme KYC", 840, 365);

      expect(await registry.isApprovedIssuer(signers.issuerA.address)).to.equal(true);
      const info = await registry.getIssuer(signers.issuerA.address);
      expect(info.active).to.equal(true);
      expect(info.name).to.equal("Acme KYC");
      expect(info.jurisdictionIso).to.equal(840);
      expect(info.defaultValidityDays).to.equal(365);
      expect(info.addedAt).to.be.gt(0n);
    });

    it("rejects duplicate issuer", async function () {
      await registry
        .connect(signers.admin)
        .addIssuer(signers.issuerA.address, "Acme KYC", 840, 365);
      await expect(
        registry
          .connect(signers.admin)
          .addIssuer(signers.issuerA.address, "Acme KYC v2", 840, 180),
      )
        .to.be.revertedWithCustomError(registry, "IssuerAlreadyExists")
        .withArgs(signers.issuerA.address);
    });

    it("rejects zero-address issuer", async function () {
      await expect(
        registry.connect(signers.admin).addIssuer(ethers.ZeroAddress, "x", 840, 365),
      ).to.be.revertedWithCustomError(registry, "InvalidIssuerAddress");
    });

    it("rejects caller without ISSUER_ADMIN_ROLE", async function () {
      await expect(
        registry
          .connect(signers.outsider)
          .addIssuer(signers.issuerA.address, "Acme KYC", 840, 365),
      )
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(signers.outsider.address, ISSUER_ADMIN_ROLE);
    });
  });

  describe("removeIssuer", function () {
    beforeEach(async function () {
      await registry.connect(signers.admin).addIssuer(signers.issuerA.address, "A", 840, 365);
      await registry.connect(signers.admin).addIssuer(signers.issuerB.address, "B", 826, 180);
      await registry.connect(signers.admin).addIssuer(signers.issuerC.address, "C", 276, 90);
    });

    it("removes an issuer and emits IssuerRemoved", async function () {
      await expect(registry.connect(signers.admin).removeIssuer(signers.issuerA.address))
        .to.emit(registry, "IssuerRemoved")
        .withArgs(signers.issuerA.address);
      expect(await registry.isApprovedIssuer(signers.issuerA.address)).to.equal(false);
    });

    it("preserves index integrity via swap-and-pop", async function () {
      // Initial list: [A, B, C], indices 0,1,2
      await registry.connect(signers.admin).removeIssuer(signers.issuerA.address);
      // After: list should be [C, B] (C swapped into A's slot 0)
      expect(await registry.issuerCount()).to.equal(2);
      expect(await registry.issuerAtIndex(0)).to.equal(signers.issuerC.address);
      expect(await registry.issuerAtIndex(1)).to.equal(signers.issuerB.address);

      // Removing tail (B at idx 1) does not need a swap
      await registry.connect(signers.admin).removeIssuer(signers.issuerB.address);
      expect(await registry.issuerCount()).to.equal(1);
      expect(await registry.issuerAtIndex(0)).to.equal(signers.issuerC.address);
    });

    it("rejects unknown issuer", async function () {
      await expect(registry.connect(signers.admin).removeIssuer(signers.outsider.address))
        .to.be.revertedWithCustomError(registry, "IssuerNotFound")
        .withArgs(signers.outsider.address);
    });

    it("rejects caller without ISSUER_ADMIN_ROLE", async function () {
      await expect(registry.connect(signers.outsider).removeIssuer(signers.issuerA.address))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(signers.outsider.address, ISSUER_ADMIN_ROLE);
    });

    it("permits re-adding a removed issuer", async function () {
      await registry.connect(signers.admin).removeIssuer(signers.issuerA.address);
      await registry.connect(signers.admin).addIssuer(signers.issuerA.address, "A2", 840, 730);
      expect(await registry.isApprovedIssuer(signers.issuerA.address)).to.equal(true);
      const info = await registry.getIssuer(signers.issuerA.address);
      expect(info.name).to.equal("A2");
      expect(info.defaultValidityDays).to.equal(730);
    });
  });

  describe("updateIssuer", function () {
    beforeEach(async function () {
      await registry.connect(signers.admin).addIssuer(signers.issuerA.address, "A", 840, 365);
    });

    it("updates fields and emits IssuerUpdated", async function () {
      await expect(
        registry
          .connect(signers.admin)
          .updateIssuer(signers.issuerA.address, "A renamed", 826, 180),
      )
        .to.emit(registry, "IssuerUpdated")
        .withArgs(signers.issuerA.address, "A renamed", 826, 180);
      const info = await registry.getIssuer(signers.issuerA.address);
      expect(info.name).to.equal("A renamed");
      expect(info.jurisdictionIso).to.equal(826);
      expect(info.defaultValidityDays).to.equal(180);
    });

    it("rejects unknown issuer", async function () {
      await expect(
        registry
          .connect(signers.admin)
          .updateIssuer(signers.outsider.address, "x", 840, 365),
      )
        .to.be.revertedWithCustomError(registry, "IssuerNotFound")
        .withArgs(signers.outsider.address);
    });

    it("rejects caller without ISSUER_ADMIN_ROLE", async function () {
      await expect(
        registry.connect(signers.outsider).updateIssuer(signers.issuerA.address, "x", 1, 1),
      )
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(signers.outsider.address, ISSUER_ADMIN_ROLE);
    });
  });

  describe("role separation", function () {
    it("DEFAULT_ADMIN can grant ISSUER_ADMIN_ROLE to an ops account", async function () {
      await registry
        .connect(signers.admin)
        .grantRole(ISSUER_ADMIN_ROLE, signers.issuerOps.address);
      await expect(
        registry.connect(signers.issuerOps).addIssuer(signers.issuerA.address, "A", 840, 365),
      ).to.emit(registry, "IssuerAdded");
    });

    it("DEFAULT_ADMIN can revoke ISSUER_ADMIN_ROLE from itself, locking issuer-mgmt", async function () {
      await registry
        .connect(signers.admin)
        .renounceRole(ISSUER_ADMIN_ROLE, signers.admin.address);
      await expect(
        registry.connect(signers.admin).addIssuer(signers.issuerA.address, "A", 840, 365),
      ).to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });
  });

  describe("enumeration", function () {
    it("exposes issuerCount and issuerAtIndex", async function () {
      expect(await registry.issuerCount()).to.equal(0);
      await registry.connect(signers.admin).addIssuer(signers.issuerA.address, "A", 840, 365);
      await registry.connect(signers.admin).addIssuer(signers.issuerB.address, "B", 826, 180);
      expect(await registry.issuerCount()).to.equal(2);
      expect(await registry.issuerAtIndex(0)).to.equal(signers.issuerA.address);
      expect(await registry.issuerAtIndex(1)).to.equal(signers.issuerB.address);
    });
  });
});

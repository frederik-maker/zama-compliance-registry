// One-time admin setup for the live demo:
//   1. Grant TRANCHE_OPERATOR_ROLE to a chosen wallet (so they can run reveals).
//   2. Update the vault's eligibility list (allowed/blocked countries, accred, etc.).
//
// Usage:
//   OPERATOR=0x... pnpm hardhat run scripts/admin-setup-demo.ts --network sepolia
//
// Reads vars from env so we can iterate without editing the file.

import { ethers, deployments } from "hardhat";

const ISO_USA = 840;
const ISO_UK = 826;
const ISO_DE = 276;
const ISO_PH = 608;
const ISO_CN = 156;
const ISO_RU = 643;

async function main() {
  const [signer] = await ethers.getSigners();
  console.log(`Admin signer: ${signer.address}`);

  const vd = await deployments.get("ConfidentialRWAVault");
  const vault = await ethers.getContractAt("ConfidentialRWAVault", vd.address, signer);

  const operator = process.env.OPERATOR;
  if (operator) {
    const role = ethers.id("TRANCHE_OPERATOR_ROLE");
    const has = await vault.hasRole(role, operator);
    if (has) {
      console.log(`${operator} already has TRANCHE_OPERATOR_ROLE`);
    } else {
      console.log(`Granting TRANCHE_OPERATOR_ROLE → ${operator}…`);
      const tx = await vault.grantRole(role, operator);
      const r = await tx.wait();
      console.log(`  granted, tx ${r?.hash}`);
    }
  }

  const reqs = {
    requireSanctionsClear: true,
    minAgeTier: 2,
    minAccreditationTier: 2,
    allowedJurisdictions: [ISO_USA, ISO_UK, ISO_DE, ISO_PH],
    blockedJurisdictions: [ISO_CN, ISO_RU],
  };
  console.log("Updating eligibility (adding Philippines = 608)…");
  const tx = await vault.setComplianceReqs(reqs);
  const r = await tx.wait();
  console.log(`  updated, tx ${r?.hash}`);

  const fresh = await vault.getComplianceReqs();
  console.log(
    "Now allowed:",
    Array.from(fresh.allowedJurisdictions).map((x: any) => Number(x)),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

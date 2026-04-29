// Approve a KYC issuer in the deployed IssuerRegistry.
//
// Usage:
//   ISSUER_ADDR=0x... ISSUER_NAME="Acme KYC" \
//   ISSUER_JURISDICTION=840 ISSUER_VALIDITY_DAYS=365 \
//   pnpm hardhat run scripts/add-issuer.ts --network sepolia
//
// Defaults: deployer as issuer, "Default Issuer", USA (840), 365 days.

import { ethers, deployments } from "hardhat";

async function main() {
  const [signer] = await ethers.getSigners();
  const reg = await deployments.get("IssuerRegistry");
  const ir = await ethers.getContractAt("IssuerRegistry", reg.address, signer);

  const issuer = process.env.ISSUER_ADDR ?? signer.address;
  const name = process.env.ISSUER_NAME ?? "Default Issuer";
  const iso = Number(process.env.ISSUER_JURISDICTION ?? "840");
  const validity = Number(process.env.ISSUER_VALIDITY_DAYS ?? "365");

  const already = await ir.isApprovedIssuer(issuer);
  if (already) {
    console.log(`Already approved: ${issuer}`);
    return;
  }

  console.log(`Approving ${issuer} as "${name}" (ISO ${iso}, ${validity}d validity)…`);
  const tx = await ir.addIssuer(issuer, name, iso, validity);
  const r = await tx.wait();
  console.log(`Approved. Tx ${r?.hash}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

// One-shot setup for a fresh demo wallet:
//   1. Approve as issuer (so the wallet can use the Get Verified tab)
//   2. Fund with 0.02 Sepolia ETH (gas budget)
//   3. Issue a compliant KYC attestation FOR the wallet (PH / 21+ / accredited / sanctions clear)
//
// Usage:
//   USER=0x... pnpm hardhat run scripts/setup-demo-wallet.ts --network sepolia

import { ethers, fhevm, deployments } from "hardhat";

async function main() {
  const userAddr = process.env.USER;
  if (!userAddr) throw new Error("Pass USER=0x... as env var");

  const [deployer] = await ethers.getSigners();
  console.log(`Deployer:   ${deployer.address}`);
  console.log(`Target:     ${userAddr}`);

  const irDep = await deployments.get("IssuerRegistry");
  const attDep = await deployments.get("AttestationRegistry");
  const ir = await ethers.getContractAt("IssuerRegistry", irDep.address);
  const att = await ethers.getContractAt("AttestationRegistry", attDep.address);

  // 1. Approve as issuer
  const approved = (await ir.isApprovedIssuer(userAddr)) as boolean;
  if (approved) {
    console.log("✓ Already approved as issuer");
  } else {
    console.log("→ Approving as issuer…");
    const tx = await ir.connect(deployer).addIssuer(userAddr, "Demo Wallet", 608, 365);
    const r = await tx.wait();
    console.log(`  approved, tx ${r?.hash}`);
  }

  // 2. Fund
  const bal = await ethers.provider.getBalance(userAddr);
  console.log(`Balance:    ${ethers.formatEther(bal)} ETH`);
  if (bal < ethers.parseEther("0.005")) {
    console.log("→ Funding 0.02 ETH…");
    const tx = await deployer.sendTransaction({
      to: userAddr,
      value: ethers.parseEther("0.02"),
    });
    const r = await tx.wait();
    console.log(`  funded, tx ${r?.hash}`);
  } else {
    console.log("✓ Sufficient balance");
  }

  // 3. Issue compliant attestation (issuer = deployer, subject = userAddr)
  const hasAtt = (await att.hasValidAttestation(userAddr)) as boolean;
  if (hasAtt) {
    console.log("✓ Already has valid attestation");
  } else {
    console.log("→ Issuing attestation (PH / 21+ / accredited / sanctions clear)…");
    const enc = await fhevm
      .createEncryptedInput(attDep.address, deployer.address)
      .add16(608) // Philippines
      .add8(2) // age tier 2 = 21+
      .add8(2) // accreditation tier 2 = accredited
      .addBool(true) // sanctions clear
      .encrypt();
    const tx = await att.connect(deployer).issueAttestation(
      userAddr,
      enc.handles[0],
      enc.handles[1],
      enc.handles[2],
      enc.handles[3],
      enc.inputProof,
      365,
    );
    const r = await tx.wait();
    console.log(`  issued, tx ${r?.hash}`);
  }

  console.log("\nDone. The wallet can now:");
  console.log("  • Visit My KYC and decrypt its 4 encrypted attributes");
  console.log("  • Run encrypted checks against the 4 mock apps in Share With Apps");
  console.log("  • Use Get Verified as an APPROVED ISSUER (issue for any address)");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

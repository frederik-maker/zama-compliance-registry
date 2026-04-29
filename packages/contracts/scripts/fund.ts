import { ethers } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  const to = process.env.TO ?? process.argv[2];
  const amt = process.env.AMOUNT ?? process.argv[3] ?? "0.02";
  if (!to) throw new Error("Usage: TO=0x... AMOUNT=0.02 hardhat run scripts/fund.ts --network sepolia");
  console.log(`Funding ${to} with ${amt} ETH from deployer ${deployer.address}…`);
  const tx = await deployer.sendTransaction({ to, value: ethers.parseEther(amt) });
  const r = await tx.wait();
  const newBal = await ethers.provider.getBalance(to);
  console.log(`Tx ${r?.hash}`);
  console.log(`Recipient balance: ${ethers.formatEther(newBal)} ETH`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

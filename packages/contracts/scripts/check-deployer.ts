import { ethers } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  const bal = await ethers.provider.getBalance(deployer.address);
  const block = await ethers.provider.getBlockNumber();
  console.log("Network:       Sepolia (chainId 11155111)");
  console.log("Sepolia block:", block);
  console.log("Deployer:     ", deployer.address);
  console.log("Balance:      ", ethers.formatEther(bal), "ETH");
  if (bal === 0n) {
    console.log("\nFund this address with ~0.05 Sepolia ETH from any of:");
    console.log("  https://www.alchemy.com/faucets/ethereum-sepolia");
    console.log("  https://www.infura.io/faucet/sepolia");
    console.log("  https://sepoliafaucet.com");
    console.log("  https://cloud.google.com/application/web3/faucet/ethereum/sepolia");
    process.exit(2);
  }
  console.log("\nReady to deploy.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

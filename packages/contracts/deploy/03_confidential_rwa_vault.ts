import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const ISO_USA = 840;
const ISO_UK = 826;
const ISO_DE = 276;
const ISO_CN = 156;
const ISO_RU = 643;

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy, get } = hre.deployments;

  const attestation = await get("AttestationRegistry");

  const reqs = {
    requireSanctionsClear: true,
    minAgeTier: 2,
    minAccreditationTier: 2,
    allowedJurisdictions: [ISO_USA, ISO_UK, ISO_DE],
    blockedJurisdictions: [ISO_CN, ISO_RU],
  };

  const deployed = await deploy("ConfidentialRWAVault", {
    from: deployer,
    args: [
      deployer,
      attestation.address,
      "Tranche A — Demo RWA Senior Notes",
      1_000_000n,
      1_000n,
      500_000n,
      0n,
      0n,
      reqs,
    ],
    log: true,
  });

  console.log(`ConfidentialRWAVault: ${deployed.address}`);
};
export default func;
func.id = "deploy_confidential_rwa_vault";
func.tags = ["ConfidentialRWAVault"];
func.dependencies = ["AttestationRegistry"];

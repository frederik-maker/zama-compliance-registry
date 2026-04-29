import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy, get } = hre.deployments;

  const issuerRegistry = await get("IssuerRegistry");

  const deployed = await deploy("AttestationRegistry", {
    from: deployer,
    args: [deployer, issuerRegistry.address],
    log: true,
  });

  console.log(`AttestationRegistry: ${deployed.address}`);
};
export default func;
func.id = "deploy_attestation_registry";
func.tags = ["AttestationRegistry"];
func.dependencies = ["IssuerRegistry"];

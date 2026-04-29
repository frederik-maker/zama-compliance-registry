import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const ISO_USA = 840;
const ISO_UK = 826;
const ISO_DE = 276;
const ISO_PH = 608;
const ISO_CN = 156;
const ISO_RU = 643;
const ISO_KP = 408; // DPRK
const ISO_IR = 364; // Iran
const ISO_SY = 760; // Syria

// Mocked compliance profiles modeled on each app's real-world eligibility
// rules. These are recognizable brands chosen to make the demo visceral —
// they are NOT affiliated with this project and the contract only stores
// our hand-coded simulated rules, never real T&C data.
const APPS = [
  {
    name: "Coinbase",
    category: "CEX",
    description:
      "Centralized exchange. Wants sanctions clear and not from a US-sanctioned jurisdiction.",
    reqs: {
      requireSanctionsClear: true,
      minAgeTier: 1, // 18+
      minAccreditationTier: 0,
      allowedJurisdictions: [],
      blockedJurisdictions: [ISO_KP, ISO_IR, ISO_SY, ISO_RU, ISO_CN],
    },
  },
  {
    name: "Polymarket",
    category: "Prediction market",
    description:
      "Real-money prediction markets. Blocks US and UK over CFTC/FCA rulings, needs you to be 21+.",
    reqs: {
      requireSanctionsClear: true,
      minAgeTier: 2, // 21+
      minAccreditationTier: 0,
      allowedJurisdictions: [],
      blockedJurisdictions: [ISO_USA, ISO_UK, ISO_KP, ISO_IR, ISO_SY],
    },
  },
  {
    name: "Aave Pro",
    category: "DeFi (institutional)",
    description:
      "Permissioned pool for accredited investors. Aave's institutional product needs accredited status.",
    reqs: {
      requireSanctionsClear: true,
      minAgeTier: 1, // 18+
      minAccreditationTier: 2, // accredited
      allowedJurisdictions: [],
      blockedJurisdictions: [ISO_KP, ISO_IR, ISO_SY],
    },
  },
  {
    name: "BlackRock BUIDL",
    category: "Tokenized RWA",
    description:
      "Tokenized US Treasuries. Qualified institutional buyers only, in US/UK/EU jurisdictions.",
    reqs: {
      requireSanctionsClear: true,
      minAgeTier: 2,
      minAccreditationTier: 3, // qualified institutional
      allowedJurisdictions: [ISO_USA, ISO_UK, ISO_DE],
      blockedJurisdictions: [],
    },
  },
];

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy, get, read, execute } = hre.deployments;

  const attestation = await get("AttestationRegistry");

  const deployed = await deploy("MockKYCConsumer", {
    from: deployer,
    args: [deployer, attestation.address],
    log: true,
  });

  console.log(`MockKYCConsumer: ${deployed.address}`);

  const existing = Number(await read("MockKYCConsumer", "appCount"));
  if (existing === 0) {
    for (const app of APPS) {
      console.log(`  registering app: ${app.name} (${app.category})`);
      await execute(
        "MockKYCConsumer",
        { from: deployer, log: false },
        "addApp",
        app.name,
        app.category,
        app.description,
        app.reqs,
      );
    }
    console.log(`  ${APPS.length} apps registered.`);
  } else {
    console.log(`  ${existing} apps already registered, skipping seed.`);
  }
};
export default func;
func.id = "deploy_mock_kyc_consumer";
func.tags = ["MockKYCConsumer"];
func.dependencies = ["AttestationRegistry"];

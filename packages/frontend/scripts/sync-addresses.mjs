#!/usr/bin/env node
// Reads packages/contracts/deployments/sepolia/*.json and writes
// the deployed addresses into src/lib/addresses.ts.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..", "..");
const deployments = join(root, "packages", "contracts", "deployments", "sepolia");

if (!existsSync(deployments)) {
  console.error(`No Sepolia deployments at ${deployments}`);
  console.error("Run `pnpm deploy:sepolia` from packages/contracts first.");
  process.exit(1);
}

const names = ["IssuerRegistry", "AttestationRegistry", "ConfidentialRWAVault", "MockKYCConsumer"];
const addrs = {};
for (const n of names) {
  const path = join(deployments, `${n}.json`);
  if (!existsSync(path)) {
    console.error(`Missing ${path}`);
    process.exit(1);
  }
  const data = JSON.parse(readFileSync(path, "utf-8"));
  addrs[n] = data.address;
  console.log(`${n}: ${data.address}`);
}

const out = `// Auto-overwritten by \`pnpm sync-addresses\` after Sepolia deploy.
// Until then, the addresses below are zero so the UI renders an
// "awaiting deployment" empty-state.

export const SEPOLIA_CHAIN_ID = 11155111;

export type DeployedAddresses = {
  IssuerRegistry: \`0x\${string}\`;
  AttestationRegistry: \`0x\${string}\`;
  ConfidentialRWAVault: \`0x\${string}\`;
  MockKYCConsumer: \`0x\${string}\`;
};

export const ADDRESSES: DeployedAddresses = {
  IssuerRegistry: "${addrs.IssuerRegistry}",
  AttestationRegistry: "${addrs.AttestationRegistry}",
  ConfidentialRWAVault: "${addrs.ConfidentialRWAVault}",
  MockKYCConsumer: "${addrs.MockKYCConsumer}",
};

export const isDeployed = (a: string): boolean =>
  a !== "0x0000000000000000000000000000000000000000";

export const allDeployed = (): boolean =>
  isDeployed(ADDRESSES.IssuerRegistry) &&
  isDeployed(ADDRESSES.AttestationRegistry) &&
  isDeployed(ADDRESSES.ConfidentialRWAVault) &&
  isDeployed(ADDRESSES.MockKYCConsumer);
`;

const target = join(here, "..", "src", "lib", "addresses.ts");
writeFileSync(target, out);
console.log(`Wrote ${target}`);

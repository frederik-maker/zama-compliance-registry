// Auto-overwritten by `pnpm sync-addresses` after Sepolia deploy.
// Until then, the addresses below are zero so the UI renders an
// "awaiting deployment" empty-state.

export const SEPOLIA_CHAIN_ID = 11155111;

export type DeployedAddresses = {
  IssuerRegistry: `0x${string}`;
  AttestationRegistry: `0x${string}`;
  ConfidentialRWAVault: `0x${string}`;
  MockKYCConsumer: `0x${string}`;
};

export const ADDRESSES: DeployedAddresses = {
  IssuerRegistry: "0x55086f2dc265656C7457555e9F24f92B7A9Ea6Ed",
  AttestationRegistry: "0x2465e814BDCc6C1cAcf660664b54a9A8fdB8ad95",
  ConfidentialRWAVault: "0x2f62008913874b99b8f2BA14e4C811f523EABC9e",
  MockKYCConsumer: "0xc2E81D1EDC1f119BdA58F4ab1f7156C2a2dB96F0",
};

export const isDeployed = (a: string): boolean =>
  a !== "0x0000000000000000000000000000000000000000";

export const allDeployed = (): boolean =>
  isDeployed(ADDRESSES.IssuerRegistry) &&
  isDeployed(ADDRESSES.AttestationRegistry) &&
  isDeployed(ADDRESSES.ConfidentialRWAVault) &&
  isDeployed(ADDRESSES.MockKYCConsumer);

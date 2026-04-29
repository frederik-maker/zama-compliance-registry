import { Contract, JsonRpcSigner } from "ethers";
import { ADDRESSES } from "./addresses";
import {
  ISSUER_REGISTRY_ABI,
  ATTESTATION_REGISTRY_ABI,
  VAULT_ABI,
  MOCK_KYC_CONSUMER_ABI,
} from "./abis";

export const issuerRegistry = (signerOrProvider: JsonRpcSigner) =>
  new Contract(ADDRESSES.IssuerRegistry, ISSUER_REGISTRY_ABI, signerOrProvider);

export const attestationRegistry = (signerOrProvider: JsonRpcSigner) =>
  new Contract(ADDRESSES.AttestationRegistry, ATTESTATION_REGISTRY_ABI, signerOrProvider);

export const vault = (signerOrProvider: JsonRpcSigner) =>
  new Contract(ADDRESSES.ConfidentialRWAVault, VAULT_ABI, signerOrProvider);

export const mockKYCConsumer = (signerOrProvider: JsonRpcSigner) =>
  new Contract(ADDRESSES.MockKYCConsumer, MOCK_KYC_CONSUMER_ABI, signerOrProvider);

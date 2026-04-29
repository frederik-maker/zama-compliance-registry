// Minimal ABI fragments — only the methods/events the frontend touches.

export const ISSUER_REGISTRY_ABI = [
  "function isApprovedIssuer(address) view returns (bool)",
  "function getIssuer(address) view returns (tuple(bool active, string name, uint16 jurisdictionIso, uint32 defaultValidityDays, uint64 addedAt))",
  "function issuerCount() view returns (uint256)",
  "function issuerAtIndex(uint256) view returns (address)",
  "function addIssuer(address issuer, string name, uint16 jurisdictionIso, uint32 defaultValidityDays)",
  "function removeIssuer(address issuer)",
  "event IssuerAdded(address indexed issuer, string name, uint16 jurisdictionIso, uint32 defaultValidityDays)",
] as const;

export const ATTESTATION_REGISTRY_ABI = [
  "function hasValidAttestation(address user) view returns (bool)",
  "function getEncryptedJurisdiction(address user) view returns (bytes32)",
  "function getEncryptedAgeTier(address user) view returns (bytes32)",
  "function getEncryptedAccreditationTier(address user) view returns (bytes32)",
  "function getEncryptedSanctionsClear(address user) view returns (bytes32)",
  "function getPublicData(address user) view returns (tuple(address issuer, uint64 issuedAt, uint64 expiresAt))",
  "function issueAttestation(address user, bytes32 jurisdiction, bytes32 ageTier, bytes32 accreditationTier, bytes32 sanctionsClear, bytes inputProof, uint32 validityDays)",
  "function revokeAttestation(address user)",
  "event AttestationIssued(address indexed user, address indexed issuer, uint64 issuedAt, uint64 expiresAt)",
  "event AttestationRevoked(address indexed user, address indexed by)",
] as const;

export const MOCK_KYC_CONSUMER_ABI = [
  "function appCount() view returns (uint256)",
  "function getApp(uint256 appId) view returns (string name, string category, string description, tuple(bool requireSanctionsClear, uint8 minAgeTier, uint8 minAccreditationTier, uint16[] allowedJurisdictions, uint16[] blockedJurisdictions) reqs)",
  "function runCheck(uint256 appId)",
  "function getLastResult(address user, uint256 appId) view returns (bytes32)",
  "function lastCheckedAt(address user, uint256 appId) view returns (uint64)",
  "event CheckRun(address indexed user, uint256 indexed appId, bytes32 resultHandle)",
] as const;

export const VAULT_ABI = [
  "function trancheName() view returns (string)",
  "function cap() view returns (uint64)",
  "function minPerInvestor() view returns (uint64)",
  "function maxPerInvestor() view returns (uint64)",
  "function openAt() view returns (uint64)",
  "function closeAt() view returns (uint64)",
  "function isOpen() view returns (bool)",
  "function uniqueAttempters() view returns (uint256)",
  "function lastRevealedTotal() view returns (uint64)",
  "function lastRevealedAt() view returns (uint64)",
  "function pendingRevealHandle() view returns (bytes32)",
  "function trancheFillBps() view returns (uint16)",
  "function getEncryptedBalance(address user) view returns (bytes32)",
  "function getEncryptedTotalRaised() view returns (bytes32)",
  "function getComplianceReqs() view returns (tuple(bool requireSanctionsClear, uint8 minAgeTier, uint8 minAccreditationTier, uint16[] allowedJurisdictions, uint16[] blockedJurisdictions))",
  "function subscribe(bytes32 encAmount, bytes inputProof)",
  "function revealTotal()",
  "function submitRevealedTotal(uint64 cleartext, bytes decryptionProof)",
  "event SubscriptionRecorded(address indexed user)",
  "event RevealRequested(bytes32 indexed handle, uint64 requestedAt)",
  "event TotalRevealed(uint64 cleartextTotal, uint64 revealedAt)",
] as const;

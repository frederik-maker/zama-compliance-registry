// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {
    FHE,
    euint8,
    euint16,
    ebool,
    externalEuint8,
    externalEuint16,
    externalEbool
} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

import {IssuerRegistry} from "./IssuerRegistry.sol";
import {ComplianceLibrary} from "./ComplianceLibrary.sol";

/// @title AttestationRegistry
/// @notice The core FHE contract. Stores encrypted KYC attributes per user and
///         exposes per-attribute encrypted compliance checks for consuming protocols.
/// @dev ACL model:
///        - Encrypted attributes (jurisdiction, age tier, accreditation tier,
///          sanctions-clear): allowThis + allow(user). Only the user can decrypt.
///        - Compliance check results (ebool returned to caller): allowThis +
///          allow(msg.sender). Caller (consuming protocol) gets only the result,
///          never the underlying attribute. Caller is expected to use FHE.select
///          for branchless gating rather than decrypting.
contract AttestationRegistry is ZamaEthereumConfig, AccessControl {
    bytes32 public constant ATTESTATION_ADMIN_ROLE = keccak256("ATTESTATION_ADMIN_ROLE");

    IssuerRegistry public immutable issuerRegistry;

    struct PublicAttestation {
        address issuer;
        uint64 issuedAt;
        uint64 expiresAt;
    }

    mapping(address => euint16) private _jurisdictionCode;
    mapping(address => euint8) private _ageTier;
    mapping(address => euint8) private _accreditationTier;
    mapping(address => ebool) private _sanctionsClear;
    mapping(address => PublicAttestation) private _publicData;

    event AttestationIssued(
        address indexed user,
        address indexed issuer,
        uint64 issuedAt,
        uint64 expiresAt
    );
    event AttestationRevoked(address indexed user, address indexed by);

    error NotApprovedIssuer(address caller);
    error NoAttestation(address user);
    error AttestationExpiredErr(address user);
    error InvalidUser();
    error InvalidValidity();
    error NotAuthorizedToRevoke();
    error EmptyList();

    constructor(address admin, IssuerRegistry _issuerRegistry) {
        if (admin == address(0)) revert InvalidUser();
        if (address(_issuerRegistry) == address(0)) revert InvalidUser();
        issuerRegistry = _issuerRegistry;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ATTESTATION_ADMIN_ROLE, admin);
    }

    // ============================================================
    //                  Issuance / revocation
    // ============================================================

    /// @notice Issue (or re-issue) an encrypted attestation for `user`.
    /// @param user The subject of the attestation. Must be non-zero.
    /// @param jurisdiction External-encrypted ISO 3166-1 numeric country code (uint16: USA=840, UK=826, etc.).
    /// @param ageTier External-encrypted age tier (0=under18, 1=18-21, 2=21+, 3=accredited-age).
    /// @param accreditationTier External-encrypted tier (0=none, 1=retail, 2=accredited, 3=qualified-institutional).
    /// @param sanctionsClear External-encrypted boolean: true if user is not on sanctions lists at issuance time.
    /// @param inputProof The aggregate proof for all four encrypted inputs.
    /// @param validityDays Lifetime in days. 0 = use issuer's default from IssuerRegistry.
    function issueAttestation(
        address user,
        externalEuint16 jurisdiction,
        externalEuint8 ageTier,
        externalEuint8 accreditationTier,
        externalEbool sanctionsClear,
        bytes calldata inputProof,
        uint32 validityDays
    ) external {
        if (!issuerRegistry.isApprovedIssuer(msg.sender)) revert NotApprovedIssuer(msg.sender);
        if (user == address(0)) revert InvalidUser();

        uint32 effectiveValidity = validityDays;
        if (effectiveValidity == 0) {
            effectiveValidity = issuerRegistry.getIssuer(msg.sender).defaultValidityDays;
        }
        if (effectiveValidity == 0) revert InvalidValidity();

        euint16 jur = FHE.fromExternal(jurisdiction, inputProof);
        euint8 age = FHE.fromExternal(ageTier, inputProof);
        euint8 accred = FHE.fromExternal(accreditationTier, inputProof);
        ebool sanctClear = FHE.fromExternal(sanctionsClear, inputProof);

        _jurisdictionCode[user] = jur;
        _ageTier[user] = age;
        _accreditationTier[user] = accred;
        _sanctionsClear[user] = sanctClear;

        FHE.allowThis(jur);
        FHE.allow(jur, user);
        FHE.allowThis(age);
        FHE.allow(age, user);
        FHE.allowThis(accred);
        FHE.allow(accred, user);
        FHE.allowThis(sanctClear);
        FHE.allow(sanctClear, user);

        uint64 expiresAt = uint64(block.timestamp) + uint64(effectiveValidity) * 1 days;
        _publicData[user] = PublicAttestation({
            issuer: msg.sender,
            issuedAt: uint64(block.timestamp),
            expiresAt: expiresAt
        });

        emit AttestationIssued(user, msg.sender, uint64(block.timestamp), expiresAt);
    }

    /// @notice Revoke an attestation. Callable by the issuing issuer or any
    ///         account with ATTESTATION_ADMIN_ROLE. The encrypted attribute
    ///         handles are not deleted (saves gas; expiry is the gate).
    function revokeAttestation(address user) external {
        PublicAttestation storage data = _publicData[user];
        if (data.expiresAt == 0 && data.issuer == address(0)) revert NoAttestation(user);
        if (
            msg.sender != data.issuer
                && !hasRole(ATTESTATION_ADMIN_ROLE, msg.sender)
        ) {
            revert NotAuthorizedToRevoke();
        }
        data.expiresAt = 0;
        emit AttestationRevoked(user, msg.sender);
    }

    /// @notice Public liveness check — true iff the user has an unrevoked, unexpired attestation.
    function hasValidAttestation(address user) public view returns (bool) {
        PublicAttestation memory data = _publicData[user];
        return data.expiresAt > block.timestamp;
    }

    // ============================================================
    //               Encrypted attribute getters
    //  (only the user can decrypt; consumers get nothing useful here)
    // ============================================================

    function getEncryptedJurisdiction(address user) external view returns (euint16) {
        return _jurisdictionCode[user];
    }

    function getEncryptedAgeTier(address user) external view returns (euint8) {
        return _ageTier[user];
    }

    function getEncryptedAccreditationTier(address user) external view returns (euint8) {
        return _accreditationTier[user];
    }

    function getEncryptedSanctionsClear(address user) external view returns (ebool) {
        return _sanctionsClear[user];
    }

    function getPublicData(address user) external view returns (PublicAttestation memory) {
        return _publicData[user];
    }

    // ============================================================
    //         Per-attribute encrypted compliance checks
    //  Each: allow(result, msg.sender) so caller can FHE.select on it.
    // ============================================================

    /// @notice Encrypted check: user's age tier >= minTier.
    function isOverAgeTier(address user, uint8 minTier) external returns (ebool) {
        _requireValid(user);
        ebool result = FHE.ge(_ageTier[user], FHE.asEuint8(minTier));
        FHE.allowThis(result);
        FHE.allow(result, msg.sender);
        return result;
    }

    /// @notice Encrypted check: user's accreditation tier >= minTier.
    function isAccreditedAtLeast(address user, uint8 minTier) external returns (ebool) {
        _requireValid(user);
        ebool result = FHE.ge(_accreditationTier[user], FHE.asEuint8(minTier));
        FHE.allowThis(result);
        FHE.allow(result, msg.sender);
        return result;
    }

    /// @notice Encrypted check: user's sanctions-clear flag is true.
    function isNotSanctioned(address user) external returns (ebool) {
        _requireValid(user);
        // Re-export the stored bool with caller-scoped ACL. We don't return the
        // raw _sanctionsClear[user] handle directly because then msg.sender
        // wouldn't have allow on it.
        ebool result = FHE.and(_sanctionsClear[user], FHE.asEbool(true));
        FHE.allowThis(result);
        FHE.allow(result, msg.sender);
        return result;
    }

    /// @notice Encrypted check: user's jurisdiction code is in `allowed`.
    /// @dev O(N) FHE.eq + (N-1) FHE.or. Keep allowed.length tight.
    function isJurisdictionInList(address user, uint16[] calldata allowed)
        external
        returns (ebool)
    {
        _requireValid(user);
        if (allowed.length == 0) revert EmptyList();
        euint16 jur = _jurisdictionCode[user];
        ebool result = FHE.eq(jur, FHE.asEuint16(allowed[0]));
        for (uint256 i = 1; i < allowed.length; i++) {
            ebool m = FHE.eq(jur, FHE.asEuint16(allowed[i]));
            result = FHE.or(result, m);
        }
        FHE.allowThis(result);
        FHE.allow(result, msg.sender);
        return result;
    }

    /// @notice Encrypted check: user's jurisdiction code is NOT in `blocked`.
    function isJurisdictionNotInList(address user, uint16[] calldata blocked)
        external
        returns (ebool)
    {
        _requireValid(user);
        if (blocked.length == 0) revert EmptyList();
        euint16 jur = _jurisdictionCode[user];
        ebool match_ = FHE.eq(jur, FHE.asEuint16(blocked[0]));
        for (uint256 i = 1; i < blocked.length; i++) {
            ebool m = FHE.eq(jur, FHE.asEuint16(blocked[i]));
            match_ = FHE.or(match_, m);
        }
        ebool result = FHE.not(match_);
        FHE.allowThis(result);
        FHE.allow(result, msg.sender);
        return result;
    }

    /// @notice Composite: AND of every requested check. Single ebool returned, only
    ///         the composite result is allow'd to msg.sender — intermediate per-check
    ///         results are not exposed to the caller. Most strict-privacy option for
    ///         consumers.
    function checkAllRequirements(
        address user,
        ComplianceLibrary.ComplianceRequirements calldata reqs
    ) external returns (ebool) {
        _requireValid(user);

        ebool result = FHE.asEbool(true);

        if (reqs.requireSanctionsClear) {
            result = FHE.and(result, _sanctionsClear[user]);
        }
        if (reqs.minAgeTier > 0) {
            ebool ageOk = FHE.ge(_ageTier[user], FHE.asEuint8(reqs.minAgeTier));
            result = FHE.and(result, ageOk);
        }
        if (reqs.minAccreditationTier > 0) {
            ebool accOk = FHE.ge(_accreditationTier[user], FHE.asEuint8(reqs.minAccreditationTier));
            result = FHE.and(result, accOk);
        }
        if (reqs.allowedJurisdictions.length > 0) {
            euint16 jur = _jurisdictionCode[user];
            ebool jurOk = FHE.eq(jur, FHE.asEuint16(reqs.allowedJurisdictions[0]));
            for (uint256 i = 1; i < reqs.allowedJurisdictions.length; i++) {
                jurOk = FHE.or(jurOk, FHE.eq(jur, FHE.asEuint16(reqs.allowedJurisdictions[i])));
            }
            result = FHE.and(result, jurOk);
        }
        if (reqs.blockedJurisdictions.length > 0) {
            euint16 jur = _jurisdictionCode[user];
            ebool blocked = FHE.eq(jur, FHE.asEuint16(reqs.blockedJurisdictions[0]));
            for (uint256 i = 1; i < reqs.blockedJurisdictions.length; i++) {
                blocked = FHE.or(blocked, FHE.eq(jur, FHE.asEuint16(reqs.blockedJurisdictions[i])));
            }
            result = FHE.and(result, FHE.not(blocked));
        }

        FHE.allowThis(result);
        FHE.allow(result, msg.sender);
        return result;
    }

    function _requireValid(address user) internal view {
        if (!hasValidAttestation(user)) revert AttestationExpiredErr(user);
    }
}

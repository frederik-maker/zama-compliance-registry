// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ComplianceLibrary
/// @notice Defines the on-the-wire compliance-requirement struct and pure helpers.
/// @dev The per-attribute encrypted comparison functions referenced in the spec
///      live on AttestationRegistry rather than this library because FHEVM v0.11
///      ACL has a single `allow` primitive: any address with `allow` on a handle
///      can also `makePubliclyDecryptable` it. To preserve the privacy property
///      that "consuming protocols can compute on attributes but never decrypt
///      them", the FHE comparisons must execute in the context that holds the
///      attribute handles (i.e. AttestationRegistry). Consumers receive `allow`
///      only on the resulting ebool, never on the underlying euint8 attributes.
library ComplianceLibrary {
    /// @notice Per-tranche / per-protocol compliance requirements.
    /// @param requireSanctionsClear if true, user's encrypted sanctions-clear flag must be true.
    /// @param minAgeTier 0 = no age requirement; otherwise the user's age tier must be >= this.
    /// @param minAccreditationTier 0 = no accreditation requirement; otherwise must be >= this.
    /// @param allowedJurisdictions ISO 3166-1 numeric codes (uint16 because codes go up to 894).
    ///        If non-empty, user's jurisdiction code must be in this list.
    /// @param blockedJurisdictions if non-empty, user's jurisdiction code must NOT be in this list.
    /// @dev allowed and blocked may both be set (e.g. EU allowlist with US+sanctioned-state blocklist).
    ///      Both lists O(N) FHE ops at check time — keep them tight (< ~30 entries).
    struct ComplianceRequirements {
        bool requireSanctionsClear;
        uint8 minAgeTier;
        uint8 minAccreditationTier;
        uint16[] allowedJurisdictions;
        uint16[] blockedJurisdictions;
    }

    /// @notice Returns true if the requirements impose at least one constraint.
    /// @dev Useful for callers that want to short-circuit the FHE-expensive check
    ///      when no constraints are configured.
    function hasAnyRequirement(ComplianceRequirements memory r) internal pure returns (bool) {
        return r.requireSanctionsClear
            || r.minAgeTier > 0
            || r.minAccreditationTier > 0
            || r.allowedJurisdictions.length > 0
            || r.blockedJurisdictions.length > 0;
    }
}

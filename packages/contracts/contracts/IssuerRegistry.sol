// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title IssuerRegistry
/// @notice Allowlist of approved KYC issuers for the Confidential Compliance Registry.
/// @dev Only addresses approved here may call AttestationRegistry.issueAttestation.
///      Per-issuer metadata (name, jurisdiction, default validity) is plaintext —
///      issuer identity itself is non-confidential by design.
contract IssuerRegistry is AccessControl {
    bytes32 public constant ISSUER_ADMIN_ROLE = keccak256("ISSUER_ADMIN_ROLE");

    struct IssuerInfo {
        bool active;
        string name;
        uint16 jurisdictionIso;
        uint32 defaultValidityDays;
        uint64 addedAt;
    }

    mapping(address => IssuerInfo) private _issuers;
    address[] private _issuerList;
    mapping(address => uint256) private _issuerIndex;

    event IssuerAdded(
        address indexed issuer,
        string name,
        uint16 jurisdictionIso,
        uint32 defaultValidityDays
    );
    event IssuerRemoved(address indexed issuer);
    event IssuerUpdated(
        address indexed issuer,
        string name,
        uint16 jurisdictionIso,
        uint32 defaultValidityDays
    );

    error IssuerAlreadyExists(address issuer);
    error IssuerNotFound(address issuer);
    error InvalidIssuerAddress();

    constructor(address admin) {
        if (admin == address(0)) revert InvalidIssuerAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ISSUER_ADMIN_ROLE, admin);
    }

    function addIssuer(
        address issuer,
        string calldata name,
        uint16 jurisdictionIso,
        uint32 defaultValidityDays
    ) external onlyRole(ISSUER_ADMIN_ROLE) {
        if (issuer == address(0)) revert InvalidIssuerAddress();
        if (_issuers[issuer].active) revert IssuerAlreadyExists(issuer);

        _issuers[issuer] = IssuerInfo({
            active: true,
            name: name,
            jurisdictionIso: jurisdictionIso,
            defaultValidityDays: defaultValidityDays,
            addedAt: uint64(block.timestamp)
        });
        _issuerIndex[issuer] = _issuerList.length;
        _issuerList.push(issuer);

        emit IssuerAdded(issuer, name, jurisdictionIso, defaultValidityDays);
    }

    /// @notice Remove an issuer. Existing attestations remain valid until expiry —
    ///         removal only blocks future issuance, not prior attestations.
    function removeIssuer(address issuer) external onlyRole(ISSUER_ADMIN_ROLE) {
        if (!_issuers[issuer].active) revert IssuerNotFound(issuer);

        uint256 idx = _issuerIndex[issuer];
        uint256 last = _issuerList.length - 1;
        if (idx != last) {
            address swapped = _issuerList[last];
            _issuerList[idx] = swapped;
            _issuerIndex[swapped] = idx;
        }
        _issuerList.pop();
        delete _issuerIndex[issuer];
        delete _issuers[issuer];

        emit IssuerRemoved(issuer);
    }

    function updateIssuer(
        address issuer,
        string calldata name,
        uint16 jurisdictionIso,
        uint32 defaultValidityDays
    ) external onlyRole(ISSUER_ADMIN_ROLE) {
        if (!_issuers[issuer].active) revert IssuerNotFound(issuer);
        IssuerInfo storage info = _issuers[issuer];
        info.name = name;
        info.jurisdictionIso = jurisdictionIso;
        info.defaultValidityDays = defaultValidityDays;
        emit IssuerUpdated(issuer, name, jurisdictionIso, defaultValidityDays);
    }

    function isApprovedIssuer(address issuer) external view returns (bool) {
        return _issuers[issuer].active;
    }

    function getIssuer(address issuer) external view returns (IssuerInfo memory) {
        return _issuers[issuer];
    }

    function issuerCount() external view returns (uint256) {
        return _issuerList.length;
    }

    function issuerAtIndex(uint256 index) external view returns (address) {
        return _issuerList[index];
    }
}

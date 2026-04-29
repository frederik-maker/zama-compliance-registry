// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

import {AttestationRegistry} from "./AttestationRegistry.sol";
import {ComplianceLibrary} from "./ComplianceLibrary.sol";

/// @title MockKYCConsumer
/// @notice Demo registry of "apps" — each with its own compliance profile.
///         A user can run an encrypted check against any app and decrypt
///         the resulting ebool client-side to see whether they're eligible.
///         Mirrors how a CEX, DeFi protocol, or RWA marketplace would
///         consume the AttestationRegistry without ever decrypting the
///         user's underlying KYC attributes.
contract MockKYCConsumer is ZamaEthereumConfig, AccessControl {
    bytes32 public constant APP_ADMIN_ROLE = keccak256("APP_ADMIN_ROLE");

    AttestationRegistry public immutable attestationRegistry;

    struct AppProfile {
        bool active;
        string name;
        string category;          // "CEX", "DeFi", "Game", "RWA", etc.
        string description;
        ComplianceLibrary.ComplianceRequirements reqs;
    }

    mapping(uint256 => AppProfile) private _apps;
    uint256 public appCount;

    // user => appId => last encrypted check result handle
    mapping(address => mapping(uint256 => ebool)) private _lastResult;
    mapping(address => mapping(uint256 => uint64)) public lastCheckedAt;

    event AppAdded(uint256 indexed appId, string name, string category);
    event CheckRun(address indexed user, uint256 indexed appId, bytes32 resultHandle);

    constructor(address admin, AttestationRegistry _attestationRegistry) {
        require(admin != address(0), "zero admin");
        require(address(_attestationRegistry) != address(0), "zero registry");
        attestationRegistry = _attestationRegistry;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(APP_ADMIN_ROLE, admin);
    }

    function addApp(
        string calldata name,
        string calldata category,
        string calldata description,
        ComplianceLibrary.ComplianceRequirements calldata reqs
    ) external onlyRole(APP_ADMIN_ROLE) returns (uint256 appId) {
        appId = appCount++;
        _apps[appId] = AppProfile({
            active: true,
            name: name,
            category: category,
            description: description,
            reqs: reqs
        });
        emit AppAdded(appId, name, category);
    }

    function getApp(uint256 appId)
        external
        view
        returns (
            string memory name,
            string memory category,
            string memory description,
            ComplianceLibrary.ComplianceRequirements memory reqs
        )
    {
        AppProfile storage app = _apps[appId];
        return (app.name, app.category, app.description, app.reqs);
    }

    /// @notice Run the encrypted compliance check for `msg.sender` against the
    ///         given app's profile. Result handle is allow'd to msg.sender so
    ///         they can decrypt client-side.
    function runCheck(uint256 appId) external returns (ebool result) {
        require(_apps[appId].active, "no such app");
        result = attestationRegistry.checkAllRequirements(
            msg.sender,
            _apps[appId].reqs
        );
        FHE.allowThis(result);
        FHE.allow(result, msg.sender);
        _lastResult[msg.sender][appId] = result;
        lastCheckedAt[msg.sender][appId] = uint64(block.timestamp);
        emit CheckRun(msg.sender, appId, ebool.unwrap(result));
    }

    function getLastResult(address user, uint256 appId) external view returns (ebool) {
        return _lastResult[user][appId];
    }
}

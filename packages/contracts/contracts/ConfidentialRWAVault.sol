// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {
    FHE,
    euint64,
    ebool,
    externalEuint64
} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

import {AttestationRegistry} from "./AttestationRegistry.sol";
import {ComplianceLibrary} from "./ComplianceLibrary.sol";

/// @title ConfidentialRWAVault
/// @notice Demo consumer of the Confidential Compliance Registry: a single-tranche
///         RWA subscription vault. Subscriptions carry encrypted amounts; the
///         contract gates each subscription via FHE compliance checks against
///         AttestationRegistry and uses FHE.select to either accept or zero out
///         the contribution. Per-investor balances and the total raised are
///         encrypted; only the user can decrypt their own balance, and the
///         tranche operator can periodically reveal the aggregate via the
///         self-relay public-decrypt flow.
/// @dev This demo intentionally omits real token transfers — the encrypted
///      amount is bookkeeping only. A production version would integrate
///      ERC-7984 (the OpenZeppelin confidential-contracts package) so the
///      actual transferred amount is also encrypted on the token side.
contract ConfidentialRWAVault is ZamaEthereumConfig, AccessControl {
    bytes32 public constant TRANCHE_OPERATOR_ROLE = keccak256("TRANCHE_OPERATOR_ROLE");

    AttestationRegistry public immutable attestationRegistry;

    // ====== Public tranche params ======
    string public trancheName;
    uint64 public immutable cap;
    uint64 public immutable minPerInvestor;
    uint64 public immutable maxPerInvestor; // 0 = no per-investor cap
    uint64 public immutable openAt;
    uint64 public immutable closeAt; // 0 = no close

    // Stored as private with explicit getter because Solidity's auto-getter on
    // a public struct skips dynamic-array fields.
    ComplianceLibrary.ComplianceRequirements private _complianceReqs;

    // ====== Encrypted state ======
    mapping(address => euint64) private _balances;
    euint64 private _totalRaised;

    // ====== Plaintext aux ======
    uint256 public uniqueAttempters;
    mapping(address => bool) private _hasAttempted;

    // ====== Reveal flow ======
    bytes32 public pendingRevealHandle;
    uint64 public pendingRevealRequestedAt;
    uint64 public lastRevealedTotal;
    uint64 public lastRevealedAt;

    event SubscriptionRecorded(address indexed user);
    event RevealRequested(bytes32 indexed handle, uint64 requestedAt);
    event TotalRevealed(uint64 cleartextTotal, uint64 revealedAt);
    event ComplianceReqsUpdated();

    error ZeroAddress();
    error ZeroCap();
    error ZeroMin();
    error MaxBelowMin();
    error CloseBeforeOpen();
    error TrancheClosed();
    error NoPendingReveal();

    constructor(
        address admin,
        AttestationRegistry _attestationRegistry,
        string memory _trancheName,
        uint64 _cap,
        uint64 _minPerInvestor,
        uint64 _maxPerInvestor,
        uint64 _openAt,
        uint64 _closeAt,
        ComplianceLibrary.ComplianceRequirements memory complianceReqs_
    ) {
        if (admin == address(0)) revert ZeroAddress();
        if (address(_attestationRegistry) == address(0)) revert ZeroAddress();
        if (_cap == 0) revert ZeroCap();
        if (_minPerInvestor == 0) revert ZeroMin();
        if (_maxPerInvestor != 0 && _maxPerInvestor < _minPerInvestor) revert MaxBelowMin();
        if (_closeAt != 0 && _closeAt <= (_openAt == 0 ? block.timestamp : _openAt)) {
            revert CloseBeforeOpen();
        }

        attestationRegistry = _attestationRegistry;
        trancheName = _trancheName;
        cap = _cap;
        minPerInvestor = _minPerInvestor;
        maxPerInvestor = _maxPerInvestor;
        openAt = _openAt == 0 ? uint64(block.timestamp) : _openAt;
        closeAt = _closeAt;
        _complianceReqs = complianceReqs_;

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(TRANCHE_OPERATOR_ROLE, admin);
        // _totalRaised is lazy-initialized on first subscribe — FHE ops in
        // constructors fail under hardhat-deploy's gas estimation because the
        // mock coprocessor isn't yet attached to the deployment frame.
    }

    function isOpen() public view returns (bool) {
        if (block.timestamp < openAt) return false;
        if (closeAt != 0 && block.timestamp > closeAt) return false;
        return true;
    }

    function getComplianceReqs() external view returns (ComplianceLibrary.ComplianceRequirements memory) {
        return _complianceReqs;
    }

    function setComplianceReqs(ComplianceLibrary.ComplianceRequirements calldata reqs)
        external
        onlyRole(TRANCHE_OPERATOR_ROLE)
    {
        _complianceReqs = reqs;
        emit ComplianceReqsUpdated();
    }

    /// @notice Subscribe with an encrypted amount. The contract:
    ///         1. Computes hypothetical new totals.
    ///         2. Builds an encrypted accepted/rejected boolean from cap, min,
    ///            max, and the AttestationRegistry compliance check.
    ///         3. Uses FHE.select to commit either the new totals (accepted) or
    ///            the unchanged totals (rejected). The contract never branches
    ///            on a decrypted plaintext — gating is fully encrypted.
    function subscribe(externalEuint64 encAmount, bytes calldata inputProof) external {
        if (!isOpen()) revert TrancheClosed();

        if (!_hasAttempted[msg.sender]) {
            _hasAttempted[msg.sender] = true;
            uniqueAttempters++;
        }

        euint64 amount = FHE.fromExternal(encAmount, inputProof);

        // Lazy-init contract-wide and per-investor totals so FHE.select has
        // valid handles on the first subscription touching either slot.
        if (euint64.unwrap(_totalRaised) == bytes32(0)) {
            _totalRaised = FHE.asEuint64(0);
            FHE.allowThis(_totalRaised);
        }
        if (euint64.unwrap(_balances[msg.sender]) == bytes32(0)) {
            _balances[msg.sender] = FHE.asEuint64(0);
            FHE.allowThis(_balances[msg.sender]);
            FHE.allow(_balances[msg.sender], msg.sender);
        }

        euint64 newTotal = FHE.add(_totalRaised, amount);
        euint64 newBalance = FHE.add(_balances[msg.sender], amount);

        ebool accepted = _buildAcceptedBool(newTotal, newBalance, amount);

        _totalRaised = FHE.select(accepted, newTotal, _totalRaised);
        _balances[msg.sender] = FHE.select(accepted, newBalance, _balances[msg.sender]);

        FHE.allowThis(_totalRaised);
        FHE.allowThis(_balances[msg.sender]);
        FHE.allow(_balances[msg.sender], msg.sender);

        emit SubscriptionRecorded(msg.sender);
    }

    /// @dev Extracted to a helper to keep `subscribe` under the via-IR stack budget.
    function _buildAcceptedBool(euint64 newTotal, euint64 newBalance, euint64 amount)
        internal
        returns (ebool)
    {
        ebool capOk = FHE.le(newTotal, FHE.asEuint64(cap));
        ebool minOk = FHE.ge(amount, FHE.asEuint64(minPerInvestor));
        ebool maxOk;
        if (maxPerInvestor == 0) {
            maxOk = FHE.asEbool(true);
        } else {
            maxOk = FHE.le(newBalance, FHE.asEuint64(maxPerInvestor));
        }
        ebool complianceOk = attestationRegistry.checkAllRequirements(msg.sender, _complianceReqs);
        return FHE.and(FHE.and(capOk, minOk), FHE.and(maxOk, complianceOk));
    }

    function getEncryptedBalance(address user) external view returns (euint64) {
        return _balances[user];
    }

    function getEncryptedTotalRaised() external view returns (euint64) {
        return _totalRaised;
    }

    /// @notice Operator-only: snapshot the current encrypted total and mark its
    ///         handle publicly decryptable. Off-chain callers fetch the
    ///         cleartext via the relayer SDK's `instance.publicDecrypt`,
    ///         then post it back via `submitRevealedTotal` for on-chain display.
    /// @dev Replaces any prior pending reveal — only the most recent snapshot is
    ///      verifiable. Stale subscriptions between request and submit show as
    ///      a non-zero `block.timestamp - lastRevealedAt` in the UI.
    function revealTotal() external onlyRole(TRANCHE_OPERATOR_ROLE) {
        FHE.makePubliclyDecryptable(_totalRaised);
        bytes32 handle = euint64.unwrap(_totalRaised);
        pendingRevealHandle = handle;
        pendingRevealRequestedAt = uint64(block.timestamp);
        emit RevealRequested(handle, uint64(block.timestamp));
    }

    /// @notice Anyone may post the relayer-decrypted cleartext + KMS proof for
    ///         the most recently requested reveal. Verified via
    ///         FHE.checkSignatures (reverts on invalid).
    function submitRevealedTotal(uint64 cleartext, bytes calldata decryptionProof) external {
        if (pendingRevealHandle == bytes32(0)) revert NoPendingReveal();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = pendingRevealHandle;
        FHE.checkSignatures(handles, abi.encode(cleartext), decryptionProof);
        lastRevealedTotal = cleartext;
        lastRevealedAt = uint64(block.timestamp);
        emit TotalRevealed(cleartext, lastRevealedAt);
    }

    /// @notice Tranche fill in basis points (0–10000) computed from the
    ///         most recently revealed total. Stale until the next reveal.
    function trancheFillBps() external view returns (uint16) {
        if (cap == 0) return 0;
        uint256 bps = (uint256(lastRevealedTotal) * 10000) / cap;
        if (bps > 10000) bps = 10000;
        return uint16(bps);
    }
}

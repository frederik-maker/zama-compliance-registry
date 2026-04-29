// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AttestationRegistry} from "../AttestationRegistry.sol";
import {ComplianceLibrary} from "../ComplianceLibrary.sol";

/// @notice Test-only consumer that invokes AttestationRegistry compliance checks
///         and stores the result handle so test code can decrypt and assert.
/// @dev Each probe re-grants allow to tx caller so the test signer (an EOA) can
///      decrypt via fhevm.userDecryptEbool. Without this re-grant, only the probe
///      contract has allow on the result.
contract ComplianceProbe is ZamaEthereumConfig {
    AttestationRegistry public immutable registry;

    ebool public lastResult;

    constructor(AttestationRegistry _registry) {
        registry = _registry;
    }

    function probeAgeTier(address user, uint8 minTier) external {
        ebool r = registry.isOverAgeTier(user, minTier);
        FHE.allowThis(r);
        FHE.allow(r, msg.sender);
        lastResult = r;
    }

    function probeAccreditation(address user, uint8 minTier) external {
        ebool r = registry.isAccreditedAtLeast(user, minTier);
        FHE.allowThis(r);
        FHE.allow(r, msg.sender);
        lastResult = r;
    }

    function probeNotSanctioned(address user) external {
        ebool r = registry.isNotSanctioned(user);
        FHE.allowThis(r);
        FHE.allow(r, msg.sender);
        lastResult = r;
    }

    function probeJurisdictionInList(address user, uint16[] calldata allowed) external {
        ebool r = registry.isJurisdictionInList(user, allowed);
        FHE.allowThis(r);
        FHE.allow(r, msg.sender);
        lastResult = r;
    }

    function probeJurisdictionNotInList(address user, uint16[] calldata blocked) external {
        ebool r = registry.isJurisdictionNotInList(user, blocked);
        FHE.allowThis(r);
        FHE.allow(r, msg.sender);
        lastResult = r;
    }

    function probeAllRequirements(
        address user,
        ComplianceLibrary.ComplianceRequirements calldata reqs
    ) external {
        ebool r = registry.checkAllRequirements(user, reqs);
        FHE.allowThis(r);
        FHE.allow(r, msg.sender);
        lastResult = r;
    }
}

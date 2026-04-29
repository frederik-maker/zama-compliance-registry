# Architecture

## End-to-end issuance + subscribe flow

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant IB as Issuer (browser)
    participant V as Venice AI (no-retention vision)
    participant K as Zama Relayer / KMS
    participant IR as IssuerRegistry
    participant AR as AttestationRegistry
    participant VAULT as ConfidentialRWAVault

    Note over U,IB: KYC issuance — image lives only in browser memory
    U->>IB: Submits passport image + wallet address
    IB->>V: POST /chat/completions {image, json_schema}
    V-->>IB: {jurisdiction, dob, expiry, name, doc_type}
    Note over IB: Image discarded from memory.<br/>Issuer reviews + adds manual fields<br/>(accreditation tier, sanctions-clear)
    IB->>K: createEncryptedInput().add16().add8().add8().addBool().encrypt()
    K-->>IB: {handles[4], inputProof}
    IB->>AR: issueAttestation(user, h0,h1,h2,h3, proof, validityDays)
    AR->>IR: isApprovedIssuer(msg.sender)
    IR-->>AR: true
    AR->>AR: FHE.fromExternal × 4<br/>FHE.allowThis + FHE.allow(user) × 4
    AR-->>U: AttestationIssued(user, issuer, expiresAt)

    Note over U,VAULT: Subscription — encrypted amount + encrypted compliance gate
    U->>K: createEncryptedInput().add64(amount).encrypt()
    K-->>U: {handle, inputProof}
    U->>VAULT: subscribe(handle, inputProof)
    VAULT->>AR: checkAllRequirements(user, reqs)
    AR->>AR: FHE.ge × ages, FHE.eq × jurisdictions,<br/>FHE.or, FHE.not, FHE.and<br/>(no decryption)
    AR-->>VAULT: ebool composite (allow'd to vault)
    VAULT->>VAULT: FHE.le on cap, FHE.ge on min,<br/>FHE.le on per-investor max,<br/>FHE.and all → accepted: ebool
    VAULT->>VAULT: FHE.select(accepted, newTotal, oldTotal)<br/>FHE.select(accepted, newBal, oldBal)
    VAULT-->>U: SubscriptionRecorded
    Note over VAULT: Whether the contribution was accepted or zeroed<br/>is itself encrypted. The investor sees their<br/>decrypted balance change (or not). The world<br/>sees only the event was emitted.
```

## Reveal flow (v0.11 self-relay public decryption)

```mermaid
sequenceDiagram
    autonumber
    participant OP as Operator (browser)
    participant VAULT as ConfidentialRWAVault
    participant K as Zama Relayer / KMS

    OP->>VAULT: revealTotal()
    VAULT->>VAULT: FHE.makePubliclyDecryptable(_totalRaised)
    VAULT-->>OP: RevealRequested(handle, requestedAt)
    Note over VAULT: pendingRevealHandle set; future subscribes<br/>create new handles but the snapshot remains decryptable

    OP->>K: instance.publicDecrypt([handle])
    K-->>OP: {clearValues, abiEncodedClearValues, decryptionProof}
    OP->>VAULT: submitRevealedTotal(cleartext, decryptionProof)
    VAULT->>VAULT: FHE.checkSignatures([handle], abi.encode(cleartext), proof)
    VAULT->>VAULT: lastRevealedTotal = cleartext<br/>lastRevealedAt = block.timestamp
    VAULT-->>OP: TotalRevealed(cleartext, ts)
```

## ACL design

The single most common FHEVM bug is forgetting `FHE.allow` / `FHE.allowThis` after producing a reusable ciphertext. The next most common is a privacy mistake: granting `allow` on a raw attribute handle to a consumer that should only see the result of a comparison.

This codebase enforces a layered ACL discipline:

| Ciphertext | Created where | `allowThis` | `allow(user)` | `allow(consumer)` | `makePubliclyDecryptable` |
|---|---|---|---|---|---|
| User's `jurisdictionCode`, `ageTier`, `accreditationTier`, `sanctionsClear` | `AttestationRegistry.issueAttestation` | ✓ | ✓ (the subject) | ✗ never | ✗ |
| Result of `isOverAgeTier` etc. | `AttestationRegistry.<check>` | ✓ | ✗ | ✓ (`msg.sender` = consumer) | ✗ |
| Result of `checkAllRequirements` (composite) | `AttestationRegistry.checkAllRequirements` | ✓ | ✗ | ✓ (`msg.sender` = consumer) | ✗ |
| Vault's `_balances[user]` | `ConfidentialRWAVault.subscribe` | ✓ | ✓ (the investor) | ✗ | ✗ |
| Vault's `_totalRaised` | `ConfidentialRWAVault.subscribe` | ✓ | ✗ | ✗ | only when `revealTotal()` called |
| Pending-reveal snapshot | `ConfidentialRWAVault.revealTotal` | (inherited) | ✗ | ✗ | ✓ |

The key invariant: **a consumer never holds `allow` on the underlying attribute handle**, only on the derivative `ebool` returned from a check. Since FHEVM v0.11 has no separate compute-only vs decrypt-only ACL, this isolation has to be structural — and it is.

## Why ComplianceLibrary is thinner than the spec

The original spec listed per-attribute check functions on `ComplianceLibrary`. We moved them to `AttestationRegistry` because the FHEVM v0.11 ACL does not separate compute rights from decrypt rights — anyone with `allow` on a handle can also `makePubliclyDecryptable` it. To preserve the privacy property that consumers can compute on attributes but never decrypt them, the comparisons must execute in the contract that owns the handles. The library is left with the `ComplianceRequirements` struct and pure helpers; the actual FHE ops live one layer down.

## Stack-too-deep + viaIR

`AttestationRegistry.issueAttestation` consumes 4 external encrypted inputs, lifts each via `FHE.fromExternal`, stores them, and grants ACL — that's enough local-variable pressure to trip Solidity's stack-too-deep on the standard pipeline. We compile with `viaIR: true` so the IR pipeline can reorder the stack. This is the standard FHEVM workaround and matches the official template.

## Lazy initialization

`ConfidentialRWAVault._totalRaised` and per-investor `_balances` are lazy-initialized inside `subscribe()` (rather than the constructor) because FHE operations during contract deployment fail under `hardhat-deploy`'s gas estimation — the mock coprocessor isn't yet attached to the deployment frame. Same fix would apply for the production deploy path on Sepolia.

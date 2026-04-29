# Threat model

This document spells out what the Confidential Compliance Registry protects, what it doesn't, who you're trusting, and how the design compares to alternatives. Written to be read by a judge or a security reviewer in 5 minutes — terse and explicit about non-claims.

## Trust assumptions

| Trusted party | What they're trusted to do | What goes wrong if they cheat |
|---|---|---|
| **Approved KYC issuer** | Verify the user's passport correctly at issuance time. Manually attest accreditation tier and sanctions-clear status. | Wrong attributes get encrypted on-chain. Detection requires off-chain audit; no on-chain detection. Mitigation: revocation by issuer or admin. |
| **IssuerRegistry admin** | Maintain the issuer allowlist. Approve only competent / regulated issuers. | A rogue admin can approve a malicious issuer, who can then issue arbitrary attestations. Mitigation: AccessControl supports separating `DEFAULT_ADMIN_ROLE` from `ISSUER_ADMIN_ROLE`; recommended that admin = multisig. |
| **Venice AI (vision inference)** | Honor documented zero-retention policy during the inference window. Run the model in TEE (when E2EE-tagged variant is used). | Image content is exposed for the inference window (seconds). With non-E2EE model: trust is contractual + their docs claim. With E2EE model: trust is cryptographic via TEE attestation — Venice's edge cannot read the request. |
| **FHEVM coprocessor + KMS signers** | Honestly compute on ciphertexts. Threshold-signed decryption proofs. | If the threshold of KMS signers is corrupted, decryption proofs could be forged. This is Zama protocol-level trust, inherited from FHEVM. |

The user, the consuming protocol (vault), and any onlooker are **untrusted**.

## What FHE protects

| Asset | Mechanism | Who can decrypt |
|---|---|---|
| User's jurisdiction (`euint16`) | Encrypted at issuance, stored encrypted | Only the user (via EIP-712 user-decrypt) |
| User's age tier (`euint8`) | Same | Only the user |
| User's accreditation tier (`euint8`) | Same | Only the user |
| User's sanctions-clear flag (`ebool`) | Same | Only the user |
| Per-investor vault balance (`euint64`) | Encrypted on subscribe, accumulated via `FHE.add` | Only the investor |
| Vault total raised (`euint64`) | Aggregated via `FHE.add` | Operator can periodically publish via reveal flow; otherwise no-one |
| **Compliance check intermediate results** | Composite check on AttestationRegistry returns one `ebool`; intermediates never exposed | Vault contract has `allow` for `FHE.select`; can't decrypt without explicit `makePubliclyDecryptable` |
| **Whether a specific subscription was accepted or zeroed** | `FHE.select` between accepted-totals and current-totals; gating happens entirely encrypted | The investor (their decrypted balance reveals it). Aggregate revealing only shows the cumulative effect. |

## What FHE does **not** protect

The honest non-claims, in order of importance:

1. **Issuance event metadata is public.** The `AttestationIssued(user, issuer, issuedAt, expiresAt)` event is plaintext. Any observer learns "address X has a KYC attestation from issuer Y" — but not the attribute values.
2. **Tranche params and existence are public.** Cap, min, max, jurisdiction allow/blocklist, issuer-published aggregate are all plaintext on-chain.
3. **Subscriber count is public** (`uniqueAttempters`). Counts unique addresses that have called `subscribe()`, regardless of whether their compliance check passed. We use "attempters" not "subscribers" because we can't distinguish on-chain without decryption.
4. **Aggregate total raised is public when operator chooses to reveal.** The reveal flow is operator-gated — they decide when to publish. Once published, the value is on-chain plaintext (`lastRevealedTotal`).
5. **Passport image during Venice inference.** This is the most material non-claim. With the standard model: Venice can read the image during inference per their architecture; the no-retention claim is a policy promise. With the E2EE model variant (`e2ee-qwen3-vl-30b-a3b-p`): the image is decrypted only inside the TEE; Venice's edge sees only ciphertext. Full client-side E2EE attestation is documented as a follow-up — the MVP frontend uses the standard endpoint.
6. **Wallet linkability.** The on-chain attestation binds the user's wallet address to a KYC record. Anyone observing both can link them. Standard property of any on-chain identity primitive.
7. **Issuer behavior over time.** An issuer's pattern of issuance (frequency, expiries, revocation rates) is fully visible on-chain.
8. **Side channels in FHE evaluation.** The mock environment we test against doesn't model timing/gas side channels in the production coprocessor. This is a Zama protocol concern.

## Comparison to alternatives

| Approach | What it gives | What it costs |
|---|---|---|
| **ZK proofs (per-check)** | User generates a fresh proof for each compliance check; no persistent ciphertext. | High cost per check (proof generation client-side). Hard to compose state over time (what's the "encrypted total raised" in pure-ZK?). UX is lousy — every interaction is a new proving session. |
| **TEE-based KYC** | Hardware-attested computation; vendor can't read inputs. | Hardware trust assumption. Vendor lock-in (Intel SGX, AMD SEV, AWS Nitro). Side channels (Spectre, Foreshadow). No persistent encrypted state across enclaves. |
| **Permissioned chains / off-chain registries** | Standard tech, fast. | No composability with permissionless DeFi. Centralized — the operator becomes the trust root. Same leak surface as today's KYC vendors. |
| **This (FHE on FHEVM)** | Persistent encrypted state with ongoing computation. Composable: any consuming protocol can ask "does user X meet requirements Y" without decrypting. Single trust assumption (Zama protocol). | Higher gas per FHE op than equivalent plaintext logic. ACL-design discipline required (forgetting `allowThis` is the most common bug). Requires off-chain SDK for client-side encryption + decryption. |

## Failure modes and recovery

- **Issuer issues incorrect attributes**: detect via off-chain audit → admin or issuing issuer calls `revokeAttestation(user)` → user's `hasValidAttestation` becomes false → all future compliance checks revert. Existing encrypted attribute handles remain on-chain (no point deleting; they're unreadable to anyone but the user anyway).
- **Compromised issuer key**: admin calls `removeIssuer(addr)` → existing attestations from that issuer remain valid until expiry (or revoked individually) → no new attestations from that issuer.
- **Vault operator goes silent (no reveal)**: aggregate stays unrevealed. Per-investor balances remain user-decryptable. Investors can still subscribe (compliance gating is autonomous) — only the public total goes stale.
- **Venice goes down or changes retention policy**: issuer view falls back to manual entry of all fields. Issuance can continue without AI assistance. The fallback is intentional, not a fudge.
- **FHEVM Sepolia goes away**: redeploy to whatever the next FHEVM testnet is. Migration is straightforward — the contract source is portable, only the `ZamaEthereumConfig` reference network changes.

## What an attacker can learn

Assume an attacker observes everything on-chain plus all events plus the issuer view source code. They learn:

- The set of all wallets that have a valid attestation
- Which issuer issued each attestation, and when
- The set of all wallets that have called `subscribe()` on the vault
- The vault's tranche parameters and the operator-published aggregate

They do **not** learn:

- Any individual user's jurisdiction, age tier, accreditation tier, or sanctions-clear status
- Any individual user's vault balance
- Whether any individual subscription attempt was accepted or zeroed (without statistical inference from the aggregate)

Statistical inference from aggregate reveals: yes, an attacker who watches `lastRevealedTotal` over time can infer the sum of accepted contributions in any window between reveals. They cannot attribute that sum to specific users.

## References

- FHEVM Solidity guides: https://docs.zama.org/protocol/solidity-guides
- v0.9 oracle removal migration: https://docs.zama.org/protocol/solidity-guides/development-guide/migration
- Venice AI privacy doc: https://docs.venice.ai/overview/privacy
- Venice TEE+E2EE models: https://docs.venice.ai/overview/guides/tee-e2ee-models
- ERC-7984 confidential token standard: https://docs.openzeppelin.com/confidential-contracts/token

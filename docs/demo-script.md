# Demo video script — 3 minutes

Recorded by the builder, no AI voice. Beats below; pace each section to 30–45 seconds.

## 0:00 — 0:25 · The problem (one slide or just speaking)

> KYC today is a leak factory. You upload your passport to a vendor, a human reviewer eyeballs it, the image and your extracted attributes sit in a database that eventually leaks. Every protocol that needs to know if you're accredited — or what country you're in — gets the underlying data. It compounds.
>
> This project flips that. The persistent record is encrypted from the moment it lands on-chain. Every consuming protocol checks compliance via FHE comparisons without ever decrypting your attributes.

## 0:25 — 0:50 · Architecture, fast (one slide showing the diagram)

> Three contracts plus one demo consumer. IssuerRegistry is a plain allowlist of approved KYC issuers. AttestationRegistry stores four encrypted attributes per user — jurisdiction, age tier, accreditation tier, sanctions-clear flag — and exposes encrypted compliance-check functions. ComplianceLibrary defines the requirements struct. ConfidentialRWAVault is a demo subscription vault that gates every subscribe via the registry's composite check, using `FHE.select` so non-compliant contributions get silently zeroed.

## 0:50 — 1:35 · Issuer view live demo

(Connect issuer wallet, switch to Issuer tab.)

> I'm a KYC issuer. I drop in a wallet address, upload a passport. I hit Extract. The image goes to Venice AI's vision model under their documented zero-retention policy — no human in the loop, no persistence after inference. Look at the privacy banner: image is held in browser memory only, never touches our backend, and we don't have a backend.
>
> Venice returns the structured fields — jurisdiction, DOB, doc expiry. The frontend derives the age tier locally. I attest the accreditation tier and the sanctions-clear flag manually because those aren't on the passport. I confirm.
>
> Notice — no plaintext attributes get committed. The browser encrypts each attribute client-side via the Zama relayer SDK. The transaction submits four encrypted handles plus an input proof. On-chain, the contract calls `FHE.fromExternal`, stores them as `euint16` and `euint8` and `ebool`, sets ACL so only the user can decrypt their own data.

(Show the tx confirming.)

## 1:35 — 2:15 · Investor view

(Switch to investor wallet, Investor tab.)

> Now I'm the user. I see my attestation: ISSUED, with the issuer address and expiry. The four attributes show as encrypted handles by default. I can hit Decrypt — it does an EIP-712 sign, pulls the cleartext from the relayer. Only I can do this; an outsider trying to decrypt these handles would fail the ACL check.
>
> Below is the open tranche. I subscribe with an amount — say 250 thousand. The frontend encrypts the amount client-side, submits.
>
> What happens on-chain: the vault asks the registry for a composite compliance check — a single `ebool` aggregating sanctions-clear, age-tier-at-least-2, accreditation-at-least-2, jurisdiction-in-EU-UK-US, jurisdiction-not-in-blocklist. Then the vault adds checks of its own: cap not exceeded, amount above min, balance not above per-investor max. ANDs them. Uses `FHE.select` to either commit the new totals or leave the old ones unchanged.
>
> The contract never branches on a decrypted plaintext. The check is fully encrypted. If my compliance fails, my contribution is silently zeroed — and even *which check* failed is encrypted.

(Show balance updating after the tx confirms.)

## 2:15 — 2:45 · Vault operator view

(Switch to operator wallet, Vault Operator tab.)

> Operator side. The encrypted total raised is sitting on-chain — nobody can read it without my action. I hit revealTotal — that calls `FHE.makePubliclyDecryptable` on the current handle and emits an event with the handle.
>
> Now I hit publicDecrypt-and-submit. The frontend uses the relayer SDK to fetch the cleartext, then calls the contract's `submitRevealedTotal` with the cleartext and the KMS proof. The contract verifies via `FHE.checkSignatures` and stores it. Now `lastRevealedTotal` and `trancheFillBps` are public.
>
> Note this is the new v0.11 flow — the Gateway oracle was removed. This is the self-relay public-decryption pattern from the migration page.

## 2:45 — 3:00 · Wrap

> Honest about non-claims: FHE doesn't protect the passport image during the few seconds Venice processes it — the threat model in the README documents that. We use a TEE-capable model and the no-retention policy; full client-side E2EE attestation is the documented next step. Everything else after issuance — every attribute, every balance, every gating decision — is encrypted on-chain.
>
> 63 tests pass. README and threat model are in the repo. Built for the Zama Mainnet Season 2 Builder Track.

---

## Recording checklist

- [ ] Mac Recorder or Loom, 1440×900 viewport
- [ ] Wallet pre-loaded with Sepolia ETH on issuer + investor + operator addresses
- [ ] Sample passport image staged (use a deliberately fake one — generated test image, NOT a real document)
- [ ] Venice API key already saved in localStorage so you don't burn time pasting it
- [ ] Issuer pre-approved in IssuerRegistry so the issuer view shows APPROVED ISSUER
- [ ] Vault deployed with the EU+UK+US allowlist and CN+RU blocklist
- [ ] No notifications, browser tabs minimal, devtools closed
- [ ] One unedited take if possible — judges value rawness over polish

## Things to highlight on screen

- The encrypted-attribute handles before and after Decrypt
- The privacy banner on the Issuer view
- The Tx hash from Etherscan after each on-chain action
- The fact that the Vault Operator view shows `pendingRevealHandle` and then `lastRevealedTotal` updating

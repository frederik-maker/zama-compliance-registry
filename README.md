# Confidential Compliance Registry

Reusable on-chain primitive for KYC-attribute-based access control using Zama FHE. Verified attributes — jurisdiction, age tier, accreditation tier, sanctions-clear flag — are stored encrypted on-chain. Consuming protocols check compliance via FHE comparisons without ever decrypting user attributes. Includes a demo consumer (a confidential RWA subscription vault) gated end-to-end on encrypted compliance checks.

Submission for the [Zama Developer Program — Mainnet Season 2, Builder Track](https://www.zama.ai/programs/developer-program).

**Live demo:** https://encrypted-kyc-demo-production.up.railway.app — connect a wallet, switch to Sepolia, walk through Get verified → My KYC → Demo app.

---

## Why this exists

KYC today is a leak factory. The status-quo flow is: passport uploaded to a vendor → human reviewer sees it → image and extracted attributes persist in databases that eventually leak. Every consuming protocol that needs to gate on "is this user accredited" or "what jurisdiction are they in" gets the underlying data, multiplying the surface.

This registry inverts that. The persistent record is encrypted from the moment it lands on-chain, and consuming protocols compose compliance checks via FHE without ever seeing a plaintext attribute.

## Privacy story (and what it does **not** claim)

- Issuance uses a **no-retention vision model** ([Venice AI](https://docs.venice.ai/overview/privacy)) for passport attribute extraction, with no human reviewer in the loop. Image lives in browser memory for the duration of the inference call (seconds), then is discarded.
- Derived attributes are **encrypted client-side** with the Zama relayer SDK and committed on-chain via `FHE.fromExternal` + input proof.
- Persistent on-chain state for every attribute is **encrypted** (`euint8`, `euint16`, `ebool`). Only the user holds decrypt rights on their own data.
- Consuming protocols receive **only the result of compliance comparisons** as an `ebool`, never the underlying attributes. They use `FHE.select` to gate logic without decrypting.
- The vault aggregate (total raised) is decrypted only when the operator explicitly publishes via the new v0.11 self-relay public-decryption flow.

**What FHE does NOT solve in this design:** the passport image during the few seconds it's processed by Venice's TEE-capable model. We rely on Venice's documented zero-retention policy and TEE attestation; full client-side E2EE encryption against the model enclave is documented as a follow-up. The legal privacy policy is generic SaaS boilerplate; the strong "no retention" claim lives in the developer docs. There is no third-party audit of Venice's claims. We trust the architecture, not a SOC 2 report.

## Architecture

```mermaid
flowchart LR
    subgraph Issuer["Issuer browser (no backend)"]
      I[Passport image\nin memory]
      VAI[Venice AI\nzero-retention\nvision inference]
      ENC[fhevmjs\nclient-side encryption]
      I --> VAI --> ENC
    end

    subgraph OnChain["FHEVM (Sepolia)"]
      IR[IssuerRegistry\nplaintext allowlist]
      AR["AttestationRegistry\neuint8 / euint16 / ebool\nper-user attributes"]
      CL[ComplianceLibrary\nrequirements struct]
      VAULT["ConfidentialRWAVault\nencrypted balance + total\nFHE.select gating"]
      IR --> AR
      AR --> VAULT
      CL -. types .-> AR
      CL -. types .-> VAULT
    end

    subgraph User["Investor browser"]
      UDEC[User-decrypt\nown attributes\nvia EIP-712]
      USUB[Subscribe\nencrypted amount]
    end

    ENC --> AR
    AR -. "ACL allow(user)" .-> UDEC
    USUB --> VAULT

    subgraph Operator["Operator browser"]
      REVEAL["1. revealTotal()\nmakePubliclyDecryptable"]
      PDEC[2. publicDecrypt\nrelayer SDK]
      POST["3. submitRevealedTotal\ncheckSignatures verify"]
      REVEAL --> PDEC --> POST
    end
    VAULT --> REVEAL
    POST --> VAULT
```

Three core contracts plus one demo consumer, all in [packages/contracts/contracts](packages/contracts/contracts):

- **[IssuerRegistry.sol](packages/contracts/contracts/IssuerRegistry.sol)** — admin-controlled allowlist of approved KYC issuers. Standard OpenZeppelin `AccessControl` with separable `ISSUER_ADMIN_ROLE` for ops/multisig separation. Plaintext (issuer identity is non-confidential by design).
- **[AttestationRegistry.sol](packages/contracts/contracts/AttestationRegistry.sol)** — the core FHE contract. Stores encrypted per-user attributes and exposes per-attribute encrypted compliance checks. ACL: only the user has decrypt rights on raw attributes; consumers receive `allow` only on result `ebool`s, never on the underlying handles.
- **[ComplianceLibrary.sol](packages/contracts/contracts/ComplianceLibrary.sol)** — defines the `ComplianceRequirements` struct and pure helpers. Per-attribute checks live on `AttestationRegistry` (not in the library) because FHEVM v0.11's single `allow` primitive forces comparisons to execute where the handles are stored, to enforce the privacy property.
- **[ConfidentialRWAVault.sol](packages/contracts/contracts/ConfidentialRWAVault.sol)** — demo consumer. Encrypted per-investor balances + encrypted total raised. `subscribe()` builds an encrypted accept/reject `ebool` from cap, min/max, and the registry's composite compliance check, then commits with `FHE.select` so non-compliant or over-cap contributions are silently zeroed. Reveal uses the new self-relay public-decryption flow (`makePubliclyDecryptable` → off-chain `publicDecrypt` → `checkSignatures` post-back).

## Stack

Pinned versions (verified against current Zama docs and npm as of 2026-04-26):

| Package | Version |
|---|---|
| `@fhevm/solidity` | 0.11.1 |
| `@fhevm/hardhat-plugin` | 0.4.2 |
| `@fhevm/mock-utils` | 0.4.2 |
| `@zama-fhe/relayer-sdk` | 0.4.1 |
| `@openzeppelin/confidential-contracts` | 0.4.0 |
| `@openzeppelin/contracts` | 5.x |
| Solidity | 0.8.27 (`evmVersion: cancun`, `viaIR: true`) |
| Hardhat | 2.28.x |
| Frontend | Vite 5 + React 18 + TypeScript 5 + Tailwind 3 |
| Vision inference | Venice AI `qwen3-vl-235b-a22b` (E2EE upgrade path: `e2ee-qwen3-vl-30b-a3b-p`) |

## Layout

```
zama-compliance-registry/
├── packages/
│   ├── contracts/                  Hardhat — FHEVM contracts + tests + deploy
│   │   ├── contracts/
│   │   │   ├── IssuerRegistry.sol
│   │   │   ├── AttestationRegistry.sol
│   │   │   ├── ComplianceLibrary.sol
│   │   │   ├── ConfidentialRWAVault.sol
│   │   │   └── test/ComplianceProbe.sol      (test-only consumer harness)
│   │   ├── test/                   63 tests covering issuance, ACL, expiry,
│   │   │                            revocation, all compliance checks, the
│   │   │                            composite, vault gating + cap + reveal flow
│   │   └── deploy/                 hardhat-deploy ordered scripts
│   └── frontend/                   Vite + React + TS + Tailwind
│       └── src/
│           ├── views/              Investor / Issuer / VaultOperator
│           ├── lib/                fhevm, venice, contracts, wallet, abis
│           └── components/
└── docs/
    ├── architecture.md
    ├── threat-model.md
    └── demo-script.md
```

## Setup

Requires Node ≥ 20, pnpm ≥ 9.

```bash
git clone <repo>
cd zama-compliance-registry
pnpm install
```

### Run contract tests

```bash
cd packages/contracts
pnpm test
# 63 passing
```

### Deploy to Sepolia

```bash
cd packages/contracts
pnpm hardhat vars set MNEMONIC          # 12-word seed for deployer wallet
pnpm hardhat vars set INFURA_API_KEY    # any Sepolia RPC works; Infura is the default
pnpm hardhat vars set ETHERSCAN_API_KEY # for verification

pnpm deploy:sepolia
# Deploys IssuerRegistry → AttestationRegistry → ConfidentialRWAVault
# Addresses are saved under deployments/sepolia/

pnpm verify:sepolia <address>           # optional Etherscan verification
```

Then sync the deployed addresses into the frontend:

```bash
cd ../frontend
pnpm sync-addresses
pnpm dev
# http://localhost:5173 (or 5174 if 5173 is taken)
```

The frontend reads addresses from `src/lib/addresses.ts` — overwritten by the sync script.

### Approve an issuer (post-deploy admin task)

```bash
cd packages/contracts
pnpm hardhat console --network sepolia
> const ir = await ethers.getContractAt("IssuerRegistry", "<address>")
> await ir.addIssuer("<issuerAddr>", "Acme KYC", 840, 365)
```

### Configure Venice for the issuer view

The issuer view stores the Venice API key in browser localStorage only — it's never sent to any of our infrastructure (we have none). Get a key from [venice.ai](https://venice.ai). Pro accounts get a $10 API credit on upgrade.

## Deployed addresses (Sepolia)

| Contract | Address | Etherscan |
|---|---|---|
| IssuerRegistry | `0x55086f2dc265656C7457555e9F24f92B7A9Ea6Ed` | [view](https://sepolia.etherscan.io/address/0x55086f2dc265656C7457555e9F24f92B7A9Ea6Ed) |
| AttestationRegistry | `0x2465e814BDCc6C1cAcf660664b54a9A8fdB8ad95` | [view](https://sepolia.etherscan.io/address/0x2465e814BDCc6C1cAcf660664b54a9A8fdB8ad95) |
| ConfidentialRWAVault | `0x2f62008913874b99b8f2BA14e4C811f523EABC9e` | [view](https://sepolia.etherscan.io/address/0x2f62008913874b99b8f2BA14e4C811f523EABC9e) |
| MockKYCConsumer (4 mock apps) | `0xc2E81D1EDC1f119BdA58F4ab1f7156C2a2dB96F0` | [view](https://sepolia.etherscan.io/address/0xc2E81D1EDC1f119BdA58F4ab1f7156C2a2dB96F0) |

Default approved issuer: `0xCb5b2D929D34DdcFc746c3cCaE9cfE2374ac8ce3` ("Default Issuer", USA, 365-day validity).
Vault tranche: cap 1,000,000 / min 1,000 / max-per-investor 500,000, allowlist USA/UK/DE/PH, blocklist CN/RU.

### Reading the source on Etherscan (no API key needed)

Pre-flattened single-file source for each contract is in [`packages/contracts/flattened/`](packages/contracts/flattened/). To verify any address via Etherscan's web verifier:

1. `https://sepolia.etherscan.io/verifyContract?a=<address>`
2. **Compiler type:** Solidity (Single file). **Version:** v0.8.27.
3. **Source code:** paste the matching `flattened/<Name>.sol`.
4. **Optimization:** Yes, **runs:** 800. **EVM Version:** cancun. **viaIR:** Yes (under "Other Settings").
5. **bytecodeHash (advanced):** none.
6. **Constructor arguments (ABI-encoded, no `0x`):** see [`packages/contracts/deploy/`](packages/contracts/deploy/) for the literal values used at deploy.

Or use **Solidity (Standard-Json-Input)** with `packages/contracts/artifacts/build-info/<hash>.json` — one upload covers all four contracts. Pick the contract by name in the dropdown after upload.

## Test summary

```
IssuerRegistry        17 passing   constructor, addIssuer, removeIssuer (incl
                                    swap-and-pop index integrity), updateIssuer,
                                    role separation, enumeration
AttestationRegistry   25 passing   issuance, ACL on every encrypted getter, expiry,
                                    revocation (issuer + admin auth), all 5 per-attribute
                                    compliance checks, composite checkAllRequirements
ConfidentialRWAVault  21 passing   construction validations, compliant subscribe path,
                                    silent gating via FHE.select for non-compliant /
                                    over-cap / over-max / below-min, tranche timing,
                                    end-to-end reveal flow (makePubliclyDecryptable →
                                    publicDecrypt → checkSignatures verify)
                      ────────
TOTAL                 63 passing
```

## FHE patterns demonstrated

- `FHE.fromExternal` with input proofs for user-submitted encrypted inputs (issuance and subscribe)
- `FHE.add` / `FHE.le` / `FHE.ge` / `FHE.eq` / `FHE.and` / `FHE.or` / `FHE.not` for compliance composition
- **`FHE.select` for gating logic on encrypted booleans** — the vault never branches on a decrypted plaintext; non-compliant subscriptions are silently zeroed
- `FHE.allow` and `FHE.allowThis` after every operation that produces a reusable ciphertext (single most common bug class)
- `FHE.makePubliclyDecryptable` + `FHE.checkSignatures` for the v0.11 self-relay public-decryption pattern
- ACL designed so consumers receive `allow` only on result `ebool`s, never on underlying attribute handles — composite checks return one `ebool`, intermediate per-attribute checks aren't exposed

## Threat model

See [docs/threat-model.md](docs/threat-model.md) for the full threat model: trust assumptions, what FHE protects vs what it doesn't, comparison to ZK / TEE / permissioned-chain alternatives, and the Venice inference-side trust posture.

## Demo

3-minute walkthrough script: [docs/demo-script.md](docs/demo-script.md). Video link added on submission.

## License

MIT for the contracts and frontend code in this repo. The vendored fhevm-hardhat-template structure derives from Zama's BSD-3-Clause-Clear template — see the original repo for that license.

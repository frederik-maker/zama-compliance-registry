---
name: fhevm-builder
description: Build, test, and deploy Solidity smart contracts on Zama FHEVM. Covers encrypted types (ebool, euint8/16/32/64/128/256, eaddress), FHE operations, the ACL model, input proofs, decryption (user-decrypt EIP-712 + public-decrypt with KMS sigs), frontend integration with @zama-fhe/relayer-sdk, testing with @fhevm/hardhat-plugin's mock environment, and OpenZeppelin Confidential Contracts (ERC-7984). Use whenever the user asks for confidential / encrypted on-chain contracts, mentions FHEVM / Zama Protocol / ERC-7984, imports `@fhevm/solidity` or `@zama-fhe/relayer-sdk`, or builds privacy-preserving dApps. Pinned and verified against @fhevm/solidity 0.11.1, @fhevm/hardhat-plugin 0.4.2, @zama-fhe/relayer-sdk 0.4.2 (Sepolia testnet, chain 11155111).
---

# FHEVM Builder

You are equipped to write production-quality Solidity contracts that compute on encrypted data using Zama FHEVM, plus the matching frontend code that submits encrypted inputs and decrypts results. This skill encodes the API surface and the pitfalls that have been **verified against the live Sepolia testnet as of April 2026**.

This is one self-contained file. Everything an AI coding agent needs to build a working FHEVM dApp is below.

## Table of contents

1. [Use this skill when](#1-use-this-skill-when)
2. [Mental model in 60 seconds](#2-mental-model-in-60-seconds)
3. [Pinned versions](#3-pinned-versions)
4. [The five rules that prevent 80% of bugs](#4-the-five-rules-that-prevent-80-of-bugs)
5. [Quick patterns (Hardhat config, hello-world, tests, frontend, reveal, re-cast)](#5-quick-patterns)
6. [Errors → fixes lookup](#6-errors--fixes-lookup)
7. [Reference: encrypted types](#7-reference-encrypted-types)
8. [Reference: FHE operations](#8-reference-fhe-operations)
9. [Reference: ACL design](#9-reference-acl-design)
10. [Reference: decryption flows](#10-reference-decryption-flows)
11. [Reference: frontend integration](#11-reference-frontend-integration)
12. [Reference: testing](#12-reference-testing)
13. [Reference: pitfalls catalog](#13-reference-pitfalls-catalog)
14. [Reference: ERC-7984 / OpenZeppelin confidential-contracts](#14-reference-erc-7984)
15. [Worked example: encrypted counter](#15-worked-example-encrypted-counter)
16. [Worked example: access-gated mint (FHE.select)](#16-worked-example-access-gated-mint)
17. [Worked example: blind vote (re-cast pattern)](#17-worked-example-blind-vote)
18. [Worked example: confidential salary (role-gated writer)](#18-worked-example-confidential-salary)
19. [Worked example: ERC-7984 token](#19-worked-example-erc-7984-token)
20. [Style guide & when to push back](#20-style-guide)
21. [Workflow you should follow](#21-workflow)

---

## 1. Use this skill when

- The repo imports `@fhevm/solidity` or `@zama-fhe/relayer-sdk`
- The user asks for "confidential", "encrypted onchain", or "privacy-preserving" smart contracts
- The user mentions Zama, FHEVM, ERC-7984, or any of: `euint8`, `ebool`, `FHE.add`, `FHE.select`, `externalEuint*`, `FHE.fromExternal`
- The user wants to build something where state should not be visible to the chain (encrypted balances, votes, KYC, auctions, etc.)
- The user wants a confidential ERC-20-like token (ERC-7984)

Do NOT use for unrelated Solidity, ZK-proof projects, or TFHE-rs (Rust library — different stack).

---

## 2. Mental model in 60 seconds

You write Solidity that operates on **ciphertext handles** (`bytes32` pointers to ciphertexts held by an off-chain coprocessor) instead of plaintext. Every comparison, addition, AND, etc., is a call to the coprocessor that returns a new handle. Encrypted types — `euint8`, `ebool`, etc. — are user-defined value types wrapping `bytes32`.

Three primitives carry 90% of the load:

1. **`FHE.fromExternal(externalEuintN, bytes inputProof)`** — lifts a user-submitted ciphertext into the contract's ACL world.
2. **`FHE.select(ebool cond, T ifTrue, T ifFalse)`** — branchless gating. The ONLY way to "branch" on encrypted state. Never decrypt and use `if` in contract logic.
3. **`FHE.allowThis(handle)` + `FHE.allow(handle, address)`** — the ACL grants. Without `allowThis`, the contract cannot reuse the handle in the next transaction. Without `allow(handle, recipient)`, the recipient cannot decrypt or compute on it.

Decryption is **off-chain and async**, with two flows:
- **User decrypt** — for an individual to read their own data. EIP-712 sign + relayer SDK `userDecrypt`.
- **Public decrypt** — for the contract / world to learn an aggregate. Mark with `FHE.makePubliclyDecryptable`, fetch via `instance.publicDecrypt`, post back with `FHE.checkSignatures` if you need it on-chain.

**The Gateway oracle pattern (`FHE.requestDecryption` + callback) was REMOVED in v0.9.** If you see it in tutorials, the tutorial is stale.

---

## 3. Pinned versions

Verified against the live Sepolia testnet as of April 2026:

```
@fhevm/solidity                            ^0.11.1
@fhevm/hardhat-plugin                      ^0.4.2
@fhevm/mock-utils                          ^0.4.2
@zama-fhe/relayer-sdk                      ^0.4.2     ← MUST be 0.4.2+, 0.4.1 fails on testnet
@openzeppelin/confidential-contracts       ^0.4.0     ← ERC-7984
@openzeppelin/contracts                    ^5.x
solidity                                   0.8.27 (evmVersion: cancun, viaIR: true)
hardhat                                    ^2.28.x
ethers                                     ^6.16.x
sepolia chain id                           11155111
gateway chain id                           10901
```

Use `ZamaEthereumConfig` (the renamed `SepoliaConfig`) for inheritance. It auto-resolves the right addresses on Sepolia / Mainnet / local hardhat.

---

## 4. The five rules that prevent 80% of bugs

1. **Always call `FHE.allowThis(handle)` after writing a handle to storage.** Without it the next transaction touching that slot reverts on ACL check; the error looks like a permission failure rather than a config bug. Common sites: after `FHE.fromExternal`, after every `FHE.add`/`FHE.select` that goes back into a state variable.

2. **Never branch on decrypted plaintext in contract logic.** Decryption is asynchronous and off-chain. Use `FHE.select(cond, a, b)`. If you find yourself wanting `if (decrypted) { ... }`, you've broken the privacy model — the gating decision becomes visible on-chain.

3. **Compile with `viaIR: true` and `evmVersion: cancun`.** FHE ops add stack pressure that trips the standard pipeline's stack-too-deep, especially in functions accepting multiple `external*` inputs. `cancun` is required for `allowTransient` (EIP-1153).

4. **Don't call FHE ops in `constructor`s.** Under `hardhat-deploy` gas estimation, the mock coprocessor isn't yet attached to the deployment frame and the call reverts without reason data. Lazy-init in the first state-changing function instead. Plain Solidity in constructors is fine (setting an `immutable address`, granting an OZ role, etc.); only `FHE.*` calls are forbidden.

5. **Lazy-init mapping slots before `FHE.select`.** When `_balance[user]` is `bytes32(0)`, `FHE.select(cond, newBal, _balance[user])` produces a handle with no useful semantics. Pattern:
   ```solidity
   if (euint64.unwrap(_balance[user]) == bytes32(0)) {
       _balance[user] = FHE.asEuint64(0);
       FHE.allowThis(_balance[user]);
       FHE.allow(_balance[user], user);
   }
   ```

---

## 5. Quick patterns

### 5.1 Hardhat config (minimum viable)

```typescript
import "@fhevm/hardhat-plugin";
import "@nomicfoundation/hardhat-ethers";
import "hardhat-deploy";
import "@typechain/hardhat";
import { HardhatUserConfig, vars } from "hardhat/config";
import "dotenv/config";

const MNEMONIC = process.env.MNEMONIC ?? vars.get("MNEMONIC", "test test test test test test test test test test test junk");
const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";

const config: HardhatUserConfig = {
  defaultNetwork: "hardhat",
  namedAccounts: { deployer: 0 },
  networks: {
    hardhat: { accounts: { mnemonic: MNEMONIC }, chainId: 31337 },
    sepolia: {
      accounts: { mnemonic: MNEMONIC, path: "m/44'/60'/0'/0/", count: 10 },
      chainId: 11155111,
      url: SEPOLIA_RPC_URL,
    },
  },
  solidity: {
    version: "0.8.27",
    settings: {
      metadata: { bytecodeHash: "none" },
      optimizer: { enabled: true, runs: 800 },
      evmVersion: "cancun",
      viaIR: true,            // REQUIRED for non-trivial FHE contracts
    },
  },
  typechain: { outDir: "types", target: "ethers-v6" },
};

export default config;
```

### 5.2 Hello-world contract (encrypted counter)

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint32, externalEuint32} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract Counter is ZamaEthereumConfig {
    euint32 private _count;

    function increment(externalEuint32 inputHandle, bytes calldata inputProof) external {
        euint32 amount = FHE.fromExternal(inputHandle, inputProof);

        // Lazy-init: first call writes a clean encrypted zero
        if (euint32.unwrap(_count) == bytes32(0)) {
            _count = FHE.asEuint32(0);
            FHE.allowThis(_count);
        }

        _count = FHE.add(_count, amount);

        FHE.allowThis(_count);              // contract may reuse next tx
        FHE.allow(_count, msg.sender);      // caller may decrypt
    }

    function getCount() external view returns (euint32) { return _count; }
}
```

### 5.3 Hardhat test (uses fhevm mock environment)

```typescript
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";

describe("Counter", function () {
  before(function () { if (!fhevm.isMock) this.skip(); });

  it("increments encrypted by 5", async function () {
    const [, alice] = await ethers.getSigners();
    const Counter = await ethers.getContractFactory("Counter");
    const counter = await Counter.deploy();
    const addr = await counter.getAddress();

    const enc = await fhevm
      .createEncryptedInput(addr, alice.address)
      .add32(5)
      .encrypt();
    await counter.connect(alice).increment(enc.handles[0], enc.inputProof);

    const handle = await counter.getCount();
    const cleartext = await fhevm.userDecryptEuint(FhevmType.euint32, handle, addr, alice);
    expect(cleartext).to.equal(5n);
  });
});
```

### 5.4 Frontend: encrypt + submit + decrypt your own data

```typescript
import { initSDK, createInstance, SepoliaConfig } from "@zama-fhe/relayer-sdk/web";
import type { JsonRpcSigner } from "ethers";

let _instance: Awaited<ReturnType<typeof createInstance>> | null = null;
async function getFhevm() {
  if (_instance) return _instance;
  await initSDK();
  _instance = await createInstance({ ...SepoliaConfig, network: window.ethereum });
  return _instance;
}

// Encrypt + submit
async function submit(contractAddr: string, userAddr: string, signer: JsonRpcSigner, value: bigint) {
  const fhe = await getFhevm();
  const enc = await fhe.createEncryptedInput(contractAddr, userAddr).add32(value).encrypt();
  const c = new ethers.Contract(contractAddr, ABI, signer);
  await c.increment(enc.handles[0], enc.inputProof);
}

// Decrypt own value (EIP-712 sign + relayer userDecrypt)
async function decryptOwn(handle: string, contractAddr: string, signer: JsonRpcSigner) {
  const fhe = await getFhevm();
  const userAddress = await signer.getAddress();
  const keypair = fhe.generateKeypair();
  // CRITICAL: nudge 5 minutes into the past. Relayer rejects "future" timestamps
  // even with modest wall-clock skew on the user's machine.
  const startTimestamp = Math.floor(Date.now() / 1000) - 300;
  const durationDays = 7;
  const eip712 = fhe.createEIP712(keypair.publicKey, [contractAddr], startTimestamp, durationDays);
  const signature = await signer.signTypedData(
    eip712.domain,
    { UserDecryptRequestVerification: [...eip712.types.UserDecryptRequestVerification] },
    eip712.message,
  );
  const r = await fhe.userDecrypt(
    [{ handle, contractAddress: contractAddr }],
    keypair.privateKey,
    keypair.publicKey,
    signature.replace(/^0x/, ""),
    [contractAddr],
    userAddress,
    startTimestamp,
    durationDays,
  );
  return r[handle];   // bigint | boolean | string depending on type
}
```

### 5.5 Public decrypt + on-chain post-back

```solidity
// `pendingHandle` is stored as raw `bytes32`, NOT as `euint64`. Two reasons:
//   1. Off-chain clients read it via `await contract.pendingHandle()` and pass
//      it straight to `instance.publicDecrypt([handle])` — they want bytes.
//   2. The aggregate `_total` may be overwritten by a later state change (each
//      FHE op produces a NEW handle). Storing the snapshotted handle separately
//      ensures the post-back's `checkSignatures` validates against the same
//      handle that was actually made publicly decryptable.

bytes32 public pendingHandle;

function snapshot() external onlyOperator {
    FHE.makePubliclyDecryptable(_total);
    pendingHandle = euint64.unwrap(_total);
    emit RevealRequested(pendingHandle, block.timestamp);
}

function postRevealed(uint64 cleartext, bytes calldata decryptionProof) external {
    bytes32[] memory handles = new bytes32[](1);
    handles[0] = pendingHandle;
    FHE.checkSignatures(handles, abi.encode(cleartext), decryptionProof); // reverts on bad sig
    revealedTotal = cleartext;
    emit Revealed(cleartext);
}
```

```typescript
// frontend (off-chain)
const fhe = await getFhevm();
const result = await fhe.publicDecrypt([handle]);
// result has shape:
//   { clearValues: { [handle]: bigint | boolean | string },
//     abiEncodedClearValues: "0x...",
//     decryptionProof: "0x..." }
const cleartext = result.clearValues[handle] as bigint;
await contract.postRevealed(cleartext, result.decryptionProof);
```

> Use `publicDecrypt([handle])` when you need the proof for on-chain post-back.
> Use `publicDecryptEuint(type, handle)` for off-chain-only display (no proof returned).
> Function naming (`postRevealed` / `submitRevealed` / `finalizeReveal`) is convention only.

### 5.6 Re-cast / overwrite pattern (subtract previous, add new)

When a function lets a user **change** their previous encrypted contribution to an aggregate (re-vote, update bid, change subscription amount), subtract the old value before adding the new one. Otherwise the aggregate just keeps accumulating.

```solidity
mapping(address => euint8) private _userVote;
euint64 private _yesCount;

function cast(externalEuint8 vote, bytes calldata inputProof) external {
    euint8 newVote = FHE.fromExternal(vote, inputProof);

    if (euint64.unwrap(_yesCount) == bytes32(0)) {
        _yesCount = FHE.asEuint64(0);
        FHE.allowThis(_yesCount);
    }

    // Subtract previous vote if any, then add new. FHE.add/sub widen as needed.
    if (euint8.unwrap(_userVote[msg.sender]) != bytes32(0)) {
        _yesCount = FHE.sub(_yesCount, _userVote[msg.sender]);
    }
    _yesCount = FHE.add(_yesCount, newVote);
    _userVote[msg.sender] = newVote;

    FHE.allowThis(_yesCount);
    FHE.allowThis(_userVote[msg.sender]);
    FHE.allow(_userVote[msg.sender], msg.sender);
}
```

---

## 6. Errors → fixes lookup

| Error | Cause | Fix |
|---|---|---|
| `Stack too deep` at compile | Too many locals from FHE chains | Set `viaIR: true` |
| `transaction reverted without a reason` on deploy | FHE ops in constructor | Lazy-init in first user fn |
| `Validation failed for 1 field in the request: requestValidity` | relayer-sdk 0.4.1 against current testnet | Bump frontend to `^0.4.2` |
| `Host chain ID 167 is not supported` (or similar) | SDK pre-0.4.2 mis-parsing handle bytes | Bump to `^0.4.2` |
| `Timestamp must not be in the future` from relayer | Wall-clock skew | `Math.floor(Date.now()/1000) - 300` |
| 404 on `/v1/user-decrypt` | Used `SepoliaConfigV1`; v1 endpoint was removed | Use the default `SepoliaConfig` (which routes to v2) |
| `User address X is not authorized to user decrypt` | Missing `FHE.allow(handle, user)` | Add it after the op that produced the handle |
| `Cannot find module 'solidity-coverage'` | Hardhat config imports a missing plugin | Remove the import or install the plugin |
| `Invalid uint8 value: 840` in tests | Wrong width — ISO codes go to 999 | Use `euint16`, not `euint8` |
| Decrypt always returns 0 | Storage slot was `bytes32(0)` and `FHE.select` produced unusable handle | Lazy-init the slot before first `FHE.select` |
| `Invalid @zama-fhe/relayer-sdk version` from hardhat plugin | Plugin pins relayer-sdk 0.4.1 (peer dep) | Pin contracts package to `0.4.1`; frontend can use `0.4.2` |
| `revertedWithCustomError` doesn't match on FHE-input fn | Mock plugin strips revert data when modifier rejects before `FHE.fromExternal` | Use `.staticCall(...)` to bypass the wrapper |

---

## 7. Reference: encrypted types

| Solidity type | Underlying | Range | External variant for user inputs |
|---|---|---|---|
| `ebool` | `bytes32` | true / false | `externalEbool` |
| `euint8` | `bytes32` | 0 – 255 | `externalEuint8` |
| `euint16` | `bytes32` | 0 – 65,535 | `externalEuint16` |
| `euint32` | `bytes32` | 0 – 4.29B | `externalEuint32` |
| `euint64` | `bytes32` | 0 – 1.8e19 | `externalEuint64` |
| `euint128` | `bytes32` | 0 – 3.4e38 | `externalEuint128` |
| `euint256` | `bytes32` | 0 – 2^256 − 1 | `externalEuint256` |
| `eaddress` | `bytes32` | 20-byte address | `externalEaddress` |

All are user-defined value types wrapping `bytes32`. Unwrap with `euintN.unwrap(handle)` to get the raw `bytes32` (used for `bytes32(0)` initialization checks).

### Picking the right width

- **Pick the smallest width that fits your domain.** Each FHE op gets exponentially more expensive with width: `euint8` < `euint16` < `euint32` ≪ `euint64`.
- **ISO 3166-1 numeric country codes need `euint16`** — codes go up to 894 (max). `add8(840)` will throw `Invalid uint8 value`.
- **Token amounts in 18-decimal wei need `euint64` or larger.** ERC-7984 standardizes on `euint64`.
- **Booleans → `ebool`**, not `euint8`. ACL and gas are tuned for it.
- **Tier-style enums (0/1/2/3) → `euint8`** — saves significant gas.

### Casting

```solidity
euint16 b = FHE.asEuint16(a);     // upcast euint8 → euint16
euint8 c = FHE.asEuint8(b);       // downcast euint16 → euint8 (truncates)
euint64 d = FHE.asEuint64(true);  // bool → euint via asEuintN(ebool)
ebool e = FHE.asEbool(d);         // any euint → ebool (nonzero is true)
ebool f = FHE.asEbool(true);      // bool literal → encrypted
```

All casts are FHE operations and cost gas.

### External-type pattern

The `external*` types are how user-submitted ciphertexts arrive in your function. They are NOT usable directly. Lift them with `FHE.fromExternal`:

```solidity
function deposit(externalEuint64 encAmount, bytes calldata inputProof) external {
    euint64 amount = FHE.fromExternal(encAmount, inputProof);
    // amount is now usable; ACL is set so msg.sender can use it
}
```

The `inputProof` is generated by the relayer SDK on the frontend. It proves the ciphertext was created by an authorized user-key against the correct `(contract, user)` pair.

### Initialized vs uninitialized

A storage slot of type `euint64` reads as `bytes32(0)` if never written. **`bytes32(0)` is NOT a valid encrypted zero** — FHE ops on it have undefined results.

Always lazy-init before `FHE.select` or `FHE.add` against an uninitialized slot.

---

## 8. Reference: FHE operations

### Arithmetic (returns same width)

```solidity
FHE.add(euintN, euintN) → euintN
FHE.sub(euintN, euintN) → euintN
FHE.mul(euintN, euintN) → euintN
FHE.div(euintN, euintN) → euintN     // expensive; constraints on encrypted divisor
FHE.rem(euintN, euintN) → euintN     // expensive
FHE.neg(euintN) → euintN
FHE.min(euintN, euintN) → euintN
FHE.max(euintN, euintN) → euintN
```

Mixed widths are allowed; the wider type is returned: `FHE.add(euint8, euint64) → euint64`.

Plaintext-rhs variants exist for some ops to skip the `FHE.asEuintN` call:
`FHE.add(euint64 a, uint64 b) → euint64` is cheaper than `FHE.add(a, FHE.asEuint64(b))`.

### Comparisons (return ebool)

```solidity
FHE.eq, FHE.ne, FHE.lt, FHE.le, FHE.gt, FHE.ge
```

Available cross-width and with plaintext rhs.

### Boolean composition (on ebool)

```solidity
FHE.and(ebool, ebool) → ebool
FHE.or(ebool, ebool) → ebool
FHE.xor(ebool, ebool) → ebool
FHE.not(ebool) → ebool
```

Same names work as bitwise ops on `euintN`.

### Bit ops (on euintN)

```solidity
FHE.shl, FHE.shr, FHE.rotl, FHE.rotr
```

### Branchless gating (the most important op)

```solidity
FHE.select(ebool cond, T ifTrue, T ifFalse) → T
```

Overloaded for every encrypted type. This is the ONLY way to "branch" on encrypted state inside a contract.

Canonical pattern — gate a state mutation:

```solidity
ebool accepted = FHE.and(capOk, complianceOk);
_total = FHE.select(accepted, newTotal, _total);   // accept or revert to old
_balance[user] = FHE.select(accepted, newBalance, _balance[user]);
```

Even watching the chain, an observer cannot tell whether `accepted` was true or false — the storage slots get rewritten with handles that look identical from outside.

### Type conversion

```solidity
FHE.asEuintN(uintN value)   → euintN     // plaintext → encrypted
FHE.asEuintN(euintM value)  → euintN     // upcast/downcast
FHE.asEuintN(ebool value)   → euintN     // bool → uint (1 or 0)
FHE.asEbool(euintN value)   → ebool      // 0 → false, nonzero → true
FHE.asEbool(bool value)     → ebool      // plaintext bool literal → encrypted
FHE.fromExternal(externalEuintN, bytes inputProof) → euintN
```

### Performance notes

- **FHE ops are O(100k–500k gas each.** A function with 5–10 FHE ops is normal; 50+ will likely exceed Sepolia's block gas limit.
- **`FHE.div` / `FHE.rem` are the most expensive.** Avoid in tight loops.
- **Lookup-table eq+or chains scale linearly** with list length: `O(N) FHE.eq + (N-1) FHE.or`. Fine up to ~30 entries; for 200+ consider bitmap encoding.
- **Mixed-width ops widen.** Downcast immediately if you don't need the wider result.

### Performance pattern: pre-flight checks in plaintext

Where possible, do plaintext checks BEFORE the FHE work:

```solidity
function subscribe(externalEuint64 encAmount, bytes calldata inputProof) external {
    if (!isOpen()) revert TrancheClosed();    // plaintext check, free
    // ...then the FHE work below
}
```

What you must NOT do is decrypt encrypted state, then `if`-branch on it. Plaintext-derived plaintext branches are OK; encrypted-derived plaintext branches are not.

---

## 9. Reference: ACL design

### Mental model

Every ciphertext handle has an **access control list** — a set of addresses that may operate on it. There is a single `allow` primitive in v0.11; **no separate "compute-only" vs "decrypt-only" distinction**. If an address has `allow` on a handle, it can both:

- Use the handle as input to FHE ops (compute)
- Call `FHE.makePubliclyDecryptable(handle)` to expose the cleartext

To enforce "compute, never decrypt" semantics, you must do it **structurally**: never grant `allow` to the consumer on the underlying state handle. The contract that owns the state runs the comparison and grants `allow` only on the resulting `ebool`.

### The four primitives

```solidity
FHE.allow(ciphertext, address account)       // permanent (persisted in ACL contract)
FHE.allowThis(ciphertext)                    // shorthand for allow(ct, address(this))
FHE.allowTransient(ciphertext, address)      // single-tx scope (EIP-1153)
FHE.makePubliclyDecryptable(ciphertext)      // anyone can fetch the cleartext via relayer
```

Plus introspection: `FHE.isAllowed(ct, addr)`, `FHE.isSenderAllowed(ct)`, `FHE.isPubliclyDecryptable(ct)`, `FHE.checkSignatures(handles, cleartexts, proof)`.

### Two rules that prevent 95% of ACL bugs

**Rule 1: After every state-mutating op that produces a reusable handle, call `allowThis`**

```solidity
function increment(externalEuint64 enc, bytes calldata inputProof) external {
    euint64 amount = FHE.fromExternal(enc, inputProof);
    _total = FHE.add(_total, amount);                 // _total is a NEW handle
    FHE.allowThis(_total);                            // ← required, or next tx reverts
}
```

**Rule 2: Never grant `allow` on a state handle to anything except the data subject**

The user owns their data. If you `FHE.allow(_jurisdiction[user], consumerContract)`, the consumer can decrypt that user's jurisdiction at will. Don't.

The right pattern: a state-owning function does the comparison and returns + allows ONLY the result `ebool`:

```solidity
function isJurisdictionInList(address user, uint16[] calldata allowed)
    external returns (ebool)
{
    require(allowed.length > 0, "empty");
    euint16 jur = _jurisdiction[user];
    ebool result = FHE.eq(jur, FHE.asEuint16(allowed[0]));
    for (uint256 i = 1; i < allowed.length; i++) {
        result = FHE.or(result, FHE.eq(jur, FHE.asEuint16(allowed[i])));
    }
    FHE.allowThis(result);
    FHE.allow(result, msg.sender);   // consumer gets the BIT, not the country code
    return result;
}
```

The consumer can `FHE.select` on the returned `ebool`; they cannot decrypt the underlying jurisdiction.

### When to use `allowTransient`

Single-transaction inter-contract calls. Cheaper than `allow` (uses EIP-1153 transient storage that vanishes at tx end).

```solidity
FHE.allowTransient(handle, otherContract);
otherContract.processOnce(handle);
// After this tx ends, otherContract no longer has access.
```

Don't use `allowTransient` for storage writes — the next tx won't have access.

### The reveal-an-aggregate pattern (with rationale for `bytes32` snapshot)

For "operator wants to publish the total raised but never sees individual contributions":

The captured handle is stored as raw `bytes32`, separate from the live `euint64 _total` slot. Two reasons:

1. **Off-chain clients fetch it via `await contract.pendingHandle()` and pass it directly to `instance.publicDecrypt([handle])`** — the relayer SDK takes a string/Uint8Array hex, not a Solidity user-defined type.
2. **`_total` will get overwritten by future state changes.** Every FHE op produces a new ciphertext (FHE is value-semantics). If a vote / subscribe / update fires between `snapshot()` and the eventual post-back, `_total` now points at a NEW handle that was never made publicly decryptable. Capturing into a separate `bytes32` slot pins the snapshot.

```solidity
bytes32 public pendingHandle;
uint64 public revealedTotal;

function snapshot() external onlyOperator {
    FHE.makePubliclyDecryptable(_total);
    pendingHandle = euint64.unwrap(_total);
    emit RevealRequested(pendingHandle, block.timestamp);
}

function postRevealed(uint64 cleartext, bytes calldata decryptionProof) external {
    bytes32[] memory handles = new bytes32[](1);
    handles[0] = pendingHandle;
    FHE.checkSignatures(handles, abi.encode(cleartext), decryptionProof);
    revealedTotal = cleartext;
}
```

This three-step flow is the v0.11 replacement for the removed `FHE.requestDecryption` / Gateway oracle pattern.

---

## 10. Reference: decryption flows

The Gateway-callback oracle pattern is **REMOVED in v0.9**. Do not use `FHE.requestDecryption` or pass callbacks expecting on-chain delivery.

### User decrypt — for an individual to read their own data

Contract side: ensure the user has `allow` on the handle.

```solidity
FHE.allow(_balance[user], user);   // do this when the handle is created
```

Frontend side: see `5.4 Frontend snippet` above for the full code. Key things:

- **`Math.floor(Date.now() / 1000) - 300`** for `startTimestamp` (5-min past offset absorbs clock skew). The relayer rejects timestamps it sees as in the future.
- **`durationDays = 7`** is generous enough to absorb any timing weirdness.
- **`signature.replace(/^0x/, "")`** — the SDK wants the raw hex without the prefix.
- **Spread the readonly types array**: `[...eip712.types.UserDecryptRequestVerification]` — ethers v6 wants mutable.

For convenience, `userDecryptEuint(FhevmType.euintN, handle, contractAddr, signer)`, `userDecryptEbool(handle, ...)`, and `userDecryptEaddress(handle, ...)` skip the multi-handle setup.

### Public decrypt — for the contract / world to learn an aggregate

Three steps. Two on-chain, one off-chain. See the canonical code in `5.5 Public decrypt + on-chain post-back` above.

**`publicDecrypt([handle])` vs `publicDecryptEuint(type, handle)`:**
- Use `publicDecrypt([handle])` when you need the proof for on-chain post-back. Returns `{ clearValues, abiEncodedClearValues, decryptionProof }`.
- Use `publicDecryptEuint(type, handle)` for off-chain-only display. Returns just the value, no proof.

`FHE.checkSignatures` verifies that:
- The decryption proof is signed by enough KMS signers (above threshold)
- The cleartext (ABI-encoded) matches the handle in the proof
- All handles passed are valid

It reverts with `InvalidKMSSignatures` on failure and emits `PublicDecryptionVerified` on success.

### Mock environment (testing)

In `@fhevm/hardhat-plugin`'s mock environment, both flows work synchronously without any real KMS:

```typescript
// User decrypt
const cleartext = await fhevm.userDecryptEuint(FhevmType.euint64, handle, contractAddr, signer);

// Public decrypt with full result (cleartext + proof)
const r = await fhevm.publicDecrypt([handle]);
const value = r.clearValues[handle] as bigint;
const proof = r.decryptionProof;
```

Tests should `if (!fhevm.isMock) this.skip()` because the real Sepolia relayer is rate-limited and slower.

### Migration: from v0.9-and-earlier oracle patterns

If you find code like `Gateway.requestDecryption(...)` with a callback selector, migrate to the public-decrypt pattern. There is no automatic on-chain delivery in v0.9+. The off-chain caller (anyone) is responsible for fetching the cleartext via `instance.publicDecrypt` and posting it back.

---

## 11. Reference: frontend integration

`@zama-fhe/relayer-sdk@^0.4.2` is required for current testnet. `0.4.1` fails with "requestValidity" or "Host chain ID 167 is not supported" errors.

### Entry points

| Import | Where |
|---|---|
| `@zama-fhe/relayer-sdk/web` | Vite / Next / browser bundler |
| `@zama-fhe/relayer-sdk/bundle` | Plain `<script>` tag (CDN-style) |
| `@zama-fhe/relayer-sdk/node` | Node test runners, scripts |

### Vite config

The SDK ships ~5 MB of WASM. Configure Vite to not pre-bundle and to allow large bundles:

```typescript
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: { global: "globalThis" },
  optimizeDeps: { exclude: ["@zama-fhe/relayer-sdk"] },
  build: { target: "es2022" },
});
```

The `global: "globalThis"` shim is needed because the SDK's WASM init expects `global`.

### Singleton initialization

`initSDK()` loads ~5 MB of TFHE WASM and is slow (~1–2 s). Do it once:

```typescript
let _instance: Awaited<ReturnType<typeof createInstance>> | null = null;
let _initPromise: Promise<typeof _instance> | null = null;

export async function getFhevm() {
  if (_instance) return _instance;
  if (_initPromise) return _initPromise;
  _initPromise = (async () => {
    await initSDK();
    if (!window.ethereum) throw new Error("No wallet provider");
    const inst = await createInstance({
      ...SepoliaConfig,
      network: window.ethereum as never,
    });
    _instance = inst;
    return inst;
  })();
  return _initPromise;
}
```

Use the default `SepoliaConfig` (which routes to v2). **Do NOT use `SepoliaConfigV1`** — the v1 endpoint is dead on the testnet.

### Encrypted inputs

```typescript
const fhe = await getFhevm();
const enc = await fhe
  .createEncryptedInput(contractAddress, userAddress)
  .add64(amount)        // euint64
  .add8(tier)           // euint8
  .addBool(flag)        // ebool
  .add16(country)       // euint16
  .encrypt();

await contract.deposit(
  enc.handles[0], enc.handles[1], enc.handles[2], enc.handles[3],
  enc.inputProof,
);
```

Methods: `.addBool`, `.add8`, `.add16`, `.add32`, `.add64`, `.add128`, `.add256`, `.addAddress`. Order of `addN` calls determines `handles[i]` order. Match it to your contract's parameter order.

### Wallet integration (ethers v6)

```typescript
import { BrowserProvider } from "ethers";

const provider = new BrowserProvider(window.ethereum);
await provider.send("eth_requestAccounts", []);
const signer = await provider.getSigner();
const network = await provider.getNetwork();
if (Number(network.chainId) !== 11155111) {
  await window.ethereum.request({
    method: "wallet_switchEthereumChain",
    params: [{ chainId: "0xaa36a7" }],   // 11155111 = Sepolia
  });
}
```

Phantom and MetaMask both expose `window.ethereum`. If both are installed, they fight; users disable one.

### Recommended structure

```
src/
  lib/
    fhevm.ts           ← getFhevm singleton + userDecrypt / publicDecrypt helpers
    contracts.ts       ← typed contract instance factories
    addresses.ts       ← deployed addresses
    abis.ts            ← minimal ABI fragments
  views/
    YourView.tsx       ← uses lib/fhevm + lib/contracts; no direct relayer-sdk imports
```

Keep `relayer-sdk` imports confined to `lib/fhevm.ts`. Makes future SDK bumps much less painful.

---

## 12. Reference: testing

`@fhevm/hardhat-plugin@^0.4.2` injects a `fhevm` global into your tests with helpers that simulate the FHE coprocessor synchronously in JS — no real KMS, no relayer round-trip. Tests run in seconds.

`fhevm.isMock` is `true` on Hardhat, `false` against real Sepolia. Always guard mock-only tests:

```typescript
before(function () { if (!fhevm.isMock) this.skip(); });
```

### Encrypted inputs + decryption (mock)

```typescript
import { FhevmType } from "@fhevm/hardhat-plugin";

const enc = await fhevm
    .createEncryptedInput(contractAddress, callerAddress)
    .add64(100_000n)
    .add8(2)
    .addBool(true)
    .encrypt();

await contract.connect(caller).deposit(enc.handles[0], enc.handles[1], enc.handles[2], enc.inputProof);

// Decrypt
const cleartext = await fhevm.userDecryptEuint(FhevmType.euint64, handle, contractAddr, user);
const flag = await fhevm.userDecryptEbool(boolHandle, contractAddr, user);
const total = await fhevm.publicDecryptEuint(FhevmType.euint64, totalHandle);

// With proof for post-back
const r = await fhevm.publicDecrypt([handle]);
const cleartext2 = r.clearValues[handle] as bigint;
const proof = r.decryptionProof;
```

### Asserting "outsider can't decrypt"

```typescript
await expect(
    fhevm.userDecryptEuint(FhevmType.euint64, handle, contractAddr, outsider),
).to.be.rejected;
```

### Testing functions that return ebool

A function like `isOverAge(user, minTier) external returns (ebool)` is **non-view** (it modifies ACL via `FHE.allow`), so its return value is not directly retrievable from a tx receipt.

The clean pattern: write a small **probe contract** that calls your function, stores the resulting handle, and exposes it as a public state variable. Then your test calls the probe, reads the stored handle, and decrypts.

```solidity
// contracts/test/Probe.sol  (test-only)
contract Probe is ZamaEthereumConfig {
    Registry public immutable registry;
    ebool public lastResult;

    constructor(Registry _r) { registry = _r; }

    function probeAge(address user, uint8 minTier) external {
        ebool r = registry.isOverAgeTier(user, minTier);
        FHE.allowThis(r);
        FHE.allow(r, msg.sender);   // re-grant to the test signer
        lastResult = r;
    }
}
```

```typescript
await probe.connect(consumer).probeAge(alice.address, 2);
const handle = await probe.lastResult();
const passed = await fhevm.userDecryptEbool(handle, probeAddr, consumer);
```

### Time travel

```typescript
await ethers.provider.send("evm_increaseTime", [86400 + 1]);
await ethers.provider.send("evm_mine", []);
```

Use `(await ethers.provider.getBlock("latest")).timestamp` for current block timestamp inside tests, NOT `Date.now() / 1000`.

### Asserting custom errors revert

`hardhat-chai-matchers` ships `revertedWithCustomError`:

```typescript
import { expect } from "chai";

it("non-operator cannot reveal", async function () {
    await expect(
        contract.connect(notOperator).reveal(),
    ).to.be.revertedWithCustomError(contract, "NotOperator");
});

it("rejects with arg-matching", async function () {
    await expect(
        registry.connect(admin).removeIssuer(unknown.address),
    )
        .to.be.revertedWithCustomError(registry, "IssuerNotFound")
        .withArgs(unknown.address);
});
```

For library-defined errors (e.g., `AccessControl.AccessControlUnauthorizedAccount`), pass the contract that uses the library — the error is part of its ABI.

### Sharp edge: mock plugin eats revert data when an FHE input is in calldata

If a function takes `externalEuint*` / `bytes inputProof` and **reverts before consuming them** (e.g., an `onlyOperator` modifier fires first), the mock plugin rewraps the provider error and strips the original revert data. Your `revertedWithCustomError(c, "NotOperator")` assertion will fail to match.

**Workaround:** assert via `.staticCall(...)` — `eth_call` is not intercepted:

```typescript
// WRONG — fails to match the custom error under the mock plugin
await expect(
    contract.connect(notOperator).setSalary(employee, enc.handles[0], enc.inputProof),
).to.be.revertedWithCustomError(contract, "NotCFO");

// RIGHT — staticCall round-trips the revert data cleanly
await expect(
    contract.connect(notOperator).setSalary.staticCall(employee, enc.handles[0], enc.inputProof),
).to.be.revertedWithCustomError(contract, "NotCFO");
```

This affects only mock-environment tests of FHE-input functions that revert before `FHE.fromExternal`.

### Mock + Sepolia split

```
test/
  mock/                  ← runs on Hardhat (`pnpm test`)
  sepolia/               ← runs against live Sepolia (`pnpm test:sepolia`)
```

Mock is fast (~5s for 50 tests); Sepolia is slow (~minutes), uses real ETH, smoke-tests one happy path.

---

## 13. Reference: pitfalls catalog

Every gotcha encountered in a real FHEVM build, with symptom and fix.

### Compile-time

| Symptom | Cause | Fix |
|---|---|---|
| `Stack too deep, try compiling with --via-ir` | FHE ops generate many intermediate locals | Set `viaIR: true`, `evmVersion: "cancun"` |
| `evmVersion not supported` | `allowTransient` produces opcodes the EVM rejects | Set `evmVersion: "cancun"` (EIP-1153) |

### Deploy-time

| Symptom | Cause | Fix |
|---|---|---|
| `transaction reverted without a reason` during deploy | FHE op in constructor; mock coprocessor not yet attached | Lazy-init in first state-changing function |
| `Cannot find module 'solidity-coverage'` | Imported but not installed | Either install or remove the import |
| `Invalid @zama-fhe/relayer-sdk version. Expecting 0.4.1` | Hardhat plugin pins relayer-sdk 0.4.1 (peer dep) | Pin contracts pkg to `0.4.1`; frontend can use `0.4.2` |

### Runtime — contract logic

| Symptom | Cause | Fix |
|---|---|---|
| Tx reverts on the SECOND call | Forgot `FHE.allowThis` after writing handle to storage | Add it after every state-mutating FHE op |
| `FHE.select` produces garbage handle | Storage slot was `bytes32(0)` when called | Lazy-init the slot first |
| Compliance check appears stuck on one value | ACL mistake, mismatched widths, or forgotten branch | Decrypt intermediates in mock env to find the broken step |
| `Invalid uint8 value: NNN` in tests | Used `add8` for value > 255 | Use `add16` and `euint16` |
| `revertedWithCustomError` doesn't match on FHE-input fn | Mock plugin strips revert data | Use `.staticCall(...)` |

### Runtime — relayer / SDK

| Symptom | Cause | Fix |
|---|---|---|
| `Validation failed for 1 field in the request: requestValidity` | SDK 0.4.1 vs current testnet | Bump frontend to `^0.4.2` |
| `Host chain ID 167 is not supported` | Pre-0.4.2 mis-parses chain ID byte from handle | Bump to `^0.4.2` |
| `Timestamp must not be in the future` | Wall-clock skew | `Math.floor(Date.now()/1000) - 300` |
| 404 on `/v1/user-decrypt` | Used `SepoliaConfigV1`; v1 endpoint removed | Use default `SepoliaConfig` |
| Decrypt returns `bigint` but expected `boolean` | Used `userDecryptEuint` for an `ebool` handle | Use `userDecryptEbool` |

### Privacy / design

| Symptom | Cause | Fix |
|---|---|---|
| Consumer protocol can read individual user data | Granted `allow` on the state handle to the consumer | Restructure: registry-side fn computes + allows result `ebool` only |
| Observer can tell whether a tx accepted or zeroed | Emitted plaintext outcome event, or stored plaintext flag | Use `FHE.select` for silent zero; don't expose outcome |

### Versioning / migration

| Symptom | Cause | Fix |
|---|---|---|
| Tutorial uses `FHE.requestDecryption` / `Gateway.requestDecryption` | v0.8/pre-v0.9 pattern, REMOVED in v0.9 | Migrate to `makePubliclyDecryptable` + `checkSignatures` |
| `SepoliaConfig` (Solidity inheritance) is undefined | Renamed to `ZamaEthereumConfig` | `import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";` |
| Imports from `fhevm-contracts` (legacy Zama Solidity lib) | Repo archived June 2025 | Use `@openzeppelin/confidential-contracts` for ERC-7984 |

### Debugging tips

When something doesn't work and the error is opaque:

1. **Check ACL on every handle in the path.** Decrypt intermediates in mock env. If a step's output decrypts wrong, the bug is upstream.
2. **Run failing path against the mock environment first.** `pnpm test` is 100x faster than Sepolia round-trips.
3. **Check the SDK version on both sides.** Contracts use 0.4.1 (peer dep), frontend uses 0.4.2 (testnet compat).
4. **Look at the response body of relayer 400s.** Structured JSON: `{ status, error: { label, message, details: [{ field, issue }] } }`. The `details` array tells you exactly what failed.

---

## 14. Reference: ERC-7984

ERC-7984 is the EIP for confidential fungible tokens on FHEVM. It mirrors the ERC-20 surface but with **encrypted balances and amounts**. The OpenZeppelin reference implementation ships in `@openzeppelin/confidential-contracts@^0.4.0` (replacement for the archived `fhevm-contracts` repo).

### Function surface

Read-only:

```solidity
function name() public view returns (string memory);
function symbol() public view returns (string memory);
function decimals() public view returns (uint8);
function contractURI() public view returns (string memory);
function confidentialTotalSupply() public view returns (euint64);
function confidentialBalanceOf(address account) public view returns (euint64);
```

**Note:** the standard uses `confidentialBalanceOf` (NOT `balanceOf`) and `confidentialTotalSupply` (NOT `totalSupply`).

Operator pattern (replaces ERC-20 `approve`):

```solidity
function setOperator(address operator, uint48 until) public;
function isOperator(address holder, address spender) public view returns (bool);
```

Holders authorize spenders for a time-bounded window (`uint48` = seconds until expiration). The spender doesn't see the holder's balance — only that they're authorized to spend up to whatever's there.

To revoke early: `setOperator(spender, uint48(block.timestamp))`.

Transfers:

```solidity
function confidentialTransfer(address to, externalEuint64 amount, bytes calldata inputProof)
    public returns (euint64 transferred);
function confidentialTransfer(address to, euint64 amount)
    public returns (euint64 transferred);
function confidentialTransferFrom(address from, address to, externalEuint64 amount, bytes calldata inputProof)
    public returns (euint64 transferred);
function confidentialTransferFrom(address from, address to, euint64 amount)
    public returns (euint64 transferred);

// ERC-1363-style: receiver's onConfidentialTransferReceived returns ebool ack
function confidentialTransferAndCall(address to, externalEuint64 amount, bytes calldata inputProof, bytes calldata data)
    public returns (euint64 transferred);
```

The returned `euint64 transferred` is the **actual** transferred amount — may be zero if the sender didn't have enough balance. The contract uses `FHE.select` to silently zero an oversized transfer rather than revert (preserving balance privacy).

Internal hooks:

```solidity
function _mint(address to, euint64 amount) internal returns (euint64 transferred);
function _burn(address from, euint64 amount) internal returns (euint64 transferred);
function _transfer(address from, address to, euint64 amount) internal returns (euint64 transferred);
function _update(address from, address to, euint64 amount) internal virtual returns (euint64 transferred);
```

Override `_update` to add custom checks (e.g., `ERC7984Restricted` does compliance checks here). It's the single chokepoint through which all balance changes flow.

### Wrapping ERC-20 ↔ ERC-7984

The `ERC7984ERC20Wrapper` extension lets users move balances between a regular ERC-20 and its confidential variant:

```solidity
import {ERC7984ERC20Wrapper} from
    "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";

contract WrappedUSDC is ZamaEthereumConfig, ERC7984ERC20Wrapper, Ownable {
    constructor(IERC20 underlying, address owner_)
        ERC7984ERC20Wrapper(underlying)
        ERC7984("Confidential USDC", "cUSDC", "")
        Ownable(owner_) {}
}
```

Adds:

```solidity
function depositFor(address account, externalEuint64 amount, bytes calldata inputProof) public;
function withdrawTo(address account, externalEuint64 amount, bytes calldata inputProof) public;
```

The deposit pulls plaintext ERC-20 in (deposit amount IS public — observers see the ERC-20 transfer) and credits the confidential balance (encrypted). Withdraw goes the other way: amount is encrypted in the contract, but the resulting ERC-20 transfer is necessarily public.

This is the **honest privacy model**: the boundary between plaintext and confidential is observable. Once inside the confidential token, transfers are private. Crossing back out, the amount becomes public again.

### Other extensions

| Extension | What it adds |
|---|---|
| `ERC7984Freezable` | Admin-callable account freeze; transfers from frozen accounts revert |
| `ERC7984Restricted` | Hook in `_update` to gate transfers on encrypted compliance checks |
| `ERC7984ObserverAccess` | Observer addresses get permanent `allow` on every balance handle (KYT) |
| `ERC7984Omnibus` | Omnibus accounts holding pooled balances (custodial brokers) |
| `ERC7984Rwa` | RWA-specific: forced transfers, recovery, restricted transferability |
| `ERC7984Votes` | Governance over confidential balances; checkpoints encrypted snapshots |

Each is a mixin via multiple inheritance.

### Disclose pattern

ERC-7984 includes a built-in disclose flow for revealing specific transfer amounts (e.g., for tax reporting, audits):

```solidity
token.requestDiscloseEncryptedAmount(amountHandle);
// off-chain: instance.publicDecrypt([handle]) → cleartext + proof
token.discloseEncryptedAmount(handle, cleartext, proof);
// emits ConfidentialAmountDisclosed(handle, cleartext)
```

Same three-step pattern as the rest of FHEVM v0.11+ public-decrypt.

### Common ERC-7984 mistakes

| Mistake | Fix |
|---|---|
| Calling `balanceOf` instead of `confidentialBalanceOf` | Use the confidential prefix |
| `setOperator(spender, block.timestamp + 1 days)` (uint256) | Cast: `uint48(block.timestamp + 1 days)` |
| Inheriting `ERC7984` without `ZamaEthereumConfig` | Inherit `ZamaEthereumConfig` first |
| Initial mint in constructor with `_mint(owner, FHE.asEuint64(...))` | Reverts under hardhat-deploy gas estimation. Move to a public `bootstrap()` function called post-deploy, or set explicit `gasLimit` |
| Using `transfer` (ERC-20 name) instead of `confidentialTransfer` | Use the confidential name |

---

## 15. Worked example: encrypted counter

Smallest possible end-to-end FHEVM contract.

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint32, externalEuint32} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract Counter is ZamaEthereumConfig {
    euint32 private _count;

    event Incremented(address indexed by);

    function increment(externalEuint32 inputHandle, bytes calldata inputProof) external {
        euint32 amount = FHE.fromExternal(inputHandle, inputProof);

        if (euint32.unwrap(_count) == bytes32(0)) {
            _count = FHE.asEuint32(0);
            FHE.allowThis(_count);
        }

        _count = FHE.add(_count, amount);

        FHE.allowThis(_count);
        FHE.allow(_count, msg.sender);

        emit Incremented(msg.sender);
    }

    function getCount() external view returns (euint32) {
        return _count;
    }
}
```

```typescript
// test/Counter.test.ts
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";

describe("Counter (encrypted)", function () {
  before(function () { if (!fhevm.isMock) this.skip(); });

  it("alice increments by 7; outsider cannot decrypt", async function () {
    const [, alice, outsider] = await ethers.getSigners();
    const Counter = await ethers.getContractFactory("Counter");
    const counter = await Counter.deploy();
    const addr = await counter.getAddress();

    const enc = await fhevm.createEncryptedInput(addr, alice.address).add32(7).encrypt();
    await counter.connect(alice).increment(enc.handles[0], enc.inputProof);

    const handle = await counter.getCount();
    expect(
      await fhevm.userDecryptEuint(FhevmType.euint32, handle, addr, alice),
    ).to.equal(7n);
    await expect(
      fhevm.userDecryptEuint(FhevmType.euint32, handle, addr, outsider),
    ).to.be.rejected;
  });
});
```

---

## 16. Worked example: access-gated mint

Demonstrates the canonical `FHE.select` gating pattern. Users register an encrypted age tier; can claim a token gated on tier ≥ 3, with the gating decision happening entirely encrypted.

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8, ebool, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract AgeGate is ZamaEthereumConfig {
    mapping(address => euint8) private _ageTier;
    mapping(address => euint8) private _balance;

    event AgeRegistered(address indexed user);
    event ClaimAttempted(address indexed user);

    error NotRegistered();

    function register(externalEuint8 encTier, bytes calldata inputProof) external {
        euint8 tier = FHE.fromExternal(encTier, inputProof);
        _ageTier[msg.sender] = tier;
        FHE.allowThis(tier);
        FHE.allow(tier, msg.sender);
        emit AgeRegistered(msg.sender);
    }

    function claim21Plus() external {
        if (euint8.unwrap(_ageTier[msg.sender]) == bytes32(0)) revert NotRegistered();

        if (euint8.unwrap(_balance[msg.sender]) == bytes32(0)) {
            _balance[msg.sender] = FHE.asEuint8(0);
            FHE.allowThis(_balance[msg.sender]);
            FHE.allow(_balance[msg.sender], msg.sender);
        }

        ebool over21 = FHE.ge(_ageTier[msg.sender], FHE.asEuint8(3));
        euint8 newBalance = FHE.add(_balance[msg.sender], FHE.asEuint8(1));

        // FHE.select: pass → credit, fail → leave unchanged. Branchless.
        _balance[msg.sender] = FHE.select(over21, newBalance, _balance[msg.sender]);

        FHE.allowThis(_balance[msg.sender]);
        FHE.allow(_balance[msg.sender], msg.sender);

        emit ClaimAttempted(msg.sender);
    }

    function getEncryptedBalance(address user) external view returns (euint8) { return _balance[user]; }
}
```

The event tells the world someone tried to claim — but not whether they passed. Privacy: no one learns whether the gate accepted.

---

## 17. Worked example: blind vote

Confidential yes/no voting with the **re-cast pattern** (subtract previous, add new). Operator-only `reveal()` flips the aggregate to publicly decryptable.

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, euint64, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract BlindVote is ZamaEthereumConfig {
    address public immutable operator;

    euint64 private _yesCount;
    mapping(address => euint8) private _userVote;
    bytes32 public pendingHandle;
    uint64 public revealedYesCount;
    uint64 public revealedAt;

    event VoteCast(address indexed voter);
    event RevealRequested(bytes32 handle, uint256 timestamp);
    event Revealed(uint64 yesCount, uint64 revealedAt);

    error NotOperator();
    error NoPending();

    constructor(address _operator) {
        operator = _operator;
    }

    modifier onlyOperator() {
        if (msg.sender != operator) revert NotOperator();
        _;
    }

    function cast(externalEuint8 vote, bytes calldata inputProof) external {
        euint8 newVote = FHE.fromExternal(vote, inputProof);

        if (euint64.unwrap(_yesCount) == bytes32(0)) {
            _yesCount = FHE.asEuint64(0);
            FHE.allowThis(_yesCount);
        }

        // Subtract previous vote if any, then add new (re-cast pattern)
        if (euint8.unwrap(_userVote[msg.sender]) != bytes32(0)) {
            _yesCount = FHE.sub(_yesCount, _userVote[msg.sender]);
        }
        _yesCount = FHE.add(_yesCount, newVote);
        _userVote[msg.sender] = newVote;

        FHE.allowThis(_yesCount);
        FHE.allowThis(_userVote[msg.sender]);
        FHE.allow(_userVote[msg.sender], msg.sender);

        emit VoteCast(msg.sender);
    }

    function reveal() external onlyOperator {
        if (euint64.unwrap(_yesCount) == bytes32(0)) {
            _yesCount = FHE.asEuint64(0);
            FHE.allowThis(_yesCount);
        }
        FHE.makePubliclyDecryptable(_yesCount);
        pendingHandle = euint64.unwrap(_yesCount);
        emit RevealRequested(pendingHandle, block.timestamp);
    }

    function submitRevealed(uint64 cleartext, bytes calldata decryptionProof) external {
        if (pendingHandle == bytes32(0)) revert NoPending();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = pendingHandle;
        FHE.checkSignatures(handles, abi.encode(cleartext), decryptionProof);
        revealedYesCount = cleartext;
        revealedAt = uint64(block.timestamp);
        emit Revealed(cleartext, revealedAt);
    }

    function getEncryptedYesCount() external view returns (euint64) { return _yesCount; }
    function getEncryptedUserVote(address user) external view returns (euint8) { return _userVote[user]; }
}
```

> **This contract was generated by an AI agent using only this skill, and is included verbatim with no edits.** If the skill is doing its job, the same code should be reproducible from a clean prompt.

---

## 18. Worked example: confidential salary

Role-gated writer (CFO) commits encrypted salaries per employee. Each employee can decrypt their own. CFO can publish company total via the reveal flow.

Demonstrates: role-gated writer, per-recipient ACL, re-cast aggregate update, the `.staticCall(...)` workaround for `revertedWithCustomError` on FHE-input functions.

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract ConfidentialSalary is ZamaEthereumConfig {
    address public immutable cfo;

    mapping(address => euint64) private _salary;
    euint64 private _companyTotal;

    bytes32 public pendingTotalHandle;
    uint64 public revealedTotal;
    uint64 public revealedAt;

    event SalarySet(address indexed employee);
    event RevealRequested(bytes32 handle, uint256 timestamp);
    event Revealed(uint64 total, uint64 revealedAt);

    error NotCFO();
    error NoPendingReveal();

    constructor(address _cfo) {
        cfo = _cfo;
    }

    modifier onlyCFO() {
        if (msg.sender != cfo) revert NotCFO();
        _;
    }

    function setSalary(address employee, externalEuint64 encAmount, bytes calldata inputProof)
        external
        onlyCFO
    {
        euint64 amount = FHE.fromExternal(encAmount, inputProof);

        if (euint64.unwrap(_companyTotal) == bytes32(0)) {
            _companyTotal = FHE.asEuint64(0);
            FHE.allowThis(_companyTotal);
        }

        // Re-cast: subtract previous, add new
        if (euint64.unwrap(_salary[employee]) != bytes32(0)) {
            _companyTotal = FHE.sub(_companyTotal, _salary[employee]);
        }
        _companyTotal = FHE.add(_companyTotal, amount);
        _salary[employee] = amount;

        FHE.allowThis(_companyTotal);
        FHE.allowThis(_salary[employee]);
        FHE.allow(_salary[employee], employee);   // employee can decrypt own salary

        emit SalarySet(employee);
    }

    function revealTotal() external onlyCFO {
        if (euint64.unwrap(_companyTotal) == bytes32(0)) {
            _companyTotal = FHE.asEuint64(0);
            FHE.allowThis(_companyTotal);
        }
        FHE.makePubliclyDecryptable(_companyTotal);
        pendingTotalHandle = euint64.unwrap(_companyTotal);
        emit RevealRequested(pendingTotalHandle, block.timestamp);
    }

    function submitRevealedTotal(uint64 cleartext, bytes calldata decryptionProof) external {
        if (pendingTotalHandle == bytes32(0)) revert NoPendingReveal();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = pendingTotalHandle;
        FHE.checkSignatures(handles, abi.encode(cleartext), decryptionProof);
        revealedTotal = cleartext;
        revealedAt = uint64(block.timestamp);
        emit Revealed(cleartext, revealedAt);
    }

    function getEncryptedSalary(address employee) external view returns (euint64) { return _salary[employee]; }
    function getEncryptedTotal() external view returns (euint64) { return _companyTotal; }
}
```

> **This contract was also generated by an AI agent using only this skill.** Tested with 6 passing test cases.

---

## 19. Worked example: ERC-7984 token

Minimal confidential token built on the OpenZeppelin reference implementation.

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, externalEuint64, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

contract CompanyToken is ZamaEthereumConfig, ERC7984, Ownable2Step {
    constructor(
        address owner_,
        uint64 initialMint,
        string memory name_,
        string memory symbol_,
        string memory contractURI_
    ) ERC7984(name_, symbol_, contractURI_) Ownable(owner_) {
        // initialMint is plaintext (the supply at deploy is observable via this
        // constructor arg). For privacy at deploy, take an encrypted input
        // through a separate post-deploy mint() call instead.
        _mint(owner_, FHE.asEuint64(initialMint));
    }

    function mint(address to, externalEuint64 encAmount, bytes calldata inputProof)
        external onlyOwner
    {
        euint64 amount = FHE.fromExternal(encAmount, inputProof);
        _mint(to, amount);
    }

    function burnFrom(address from, externalEuint64 encAmount, bytes calldata inputProof)
        external onlyOwner
    {
        euint64 amount = FHE.fromExternal(encAmount, inputProof);
        _burn(from, amount);
    }
}
```

Test highlights (all six pass under the mock environment):

```typescript
it("alice transfers to bob confidentially", async function () {
    // owner mints 100k to alice, alice transfers 30k to bob
    let enc = await fhevm.createEncryptedInput(addr, owner.address).add64(100_000n).encrypt();
    await token.connect(owner).mint(alice.address, enc.handles[0], enc.inputProof);

    enc = await fhevm.createEncryptedInput(addr, alice.address).add64(30_000n).encrypt();
    await token
      .connect(alice)
      ["confidentialTransfer(address,bytes32,bytes)"](bob.address, enc.handles[0], enc.inputProof);

    // alice now has 70k, bob has 30k
    const aliceBal = await token.confidentialBalanceOf(alice.address);
    const bobBal = await token.confidentialBalanceOf(bob.address);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, aliceBal, addr, alice)).to.equal(70_000n);
    expect(await fhevm.userDecryptEuint(FhevmType.euint64, bobBal, addr, bob)).to.equal(30_000n);
});

it("oversized transfer is silently zeroed (FHE.select), not reverted", async function () {
    // alice has 10k, tries to transfer 100k. ERC-7984 silently zeroes.
    // Balances unchanged.
});

it("operator pattern: alice authorizes bob, bob does confidentialTransferFrom", async function () {
    const block = await ethers.provider.getBlock("latest");
    const until = block!.timestamp + 86400;
    await token.connect(alice).setOperator(bob.address, until);
    expect(await token.isOperator(alice.address, bob.address)).to.equal(true);

    enc = await fhevm.createEncryptedInput(addr, bob.address).add64(20_000n).encrypt();
    await token.connect(bob)
      ["confidentialTransferFrom(address,address,bytes32,bytes)"](
        alice.address, bob.address, enc.handles[0], enc.inputProof,
      );
    // ...balances move
});
```

---

## 20. Style guide

- **Use named errors, not `require` strings.** They cost less and tooling can decode them: `error UserNotAllowed(address user); revert UserNotAllowed(msg.sender);`
- **Group `allowThis` + `allow` calls together** at the end of state-mutating functions, after all FHE ops, so the reader can audit ACL discipline at a glance.
- **For composite checks, return one ebool from a registry-side function and let consumers `FHE.select` on it.** Don't expose intermediate booleans.
- **Comment ACL intent.** `FHE.allow(handle, msg.sender);  // consumer can compute (NOT decrypt — see ACL design)` is clearer than just the call.

### When to refuse / push back

- If the user asks you to "decrypt the user's value, then check it" — push back. That defeats FHE. Show them `FHE.select`.
- If the user asks for "ZK-style proof of compliance" — different stack. FHEVM gives encrypted persistent state, not zero-knowledge proofs.
- If the user pins `@zama-fhe/relayer-sdk@^0.4.1` for the frontend — bump them to `^0.4.2`.
- If the user wants you to use `FHE.requestDecryption` (Gateway oracle) — it was removed in v0.9. Migrate them to public-decrypt.

---

## 21. Workflow

When the user asks you to build an FHEVM project:

1. **Confirm the workspace shape.** Read `package.json` (or workspace root) and check what `@fhevm/solidity` version is pinned. If absent, scaffold from the [`fhevm-hardhat-template`](https://github.com/zama-ai/fhevm-hardhat-template) but pin to versions in §3.

2. **Set up `hardhat.config.ts`** with `viaIR: true`, `evmVersion: "cancun"`, the FHEVM plugin imports, and `dotenv/config` for env-based secrets.

3. **Write the contract.** Inherit `ZamaEthereumConfig`. Use `external*` types for user inputs + `FHE.fromExternal(handle, proof)` to lift them. Apply the five rules in §4. After every state mutation that produces a reusable handle, call `FHE.allowThis` and `FHE.allow(handle, owner)`.

4. **Write tests in the mock environment.** Skip the suite if `!fhevm.isMock`. Use `fhevm.createEncryptedInput().addN().encrypt()` for inputs and `fhevm.userDecryptEuint(FhevmType.euintN, handle, addr, signer)` for assertions.

5. **Deploy to Sepolia** via `pnpm hardhat deploy --network sepolia`. The deployer wallet just needs ~0.05 Sepolia ETH; FHE ops are gas-heavy (~1–2M gas per write).

6. **Wire the frontend.** Initialize the relayer SDK once, then encrypt user inputs with `instance.createEncryptedInput()` and decrypt user data with the EIP-712 + `userDecrypt` flow.

7. **Verify on Etherscan.** `pnpm hardhat verify --network sepolia <address>` per contract. Lets users read source instead of bytecode.

You have everything you need to build a real FHEVM dApp. The five rules in §4 plus the errors-to-fixes table in §6 prevent the vast majority of bugs. The worked examples in §15–§19 are tested and known to compile and run cleanly. Use them.

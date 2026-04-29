import { initSDK, createInstance, SepoliaConfig } from "@zama-fhe/relayer-sdk/web";
import type { FhevmInstance } from "@zama-fhe/relayer-sdk/web";
import type { JsonRpcSigner } from "ethers";

let instance: FhevmInstance | null = null;
let initPromise: Promise<FhevmInstance> | null = null;

export async function getFhevm(): Promise<FhevmInstance> {
  if (instance) return instance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    await initSDK();
    if (!window.ethereum) throw new Error("No wallet provider — connect first");
    const inst = await createInstance({
      ...SepoliaConfig,
      network: window.ethereum as never,
    });
    instance = inst;
    return inst;
  })();
  return initPromise;
}

// Decryption helpers wrapped so views don't re-derive the EIP-712 dance.
export async function userDecrypt(
  inst: FhevmInstance,
  handles: { handle: string; contractAddress: string }[],
  signer: JsonRpcSigner,
): Promise<Record<string, bigint | boolean | string>> {
  const userAddress = await signer.getAddress();
  const keypair = inst.generateKeypair();
  // Relayer rejects "future" timestamps with even modest clock skew, so
  // start 5 minutes in the past and use a 7-day window.
  const startTimestamp = Math.floor(Date.now() / 1000) - 300;
  const durationDays = 7;
  const contractAddresses = Array.from(new Set(handles.map((h) => h.contractAddress)));

  const eip712 = inst.createEIP712(
    keypair.publicKey,
    contractAddresses,
    startTimestamp,
    durationDays,
  );
  const signature = await signer.signTypedData(
    eip712.domain as never,
    {
      UserDecryptRequestVerification: [
        ...eip712.types.UserDecryptRequestVerification,
      ],
    },
    eip712.message,
  );

  return inst.userDecrypt(
    handles.map((h) => ({ handle: h.handle, contractAddress: h.contractAddress })),
    keypair.privateKey,
    keypair.publicKey,
    signature.replace("0x", ""),
    contractAddresses,
    userAddress,
    startTimestamp,
    durationDays,
  );
}

export async function publicDecrypt(
  inst: FhevmInstance,
  handles: string[],
): Promise<{
  clearValues: Record<string, bigint | boolean | string>;
  abiEncodedClearValues: string;
  decryptionProof: string;
}> {
  const r = await inst.publicDecrypt(handles);
  return {
    clearValues: r.clearValues,
    abiEncodedClearValues: r.abiEncodedClearValues,
    decryptionProof: r.decryptionProof,
  };
}

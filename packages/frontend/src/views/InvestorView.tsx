import { useEffect, useState } from "react";
import { BigStat, MetricRow, Panel } from "../components/Panel";
import { EncryptedField } from "../components/EncryptedField";
import { SharePanel } from "../components/SharePanel";
import { attestationRegistry, vault } from "../lib/contracts";
import { ADDRESSES, SEPOLIA_CHAIN_ID, allDeployed, isDeployed } from "../lib/addresses";
import { fmtAddr, fmtBps, fmtDate, fmtNum } from "../lib/format";
import { isoCode, isoName } from "../lib/iso";
import { getFhevm, userDecrypt } from "../lib/fhevm";

type WalletShape = {
  signer: import("ethers").JsonRpcSigner | null;
  address: string | null;
  chainId: number | null;
};

export function InvestorView({ wallet }: { wallet: WalletShape }) {
  const [hasAttestation, setHasAttestation] = useState<boolean | null>(null);
  const [publicData, setPublicData] = useState<{
    issuer: string;
    issuedAt: bigint;
    expiresAt: bigint;
  } | null>(null);
  const [encJur, setEncJur] = useState<string | null>(null);
  const [encAge, setEncAge] = useState<string | null>(null);
  const [encAccred, setEncAccred] = useState<string | null>(null);
  const [encSanct, setEncSanct] = useState<string | null>(null);

  const [vaultMeta, setVaultMeta] = useState<{
    name: string;
    cap: bigint;
    min: bigint;
    max: bigint;
    isOpen: boolean;
    fillBps: number;
    lastRevealedTotal: bigint;
    lastRevealedAt: bigint;
    uniqueAttempters: bigint;
  } | null>(null);
  const [encBalance, setEncBalance] = useState<string | null>(null);
  const [subAmount, setSubAmount] = useState("10000");
  const [subStatus, setSubStatus] = useState<string | null>(null);

  const refresh = async () => {
    if (!wallet.signer || !wallet.address || !allDeployed()) return;
    try {
      const att = attestationRegistry(wallet.signer);
      const v = vault(wallet.signer);
      const valid = await att.hasValidAttestation(wallet.address);
      setHasAttestation(valid);
      if (valid) {
        const p = await att.getPublicData(wallet.address);
        setPublicData({
          issuer: p.issuer,
          issuedAt: p.issuedAt,
          expiresAt: p.expiresAt,
        });
        setEncJur(await att.getEncryptedJurisdiction(wallet.address));
        setEncAge(await att.getEncryptedAgeTier(wallet.address));
        setEncAccred(await att.getEncryptedAccreditationTier(wallet.address));
        setEncSanct(await att.getEncryptedSanctionsClear(wallet.address));
      }
    } catch (e) {
      console.error("InvestorView attestation refresh failed:", e);
    }
    try {
      const v = vault(wallet.signer);
      const [name, cap, min, max, isOpen, fillBps, lastRevealedTotal, lastRevealedAt, uniqueAttempters] =
        await Promise.all([
          v.trancheName(),
          v.cap(),
          v.minPerInvestor(),
          v.maxPerInvestor(),
          v.isOpen(),
          v.trancheFillBps(),
          v.lastRevealedTotal(),
          v.lastRevealedAt(),
          v.uniqueAttempters(),
        ]);
      setVaultMeta({
        name,
        cap,
        min,
        max,
        isOpen,
        fillBps: Number(fillBps),
        lastRevealedTotal,
        lastRevealedAt,
        uniqueAttempters,
      });
      setEncBalance(await v.getEncryptedBalance(wallet.address));
    } catch (e) {
      console.error("InvestorView vault refresh failed:", e);
    }
  };

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet.signer, wallet.address]);

  const subscribe = async () => {
    if (!wallet.signer || !wallet.address) return;
    setSubStatus("Encrypting amount in your browser…");
    try {
      const fhe = await getFhevm();
      const enc = await fhe
        .createEncryptedInput(ADDRESSES.ConfidentialRWAVault, wallet.address)
        .add64(BigInt(subAmount))
        .encrypt();
      setSubStatus("Submitting onchain…");
      const v = vault(wallet.signer);
      const tx = await v.subscribe(enc.handles[0], enc.inputProof);
      setSubStatus(`Tx ${tx.hash.slice(0, 10)}… mining`);
      await tx.wait();
      setSubStatus("Done. Compliance check ran encrypted onchain.");
      void refresh();
    } catch (e) {
      setSubStatus(`Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const decryptU = async (handle: string): Promise<bigint> => {
    if (!wallet.signer) throw new Error("No signer");
    const fhe = await getFhevm();
    const r = await userDecrypt(
      fhe,
      [{ handle, contractAddress: ADDRESSES.AttestationRegistry }],
      wallet.signer,
    );
    return r[handle] as bigint;
  };

  const decryptB = async (handle: string): Promise<boolean> => {
    if (!wallet.signer) throw new Error("No signer");
    const fhe = await getFhevm();
    const r = await userDecrypt(
      fhe,
      [{ handle, contractAddress: ADDRESSES.AttestationRegistry }],
      wallet.signer,
    );
    return r[handle] as boolean;
  };

  const decryptVaultBal = async (handle: string): Promise<bigint> => {
    if (!wallet.signer) throw new Error("No signer");
    const fhe = await getFhevm();
    const r = await userDecrypt(
      fhe,
      [{ handle, contractAddress: ADDRESSES.ConfidentialRWAVault }],
      wallet.signer,
    );
    return r[handle] as bigint;
  };

  if (!wallet.address) {
    return (
      <div className="hero-card p-12 text-center">
        <div className="text-3xl font-semibold text-ink-900 mb-3 tracking-tight">
          Your KYC, encrypted on-chain.
        </div>
        <div className="text-base text-ink-600 max-w-xl mx-auto mb-6">
          Get verified once. Apps you use can check your eligibility without ever
          seeing your jurisdiction, age, accreditation, or sanctions status.
          Only you can decrypt your own data.
        </div>
        <div className="text-sm text-ink-500">Connect a wallet to start.</div>
      </div>
    );
  }

  if (wallet.chainId !== SEPOLIA_CHAIN_ID) {
    return (
      <div className="hero-card p-10 text-center border-warn/30 bg-warn-soft/40">
        <div className="text-warn-deep font-semibold text-lg mb-2">
          Wrong network
        </div>
        <div className="text-sm text-ink-600 mb-4">
          The contracts live on Sepolia. Click "Switch to Sepolia" in the top right.
        </div>
      </div>
    );
  }

  if (hasAttestation === false) {
    return (
      <div className="hero-card p-10">
        <div className="text-2xl font-semibold mb-2 tracking-tight">
          You don't have a KYC attestation yet.
        </div>
        <div className="text-base text-ink-600 mb-5 max-w-xl">
          Click <strong className="text-accent">Get verified</strong> in the top
          nav. Upload a passport (any test image works for the demo). Venice AI
          extracts the fields under their no-retention policy. Only the encrypted
          attributes get committed onchain.
        </div>
        <div className="num text-[11px] text-ink-500 bg-ink-50 px-3 py-2 rounded border border-line">
          your wallet: {wallet.address}
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-12 gap-5">
      <div className="col-span-12">
        <div className="hero-card px-6 py-5 flex items-center justify-between bg-gradient-to-r from-verified-soft/60 to-encrypted-soft/40">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="pill-good">VERIFIED</span>
              <span className="text-xs text-ink-500">
                expires {publicData ? fmtDate(publicData.expiresAt) : "—"}
              </span>
            </div>
            <div className="text-xl font-semibold tracking-tight">
              You're KYC'd. Apps can verify your eligibility without seeing your data.
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] text-ink-500 uppercase tracking-wider">Issued by</div>
            <div className="num text-sm text-ink-700">
              {fmtAddr(publicData?.issuer)}
            </div>
            <div className="num text-[11px] text-ink-500 mt-0.5">
              {publicData ? fmtDate(publicData.issuedAt) : "—"}
            </div>
          </div>
        </div>
      </div>

      <div className="col-span-12">
        <Panel
          title="Your encrypted attributes"
          description="Stored on-chain as ciphertexts. Only your wallet can decrypt them — try clicking Decrypt on any field."
        >
          <EncryptedField
            label="Country"
            encryptedHandle={encJur}
            pill={<span className="pill-encrypted">euint16</span>}
            onDecrypt={() => decryptU(encJur!)}
            format={(v) => `${isoCode(Number(v))} · ${isoName(Number(v))}`}
          />
          <EncryptedField
            label="Age tier"
            encryptedHandle={encAge}
            pill={<span className="pill-encrypted">euint8</span>}
            onDecrypt={() => decryptU(encAge!)}
            format={(v) =>
              ["under 18", "18–21", "21+", "accredited age"][Number(v)] ?? `tier ${v}`
            }
          />
          <EncryptedField
            label="Accreditation"
            encryptedHandle={encAccred}
            pill={<span className="pill-encrypted">euint8</span>}
            onDecrypt={() => decryptU(encAccred!)}
            format={(v) =>
              ["none", "retail", "accredited", "qualified institutional"][Number(v)] ??
              `tier ${v}`
            }
          />
          <EncryptedField
            label="Sanctions check"
            encryptedHandle={encSanct}
            pill={<span className="pill-encrypted">ebool</span>}
            onDecrypt={() => decryptB(encSanct!)}
            format={(v) => (v ? "clear" : "flagged")}
          />
        </Panel>
      </div>

      <div className="col-span-12">
        <SharePanel wallet={wallet} />
      </div>

      <div className="col-span-12">
        <div className="rounded-lg border border-line bg-ink-50 px-5 py-4 flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-ink-900 mb-0.5">
              Want to see the gating happen on a real purchase?
            </div>
            <div className="text-xs text-ink-600">
              The <strong className="text-accent">Demo app</strong> tab shows the
              full <code className="text-encrypted-deep text-[11px]">FHE.select</code>{" "}
              flow with an encrypted-amount buy and silent zeroing.
            </div>
          </div>
          <div className="text-[11px] text-ink-500 num">tab → Demo app</div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { Panel } from "../components/Panel";
import { attestationRegistry, issuerRegistry } from "../lib/contracts";
import { ADDRESSES, SEPOLIA_CHAIN_ID, allDeployed } from "../lib/addresses";
import {
  extractPassport,
  deriveAgeTier,
  fileToDataUrl,
  BUNDLED_VENICE_KEY,
} from "../lib/venice";
import type { ExtractionResult, PassportExtraction } from "../lib/venice";
import { getFhevm } from "../lib/fhevm";
import { isoName } from "../lib/iso";

type WalletShape = {
  signer: import("ethers").JsonRpcSigner | null;
  address: string | null;
  chainId: number | null;
};

export function IssuerView({ wallet }: { wallet: WalletShape }) {
  const [isApproved, setIsApproved] = useState<boolean | null>(null);
  const [issuerMeta, setIssuerMeta] = useState<{
    name: string;
    jurisdictionIso: number;
    defaultValidityDays: number;
  } | null>(null);

  const [veniceKey, setVeniceKey] = useState<string>(
    () => localStorage.getItem("venice_key") ?? BUNDLED_VENICE_KEY ?? "",
  );
  const usingBundledKey =
    veniceKey === BUNDLED_VENICE_KEY && BUNDLED_VENICE_KEY.length > 0;

  const [userAddr, setUserAddr] = useState("");
  useEffect(() => {
    if (!userAddr && wallet.address) setUserAddr(wallet.address);
  }, [wallet.address, userAddr]);

  const [imageData, setImageData] = useState<string | null>(null);
  const [imageMeta, setImageMeta] = useState<{ name: string; sizeKb: number } | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extracted, setExtracted] = useState<ExtractionResult | null>(null);
  const [overrides, setOverrides] = useState<Partial<PassportExtraction>>({});
  const [accredTier, setAccredTier] = useState(2);
  const [sanctionsClear, setSanctionsClear] = useState(true);
  const [validityDays, setValidityDays] = useState(365);
  const [issueStatus, setIssueStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!wallet.signer || !wallet.address || !allDeployed()) return;
    (async () => {
      const ir = issuerRegistry(wallet.signer!);
      const approved = (await ir.isApprovedIssuer(wallet.address!)) as boolean;
      setIsApproved(approved);
      if (approved) {
        const meta = await ir.getIssuer(wallet.address!);
        setIssuerMeta({
          name: meta.name,
          jurisdictionIso: Number(meta.jurisdictionIso),
          defaultValidityDays: Number(meta.defaultValidityDays),
        });
      }
    })();
  }, [wallet.signer, wallet.address]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageMeta({ name: file.name, sizeKb: Math.round(file.size / 1024) });
    const dataUrl = await fileToDataUrl(file);
    setImageData(dataUrl);
    setExtracted(null);
  };

  const runExtract = async () => {
    if (!imageData || !veniceKey) return;
    setExtracting(true);
    setExtracted(null);
    if (!usingBundledKey) localStorage.setItem("venice_key", veniceKey);
    const result = await extractPassport(veniceKey, imageData);
    setExtracted(result);
    if (result.ok) setOverrides(result.data);
    setExtracting(false);
    setImageData(null);
  };

  const fields = (extracted?.ok
    ? { ...extracted.data, ...overrides }
    : overrides) as PassportExtraction;
  const ageTier = deriveAgeTier(fields.date_of_birth ?? "");
  const isoNum = Number(fields.jurisdiction_iso_numeric ?? 0);

  const issue = async () => {
    if (!wallet.signer || !wallet.address) return;
    if (!userAddr || !userAddr.startsWith("0x")) {
      setIssueStatus("Pick a wallet to verify");
      return;
    }
    if (!isoNum || isoNum > 999) {
      setIssueStatus("Country code looks wrong");
      return;
    }
    setIssueStatus("Encrypting attributes in your browser…");
    try {
      const fhe = await getFhevm();
      const enc = await fhe
        .createEncryptedInput(ADDRESSES.AttestationRegistry, wallet.address)
        .add16(isoNum)
        .add8(ageTier)
        .add8(accredTier)
        .addBool(sanctionsClear)
        .encrypt();
      setIssueStatus("Submitting onchain…");
      const att = attestationRegistry(wallet.signer);
      const tx = await att.issueAttestation(
        userAddr,
        enc.handles[0],
        enc.handles[1],
        enc.handles[2],
        enc.handles[3],
        enc.inputProof,
        validityDays,
      );
      setIssueStatus(`Tx ${tx.hash.slice(0, 10)}… mining`);
      await tx.wait();
      setIssueStatus("Done. Encrypted attestation written onchain. Check 'My KYC'.");
    } catch (e) {
      setIssueStatus(`Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  if (!wallet.address) {
    return (
      <div className="hero-card p-12 text-center">
        <div className="text-2xl font-semibold mb-2 tracking-tight">
          Get verified
        </div>
        <div className="text-sm text-ink-600 mb-6 max-w-md mx-auto">
          Connect a wallet, upload a passport, and we'll commit your encrypted
          KYC attestation onchain. Your image never leaves your browser; only
          the encrypted derived attributes are stored.
        </div>
      </div>
    );
  }

  if (wallet.chainId !== SEPOLIA_CHAIN_ID) {
    return (
      <div className="hero-card p-10 text-center border-warn/30 bg-warn-soft/40">
        <div className="text-warn-deep font-semibold text-lg mb-2">Wrong network</div>
        <div className="text-sm text-ink-600">
          Click "Switch to Sepolia" in the top right.
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-12 gap-5">
      <div className="col-span-12">
        <div className="hero-card px-6 py-4 flex items-center justify-between bg-gradient-to-r from-encrypted-soft/40 to-verified-soft/40">
          <div>
            <div className="flex items-center gap-2 mb-1">
              {isApproved === null ? null : isApproved ? (
                <span className="pill-good">APPROVED ISSUER</span>
              ) : (
                <span className="pill-bad">NOT APPROVED</span>
              )}
              {issuerMeta && (
                <span className="text-xs text-ink-600">
                  {issuerMeta.name} · {isoName(issuerMeta.jurisdictionIso)}
                </span>
              )}
            </div>
            <div className="text-lg font-semibold tracking-tight">
              {isApproved
                ? "You can issue encrypted attestations."
                : "Your wallet isn't approved as an issuer yet."}
            </div>
          </div>
          {!isApproved && (
            <div className="text-[11px] text-ink-500 max-w-xs text-right">
              Ask the registry admin to call <code>addIssuer()</code> with your address.
            </div>
          )}
        </div>
      </div>

      <div className="col-span-12 lg:col-span-7">
        <Panel
          title="1. Upload passport"
          description="Sent to Venice AI's vision model with documented zero-retention. Held in your browser memory only — never touches a backend (we don't have one)."
        >
          <div className="space-y-4">
            <div>
              <div className="flex items-baseline justify-between mb-1.5">
                <label className="label">Venice API key</label>
                {usingBundledKey ? (
                  <span className="pill-warn">DEMO KEY</span>
                ) : veniceKey ? (
                  <span className="pill-good">YOUR KEY</span>
                ) : (
                  <span className="pill-bad">NOT SET</span>
                )}
              </div>
              <input
                type="password"
                className="input"
                value={veniceKey}
                onChange={(e) => setVeniceKey(e.target.value)}
                placeholder="vn_..."
              />
              <p className="text-[11px] text-ink-500 mt-1">
                {usingBundledKey
                  ? "Bundled with this build for the public demo. Override with your own key if you want."
                  : "Stored only in your browser's localStorage. Sent only to api.venice.ai."}
              </p>
            </div>

            <div>
              <label className="label block mb-1.5">Passport image</label>
              <div className="border-2 border-dashed border-line rounded-lg p-6 text-center bg-ink-50 hover:bg-ink-100 transition-colors">
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFile}
                  className="hidden"
                  id="passport-upload"
                />
                <label htmlFor="passport-upload" className="cursor-pointer block">
                  {imageMeta ? (
                    <>
                      <div className="text-sm text-ink-900 font-medium num">
                        {imageMeta.name}
                      </div>
                      <div className="num text-[11px] text-ink-500 mt-1">
                        {imageMeta.sizeKb} KB · in browser memory only · click to replace
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-sm text-ink-700 font-medium">
                        Click to choose an image
                      </div>
                      <div className="text-[11px] text-ink-500 mt-1">
                        Any image works for the demo
                      </div>
                    </>
                  )}
                </label>
              </div>
            </div>

            <button
              onClick={runExtract}
              disabled={!imageData || !veniceKey || extracting}
              className="btn-primary"
            >
              {extracting ? "Extracting via Venice…" : "Extract attributes"}
            </button>

            {extracted && !extracted.ok && (
              <div className="border border-bad/30 bg-bad-soft text-bad rounded-md px-3 py-2 text-xs">
                {extracted.error}
              </div>
            )}
            {extracted && extracted.ok && (
              <div className="text-[11px] text-ink-500 num bg-verified-soft/40 border border-verified/20 rounded-md px-3 py-2">
                ✓ Extracted with {extracted.model} in{" "}
                {extracted.latencyMs.toFixed(0)} ms. Image discarded from memory.
              </div>
            )}
          </div>
        </Panel>
      </div>

      <div className="col-span-12 lg:col-span-5">
        <Panel
          title="2. Confirm + commit"
          description="You're about to encrypt these values and commit them onchain. The user can decrypt their own data; nobody else can."
        >
          <div className="space-y-4">
            <div>
              <div className="flex items-baseline justify-between mb-1.5">
                <span className="label">Verifying this wallet</span>
                {userAddr.toLowerCase() === wallet.address?.toLowerCase() && (
                  <span className="pill-neutral">SELF</span>
                )}
              </div>
              <input
                className="input"
                value={userAddr}
                onChange={(e) => setUserAddr(e.target.value)}
                placeholder="0x..."
              />
              {wallet.address &&
                userAddr.toLowerCase() !== wallet.address.toLowerCase() && (
                  <button
                    className="mt-1 text-[11px] text-accent hover:underline"
                    onClick={() => setUserAddr(wallet.address!)}
                  >
                    use my own address
                  </button>
                )}
            </div>

            <div className="rounded-md border border-line bg-ink-50 p-3">
              <div className="flex items-baseline justify-between mb-2">
                <span className="label">From passport</span>
                {extracted?.ok ? (
                  <span className="pill-encrypted">VENICE</span>
                ) : (
                  <span className="pill-neutral">MANUAL</span>
                )}
              </div>
              <div className="space-y-2">
                <Field
                  label="Country (ISO numeric)"
                  value={fields.jurisdiction_iso_numeric ?? ""}
                  onChange={(v) =>
                    setOverrides({ ...overrides, jurisdiction_iso_numeric: v })
                  }
                  placeholder="840"
                  hint={isoNum ? isoName(isoNum) : ""}
                />
                <Field
                  label="Date of birth"
                  value={fields.date_of_birth ?? ""}
                  onChange={(v) =>
                    setOverrides({ ...overrides, date_of_birth: v })
                  }
                  placeholder="1990-01-01"
                  hint={`age tier: ${
                    ["under 18", "18–21", "21+", "accredited age"][ageTier]
                  }`}
                />
                <Field
                  label="Full name"
                  value={fields.full_name ?? ""}
                  onChange={(v) => setOverrides({ ...overrides, full_name: v })}
                />
              </div>
            </div>

            <div className="rounded-md border border-warn/30 bg-warn-soft/40 p-3">
              <div className="flex items-baseline justify-between mb-2">
                <span className="label">Issuer attests</span>
                <span className="pill-warn">YOU VOUCH</span>
              </div>
              <div className="space-y-2">
                <div>
                  <label className="label block mb-1">Accreditation</label>
                  <select
                    className="input"
                    value={accredTier}
                    onChange={(e) => setAccredTier(Number(e.target.value))}
                  >
                    <option value={0}>none</option>
                    <option value={1}>retail</option>
                    <option value={2}>accredited</option>
                    <option value={3}>qualified institutional</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sanctionsClear}
                    onChange={(e) => setSanctionsClear(e.target.checked)}
                    className="accent-accent w-4 h-4"
                  />
                  <span className="text-ink-700">Sanctions list checked: clear</span>
                </label>

                <Field
                  label="Validity (days)"
                  value={String(validityDays)}
                  onChange={(v) =>
                    setValidityDays(Number(v.replace(/[^0-9]/g, "")) || 0)
                  }
                  placeholder="365"
                />
              </div>
            </div>

            <button
              onClick={issue}
              disabled={!isApproved}
              className="btn-primary w-full"
            >
              Encrypt + commit attestation
            </button>
            {issueStatus && (
              <div className="text-xs num text-accent border-l-2 border-accent pl-2">
                {issueStatus}
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <div>
      <label className="label block mb-1">{label}</label>
      <input
        className="input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      {hint && <p className="text-[11px] text-ink-500 mt-0.5 num">{hint}</p>}
    </div>
  );
}

import { useEffect, useState } from "react";
import { ZeroHash } from "ethers";
import { BigStat, MetricRow, Panel } from "../components/Panel";
import { EncryptedField } from "../components/EncryptedField";
import { vault } from "../lib/contracts";
import { ADDRESSES, SEPOLIA_CHAIN_ID, allDeployed, isDeployed } from "../lib/addresses";
import { fmtAge, fmtBps, fmtDate, fmtNum } from "../lib/format";
import { isoName } from "../lib/iso";
import { getFhevm, publicDecrypt, userDecrypt } from "../lib/fhevm";

type WalletShape = {
  signer: import("ethers").JsonRpcSigner | null;
  address: string | null;
  chainId: number | null;
};

type VaultState = {
  name: string;
  cap: bigint;
  min: bigint;
  max: bigint;
  isOpen: boolean;
  fillBps: number;
  lastRevealedTotal: bigint;
  lastRevealedAt: bigint;
  uniqueAttempters: bigint;
  pendingHandle: string;
  reqs: {
    requireSanctionsClear: boolean;
    minAgeTier: number;
    minAccreditationTier: number;
    allowedJurisdictions: number[];
    blockedJurisdictions: number[];
  };
};

export function VaultOperatorView({ wallet }: { wallet: WalletShape }) {
  const [vs, setVs] = useState<VaultState | null>(null);
  const [revealStatus, setRevealStatus] = useState<string | null>(null);
  const [now, setNow] = useState(Math.floor(Date.now() / 1000));
  const [recentSubs, setRecentSubs] = useState<{ user: string; tx: string; block: number }[]>([]);
  const [encBalance, setEncBalance] = useState<string | null>(null);
  const [buyAmount, setBuyAmount] = useState("100000");
  const [buyStatus, setBuyStatus] = useState<string | null>(null);

  const refresh = async () => {
    if (!wallet.signer || !allDeployed()) return;
    const v = vault(wallet.signer);
    try {
      const [
        name,
        cap,
        min,
        max,
        isOpen,
        fillBps,
        lastRevealedTotal,
        lastRevealedAt,
        uniqueAttempters,
        pendingHandle,
        reqsRaw,
      ] = await Promise.all([
        v.trancheName(),
        v.cap(),
        v.minPerInvestor(),
        v.maxPerInvestor(),
        v.isOpen(),
        v.trancheFillBps(),
        v.lastRevealedTotal(),
        v.lastRevealedAt(),
        v.uniqueAttempters(),
        v.pendingRevealHandle(),
        v.getComplianceReqs(),
      ]);
      setVs({
        name,
        cap,
        min,
        max,
        isOpen,
        fillBps: Number(fillBps),
        lastRevealedTotal,
        lastRevealedAt,
        uniqueAttempters,
        pendingHandle,
        reqs: {
          requireSanctionsClear: reqsRaw.requireSanctionsClear,
          minAgeTier: Number(reqsRaw.minAgeTier),
          minAccreditationTier: Number(reqsRaw.minAccreditationTier),
          allowedJurisdictions: Array.from(reqsRaw.allowedJurisdictions).map((x: any) =>
            Number(x),
          ),
          blockedJurisdictions: Array.from(reqsRaw.blockedJurisdictions).map((x: any) =>
            Number(x),
          ),
        },
      });
    } catch (e) {
      console.error("VaultOperatorView refresh failed:", e);
    }

    if (wallet.address) {
      try {
        setEncBalance(await v.getEncryptedBalance(wallet.address));
      } catch (e) {
        console.error("getEncryptedBalance failed:", e);
      }
    }

    try {
      const provider = wallet.signer.provider;
      if (provider) {
        const block = await provider.getBlockNumber();
        const events = await v.queryFilter(
          v.filters.SubscriptionRecorded(),
          Math.max(0, block - 5000),
        );
        setRecentSubs(
          events
            .slice(-15)
            .reverse()
            .map((e: any) => ({
              user: e.args.user,
              tx: e.transactionHash,
              block: e.blockNumber,
            })),
        );
      }
    } catch (e) {
      console.warn("event query failed", e);
    }
  };

  useEffect(() => {
    void refresh();
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet.signer, wallet.address]);

  const buyTokens = async () => {
    if (!wallet.signer || !wallet.address) return;
    setBuyStatus("Encrypting amount in your browser…");
    try {
      const fhe = await getFhevm();
      const enc = await fhe
        .createEncryptedInput(ADDRESSES.ConfidentialRWAVault, wallet.address)
        .add64(BigInt(buyAmount))
        .encrypt();
      setBuyStatus("Submitting onchain. The contract is checking your KYC encrypted…");
      const v = vault(wallet.signer);
      const tx = await v.subscribe(enc.handles[0], enc.inputProof);
      setBuyStatus(`Tx ${tx.hash.slice(0, 10)}… mining`);
      await tx.wait();
      setBuyStatus(
        "Done. Decrypt your balance below to see if the encrypted check let you through.",
      );
      void refresh();
    } catch (e) {
      setBuyStatus(`Error: ${e instanceof Error ? e.message : String(e)}`);
    }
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

  const requestReveal = async () => {
    if (!wallet.signer) return;
    setRevealStatus("Marking total publicly decryptable…");
    try {
      const v = vault(wallet.signer);
      const tx = await v.revealTotal();
      await tx.wait();
      setRevealStatus("Snapshot ready. Now decrypt + post back.");
      void refresh();
    } catch (e) {
      setRevealStatus(`Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const decryptAndPost = async () => {
    if (!wallet.signer || !vs) return;
    if (vs.pendingHandle === ZeroHash) {
      setRevealStatus("Nothing to reveal yet — click 'Snapshot total' first.");
      return;
    }
    try {
      setRevealStatus("Off-chain: fetching cleartext via Zama relayer SDK…");
      const fhe = await getFhevm();
      const result = await publicDecrypt(fhe, [vs.pendingHandle]);
      const cleartext = result.clearValues[vs.pendingHandle] as bigint;
      setRevealStatus(`Decrypted: ${fmtNum(cleartext)}. Posting back with KMS proof…`);
      const v = vault(wallet.signer);
      const tx = await v.submitRevealedTotal(cleartext, result.decryptionProof);
      await tx.wait();
      setRevealStatus("Posted. Total now public on-chain.");
      void refresh();
    } catch (e) {
      setRevealStatus(`Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  if (!wallet.address) {
    return (
      <div className="hero-card p-12 text-center">
        <div className="text-2xl font-semibold mb-2 tracking-tight">
          See your KYC unlock a real app
        </div>
        <div className="text-sm text-ink-600 max-w-md mx-auto">
          A sample app that only accepts users from approved countries with the
          right accreditation. Your eligibility is checked encrypted — and even
          which check failed (if any) is hidden. Connect a wallet to try it.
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

  const since = vs && vs.lastRevealedAt > 0n ? now - Number(vs.lastRevealedAt) : null;
  const pendingSet = vs && vs.pendingHandle !== ZeroHash;

  return (
    <div className="grid grid-cols-12 gap-5">
      <div className="col-span-12">
        <div className="hero-card px-6 py-5 bg-gradient-to-r from-verified-soft/40 to-encrypted-soft/30">
          <div className="text-lg font-semibold tracking-tight mb-1">
            A KYC-gated app, gated entirely encrypted
          </div>
          <div className="text-sm text-ink-600 max-w-3xl">
            Try buying in. Your amount is encrypted in your browser, your
            eligibility is checked encrypted on-chain, and{" "}
            <code className="text-encrypted-deep">FHE.select</code> either
            accepts your purchase or silently zeros it. Even watching the chain,
            no one learns whether you passed or which check failed.
          </div>
        </div>
      </div>

      <div className="col-span-12 lg:col-span-7">
        <Panel
          title="Try it"
          description="The most consumer-relevant FHE pattern: branchless gating on encrypted state. Your purchase succeeds or fails without telling anyone which."
        >
          <div className="space-y-4">
            <div>
              <label className="label block mb-1.5">Buy amount</label>
              <div className="flex gap-2">
                <input
                  className="input"
                  value={buyAmount}
                  onChange={(e) => setBuyAmount(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="100000"
                />
                <button
                  onClick={buyTokens}
                  disabled={!vs?.isOpen || !isDeployed(ADDRESSES.ConfidentialRWAVault)}
                  className="btn-primary whitespace-nowrap"
                >
                  Buy with encrypted amount
                </button>
              </div>
              {buyStatus && (
                <div className="text-xs num text-accent border-l-2 border-accent pl-2 mt-2">
                  {buyStatus}
                </div>
              )}
            </div>

            <div className="border-t border-line pt-4">
              <div className="text-[11px] uppercase tracking-wider text-ink-500 font-medium mb-2">
                Your encrypted balance in this app
              </div>
              <EncryptedField
                label="Your balance"
                encryptedHandle={encBalance}
                pill={<span className="pill-encrypted">euint64</span>}
                onDecrypt={() => decryptVaultBal(encBalance!)}
                format={(v) => fmtNum(v as bigint)}
              />
              <p className="text-[11px] text-ink-500 mt-2">
                If your balance came back as 0, your KYC didn't match the app's
                eligibility — but the chain doesn't reveal which attribute
                tripped it.
              </p>
            </div>
          </div>
        </Panel>
      </div>

      <div className="col-span-12 lg:col-span-5">
        <Panel
          title="Eligibility this app requires"
          description="Encoded in the contract. Each user's KYC is checked against these — encrypted — without any of their data being decrypted."
        >
          {vs ? (
            <div className="space-y-1 text-sm">
              <MetricRow
                label="Sanctions clear"
                value={vs.reqs.requireSanctionsClear ? "required" : "not required"}
              />
              <MetricRow
                label="Min age"
                value={
                  ["any", "18–21+", "21+", "accredited age"][vs.reqs.minAgeTier] ??
                  String(vs.reqs.minAgeTier)
                }
              />
              <MetricRow
                label="Min accreditation"
                value={
                  ["any", "retail", "accredited", "qualified institutional"][
                    vs.reqs.minAccreditationTier
                  ] ?? String(vs.reqs.minAccreditationTier)
                }
              />
              <div className="pt-2">
                <div className="label mb-1">Allowed countries</div>
                <div className="flex flex-wrap gap-1">
                  {vs.reqs.allowedJurisdictions.length === 0 && (
                    <span className="text-xs text-ink-500">— any</span>
                  )}
                  {vs.reqs.allowedJurisdictions.map((c) => (
                    <span key={c} className="pill-good num">
                      {isoName(c)}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <div className="label mb-1">Blocked countries</div>
                <div className="flex flex-wrap gap-1">
                  {vs.reqs.blockedJurisdictions.length === 0 && (
                    <span className="text-xs text-ink-500">— none</span>
                  )}
                  {vs.reqs.blockedJurisdictions.map((c) => (
                    <span key={c} className="pill-bad num">
                      {isoName(c)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-sm text-ink-500">Loading…</div>
          )}
        </Panel>
      </div>

      <div className="col-span-12">
        <details className="rounded-lg border border-line bg-surface">
          <summary className="px-5 py-3 text-xs uppercase tracking-wider text-ink-500 font-semibold cursor-pointer hover:text-ink-900">
            Operator view — public total + reveal flow
          </summary>
          <div className="p-5 border-t border-line space-y-4">
            <div className="text-xs text-ink-600 mb-2">
              The aggregate total is encrypted by default. The app operator
              periodically publishes a snapshot — a two-step flow under FHEVM v0.11:
              mark the handle publicly decryptable, then post back the cleartext
              with the KMS signature.
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <BigStat
                label="Total raised"
                value={vs ? fmtNum(vs.lastRevealedTotal) : "—"}
                sub={since !== null ? fmtAge(since) : "never revealed"}
                accent
              />
              <BigStat
                label="Cap"
                value={vs ? fmtNum(vs.cap) : "—"}
              />
              <BigStat
                label="Buyers"
                value={vs ? fmtNum(vs.uniqueAttempters) : "—"}
                sub="public counter"
              />
              <BigStat
                label="Status"
                value={vs?.isOpen ? "OPEN" : "CLOSED"}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={requestReveal} className="btn-primary">
                1. Snapshot total
              </button>
              <button
                onClick={decryptAndPost}
                disabled={!pendingSet}
                className="btn-secondary"
              >
                2. Decrypt + post back
              </button>
            </div>
            <MetricRow
              label="Pending handle"
              value={
                <span className="num text-[11px]">
                  {pendingSet
                    ? `${vs!.pendingHandle.slice(0, 10)}…${vs!.pendingHandle.slice(-8)}`
                    : "—"}
                </span>
              }
            />
            {revealStatus && (
              <div className="text-xs num text-accent border-l-2 border-accent pl-2">
                {revealStatus}
              </div>
            )}
            <div>
              <div className="label mb-1">Recent buyer events ({recentSubs.length})</div>
              {recentSubs.length === 0 ? (
                <div className="text-xs text-ink-500">
                  No subscriptions yet in the last 5000 blocks.
                </div>
              ) : (
                <div className="grid grid-cols-12 text-xs num gap-y-0">
                  <div className="col-span-1 label py-1.5">#</div>
                  <div className="col-span-4 label py-1.5">Wallet</div>
                  <div className="col-span-4 label py-1.5">Tx</div>
                  <div className="col-span-3 label py-1.5">Outcome</div>
                  {recentSubs.map((s, i) => (
                    <SubRow key={s.tx} index={i + 1} sub={s} />
                  ))}
                </div>
              )}
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}

function SubRow({
  index,
  sub,
}: {
  index: number;
  sub: { user: string; tx: string; block: number };
}) {
  return (
    <>
      <div className="col-span-1 py-1.5 border-t border-line/60">{index}</div>
      <div className="col-span-4 py-1.5 border-t border-line/60">
        {sub.user.slice(0, 6)}…{sub.user.slice(-4)}
      </div>
      <div className="col-span-4 py-1.5 border-t border-line/60">
        <a
          href={`https://sepolia.etherscan.io/tx/${sub.tx}`}
          target="_blank"
          rel="noreferrer"
          className="text-accent hover:underline"
        >
          {sub.tx.slice(0, 10)}…
        </a>
      </div>
      <div className="col-span-3 py-1.5 border-t border-line/60">
        <span className="pill-encrypted">encrypted</span>
      </div>
    </>
  );
}

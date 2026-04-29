import { useEffect, useState } from "react";
import { ZeroHash } from "ethers";
import { Panel } from "./Panel";
import { mockKYCConsumer } from "../lib/contracts";
import { ADDRESSES } from "../lib/addresses";
import { isoName } from "../lib/iso";
import { getFhevm, userDecrypt } from "../lib/fhevm";

type App = {
  id: number;
  name: string;
  category: string;
  description: string;
  reqs: {
    requireSanctionsClear: boolean;
    minAgeTier: number;
    minAccreditationTier: number;
    allowedJurisdictions: number[];
    blockedJurisdictions: number[];
  };
};

type AppState = {
  resultHandle: string | null;
  decrypted: boolean | null;
  loading: boolean;
  error: string | null;
  status: string | null;
};

const APP_COLORS: Record<string, string> = {
  "CEX onramp": "#0EA5E9",
  "Web3 game": "#F59E0B",
  DeFi: "#10B981",
  "Tokenized RWA": "#7C3AED",
};

type WalletShape = {
  signer: import("ethers").JsonRpcSigner | null;
  address: string | null;
};

export function SharePanel({ wallet }: { wallet: WalletShape }) {
  const [apps, setApps] = useState<App[]>([]);
  const [states, setStates] = useState<Record<number, AppState>>({});

  const loadApps = async () => {
    if (!wallet.signer || !wallet.address) return;
    try {
      const c = mockKYCConsumer(wallet.signer);
      const count = Number(await c.appCount());
      const loaded: App[] = [];
      const baseStates: Record<number, AppState> = {};
      for (let i = 0; i < count; i++) {
        const r = await c.getApp(i);
        loaded.push({
          id: i,
          name: r.name,
          category: r.category,
          description: r.description,
          reqs: {
            requireSanctionsClear: r.reqs.requireSanctionsClear,
            minAgeTier: Number(r.reqs.minAgeTier),
            minAccreditationTier: Number(r.reqs.minAccreditationTier),
            allowedJurisdictions: Array.from(r.reqs.allowedJurisdictions).map(
              (x: any) => Number(x),
            ),
            blockedJurisdictions: Array.from(r.reqs.blockedJurisdictions).map(
              (x: any) => Number(x),
            ),
          },
        });
        // Pre-load any cached result
        const handle = await c.getLastResult(wallet.address, i);
        baseStates[i] = {
          resultHandle: handle === ZeroHash ? null : handle,
          decrypted: null,
          loading: false,
          error: null,
          status: null,
        };
      }
      setApps(loaded);
      setStates(baseStates);
    } catch (e) {
      console.error("SharePanel loadApps:", e);
    }
  };

  useEffect(() => {
    void loadApps();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet.signer, wallet.address]);

  const runCheck = async (appId: number) => {
    if (!wallet.signer) return;
    setStates((s) => ({
      ...s,
      [appId]: { ...s[appId], loading: true, error: null, status: "Submitting encrypted check…" },
    }));
    try {
      const c = mockKYCConsumer(wallet.signer);
      const tx = await c.runCheck(appId);
      setStates((s) => ({
        ...s,
        [appId]: { ...s[appId], status: `Tx ${tx.hash.slice(0, 10)}… mining` },
      }));
      await tx.wait();
      const handle = await c.getLastResult(wallet.address!, appId);
      setStates((s) => ({
        ...s,
        [appId]: {
          ...s[appId],
          resultHandle: handle,
          decrypted: null,
          loading: false,
          status: "Encrypted result on-chain. Decrypt to see your eligibility.",
        },
      }));
    } catch (e) {
      setStates((s) => ({
        ...s,
        [appId]: {
          ...s[appId],
          loading: false,
          error: e instanceof Error ? e.message : String(e),
          status: null,
        },
      }));
    }
  };

  const decryptResult = async (appId: number) => {
    const handle = states[appId]?.resultHandle;
    if (!handle || !wallet.signer) return;
    setStates((s) => ({
      ...s,
      [appId]: { ...s[appId], loading: true, error: null },
    }));
    try {
      const fhe = await getFhevm();
      const r = await userDecrypt(
        fhe,
        [{ handle, contractAddress: ADDRESSES.MockKYCConsumer }],
        wallet.signer,
      );
      const value = r[handle] as boolean;
      setStates((s) => ({
        ...s,
        [appId]: { ...s[appId], decrypted: value, loading: false, status: null },
      }));
    } catch (e) {
      setStates((s) => ({
        ...s,
        [appId]: {
          ...s[appId],
          loading: false,
          error: e instanceof Error ? e.message : String(e),
        },
      }));
    }
  };

  if (!wallet.address) return null;

  return (
    <Panel
      title="Share your KYC with apps"
      description="Each app has its own eligibility rules. Click 'Check' to run an encrypted compliance check on-chain. The contract returns one encrypted bit — pass or fail — that only you can decrypt. Apps decide whether to let you in without ever learning your country, age, or accreditation."
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {apps.length === 0 && (
          <div className="col-span-2 text-sm text-ink-500 py-4">Loading apps…</div>
        )}
        {apps.map((app) => {
          const s = states[app.id] ?? {
            resultHandle: null,
            decrypted: null,
            loading: false,
            error: null,
            status: null,
          };
          const color = APP_COLORS[app.category] ?? "#6B7280";
          return (
            <div
              key={app.id}
              className="rounded-lg border border-line bg-surface p-4 flex flex-col gap-3"
            >
              <div className="flex items-start gap-3">
                <div
                  className="w-10 h-10 rounded-md grid place-items-center text-white text-base font-bold shrink-0"
                  style={{ background: color }}
                >
                  {app.name[0]}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-ink-900">{app.name}</span>
                    <span className="pill-neutral">{app.category}</span>
                  </div>
                  <div className="text-[11px] text-ink-500 mt-0.5">{app.description}</div>
                </div>
                <ResultPill state={s} />
              </div>

              <div className="text-[11px] text-ink-600 space-y-0.5 num">
                {app.reqs.requireSanctionsClear && (
                  <div>· sanctions clear required</div>
                )}
                {app.reqs.minAgeTier > 0 && (
                  <div>
                    · min age tier{" "}
                    {["", "18+", "21+", "accredited age"][app.reqs.minAgeTier]}
                  </div>
                )}
                {app.reqs.minAccreditationTier > 0 && (
                  <div>
                    · min accreditation{" "}
                    {
                      ["", "retail", "accredited", "qualified institutional"][
                        app.reqs.minAccreditationTier
                      ]
                    }
                  </div>
                )}
                {app.reqs.allowedJurisdictions.length > 0 && (
                  <div>
                    · allowed countries:{" "}
                    {app.reqs.allowedJurisdictions
                      .map((c) => isoName(c))
                      .join(", ")}
                  </div>
                )}
                {app.reqs.blockedJurisdictions.length > 0 && (
                  <div>
                    · blocked: {app.reqs.blockedJurisdictions.map((c) => isoName(c)).join(", ")}
                  </div>
                )}
              </div>

              <div className="flex gap-2 mt-auto">
                <button
                  onClick={() => runCheck(app.id)}
                  disabled={s.loading}
                  className="btn-secondary !h-8 !text-xs !px-3 !rounded"
                >
                  {s.loading && !s.resultHandle ? "Checking…" : s.resultHandle ? "Re-check" : "Run encrypted check"}
                </button>
                {s.resultHandle && s.decrypted === null && (
                  <button
                    onClick={() => decryptResult(app.id)}
                    disabled={s.loading}
                    className="btn-primary !h-8 !text-xs !px-3 !rounded"
                  >
                    {s.loading ? "Decrypting…" : "Decrypt result"}
                  </button>
                )}
              </div>

              {s.status && (
                <div className="text-[11px] text-accent border-l-2 border-accent pl-2 num">
                  {s.status}
                </div>
              )}
              {s.error && (
                <div className="text-[11px] text-bad bg-bad-soft px-2 py-1 rounded num">
                  {s.error.slice(0, 200)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function ResultPill({ state }: { state: AppState }) {
  if (state.decrypted === true) return <span className="pill-good">ELIGIBLE</span>;
  if (state.decrypted === false) return <span className="pill-bad">NOT ELIGIBLE</span>;
  if (state.resultHandle) return <span className="pill-encrypted">ENCRYPTED</span>;
  return <span className="pill-neutral">NOT CHECKED</span>;
}

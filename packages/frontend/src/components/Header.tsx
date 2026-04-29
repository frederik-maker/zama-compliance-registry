import { fmtAddr } from "../lib/format";
import { SEPOLIA_CHAIN_ID } from "../lib/addresses";

export type View = "investor" | "issuer" | "operator";

const TABS: [View, string, string][] = [
  ["investor", "My KYC", "Your encrypted profile"],
  ["issuer", "Get verified", "Upload your passport"],
  ["operator", "Demo app", "Watch the encrypted gate work"],
];

export function Header({
  view,
  setView,
  address,
  chainId,
  onConnect,
  onSwitchChain,
  connecting,
}: {
  view: View;
  setView: (v: View) => void;
  address: string | null;
  chainId: number | null;
  onConnect: () => void;
  onSwitchChain: () => void;
  connecting: boolean;
}) {
  const wrongChain = chainId !== null && chainId !== SEPOLIA_CHAIN_ID;
  return (
    <header className="border-b border-line bg-surface sticky top-0 z-10">
      <div className="max-w-[1240px] mx-auto flex items-center h-14 px-5 gap-6 whitespace-nowrap">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 rounded-md bg-accent text-white grid place-items-center text-base font-bold">
            ⚿
          </div>
          <div>
            <div className="text-[15px] font-semibold tracking-tight leading-none">
              Encrypted KYC
            </div>
            <div className="text-[10px] text-ink-500 leading-none mt-0.5 num">
              built on Zama FHEVM
            </div>
          </div>
        </div>

        <nav className="flex items-center gap-1 ml-4">
          {TABS.map(([k, label]) => (
            <button
              key={k}
              onClick={() => setView(k)}
              className={`px-3 h-14 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                view === k
                  ? "border-accent text-ink-900"
                  : "border-transparent text-ink-500 hover:text-ink-900"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3 shrink-0">
          {address ? (
            <>
              {wrongChain ? (
                <button onClick={onSwitchChain} className="pill-warn cursor-pointer">
                  Switch to Sepolia
                </button>
              ) : (
                <span className="pill-good">Sepolia</span>
              )}
              <span className="num text-xs text-ink-700 bg-ink-100 px-2 py-1 rounded">
                {fmtAddr(address)}
              </span>
            </>
          ) : (
            <button
              onClick={onConnect}
              disabled={connecting}
              className="btn-primary whitespace-nowrap"
            >
              {connecting ? "Connecting…" : "Connect wallet"}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

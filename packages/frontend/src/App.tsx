import { useState } from "react";
import { Header, View } from "./components/Header";
import { useWallet } from "./lib/wallet";
import { InvestorView } from "./views/InvestorView";
import { IssuerView } from "./views/IssuerView";
import { VaultOperatorView } from "./views/VaultOperatorView";
import { ADDRESSES, allDeployed } from "./lib/addresses";

export function App() {
  const [view, setView] = useState<View>("investor");
  const wallet = useWallet();

  return (
    <div className="min-h-screen flex flex-col">
      <Header
        view={view}
        setView={setView}
        address={wallet.address}
        chainId={wallet.chainId}
        onConnect={wallet.connect}
        onSwitchChain={wallet.switchToSepolia}
        connecting={wallet.connecting}
      />

      {!allDeployed() && (
        <div className="bg-warn-soft border-b border-warn/30 text-warn-deep text-xs px-5 py-2 num">
          Contracts not yet deployed. Run{" "}
          <code className="bg-surface px-1.5 py-0.5 rounded border border-line">pnpm deploy:sepolia</code>{" "}
          then{" "}
          <code className="bg-surface px-1.5 py-0.5 rounded border border-line">pnpm sync-addresses</code>{" "}
          from <code className="bg-surface px-1.5 py-0.5 rounded border border-line">packages/frontend</code>.
        </div>
      )}

      <main className="flex-1 max-w-[1240px] w-full mx-auto px-5 py-6">
        {view === "investor" && <InvestorView wallet={wallet} />}
        {view === "issuer" && <IssuerView wallet={wallet} />}
        {view === "operator" && <VaultOperatorView wallet={wallet} />}
      </main>

      <footer className="border-t border-line bg-surface mt-8">
        <div className="max-w-[1240px] mx-auto px-5 py-4 flex items-center justify-between text-[11px] text-ink-500">
          <div className="flex items-center gap-4">
            <span>Built on Zama FHEVM</span>
            <a
              href="https://docs.zama.org/protocol/solidity-guides"
              target="_blank"
              rel="noreferrer"
              className="hover:text-ink-900"
            >
              FHEVM docs
            </a>
            <a
              href="https://docs.venice.ai/overview/privacy"
              target="_blank"
              rel="noreferrer"
              className="hover:text-ink-900"
            >
              Venice privacy policy
            </a>
          </div>
          <div className="num text-[10px]">
            registry {shortAddr(ADDRESSES.AttestationRegistry)} · sample app{" "}
            {shortAddr(ADDRESSES.ConfidentialRWAVault)}
          </div>
        </div>
      </footer>
    </div>
  );
}

const shortAddr = (a: string) =>
  a === "0x0000000000000000000000000000000000000000"
    ? "—"
    : `${a.slice(0, 6)}…${a.slice(-4)}`;

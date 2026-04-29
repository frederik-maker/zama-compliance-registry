export const fmtAddr = (a?: string): string =>
  a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—";

export const fmtNum = (n: bigint | number | undefined): string => {
  if (n === undefined || n === null) return "—";
  const v = typeof n === "bigint" ? n : BigInt(Math.floor(n));
  return v.toLocaleString("en-US");
};

export const fmtBps = (bps: number | bigint): string => {
  const n = typeof bps === "bigint" ? Number(bps) : bps;
  return `${(n / 100).toFixed(2)}%`;
};

export const fmtAge = (sec: bigint | number): string => {
  const s = typeof sec === "bigint" ? Number(sec) : sec;
  if (s < 60) return `${s.toFixed(0)}s ago`;
  if (s < 3600) return `${(s / 60).toFixed(0)}m ago`;
  if (s < 86400) return `${(s / 3600).toFixed(1)}h ago`;
  return `${(s / 86400).toFixed(1)}d ago`;
};

export const fmtDate = (ts: bigint | number): string => {
  const t = typeof ts === "bigint" ? Number(ts) : ts;
  if (t === 0) return "—";
  return new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ");
};

export const fmtTxHash = (h: string): string => `${h.slice(0, 10)}…${h.slice(-6)}`;

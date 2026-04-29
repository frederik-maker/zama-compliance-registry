import { useState } from "react";

export type DecryptedValue = string | number | boolean | bigint;

export function EncryptedField({
  label,
  encryptedHandle,
  onDecrypt,
  format = (v) => String(v),
  pill,
}: {
  label: string;
  encryptedHandle: string | null;
  onDecrypt: () => Promise<DecryptedValue>;
  format?: (v: DecryptedValue) => string;
  pill?: React.ReactNode;
}) {
  const [decrypted, setDecrypted] = useState<DecryptedValue | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isNull =
    !encryptedHandle ||
    encryptedHandle === "0x" + "0".repeat(64);

  const handleDecrypt = async () => {
    setLoading(true);
    setError(null);
    try {
      const v = await onDecrypt();
      setDecrypted(v);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center justify-between py-3 border-b border-line/60 last:border-b-0">
      <div className="flex items-center gap-2">
        <span className="text-sm text-ink-700">{label}</span>
        {pill}
      </div>
      <div className="flex items-center gap-2">
        {isNull ? (
          <span className="num text-sm text-ink-400">—</span>
        ) : decrypted !== null ? (
          <span className="num text-sm font-medium text-verified-deep bg-verified-soft px-2 py-0.5 rounded">
            {format(decrypted)}
          </span>
        ) : (
          <>
            <span
              className="num text-[11px] text-ink-400 hidden md:inline"
              title={encryptedHandle ?? ""}
            >
              {encryptedHandle?.slice(0, 8)}…{encryptedHandle?.slice(-4)}
            </span>
            <button
              onClick={handleDecrypt}
              disabled={loading}
              className="btn-secondary !h-7 !text-xs !px-2.5 !rounded"
            >
              {loading ? "Decrypting…" : "Decrypt"}
            </button>
          </>
        )}
      </div>
      {error && (
        <div className="text-xs text-bad mt-1 col-span-full">{error}</div>
      )}
    </div>
  );
}

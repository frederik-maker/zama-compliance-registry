import { ReactNode } from "react";

export function Panel({
  title,
  badge,
  children,
  className = "",
  action,
  description,
}: {
  title: string;
  badge?: ReactNode;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
  description?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      <header className="px-5 pt-4 pb-3 border-b border-line">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-ink-900">{title}</h2>
            {badge}
          </div>
          {action}
        </div>
        {description && (
          <p className="text-xs text-ink-500 mt-1 leading-relaxed">{description}</p>
        )}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

export function MetricRow({
  label,
  value,
  sub,
  pill,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  pill?: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between py-2.5 border-b border-line/60 last:border-b-0">
      <div className="flex items-center gap-2">
        <span className="text-xs text-ink-600">{label}</span>
        {pill}
      </div>
      <div className="text-right">
        <div className="num text-sm text-ink-900 font-medium">{value}</div>
        {sub && <div className="num text-[11px] text-ink-500">{sub}</div>}
      </div>
    </div>
  );
}

export function BigStat({
  label,
  value,
  sub,
  accent = false,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  accent?: boolean;
}) {
  return (
    <div className="rounded-lg border border-line bg-surface p-4 shadow-sm">
      <div className="text-[11px] uppercase tracking-wider text-ink-500 font-medium mb-1.5">
        {label}
      </div>
      <div
        className={`num text-2xl font-semibold ${
          accent ? "text-accent" : "text-ink-900"
        } leading-none`}
      >
        {value}
      </div>
      {sub && <div className="num text-[11px] text-ink-500 mt-1.5">{sub}</div>}
    </div>
  );
}

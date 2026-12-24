const STYLES: Record<string, string> = {
  ACTIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
  APPLIED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  VALID: "bg-emerald-50 text-emerald-700 border-emerald-200",
  COMPLIANT: "bg-emerald-50 text-emerald-700 border-emerald-200",
  DELIVERED: "bg-blue-50 text-blue-700 border-blue-200",
  PENDING: "bg-amber-50 text-amber-800 border-amber-200",
  SUSPENDED: "bg-amber-50 text-amber-800 border-amber-200",
  EXHAUSTED: "bg-slate-100 text-slate-600 border-slate-200",
  EXPIRED: "bg-slate-100 text-slate-600 border-slate-200",
  INACTIVE: "bg-slate-100 text-slate-600 border-slate-200",
  DECOMMISSIONED: "bg-slate-100 text-slate-600 border-slate-200",
  FAILED: "bg-red-50 text-red-700 border-red-200",
  REVOKED: "bg-red-50 text-red-700 border-red-200",
  WIPED: "bg-red-50 text-red-700 border-red-200",
  NON_COMPLIANT: "bg-red-50 text-red-700 border-red-200",
};

interface StatusBadgeProps {
  status: string;
  label?: string;
}

export function StatusBadge({ status, label }: StatusBadgeProps) {
  const key = status.toUpperCase();
  const classes = STYLES[key] ?? "bg-slate-100 text-slate-700 border-slate-200";
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium tracking-wide whitespace-nowrap ${classes}`}
    >
      {label ?? status}
    </span>
  );
}

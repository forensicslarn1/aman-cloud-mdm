import { useMemo } from "react";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { parseJsonObject } from "../lib/format";
import { useI18n } from "../lib/i18n";

interface JsonFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  rows?: number;
  helperText?: string;
}

export function JsonField({
  id,
  label,
  value,
  onChange,
  rows = 8,
  helperText,
}: JsonFieldProps) {
  const { t } = useI18n();
  const validation = useMemo(() => parseJsonObject(value), [value]);
  const isValid = "value" in validation;

  const handleFormat = () => {
    if ("value" in validation) {
      onChange(JSON.stringify(validation.value, null, 2));
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-[#0F172A]">
          {label}
        </label>
        <button
          type="button"
          onClick={handleFormat}
          disabled={!isValid}
          className="text-xs font-medium text-blue-700 hover:text-blue-800 disabled:text-slate-400"
        >
          {t("Format JSON", "تنسيق JSON")}
        </button>
      </div>
      <textarea
        id={id}
        dir="ltr"
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        className={`input-field font-mono text-xs leading-relaxed text-start ${
          isValid ? "border-slate-300" : "border-red-400 focus:border-red-500 focus:ring-red-500/15"
        }`}
      />
      <div className="flex items-center justify-between gap-2 text-xs">
        {isValid ? (
          <span className="inline-flex items-center gap-1 text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {t("Valid JSON object", "كائن JSON صالح")}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-red-600">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span dir="ltr">{validation.error}</span>
          </span>
        )}
        {helperText && <span className="text-slate-500">{helperText}</span>}
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import {
  Plus,
  RefreshCw,
  Copy,
  Check,
  Download,
  Ban,
  Trash2,
  AlertCircle,
  Loader2,
  QrCode as QrCodeIcon,
} from "lucide-react";
import { supabase, supabaseUrl } from "../lib/supabase";
import { generateEnrollmentToken, sha256Hex, hexSha256ToBase64Url } from "../lib/crypto";
import { formatDateTime, getSupabaseErrorMessage } from "../lib/format";
import { useAuth } from "../contexts/AuthContext";
import { useI18n } from "../lib/i18n";
import type { AppRow, EnrollmentTokenRow, PolicyRow } from "../types/database";
import { StatusBadge } from "../components/StatusBadge";
import { Modal } from "../components/Modal";

type ComputedTokenStatus = "VALID" | "REVOKED" | "EXHAUSTED" | "EXPIRED";

function getTokenStatus(token: EnrollmentTokenRow): ComputedTokenStatus {
  if (token.revoked_at) return "REVOKED";
  if (token.used_count >= token.max_uses) return "EXHAUSTED";
  if (new Date(token.expires_at).getTime() <= Date.now()) return "EXPIRED";
  return "VALID";
}

interface ProvisioningBundle {
  label: string;
  rawToken: string;
  expiresAt: string;
  payloadJson: string;
  qrDataUrl: string;
}

export function EnrollmentTokensPage() {
  const { user } = useAuth();
  const { locale, t } = useI18n();

  const [tokens, setTokens] = useState<EnrollmentTokenRow[]>([]);
  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [apps, setApps] = useState<AppRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState(1);
  const [expiryHours, setExpiryHours] = useState(24);
  const [defaultPolicyId, setDefaultPolicyId] = useState("");
  const [selectedAppId, setSelectedAppId] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [bundle, setBundle] = useState<ProvisioningBundle | null>(null);
  const [copiedField, setCopiedField] = useState<"token" | "json" | null>(null);
  const [viewMode, setViewMode] = useState<"android" | "json">("android");

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [tokensRes, policiesRes, appsRes] = await Promise.all([
      supabase
        .from("enrollment_tokens")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase
        .from("policies")
        .select("*")
        .eq("is_active", true)
        .order("name", { ascending: true })
        .order("version", { ascending: false }),
      supabase
        .from("apps")
        .select("*")
        .eq("is_active", true)
        .order("package_name", { ascending: true })
        .order("version_code", { ascending: false }),
    ]);

    if (tokensRes.error) {
      setError(getSupabaseErrorMessage(tokensRes.error));
      setLoading(false);
      return;
    }

    setTokens((tokensRes.data ?? []) as EnrollmentTokenRow[]);
    setPolicies((policiesRes.data ?? []) as PolicyRow[]);
    setApps((appsRes.data ?? []) as AppRow[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const policyMap = Object.fromEntries(policies.map((p) => [p.id, p]));

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;

    setSubmitting(true);
    setError(null);

    try {
      const rawToken = generateEnrollmentToken(32);
      const tokenHash = await sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + expiryHours * 3600 * 1000).toISOString();

      const { data: inserted, error: insertErr } = await supabase
        .from("enrollment_tokens")
        .insert({
          label: label.trim(),
          token_hash: tokenHash,
          default_policy_id: defaultPolicyId || null,
          max_uses: Math.max(1, Math.floor(maxUses)),
          expires_at: expiresAt,
          created_by: user?.id ?? null,
        })
        .select("*")
        .single();

      if (insertErr) {
        setError(getSupabaseErrorMessage(insertErr));
        setSubmitting(false);
        return;
      }

      const selectedApp = apps.find((a) => a.id === selectedAppId) ?? null;

      // Build the QR payload based on whether an APK is selected
      let qrPayload: any;
      let payloadJson: string;

      if (selectedApp) {
        // Android Device Owner provisioning QR payload with APK checksum
        const apkChecksum = hexSha256ToBase64Url(selectedApp.sha256);
        qrPayload = {
          // Android Device Admin Component Name
          "android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME":
            `${selectedApp.package_name}/com.aman.mdm.agent.admin.AmanDeviceAdminReceiver`,
          // APK download location
          "android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION":
            selectedApp.download_url,
          // APK SHA-256 checksum (URL-safe Base64)
          "android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_CHECKSUM": apkChecksum,
          // Leave all system apps enabled
          "android.app.extra.PROVISIONING_LEAVE_ALL_SYSTEM_APPS_ENABLED": true,
          // Do not skip encryption
          "android.app.extra.PROVISIONING_SKIP_ENCRYPTION": false,
          // Admin extras bundle
          "android.app.extra.PROVISIONING_ADMIN_EXTRAS_BUNDLE": {
            server_url: supabaseUrl,
            enrollment_token: rawToken,
            enroll_url: `${supabaseUrl}/functions/v1/device-enroll`,
          },
          // Backward-compatible payload fields
          server_url: supabaseUrl,
          endpoints: {
            enroll: `${supabaseUrl}/functions/v1/device-enroll`,
            sync: `${supabaseUrl}/functions/v1/device-sync`,
            report: `${supabaseUrl}/functions/v1/device-report`,
            apps_manifest: `${supabaseUrl}/functions/v1/apps-manifest`,
          },
          enrollment_token: rawToken,
          expires_at: expiresAt,
          apk: {
            package_name: selectedApp.package_name,
            version_name: selectedApp.version_name,
            version_code: selectedApp.version_code,
            download_url: selectedApp.download_url,
            sha256: selectedApp.sha256,
          },
        };
      } else {
        // Generic QR payload (no APK)
        qrPayload = {
          server_url: supabaseUrl,
          endpoints: {
            enroll: `${supabaseUrl}/functions/v1/device-enroll`,
            sync: `${supabaseUrl}/functions/v1/device-sync`,
            report: `${supabaseUrl}/functions/v1/device-report`,
            apps_manifest: `${supabaseUrl}/functions/v1/apps-manifest`,
          },
          enrollment_token: rawToken,
          expires_at: expiresAt,
          apk: null,
        };
      }

      payloadJson = JSON.stringify(qrPayload, null, 2);

      setTokens((prev) => [inserted as EnrollmentTokenRow, ...prev]);
      setBundle({
        label: label.trim(),
        rawToken,
        expiresAt,
        payloadJson,
        qrDataUrl: "",
      });
      setCreateOpen(false);
      setLabel("");
      setMaxUses(1);
      setExpiryHours(24);
      setDefaultPolicyId("");
      setSelectedAppId("");

      // Generate QR code from the payload
      try {
        const qrDataUrl = await QRCode.toDataURL(JSON.stringify(qrPayload), {
          width: 320,
          margin: 2,
          errorCorrectionLevel: "M",
          color: {
            dark: "#0F172A",
            light: "#FFFFFF",
          },
        });
        setBundle((prev) => (prev ? { ...prev, qrDataUrl } : prev));
      } catch (qrErr) {
        console.error("QR generation failed", qrErr);
      }
    } catch (err) {
      setError(getSupabaseErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (token: EnrollmentTokenRow) => {
    if (!supabase || token.revoked_at) return;
    setError(null);
    const nowIso = new Date().toISOString();
    const { error: revErr } = await supabase
      .from("enrollment_tokens")
      .update({ revoked_at: nowIso })
      .eq("id", token.id);

    if (revErr) {
      setError(getSupabaseErrorMessage(revErr));
      return;
    }

    setTokens((prev) =>
      prev.map((row) => (row.id === token.id ? { ...row, revoked_at: nowIso } : row)),
    );
  };

  const handleDelete = async (token: EnrollmentTokenRow) => {
    if (!supabase) return;
    const confirmed = window.confirm(
      t(
        `Delete enrollment token "${token.label}"? Devices already enrolled will remain active.`,
        `هل تريد حذف رمز التسجيل "${token.label}"؟ الأجهزة المسجلة مسبقاً ستبقى نشطة.`,
      ),
    );
    if (!confirmed) return;

    setError(null);
    const { error: delErr } = await supabase
      .from("enrollment_tokens")
      .delete()
      .eq("id", token.id);

    if (delErr) {
      setError(getSupabaseErrorMessage(delErr));
      return;
    }

    setTokens((prev) => prev.filter((row) => row.id !== token.id));
  };

  const handleCopy = async (value: string, field: "token" | "json") => {
    await navigator.clipboard.writeText(value);
    setCopiedField(field);
    window.setTimeout(() => setCopiedField(null), 2000);
  };

  const handleDownloadQr = () => {
    if (!bundle) return;
    const link = document.createElement("a");
    link.href = bundle.qrDataUrl;
    link.download = `enroll-${bundle.label.toLowerCase().replace(/[^a-z0-9-_]+/g, "-")}.png`;
    link.click();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">
            {t("Enrollment Tokens", "رموز التسجيل")}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {t(
              "Generate one-time SHA-256 hashed tokens and scannable provisioning QR payloads.",
              "أنشئ رموز تسجيل مشفرة بـ SHA-256 مع رمز QR جاهز للتهيئة.",
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void fetchData()}
            disabled={loading}
            className="btn-secondary"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            <span>{t("Refresh", "تحديث")}</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            <span>{t("Generate Token", "إنشاء رمز تسجيل")}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-sm text-slate-500">
              <Loader2 className="me-2 h-4 w-4 animate-spin" />
              {t("Loading tokens...", "جارٍ تحميل الرموز...")}
            </div>
          ) : tokens.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <QrCodeIcon className="mx-auto mb-3 h-8 w-8 text-slate-300" />
              <p className="text-sm font-medium text-[#0F172A]">
                {t("No enrollment tokens created", "لم يتم إنشاء أي رموز تسجيل بعد")}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {t(
                  "Click Generate Token to create a hashed one-time token and QR provisioning payload.",
                  "انقر على إنشاء رمز تسجيل لتوليد رمز آمن ومخطط QR للتهيئة.",
                )}
              </p>
            </div>
          ) : (
            <table className="w-full text-start text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-start">{t("Label", "الوصف")}</th>
                  <th className="px-4 py-3 text-start">{t("Status", "الحالة")}</th>
                  <th className="px-4 py-3 text-start">{t("Usage", "الاستخدام")}</th>
                  <th className="px-4 py-3 text-start">{t("Default Policy", "السياسة الافتراضية")}</th>
                  <th className="px-4 py-3 text-start">{t("Expires", "الانتهاء")}</th>
                  <th className="px-4 py-3 text-start">{t("Hash Prefix", "بداية الهاش")}</th>
                  <th className="px-4 py-3 text-end">{t("Actions", "الإجراءات")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {tokens.map((token) => {
                  const status = getTokenStatus(token);
                  const policy = token.default_policy_id
                    ? policyMap[token.default_policy_id]
                    : undefined;
                  return (
                    <tr key={token.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#0F172A]">{token.label}</p>
                        <p className="text-xs text-slate-500">
                          {formatDateTime(token.created_at, locale)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums" dir="ltr">
                        {token.used_count} / {token.max_uses}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {policy ? `${policy.name} (v${policy.version})` : "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatDateTime(token.expires_at, locale)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500" dir="ltr">
                        {token.token_hash.slice(0, 12)}…
                      </td>
                      <td className="px-4 py-3 text-end">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {status === "VALID" && (
                            <button
                              type="button"
                              onClick={() => void handleRevoke(token)}
                              className="btn-secondary px-2.5 py-1 text-xs"
                              title={t("Revoke token", "إلغاء صلاحية الرمز")}
                            >
                              <Ban className="h-3.5 w-3.5 text-amber-600" />
                              <span>{t("Revoke", "إلغاء")}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDelete(token)}
                            className="rounded-lg border border-transparent p-1.5 text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                            title={t("Delete token", "حذف الرمز")}
                            aria-label="Delete token"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Create Token Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("Generate Enrollment Token", "إنشاء رمز تسجيل جديد")}
        subtitle={t(
          "Only the SHA-256 hash is stored in PostgreSQL. The raw token is shown once.",
          "يتم حفظ بصمة SHA-256 فقط في قاعدة البيانات. سيظهر الرمز الأصلي مرة واحدة فقط.",
        )}
      >
        <form onSubmit={handleGenerate} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="tok-label" className="text-sm font-medium text-[#0F172A]">
              {t("Label", "الوصف")} *
            </label>
            <input
              id="tok-label"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t("e.g. Warehouse Tablets Batch A", "مثال: أجهزة المستودع الدفعة أ")}
              className="input-field"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="tok-uses" className="text-sm font-medium text-[#0F172A]">
                {t("Max Uses", "أقصى عدد للاستخدام")}
              </label>
              <input
                id="tok-uses"
                type="number"
                min={1}
                max={1000}
                required
                value={maxUses}
                onChange={(e) => setMaxUses(Number(e.target.value))}
                className="input-field"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tok-expiry" className="text-sm font-medium text-[#0F172A]">
                {t("Expires In", "صالح لمدة")}
              </label>
              <select
                id="tok-expiry"
                value={expiryHours}
                onChange={(e) => setExpiryHours(Number(e.target.value))}
                className="input-field"
              >
                <option value={1}>{t("1 hour", "ساعة واحدة")}</option>
                <option value={6}>{t("6 hours", "6 ساعات")}</option>
                <option value={24}>{t("24 hours", "24 ساعة")}</option>
                <option value={72}>{t("3 days", "3 أيام")}</option>
                <option value={168}>{t("7 days", "7 أيام")}</option>
                <option value={720}>{t("30 days", "30 يوماً")}</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="tok-policy" className="text-sm font-medium text-[#0F172A]">
              {t("Default Policy (optional)", "السياسة الافتراضية (اختياري)")}
            </label>
            <select
              id="tok-policy"
              value={defaultPolicyId}
              onChange={(e) => setDefaultPolicyId(e.target.value)}
              className="input-field"
            >
              <option value="">{t("None", "بدون")}</option>
              {policies.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (v{p.version})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="tok-app" className="text-sm font-medium text-[#0F172A]">
              {t("Include APK in QR Payload (optional)", "تضمين رابط APK في QR (اختياري)")}
            </label>
            <select
              id="tok-app"
              value={selectedAppId}
              onChange={(e) => setSelectedAppId(e.target.value)}
              className="input-field"
            >
              <option value="">{t("None (set later in Phase 2)", "بدون (يضاف لاحقاً)")}</option>
              {apps.map((app) => (
                <option key={app.id} value={app.id}>
                  {app.display_name} — {app.package_name} ({app.version_name})
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="btn-secondary"
            >
              {t("Cancel", "إلغاء")}
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{t("Generate & Show QR", "إنشاء وعرض QR")}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* One-time Provisioning QR Modal */}
      <Modal
        open={bundle !== null}
        onClose={() => setBundle(null)}
        title={t("Provisioning QR Code", "رمز QR للتهيئة")}
        subtitle={
          bundle
            ? t(
                "Save or scan this token now — plaintext tokens cannot be retrieved later.",
                "احفظ أو امسح هذا الرمز الآن — لا يمكن استرجاع النص الأصلي لاحقاً.",
              )
            : undefined
        }
        maxWidth="max-w-2xl"
      >
        {bundle && (
          <div className="space-y-5">
            <div className="flex flex-col items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-6 sm:flex-row sm:items-start">
              <div className="shrink-0 rounded-lg border border-slate-200 bg-white p-2 shadow-xs">
                <img
                  src={bundle.qrDataUrl}
                  alt={`Enrollment QR for ${bundle.label}`}
                  className="h-48 w-48"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    {t("Token Label", "الوصف")}
                  </p>
                  <p className="text-sm font-semibold text-[#0F172A]">{bundle.label}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    {t("Expires At", "ينتهي في")}
                  </p>
                  <p className="text-sm text-[#0F172A]">
                    {formatDateTime(bundle.expiresAt, locale)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleDownloadQr}
                    className="btn-primary px-3 py-1.5 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t("Download QR PNG", "تحميل صورة QR")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(bundle.rawToken, "token")}
                    className="btn-secondary px-3 py-1.5 text-xs"
                  >
                    {copiedField === "token" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {copiedField === "token"
                        ? t("Copied token", "تم النسخ")
                        : t("Copy Token", "نسخ الرمز")}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* View Mode Toggle */}
            <div className="space-y-1.5">
              <div className="flex gap-2">
                <label
                  className={viewMode === "android"
                    ? "inline-flex items-center gap-2 rounded border border-primary px-3 py-1.5 text-xs font-medium text-primary"
                    : "inline-flex items-center gap-2 rounded border border-slate-400 px-3 py-1.5 text-xs text-slate-600"}
                >
                  <input
                    type="radio"
                    name="view-mode"
                    value="android"
                    checked={viewMode === "android"}
                    onChange={() => setViewMode("android")}
                    className="hidden"
                  />
                  {t("Android Provisioning", "Android provisioning")}
                </label>
                <label
                  className={viewMode === "json"
                    ? "inline-flex items-center gap-2 rounded border border-primary px-3 py-1.5 text-xs font-medium text-primary"
                    : "inline-flex items-center gap-2 rounded border border-slate-400 px-3 py-1.5 text-xs text-slate-600"}
                >
                  <input
                    type="radio"
                    name="view-mode"
                    value="json"
                    checked={viewMode === "json"}
                    onChange={() => setViewMode("json")}
                    className="hidden"
                  />
                  {t("Raw JSON", "JSON الخام")}
                </label>
              </div>
            </div>

            <div className="space-y-1.5">
              {/* Android Provisioning Payload */}
              {viewMode === "android" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-500">
                    {t("Android Provisioning JSON", "JSON Android provisioning")}
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleCopy(bundle.payloadJson, "json")}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800"
                  >
                    {copiedField === "json" && viewMode === "android" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {copiedField === "json" && viewMode === "android"
                        ? t("Copied JSON", "تم نسخ JSON")
                        : t("Copy JSON", "نسخ JSON")}
                    </span>
                  </button>
                  <pre
                    dir="ltr"
                    className="max-h-56 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800"
                  >
                    {bundle.payloadJson}
                  </pre>
                </div>
              )}
              {/* Raw JSON Payload */}
              {viewMode === "json" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-500">
                    {t("Raw JSON Payload", "JSON الخام")}
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleCopy(bundle.payloadJson, "json")}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800"
                  >
                    {copiedField === "json" && viewMode === "json" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {copiedField === "json" && viewMode === "json"
                        ? t("Copied JSON", "تم نسخ JSON")
                        : t("Copy JSON", "نسخ JSON")}
                    </span>
                  </button>
                  <pre
                    dir="ltr"
                    className="max-h-56 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800"
                  >
                    {bundle.payloadJson}
                  </pre>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

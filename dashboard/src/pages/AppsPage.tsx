import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
  Package,
  ExternalLink,
  AlertCircle,
  Loader2,
  Search,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { HTTPS_URL_REGEX, SHA256_REGEX } from "../lib/crypto";
import { formatBytes, formatDateTime, getSupabaseErrorMessage } from "../lib/format";
import { useAuth } from "../contexts/AuthContext";
import { useI18n } from "../lib/i18n";
import type { AppRow } from "../types/database";
import { StatusBadge } from "../components/StatusBadge";
import { Modal } from "../components/Modal";

interface AppFormState {
  package_name: string;
  display_name: string;
  version_name: string;
  version_code: string;
  download_url: string;
  sha256: string;
  size_bytes: string;
  min_api_level: string;
  release_notes: string;
  is_active: boolean;
  is_mandatory: boolean;
}

const EMPTY_FORM: AppFormState = {
  package_name: "",
  display_name: "",
  version_name: "",
  version_code: "1",
  download_url: "",
  sha256: "",
  size_bytes: "",
  min_api_level: "",
  release_notes: "",
  is_active: true,
  is_mandatory: false,
};

export function AppsPage() {
  const { user } = useAuth();
  const { locale, t } = useI18n();

  const [apps, setApps] = useState<AppRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeOnly, setActiveOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<AppRow | null>(null);
  const [form, setForm] = useState<AppFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fetchApps = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const { data, error: fetchErr } = await supabase
      .from("apps")
      .select("*")
      .order("package_name", { ascending: true })
      .order("version_code", { ascending: false });

    if (fetchErr) {
      setError(getSupabaseErrorMessage(fetchErr));
      setLoading(false);
      return;
    }

    setApps((data ?? []) as AppRow[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchApps();
  }, [fetchApps]);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return apps.filter((app) => {
      if (activeOnly && !app.is_active) return false;
      if (!q) return true;
      return (
        app.display_name.toLowerCase().includes(q) ||
        app.package_name.toLowerCase().includes(q) ||
        app.version_name.toLowerCase().includes(q) ||
        app.sha256.toLowerCase().includes(q)
      );
    });
  }, [apps, search, activeOnly]);

  const openCreate = () => {
    setEditingApp(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (app: AppRow) => {
    setEditingApp(app);
    setForm({
      package_name: app.package_name,
      display_name: app.display_name,
      version_name: app.version_name,
      version_code: String(app.version_code),
      download_url: app.download_url,
      sha256: app.sha256,
      size_bytes: app.size_bytes !== null ? String(app.size_bytes) : "",
      min_api_level: app.min_api_level !== null ? String(app.min_api_level) : "",
      release_notes: app.release_notes ?? "",
      is_active: app.is_active,
      is_mandatory: app.is_mandatory,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setFormError(null);

    const downloadUrl = form.download_url.trim();
    const sha256 = form.sha256.trim().toLowerCase();
    const versionCode = Number(form.version_code);
    const sizeBytes = form.size_bytes.trim() ? Number(form.size_bytes) : null;
    const minApiLevel = form.min_api_level.trim() ? Number(form.min_api_level) : null;

    if (!HTTPS_URL_REGEX.test(downloadUrl)) {
      setFormError(t("download_url must start with https://", "يجب أن يبدأ رابط التحميل بـ https://"));
      return;
    }
    if (!SHA256_REGEX.test(sha256)) {
      setFormError(
        t(
          "sha256 is mandatory and must be exactly 64 hexadecimal characters.",
          "بصمة SHA-256 إلزامية ويجب أن تتكون من 64 حرفاً سداسياً عشرياً.",
        ),
      );
      return;
    }
    if (!Number.isInteger(versionCode) || versionCode < 1) {
      setFormError(t("version_code must be a positive integer.", "يجب أن يكون version_code عدداً صحيحاً موجباً."));
      return;
    }
    if (sizeBytes !== null && (!Number.isInteger(sizeBytes) || sizeBytes < 0)) {
      setFormError(t("size_bytes must be a non-negative integer.", "يجب أن يكون الحجم عدداً صحيحاً غير سالب."));
      return;
    }
    if (minApiLevel !== null && (!Number.isInteger(minApiLevel) || minApiLevel < 1)) {
      setFormError(t("min_api_level must be a positive integer.", "يجب أن يكون min_api_level عدداً صحيحاً موجباً."));
      return;
    }

    setSaving(true);
    const payload = {
      package_name: form.package_name.trim(),
      display_name: form.display_name.trim(),
      version_name: form.version_name.trim(),
      version_code: versionCode,
      download_url: downloadUrl,
      sha256,
      size_bytes: sizeBytes,
      min_api_level: minApiLevel,
      release_notes: form.release_notes.trim() || null,
      is_active: form.is_active,
      is_mandatory: form.is_mandatory,
    };

    const res = editingApp
      ? await supabase.from("apps").update(payload).eq("id", editingApp.id)
      : await supabase.from("apps").insert({ ...payload, created_by: user?.id ?? null });

    setSaving(false);
    if (res.error) {
      setFormError(getSupabaseErrorMessage(res.error));
      return;
    }

    setModalOpen(false);
    await fetchApps();
  };

  const handleDelete = async (app: AppRow) => {
    if (!supabase) return;
    const confirmed = window.confirm(
      t(
        `Delete ${app.display_name} (${app.package_name} v${app.version_name})?`,
        `هل تريد حذف ${app.display_name} (${app.package_name} v${app.version_name})؟`,
      ),
    );
    if (!confirmed) return;

    setError(null);
    const { error: delErr } = await supabase.from("apps").delete().eq("id", app.id);
    if (delErr) {
      setError(getSupabaseErrorMessage(delErr));
      return;
    }
    setApps((prev) => prev.filter((a) => a.id !== app.id));
  };

  const handleToggleActive = async (app: AppRow) => {
    if (!supabase) return;
    const next = !app.is_active;
    const { error: updErr } = await supabase
      .from("apps")
      .update({ is_active: next })
      .eq("id", app.id);
    if (updErr) {
      setError(getSupabaseErrorMessage(updErr));
      return;
    }
    setApps((prev) => prev.map((a) => (a.id === app.id ? { ...a, is_active: next } : a)));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">
            {t("Apps Repository", "مستودع التطبيقات")}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {t(
              "Manage enterprise APK releases with mandatory SHA-256 verification.",
              "إدارة إصدارات APK المؤسسية مع التحقق الإلزامي ببصمة SHA-256.",
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void fetchApps()}
            disabled={loading}
            className="btn-secondary"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            <span>{t("Refresh", "تحديث")}</span>
          </button>
          <button type="button" onClick={openCreate} className="btn-primary">
            <Plus className="h-4 w-4" />
            <span>{t("Add App Release", "إضافة إصدار تطبيق")}</span>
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
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("Search package, name, or SHA-256...", "ابحث بالحزمة أو الاسم أو SHA-256...")}
              className="input-field ps-9"
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={activeOnly}
              onChange={(e) => setActiveOnly(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#0F172A]"
            />
            <span>{t("Active releases only", "الإصدارات النشطة فقط")}</span>
          </label>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-sm text-slate-500">
              <Loader2 className="me-2 h-4 w-4 animate-spin" />
              {t("Loading apps...", "جارٍ تحميل التطبيقات...")}
            </div>
          ) : filteredApps.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <Package className="mx-auto mb-3 h-8 w-8 text-slate-300" />
              <p className="text-sm font-medium text-[#0F172A]">
                {t("No app releases registered", "لا توجد إصدارات تطبيقات مسجلة")}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {t(
                  "Add an HTTPS APK URL and its verified SHA-256 digest to publish to devices.",
                  "أضف رابط HTTPS لملف APK مع بصمة SHA-256 لنشره على الأجهزة.",
                )}
              </p>
            </div>
          ) : (
            <table className="w-full text-start text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-start">{t("Application", "التطبيق")}</th>
                  <th className="px-4 py-3 text-start">{t("Version", "الإصدار")}</th>
                  <th className="px-4 py-3 text-start">{t("Status", "الحالة")}</th>
                  <th className="px-4 py-3 text-start">SHA-256</th>
                  <th className="px-4 py-3 text-start">{t("Size", "الحجم")}</th>
                  <th className="px-4 py-3 text-start">{t("Updated", "التحديث")}</th>
                  <th className="px-4 py-3 text-end">{t("Actions", "الإجراءات")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredApps.map((app) => (
                  <tr key={app.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#0F172A]">{app.display_name}</p>
                      <p className="font-mono text-xs text-slate-500" dir="ltr">
                        {app.package_name}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700" dir="ltr">
                      <span className="font-medium">{app.version_name}</span>
                      <span className="ms-1 text-slate-400">({app.version_code})</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(app)}
                          title={t("Toggle active status", "تغيير حالة التفعيل")}
                        >
                          <StatusBadge status={app.is_active ? "ACTIVE" : "INACTIVE"} />
                        </button>
                        {app.is_mandatory && (
                          <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700">
                            {t("Mandatory", "إلزامي")}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600" dir="ltr" title={app.sha256}>
                      {app.sha256.slice(0, 14)}…{app.sha256.slice(-6)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">
                      {formatBytes(app.size_bytes)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {formatDateTime(app.updated_at, locale)}
                    </td>
                    <td className="px-4 py-3 text-end">
                      <div className="inline-flex items-center justify-end gap-1">
                        <a
                          href={app.download_url}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-blue-700"
                          title={t("Open download URL", "فتح رابط التحميل")}
                          aria-label="Open download URL"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                        <button
                          type="button"
                          onClick={() => openEdit(app)}
                          className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#0F172A]"
                          title={t("Edit app release", "تعديل الإصدار")}
                          aria-label="Edit app release"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(app)}
                          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                          title={t("Delete app release", "حذف الإصدار")}
                          aria-label="Delete app release"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingApp
            ? t("Edit App Release", "تعديل إصدار التطبيق")
            : t("Add App Release", "إضافة إصدار تطبيق")
        }
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="app-display" className="text-sm font-medium text-[#0F172A]">
                {t("Display Name", "اسم العرض")} *
              </label>
              <input
                id="app-display"
                required
                value={form.display_name}
                onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                placeholder="Aman MDM Agent"
                className="input-field"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="app-pkg" className="text-sm font-medium text-[#0F172A]">
                {t("Package Name", "اسم الحزمة")} *
              </label>
              <input
                id="app-pkg"
                dir="ltr"
                required
                value={form.package_name}
                onChange={(e) => setForm({ ...form, package_name: e.target.value })}
                placeholder="com.example.mdm.agent"
                className="input-field font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label htmlFor="app-vname" className="text-sm font-medium text-[#0F172A]">
                {t("Version Name", "اسم الإصدار")} *
              </label>
              <input
                id="app-vname"
                dir="ltr"
                required
                value={form.version_name}
                onChange={(e) => setForm({ ...form, version_name: e.target.value })}
                placeholder="1.0.0"
                className="input-field font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="app-vcode" className="text-sm font-medium text-[#0F172A]">
                {t("Version Code", "رقم الإصدار")} *
              </label>
              <input
                id="app-vcode"
                type="number"
                min={1}
                required
                value={form.version_code}
                onChange={(e) => setForm({ ...form, version_code: e.target.value })}
                className="input-field font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="app-api" className="text-sm font-medium text-[#0F172A]">
                {t("Min API Level", "أدنى API")}
              </label>
              <input
                id="app-api"
                type="number"
                min={1}
                max={100}
                value={form.min_api_level}
                onChange={(e) => setForm({ ...form, min_api_level: e.target.value })}
                placeholder="26"
                className="input-field font-mono text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="app-url" className="text-sm font-medium text-[#0F172A]">
              {t("Download URL (HTTPS)", "رابط التحميل (HTTPS)")} *
            </label>
            <input
              id="app-url"
              type="url"
              dir="ltr"
              required
              value={form.download_url}
              onChange={(e) => setForm({ ...form, download_url: e.target.value })}
              placeholder="https://cdn.example.com/releases/agent-1.0.0.apk"
              className="input-field font-mono text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="app-sha" className="text-sm font-medium text-[#0F172A]">
              {t("SHA-256 Digest (64 hex chars)", "بصمة SHA-256 (64 حرفاً)")} *
            </label>
            <input
              id="app-sha"
              dir="ltr"
              required
              minLength={64}
              maxLength={64}
              value={form.sha256}
              onChange={(e) => setForm({ ...form, sha256: e.target.value })}
              className="input-field font-mono text-xs"
              placeholder="64 hexadecimal characters"
            />
            {form.sha256.length > 0 && !SHA256_REGEX.test(form.sha256.trim()) && (
              <p className="text-xs text-red-600">
                {t("Must be 64 hexadecimal characters (0-9, a-f).", "يجب أن تتكون من 64 حرفاً سداسياً عشرياً.")}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="app-size" className="text-sm font-medium text-[#0F172A]">
                {t("Size (bytes)", "الحجم بالبايت")}
              </label>
              <input
                id="app-size"
                type="number"
                min={0}
                value={form.size_bytes}
                onChange={(e) => setForm({ ...form, size_bytes: e.target.value })}
                className="input-field font-mono text-xs"
              />
            </div>

            <div className="flex items-end gap-5 pb-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-[#0F172A]"
                />
                <span>{t("Active", "نشط")}</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={form.is_mandatory}
                  onChange={(e) => setForm({ ...form, is_mandatory: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-[#0F172A]"
                />
                <span>{t("Mandatory", "إلزامي")}</span>
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="app-notes" className="text-sm font-medium text-[#0F172A]">
              {t("Release Notes", "ملاحظات الإصدار")}
            </label>
            <textarea
              id="app-notes"
              rows={3}
              value={form.release_notes}
              onChange={(e) => setForm({ ...form, release_notes: e.target.value })}
              className="input-field"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="btn-secondary"
            >
              {t("Cancel", "إلغاء")}
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {editingApp
                  ? t("Save Changes", "حفظ التعديلات")
                  : t("Add Release", "إضافة الإصدار")}
              </span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Search,
  RefreshCw,
  BatteryCharging,
  Battery,
  Shield,
  Terminal,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import {
  deviceDisplayTitle,
  formatDateTime,
  formatRelativeTime,
  getSupabaseErrorMessage,
  summarizeSecurityState,
} from "../lib/format";
import { useI18n } from "../lib/i18n";
import type {
  DeviceReportRow,
  DeviceRow,
  DeviceStatus,
  PolicyRow,
} from "../types/database";
import { StatusBadge } from "../components/StatusBadge";
import { Modal } from "../components/Modal";

const DEVICE_STATUSES: Array<"ALL" | DeviceStatus> = [
  "ALL",
  "ACTIVE",
  "SUSPENDED",
  "WIPED",
  "DECOMMISSIONED",
];

const DEVICE_SELECT =
  "id, external_id, enrollment_token_id, display_name, manufacturer, model, serial_number, android_version, api_level, agent_version, battery_level, is_charging, applied_policy_id, applied_policy_version, status, enrolled_at, last_seen_at, created_at, updated_at";

export function DevicesPage() {
  const { locale, t } = useI18n();
  const navigate = useNavigate();

  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [policiesMap, setPoliciesMap] = useState<Record<string, PolicyRow>>({});
  const [latestReports, setLatestReports] = useState<Record<string, DeviceReportRow>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | DeviceStatus>("ALL");
  const [selectedDevice, setSelectedDevice] = useState<DeviceRow | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [devicesRes, policiesRes, reportsRes] = await Promise.all([
      supabase
        .from("devices")
        .select(DEVICE_SELECT)
        .order("last_seen_at", { ascending: false, nullsFirst: false })
        .order("enrolled_at", { ascending: false }),
      supabase.from("policies").select("id, name, version, description, payload, is_active, created_by, created_at, updated_at"),
      supabase
        .from("device_reports")
        .select(
          "id, device_id, battery_level, is_charging, android_version, api_level, agent_version, applied_policy_version, command_results, security_state, reported_at",
        )
        .order("reported_at", { ascending: false })
        .limit(500),
    ]);

    if (devicesRes.error) {
      setError(getSupabaseErrorMessage(devicesRes.error));
      setLoading(false);
      return;
    }

    const pMap: Record<string, PolicyRow> = {};
    if (!policiesRes.error && policiesRes.data) {
      for (const p of policiesRes.data as PolicyRow[]) {
        pMap[p.id] = p;
      }
    }

    const rMap: Record<string, DeviceReportRow> = {};
    if (!reportsRes.error && reportsRes.data) {
      for (const r of reportsRes.data as DeviceReportRow[]) {
        if (!rMap[r.device_id]) {
          rMap[r.device_id] = r;
        }
      }
    }

    setDevices((devicesRes.data ?? []) as DeviceRow[]);
    setPoliciesMap(pMap);
    setLatestReports(rMap);
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const stats = useMemo(() => {
    const active = devices.filter((d) => d.status === "ACTIVE").length;
    const withSecurityState = devices.filter(
      (d) => summarizeSecurityState(latestReports[d.id]?.security_state) !== null,
    ).length;
    const staleThreshold = Date.now() - 24 * 60 * 60 * 1000;
    const stale = devices.filter(
      (d) =>
        d.status === "ACTIVE" &&
        (!d.last_seen_at || new Date(d.last_seen_at).getTime() < staleThreshold),
    ).length;
    return { total: devices.length, active, withSecurityState, stale };
  }, [devices, latestReports]);

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (statusFilter !== "ALL" && d.status !== statusFilter) return false;
      if (!q) return true;
      return [
        d.display_name,
        d.manufacturer,
        d.model,
        d.serial_number,
        d.external_id,
        d.android_version,
        d.id,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q));
    });
  }, [devices, search, statusFilter]);

  const handleUpdateDeviceStatus = async (device: DeviceRow, nextStatus: DeviceStatus) => {
    if (!supabase || device.status === nextStatus) return;
    setUpdatingStatus(true);
    setError(null);

    const { error: updateErr } = await supabase
      .from("devices")
      .update({ status: nextStatus })
      .eq("id", device.id);

    setUpdatingStatus(false);
    if (updateErr) {
      setError(getSupabaseErrorMessage(updateErr));
      return;
    }

    setDevices((prev) =>
      prev.map((d) => (d.id === device.id ? { ...d, status: nextStatus } : d)),
    );
    setSelectedDevice((prev) =>
      prev && prev.id === device.id ? { ...prev, status: nextStatus } : prev,
    );
  };

  const selectedReport = selectedDevice ? latestReports[selectedDevice.id] : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">
            {t("Devices", "الأجهزة")}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {t(
              "Live fleet inventory, applied policies, and latest security state telemetry.",
              "حالة أسطول الأجهزة والسياسات المطبقة وآخر تقارير الحالة الأمنية.",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchData()}
          disabled={loading}
          className="btn-secondary self-start sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          <span>{t("Refresh", "تحديث")}</span>
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Real fleet metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="card-surface p-4">
          <p className="text-xs font-medium text-slate-500">
            {t("Enrolled Devices", "الأجهزة المسجلة")}
          </p>
          <p className="mt-1 text-2xl font-semibold text-[#0F172A] tabular-nums">
            {stats.total}
          </p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs font-medium text-slate-500">
            {t("Active", "نشط")}
          </p>
          <p className="mt-1 text-2xl font-semibold text-emerald-700 tabular-nums">
            {stats.active}
          </p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs font-medium text-slate-500">
            {t("Security State Reported", "أرسلت الحالة الأمنية")}
          </p>
          <p className="mt-1 text-2xl font-semibold text-[#0F172A] tabular-nums">
            {stats.withSecurityState}
          </p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs font-medium text-slate-500">
            {t("Unseen > 24h", "غير متصل > 24 ساعة")}
          </p>
          <p className="mt-1 text-2xl font-semibold text-amber-700 tabular-nums">
            {stats.stale}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="card-surface overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(
                "Search name, model, serial, external ID...",
                "ابحث بالاسم أو الطراز أو الرقم التسلسلي...",
              )}
              className="input-field ps-9"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DEVICE_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  statusFilter === st
                    ? "border-[#0F172A] bg-[#0F172A] text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-[#0F172A]"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-sm text-slate-500">
              <Loader2 className="me-2 h-4 w-4 animate-spin" />
              {t("Loading devices...", "جارٍ تحميل الأجهزة...")}
            </div>
          ) : filteredDevices.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <p className="text-sm font-medium text-[#0F172A]">
                {devices.length === 0
                  ? t("No devices enrolled yet", "لا توجد أجهزة مسجلة بعد")
                  : t("No devices match your filters", "لا توجد أجهزة مطابقة للبحث")}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {devices.length === 0
                  ? t(
                      "Generate an enrollment token to provision your first Android device.",
                      "أنشئ رمز تسجيل لتسجيل أول جهاز أندرويد.",
                    )
                  : t("Try clearing your search or status filter.", "جرّب مسح البحث أو تغيير الفلتر.")}
              </p>
            </div>
          ) : (
            <table className="w-full text-start text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-start">{t("Device", "الجهاز")}</th>
                  <th className="px-4 py-3 text-start">{t("Status", "الحالة")}</th>
                  <th className="px-4 py-3 text-start">{t("Last Seen", "آخر ظهور")}</th>
                  <th className="px-4 py-3 text-start">{t("Android", "أندرويد")}</th>
                  <th className="px-4 py-3 text-start">{t("Battery", "البطارية")}</th>
                  <th className="px-4 py-3 text-start">{t("Policy", "السياسة")}</th>
                  <th className="px-4 py-3 text-start">{t("Security State", "الحالة الأمنية")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredDevices.map((device) => {
                  const policy = device.applied_policy_id
                    ? policiesMap[device.applied_policy_id]
                    : undefined;
                  const report = latestReports[device.id];
                  const sec = summarizeSecurityState(report?.security_state);

                  return (
                    <tr
                      key={device.id}
                      onClick={() => setSelectedDevice(device)}
                      className="cursor-pointer transition-colors hover:bg-slate-50"
                    >
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#0F172A]">
                          {deviceDisplayTitle(device)}
                        </p>
                        <p className="font-mono text-xs text-slate-500" dir="ltr">
                          {device.serial_number ?? device.external_id ?? device.id.slice(0, 8)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={device.status} />
                      </td>
                      <td className="px-4 py-3 text-slate-600" title={formatDateTime(device.last_seen_at, locale)}>
                        {formatRelativeTime(device.last_seen_at, locale)}
                      </td>
                      <td className="px-4 py-3 text-slate-700" dir="ltr">
                        {device.android_version ? (
                          <span>
                            {device.android_version}
                            {device.api_level ? (
                              <span className="text-slate-400"> (API {device.api_level})</span>
                            ) : null}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700 tabular-nums">
                        {device.battery_level !== null ? (
                          <span className="inline-flex items-center gap-1.5">
                            {device.is_charging ? (
                              <BatteryCharging className="h-4 w-4 text-emerald-600" />
                            ) : (
                              <Battery
                                className={`h-4 w-4 ${
                                  device.battery_level <= 20 ? "text-red-500" : "text-slate-400"
                                }`}
                              />
                            )}
                            <span>{device.battery_level}%</span>
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {device.applied_policy_version !== null ? (
                          <span className="inline-flex items-center gap-1">
                            {policy ? (
                              <span className="max-w-[140px] truncate">{policy.name}</span>
                            ) : null}
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700" dir="ltr">
                              v{device.applied_policy_version}
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {sec ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {sec.patchLevel ? (
                              <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-700" dir="ltr">
                                <Shield className="h-3 w-3 text-blue-700" />
                                {sec.patchLevel}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-600">
                                {sec.fieldCount} {t("fields", "حقول")}
                              </span>
                            )}
                            {sec.complianceStatus ? (
                              <StatusBadge status={sec.complianceStatus} />
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {t("No report", "لا يوجد تقرير")}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Device Details Modal */}
      <Modal
        open={selectedDevice !== null}
        onClose={() => setSelectedDevice(null)}
        title={selectedDevice ? deviceDisplayTitle(selectedDevice) : ""}
        subtitle={selectedDevice ? `ID: ${selectedDevice.id}` : undefined}
        maxWidth="max-w-2xl"
      >
        {selectedDevice && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-medium text-slate-500">
                  {t("Status", "الحالة")}
                </span>
                <select
                  value={selectedDevice.status}
                  disabled={updatingStatus}
                  onChange={(e) =>
                    void handleUpdateDeviceStatus(
                      selectedDevice,
                      e.target.value as DeviceStatus,
                    )
                  }
                  className="input-field w-auto py-1.5 text-xs font-medium"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                  <option value="WIPED">WIPED</option>
                  <option value="DECOMMISSIONED">DECOMMISSIONED</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/commands?device=${selectedDevice.id}`)}
                className="btn-primary px-3 py-1.5 text-xs"
              >
                <Terminal className="h-3.5 w-3.5" />
                <span>{t("Send Command", "إرسال أمر")}</span>
              </button>
            </div>

            <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  {t("Manufacturer / Model", "الشركة / الطراز")}
                </dt>
                <dd className="mt-0.5 text-[#0F172A]">
                  {[selectedDevice.manufacturer, selectedDevice.model].filter(Boolean).join(" ") || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  {t("Serial Number", "الرقم التسلسلي")}
                </dt>
                <dd className="mt-0.5 font-mono text-xs text-[#0F172A]" dir="ltr">
                  {selectedDevice.serial_number ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  {t("External ID", "المعرف الخارجي")}
                </dt>
                <dd className="mt-0.5 font-mono text-xs text-[#0F172A]" dir="ltr">
                  {selectedDevice.external_id ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  {t("Agent Version", "إصدار العميل")}
                </dt>
                <dd className="mt-0.5 font-mono text-xs text-[#0F172A]" dir="ltr">
                  {selectedDevice.agent_version ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  {t("Enrolled At", "تاريخ التسجيل")}
                </dt>
                <dd className="mt-0.5 text-[#0F172A]">
                  {formatDateTime(selectedDevice.enrolled_at, locale)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  {t("Last Seen", "آخر اتصال")}
                </dt>
                <dd className="mt-0.5 text-[#0F172A]">
                  {formatDateTime(selectedDevice.last_seen_at, locale)}
                </dd>
              </div>
            </dl>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  {t("Latest security_state Report", "أحدث تقرير security_state")}
                </h3>
                {selectedReport && (
                  <span className="text-xs text-slate-500">
                    {formatDateTime(selectedReport.reported_at, locale)}
                  </span>
                )}
              </div>
              {selectedReport?.security_state ? (
                <pre
                  dir="ltr"
                  className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs text-slate-800"
                >
                  {JSON.stringify(selectedReport.security_state, null, 2)}
                </pre>
              ) : (
                <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                  {t(
                    "No security_state JSONB payload reported by this device yet.",
                    "لم يرسل هذا الجهاز بيانات security_state بعد.",
                  )}
                </p>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

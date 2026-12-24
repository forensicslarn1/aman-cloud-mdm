import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Send,
  RefreshCw,
  AlertCircle,
  Loader2,
  Terminal,
  AlertTriangle,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import {
  deviceDisplayTitle,
  formatDateTime,
  getSupabaseErrorMessage,
  parseJsonObject,
} from "../lib/format";
import { useAuth } from "../contexts/AuthContext";
import { useI18n } from "../lib/i18n";
import type {
  CommandRow,
  CommandStatus,
  CommandType,
  DeviceRow,
} from "../types/database";
import { StatusBadge } from "../components/StatusBadge";
import { Modal } from "../components/Modal";
import { JsonField } from "../components/JsonField";

const COMMAND_TYPES: CommandType[] = [
  "LOCK",
  "REBOOT",
  "SYNC_POLICY",
  "WIPE",
  "CUSTOM",
];

const COMMAND_STATUSES: Array<"ALL" | CommandStatus> = [
  "ALL",
  "PENDING",
  "DELIVERED",
  "APPLIED",
  "FAILED",
];

export function CommandsPage() {
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const [searchParams] = useSearchParams();

  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [commands, setCommands] = useState<CommandRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [selectedDeviceIds, setSelectedDeviceIds] = useState<Set<string>>(() => {
    const preselected = searchParams.get("device");
    return preselected ? new Set([preselected]) : new Set();
  });
  const [commandType, setCommandType] = useState<CommandType>("SYNC_POLICY");
  const [payloadText, setPayloadText] = useState("{}");
  const [expiryHours, setExpiryHours] = useState(24);
  const [dispatching, setDispatching] = useState(false);
  const [confirmWipeOpen, setConfirmWipeOpen] = useState(false);

  const [statusFilter, setStatusFilter] = useState<"ALL" | CommandStatus>("ALL");
  const [selectedCommand, setSelectedCommand] = useState<CommandRow | null>(null);

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [devicesRes, commandsRes] = await Promise.all([
      supabase
        .from("devices")
        .select(
          "id, external_id, enrollment_token_id, display_name, manufacturer, model, serial_number, android_version, api_level, agent_version, battery_level, is_charging, applied_policy_id, applied_policy_version, status, enrolled_at, last_seen_at, created_at, updated_at",
        )
        .order("display_name", { ascending: true, nullsFirst: false }),
      supabase
        .from("commands")
        .select("*")
        .order("issued_at", { ascending: false })
        .limit(200),
    ]);

    if (commandsRes.error) {
      setError(getSupabaseErrorMessage(commandsRes.error));
      setLoading(false);
      return;
    }

    setDevices((devicesRes.data ?? []) as DeviceRow[]);
    setCommands((commandsRes.data ?? []) as CommandRow[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const deviceMap = useMemo(
    () => Object.fromEntries(devices.map((d) => [d.id, d])),
    [devices],
  );

  const filteredCommands = useMemo(() => {
    if (statusFilter === "ALL") return commands;
    return commands.filter((c) => c.status === statusFilter);
  }, [commands, statusFilter]);

  const toggleDevice = (id: string) => {
    setSelectedDeviceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllActive = () => {
    const activeIds = devices.filter((d) => d.status === "ACTIVE").map((d) => d.id);
    setSelectedDeviceIds(new Set(activeIds));
  };

  const executeDispatch = async () => {
    if (!supabase) return;
    setError(null);
    setSuccessMsg(null);

    const parsedPayload = parseJsonObject(payloadText);
    if ("error" in parsedPayload) {
      setError(parsedPayload.error);
      return;
    }

    if (selectedDeviceIds.size === 0) {
      setError(t("Select at least one target device.", "اختر جهازاً واحداً على الأقل."));
      return;
    }

    setDispatching(true);
    const expiresAt =
      expiryHours > 0
        ? new Date(Date.now() + expiryHours * 3600 * 1000).toISOString()
        : null;

    const rows = [...selectedDeviceIds].map((deviceId) => ({
      device_id: deviceId,
      command_type: commandType,
      payload: parsedPayload.value,
      status: "PENDING" as const,
      issued_by: user?.id ?? null,
      expires_at: expiresAt,
    }));

    const { error: insertErr } = await supabase.from("commands").insert(rows);
    setDispatching(false);
    setConfirmWipeOpen(false);

    if (insertErr) {
      setError(getSupabaseErrorMessage(insertErr));
      return;
    }

    setSuccessMsg(
      t(
        `Dispatched ${commandType} to ${rows.length} device(s).`,
        `تم إرسال الأمر ${commandType} إلى ${rows.length} جهاز.`,
      ),
    );
    setSelectedDeviceIds(new Set());
    if (commandType !== "CUSTOM") setPayloadText("{}");
    await fetchData();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const parsedPayload = parseJsonObject(payloadText);
    if ("error" in parsedPayload) {
      setError(parsedPayload.error);
      return;
    }
    if (selectedDeviceIds.size === 0) {
      setError(t("Select at least one target device.", "اختر جهازاً واحداً على الأقل."));
      return;
    }
    if (commandType === "WIPE") {
      setConfirmWipeOpen(true);
      return;
    }
    void executeDispatch();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">
            {t("Commands", "الأوامر")}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {t(
              "Dispatch remote device actions and monitor command lifecycle delivery.",
              "إرسال أوامر التحكم عن بُعد وتتبع دورة حياة تنفيذها.",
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

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          {successMsg}
        </div>
      )}

      {/* Dispatch Panel */}
      <form onSubmit={handleSubmit} className="card-surface p-5 space-y-5">
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <Terminal className="h-4 w-4 text-slate-600" />
          <h2 className="text-sm font-semibold text-[#0F172A]">
            {t("Dispatch Command", "إرسال أمر جديد")}
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="cmd-type" className="text-sm font-medium text-[#0F172A]">
                  {t("Command Type", "نوع الأمر")}
                </label>
                <select
                  id="cmd-type"
                  value={commandType}
                  onChange={(e) => setCommandType(e.target.value as CommandType)}
                  className="input-field font-mono text-xs"
                >
                  {COMMAND_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="cmd-expiry" className="text-sm font-medium text-[#0F172A]">
                  {t("Expiry", "انتهاء الصلاحية")}
                </label>
                <select
                  id="cmd-expiry"
                  value={expiryHours}
                  onChange={(e) => setExpiryHours(Number(e.target.value))}
                  className="input-field"
                >
                  <option value={1}>{t("1 hour", "ساعة واحدة")}</option>
                  <option value={24}>{t("24 hours", "24 ساعة")}</option>
                  <option value={168}>{t("7 days", "7 أيام")}</option>
                  <option value={0}>{t("No expiration", "بدون انتهاء")}</option>
                </select>
              </div>
            </div>

            <JsonField
              id="cmd-payload"
              label={t("Command Payload (JSON)", "بيانات الأمر (JSON)")}
              value={payloadText}
              onChange={setPayloadText}
              rows={5}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[#0F172A]">
                {t("Target Devices", "الأجهزة المستهدفة")} ({selectedDeviceIds.size})
              </span>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={selectAllActive}
                  className="font-medium text-blue-700 hover:text-blue-800"
                >
                  {t("Select Active", "تحديد النشطة")}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDeviceIds(new Set())}
                  className="font-medium text-slate-500 hover:text-slate-700"
                >
                  {t("Clear", "مسح")}
                </button>
              </div>
            </div>
            {devices.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-xs text-slate-500">
                {t("No enrolled devices available.", "لا توجد أجهزة مسجلة لإرسال الأوامر إليها.")}
              </p>
            ) : (
              <div className="max-h-56 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
                {devices.map((device) => (
                  <label
                    key={device.id}
                    className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-sm hover:bg-slate-50"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedDeviceIds.has(device.id)}
                        onChange={() => toggleDevice(device.id)}
                        className="h-4 w-4 rounded border-slate-300 text-[#0F172A]"
                      />
                      <span className="truncate font-medium text-[#0F172A]">
                        {deviceDisplayTitle(device)}
                      </span>
                    </div>
                    <StatusBadge status={device.status} />
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end border-t border-slate-200 pt-4">
          <button
            type="submit"
            disabled={dispatching || devices.length === 0}
            className={commandType === "WIPE" ? "btn-danger" : "btn-primary"}
          >
            {dispatching ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            <span>
              {t(`Queue ${commandType}`, `إرسال ${commandType}`)}
            </span>
          </button>
        </div>
      </form>

      {/* Lifecycle History */}
      <div className="card-surface overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-[#0F172A]">
            {t("Command Lifecycle History", "سجل دورة حياة الأوامر")}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {COMMAND_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  statusFilter === st
                    ? "border-[#0F172A] bg-[#0F172A] text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center py-14 text-sm text-slate-500">
              <Loader2 className="me-2 h-4 w-4 animate-spin" />
              {t("Loading commands...", "جارٍ تحميل الأوامر...")}
            </div>
          ) : filteredCommands.length === 0 ? (
            <p className="px-6 py-14 text-center text-sm text-slate-500">
              {t("No commands found.", "لا توجد أوامر مسجلة.")}
            </p>
          ) : (
            <table className="w-full text-start text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-start">{t("Command", "الأمر")}</th>
                  <th className="px-4 py-3 text-start">{t("Device", "الجهاز")}</th>
                  <th className="px-4 py-3 text-start">{t("Status", "الحالة")}</th>
                  <th className="px-4 py-3 text-start">{t("Issued", "تاريخ الإرسال")}</th>
                  <th className="px-4 py-3 text-start">{t("Delivered", "تاريخ التسليم")}</th>
                  <th className="px-4 py-3 text-start">{t("Completed", "تاريخ الإنجاز")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredCommands.map((cmd) => {
                  const dev = deviceMap[cmd.device_id];
                  const completedAt = cmd.applied_at ?? cmd.failed_at;
                  return (
                    <tr
                      key={cmd.id}
                      onClick={() => setSelectedCommand(cmd)}
                      className="cursor-pointer hover:bg-slate-50"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0F172A]">
                        {cmd.command_type}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {dev ? deviceDisplayTitle(dev) : cmd.device_id.slice(0, 8)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={cmd.status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatDateTime(cmd.issued_at, locale)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatDateTime(cmd.delivered_at, locale)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatDateTime(completedAt, locale)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Destructive WIPE Confirmation */}
      <Modal
        open={confirmWipeOpen}
        onClose={() => setConfirmWipeOpen(false)}
        title={t("Confirm Remote Wipe", "تأكيد أمر المسح الكامل")}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <p>
              {t(
                `You are about to queue a factory WIPE command for ${selectedDeviceIds.size} device(s). This action cannot be undone once executed by the agent.`,
                `أنت على وشك إرسال أمر مسح كامل (WIPE) إلى ${selectedDeviceIds.size} جهاز. لا يمكن التراجع بعد التنفيذ.`,
              )}
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmWipeOpen(false)}
              className="btn-secondary"
            >
              {t("Cancel", "إلغاء")}
            </button>
            <button
              type="button"
              disabled={dispatching}
              onClick={() => void executeDispatch()}
              className="btn-danger"
            >
              {dispatching && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{t("Confirm WIPE", "تأكيد المسح")}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Command Details Modal */}
      <Modal
        open={selectedCommand !== null}
        onClose={() => setSelectedCommand(null)}
        title={selectedCommand ? selectedCommand.command_type : ""}
        subtitle={selectedCommand ? `ID: ${selectedCommand.id}` : undefined}
      >
        {selectedCommand && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">{t("Status", "الحالة")}</span>
              <StatusBadge status={selectedCommand.status} />
            </div>
            {selectedCommand.error_message && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {selectedCommand.error_message}
              </div>
            )}
            <div className="space-y-1.5">
              <h3 className="text-xs font-medium text-slate-500">
                {t("Payload", "البيانات المرسلة")}
              </h3>
              <pre
                dir="ltr"
                className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800"
              >
                {JSON.stringify(selectedCommand.payload, null, 2)}
              </pre>
            </div>
            {selectedCommand.result && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-medium text-slate-500">
                  {t("Execution Result", "نتيجة التنفيذ")}
                </h3>
                <pre
                  dir="ltr"
                  className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800"
                >
                  {JSON.stringify(selectedCommand.result, null, 2)}
                </pre>
              </div>
            )}
            <dl className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 text-xs">
              <div>
                <dt className="text-slate-500">{t("Issued", "الإرسال")}</dt>
                <dd className="mt-0.5 text-[#0F172A]">{formatDateTime(selectedCommand.issued_at, locale)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t("Expires", "الانتهاء")}</dt>
                <dd className="mt-0.5 text-[#0F172A]">{formatDateTime(selectedCommand.expires_at, locale)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t("Delivered", "التسليم")}</dt>
                <dd className="mt-0.5 text-[#0F172A]">{formatDateTime(selectedCommand.delivered_at, locale)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{selectedCommand.failed_at ? t("Failed", "الفشل") : t("Applied", "التطبيق")}</dt>
                <dd className="mt-0.5 text-[#0F172A]">
                  {formatDateTime(selectedCommand.applied_at ?? selectedCommand.failed_at, locale)}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </Modal>
    </div>
  );
}

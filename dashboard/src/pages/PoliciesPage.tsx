import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
  GitBranchPlus,
  Link2,
  AlertCircle,
  Loader2,
  ShieldCheck,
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
  DeviceRow,
  PolicyAssignmentRow,
  PolicyRow,
} from "../types/database";
import { StatusBadge } from "../components/StatusBadge";
import { Modal } from "../components/Modal";
import { JsonField } from "../components/JsonField";

const DEFAULT_POLICY_JSON = `{
  "password_min_length": 6,
  "screen_lock_timeout_seconds": 300,
  "usb_debugging_disabled": true
}`;

type EditorMode = "create" | "edit" | "new_version";

export function PoliciesPage() {
  const { user } = useAuth();
  const { locale, t } = useI18n();

  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [assignments, setAssignments] = useState<PolicyAssignmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<EditorMode>("create");
  const [editingPolicy, setEditingPolicy] = useState<PolicyRow | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [version, setVersion] = useState(1);
  const [payloadText, setPayloadText] = useState(DEFAULT_POLICY_JSON);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [assignPolicy, setAssignPolicy] = useState<PolicyRow | null>(null);
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<Set<string>>(new Set());
  const [assigning, setAssigning] = useState(false);

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [policiesRes, devicesRes, assignmentsRes] = await Promise.all([
      supabase
        .from("policies")
        .select("*")
        .order("name", { ascending: true })
        .order("version", { ascending: false }),
      supabase
        .from("devices")
        .select(
          "id, external_id, enrollment_token_id, display_name, manufacturer, model, serial_number, android_version, api_level, agent_version, battery_level, is_charging, applied_policy_id, applied_policy_version, status, enrolled_at, last_seen_at, created_at, updated_at",
        )
        .order("display_name", { ascending: true, nullsFirst: false }),
      supabase
        .from("policy_assignments")
        .select("*")
        .eq("is_active", true),
    ]);

    if (policiesRes.error) {
      setError(getSupabaseErrorMessage(policiesRes.error));
      setLoading(false);
      return;
    }

    setPolicies((policiesRes.data ?? []) as PolicyRow[]);
    setDevices((devicesRes.data ?? []) as DeviceRow[]);
    setAssignments((assignmentsRes.data ?? []) as PolicyAssignmentRow[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const assignmentCountByPolicy = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const a of assignments) {
      counts[a.policy_id] = (counts[a.policy_id] ?? 0) + 1;
    }
    return counts;
  }, [assignments]);

  const activePolicyByDevice = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of assignments) {
      map[a.device_id] = a.policy_id;
    }
    return map;
  }, [assignments]);

  const openCreateModal = () => {
    setEditorMode("create");
    setEditingPolicy(null);
    setName("");
    setDescription("");
    setVersion(1);
    setPayloadText(DEFAULT_POLICY_JSON);
    setIsActive(true);
    setFormError(null);
    setEditorOpen(true);
  };

  const openEditModal = (policy: PolicyRow) => {
    setEditorMode("edit");
    setEditingPolicy(policy);
    setName(policy.name);
    setDescription(policy.description ?? "");
    setVersion(policy.version);
    setPayloadText(JSON.stringify(policy.payload, null, 2));
    setIsActive(policy.is_active);
    setFormError(null);
    setEditorOpen(true);
  };

  const openNewVersionModal = (policy: PolicyRow) => {
    const maxVersion = policies
      .filter((p) => p.name === policy.name)
      .reduce((max, p) => Math.max(max, p.version), policy.version);

    setEditorMode("new_version");
    setEditingPolicy(policy);
    setName(policy.name);
    setDescription(policy.description ?? "");
    setVersion(maxVersion + 1);
    setPayloadText(JSON.stringify(policy.payload, null, 2));
    setIsActive(true);
    setFormError(null);
    setEditorOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setFormError(null);

    const parsedPayload = parseJsonObject(payloadText);
    if ("error" in parsedPayload) {
      setFormError(parsedPayload.error);
      return;
    }

    setSaving(true);
    if (editorMode === "edit" && editingPolicy) {
      const { error: updateErr } = await supabase
        .from("policies")
        .update({
          name: name.trim(),
          description: description.trim() || null,
          payload: parsedPayload.value,
          is_active: isActive,
        })
        .eq("id", editingPolicy.id);

      setSaving(false);
      if (updateErr) {
        setFormError(getSupabaseErrorMessage(updateErr));
        return;
      }
    } else {
      const { error: insertErr } = await supabase.from("policies").insert({
        name: name.trim(),
        description: description.trim() || null,
        version: Math.max(1, Math.floor(version)),
        payload: parsedPayload.value,
        is_active: isActive,
        created_by: user?.id ?? null,
      });

      setSaving(false);
      if (insertErr) {
        setFormError(getSupabaseErrorMessage(insertErr));
        return;
      }
    }

    setEditorOpen(false);
    await fetchData();
  };

  const handleDelete = async (policy: PolicyRow) => {
    if (!supabase) return;
    const count = assignmentCountByPolicy[policy.id] ?? 0;
    const confirmed = window.confirm(
      count > 0
        ? t(
            `Policy "${policy.name} v${policy.version}" is assigned to ${count} device(s). Unassign them first or delete may fail. Continue?`,
            `السياسة "${policy.name} v${policy.version}" مرتبطة بـ ${count} جهاز. هل تريد المتابعة؟`,
          )
        : t(
            `Delete policy "${policy.name} v${policy.version}"?`,
            `هل تريد حذف السياسة "${policy.name} v${policy.version}"؟`,
          ),
    );
    if (!confirmed) return;

    setError(null);
    const { error: delErr } = await supabase
      .from("policies")
      .delete()
      .eq("id", policy.id);

    if (delErr) {
      setError(getSupabaseErrorMessage(delErr));
      return;
    }

    await fetchData();
  };

  const openAssignModal = (policy: PolicyRow) => {
    setAssignPolicy(policy);
    const assignedIds = new Set(
      assignments.filter((a) => a.policy_id === policy.id).map((a) => a.device_id),
    );
    setSelectedDeviceIds(assignedIds);
    setError(null);
  };

  const toggleDevice = (deviceId: string) => {
    setSelectedDeviceIds((prev) => {
      const next = new Set(prev);
      if (next.has(deviceId)) next.delete(deviceId);
      else next.add(deviceId);
      return next;
    });
  };

  const handleSaveAssignments = async () => {
    if (!supabase || !assignPolicy) return;
    setAssigning(true);
    setError(null);

    try {
      const currentlyAssignedToThis = new Set(
        assignments
          .filter((a) => a.policy_id === assignPolicy.id)
          .map((a) => a.device_id),
      );

      const toUnassign = [...currentlyAssignedToThis].filter(
        (id) => !selectedDeviceIds.has(id),
      );
      const toAssign = [...selectedDeviceIds].filter(
        (id) => !currentlyAssignedToThis.has(id),
      );

      if (toUnassign.length > 0) {
        const { error: unassignErr } = await supabase
          .from("policy_assignments")
          .update({ is_active: false })
          .eq("policy_id", assignPolicy.id)
          .eq("is_active", true)
          .in("device_id", toUnassign);

        if (unassignErr) throw unassignErr;
      }

      if (toAssign.length > 0) {
        // Deactivate any previous active policy assignments on those devices
        // to satisfy idx_policy_assignments_one_active_per_device.
        const { error: clearErr } = await supabase
          .from("policy_assignments")
          .update({ is_active: false })
          .eq("is_active", true)
          .in("device_id", toAssign);

        if (clearErr) throw clearErr;

        const rows = toAssign.map((deviceId) => ({
          device_id: deviceId,
          policy_id: assignPolicy.id,
          is_active: true,
          assigned_by: user?.id ?? null,
        }));

        const { error: insertErr } = await supabase
          .from("policy_assignments")
          .insert(rows);

        if (insertErr) throw insertErr;
      }

      setAssignPolicy(null);
      await fetchData();
    } catch (err) {
      setError(getSupabaseErrorMessage(err));
    } finally {
      setAssigning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">
            {t("Policies", "السياسات")}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {t(
              "Create versioned JSON policies and assign them to enrolled devices.",
              "إنشاء سياسات JSON بإصدارات متعددة وتعيينها للأجهزة المسجلة.",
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
          <button type="button" onClick={openCreateModal} className="btn-primary">
            <Plus className="h-4 w-4" />
            <span>{t("New Policy", "سياسة جديدة")}</span>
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
              {t("Loading policies...", "جارٍ تحميل السياسات...")}
            </div>
          ) : policies.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <ShieldCheck className="mx-auto mb-3 h-8 w-8 text-slate-300" />
              <p className="text-sm font-medium text-[#0F172A]">
                {t("No policies defined yet", "لا توجد سياسات معرفة بعد")}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {t(
                  "Create your first policy JSON payload to start managing device configurations.",
                  "أنشئ أول سياسة JSON لبدء إدارة إعدادات الأجهزة.",
                )}
              </p>
            </div>
          ) : (
            <table className="w-full text-start text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-start">{t("Name", "الاسم")}</th>
                  <th className="px-4 py-3 text-start">{t("Version", "الإصدار")}</th>
                  <th className="px-4 py-3 text-start">{t("Status", "الحالة")}</th>
                  <th className="px-4 py-3 text-start">{t("Assigned Devices", "الأجهزة المرتبطة")}</th>
                  <th className="px-4 py-3 text-start">{t("Keys", "المفاتيح")}</th>
                  <th className="px-4 py-3 text-start">{t("Updated", "آخر تحديث")}</th>
                  <th className="px-4 py-3 text-end">{t("Actions", "الإجراءات")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {policies.map((policy) => {
                  const assignedCount = assignmentCountByPolicy[policy.id] ?? 0;
                  const payloadKeys = Object.keys(policy.payload ?? {}).length;

                  return (
                    <tr key={policy.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#0F172A]">{policy.name}</p>
                        {policy.description && (
                          <p className="max-w-xs truncate text-xs text-slate-500">
                            {policy.description}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          dir="ltr"
                          className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-800"
                        >
                          v{policy.version}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={policy.is_active ? "ACTIVE" : "INACTIVE"} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                        {assignedCount}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">
                        {payloadKeys}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatDateTime(policy.updated_at, locale)}
                      </td>
                      <td className="px-4 py-3 text-end">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openAssignModal(policy)}
                            className="btn-secondary px-2.5 py-1 text-xs"
                            title={t("Assign to devices", "تعيين للأجهزة")}
                          >
                            <Link2 className="h-3.5 w-3.5" />
                            <span>{t("Assign", "تعيين")}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openNewVersionModal(policy)}
                            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-blue-700"
                            title={t("Create next version", "إنشاء إصدار جديد")}
                            aria-label="Create next version"
                          >
                            <GitBranchPlus className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(policy)}
                            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#0F172A]"
                            title={t("Edit policy", "تعديل السياسة")}
                            aria-label="Edit policy"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(policy)}
                            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                            title={t("Delete policy", "حذف السياسة")}
                            aria-label="Delete policy"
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

      {/* Create / Edit / Version Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={
          editorMode === "create"
            ? t("Create Policy", "إنشاء سياسة")
            : editorMode === "new_version"
              ? t(`New Version of ${editingPolicy?.name ?? ""}`, `إصدار جديد من ${editingPolicy?.name ?? ""}`)
              : t("Edit Policy", "تعديل السياسة")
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="pol-name" className="text-sm font-medium text-[#0F172A]">
                {t("Policy Name", "اسم السياسة")} *
              </label>
              <input
                id="pol-name"
                required
                disabled={editorMode === "new_version"}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="baseline-corporate"
                className="input-field"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pol-version" className="text-sm font-medium text-[#0F172A]">
                {t("Version", "الإصدار")} *
              </label>
              <input
                id="pol-version"
                type="number"
                min={1}
                required
                disabled={editorMode === "edit"}
                value={version}
                onChange={(e) => setVersion(Number(e.target.value))}
                className="input-field font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pol-desc" className="text-sm font-medium text-[#0F172A]">
              {t("Description", "الوصف")}
            </label>
            <input
              id="pol-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("Optional summary of this policy configuration", "وصف مختصر لإعدادات السياسة")}
              className="input-field"
            />
          </div>

          <JsonField
            id="pol-payload"
            label={t("Policy JSON Payload", "محتوى السياسة (JSON)")}
            value={payloadText}
            onChange={setPayloadText}
            rows={10}
          />

          <label className="flex items-center gap-2 text-sm text-[#0F172A]">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#0F172A] focus:ring-slate-900/20"
            />
            <span>{t("Active (eligible for device sync)", "نشطة (تصل للأجهزة عند المزامنة)")}</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="btn-secondary"
            >
              {t("Cancel", "إلغاء")}
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {editorMode === "edit"
                  ? t("Save Changes", "حفظ التعديلات")
                  : t("Create Policy", "إنشاء السياسة")}
              </span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Assign Policy Modal */}
      <Modal
        open={assignPolicy !== null}
        onClose={() => setAssignPolicy(null)}
        title={
          assignPolicy
            ? t(
                `Assign ${assignPolicy.name} (v${assignPolicy.version})`,
                `تعيين ${assignPolicy.name} (v${assignPolicy.version})`,
              )
            : ""
        }
        subtitle={t(
          "Each device holds at most one active policy assignment. Assigning replaces any previous active policy.",
          "يمكن تعيين سياسة نشطة واحدة فقط لكل جهاز. سيتم استبدال السياسة السابقة عند التعيين.",
        )}
      >
        <div className="space-y-4">
          {devices.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 py-8 text-center text-sm text-slate-500">
              {t("No devices enrolled yet.", "لا توجد أجهزة مسجلة بعد.")}
            </p>
          ) : (
            <div className="max-h-72 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
              {devices.map((device) => {
                const checked = selectedDeviceIds.has(device.id);
                const currentPolicyId = activePolicyByDevice[device.id];
                const currentPolicy = currentPolicyId
                  ? policies.find((p) => p.id === currentPolicyId)
                  : undefined;

                return (
                  <label
                    key={device.id}
                    className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDevice(device.id)}
                        className="h-4 w-4 rounded border-slate-300 text-[#0F172A] focus:ring-slate-900/20"
                      />
                      <div>
                        <p className="text-sm font-medium text-[#0F172A]">
                          {deviceDisplayTitle(device)}
                        </p>
                        <p className="text-xs text-slate-500">
                          {currentPolicy && currentPolicy.id !== assignPolicy?.id
                            ? t(
                                `Currently: ${currentPolicy.name} v${currentPolicy.version}`,
                                `الحالية: ${currentPolicy.name} v${currentPolicy.version}`,
                              )
                            : currentPolicy?.id === assignPolicy?.id
                              ? t("Currently assigned", "معينة حالياً")
                              : t("Unassigned", "غير معينة")}
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={device.status} />
                  </label>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-slate-500">
              {selectedDeviceIds.size} {t("selected", "محدد")}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAssignPolicy(null)}
                className="btn-secondary"
              >
                {t("Cancel", "إلغاء")}
              </button>
              <button
                type="button"
                disabled={assigning || devices.length === 0}
                onClick={() => void handleSaveAssignments()}
                className="btn-primary"
              >
                {assigning && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{t("Save Assignments", "حفظ التعيينات")}</span>
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

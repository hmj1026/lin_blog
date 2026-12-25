"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { useSavedRows } from "@/components/admin/use-saved-rows";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { RevisionHistory } from "@/components/admin/revision-history";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { parseApiResponse, isApiSuccess, getApiErrorMessage, requestErrorMessage } from "@/lib/api-client";
import { PERMISSION_DEPENDENCIES, permissionDependencyViolations } from "@/modules/security-admin/client";

type Permission = { key: string; name: string };
type DeletedRole = { id: string; key: string; name: string };
type RoleRow = { id: string; key: string; name: string; permissionKeys: string[]; activeUserCount: number };

const PERMISSION_GROUPS = [
  { name: "基礎存取", prefixes: ["admin:"] },
  { name: "內容管理", prefixes: ["posts:", "uploads:", "categories:", "tags:"] },
  { name: "洞察與資料", prefixes: ["analytics:", "subscribers:"] },
  { name: "系統管理", prefixes: ["users:", "roles:", "settings:", "audit:"] },
] as const;

/** 依權限語意前綴建立穩定的管理介面功能群組。 */
function groupPermissions(permissions: Permission[]) {
  const matched = new Set<string>();
  const groups = PERMISSION_GROUPS.map((group) => ({
    name: group.name,
    permissions: permissions.filter((permission) => {
      const isMatch = group.prefixes.some((prefix) => permission.key.startsWith(prefix));
      if (isMatch) matched.add(permission.key);
      return isMatch;
    }),
  })).filter((group) => group.permissions.length > 0);
  const other = permissions.filter((permission) => !matched.has(permission.key));
  return other.length > 0 ? [...groups, { name: "其他", permissions: other }] : groups;
}

/**
 * 回傳角色目前缺少的權限相依項目，供儲存前阻擋與說明。
 *
 * 明確宣告的相依（{@link PERMISSION_DEPENDENCIES}）沿用與伺服器共用的
 * `permissionDependencyViolations` SSOT，伺服器端亦會強制同一份規則。
 * 另加上一條「任何權限都應搭配 admin:access」的 UI-only UX 護欄：此規則刻意
 * 僅於前端提示、不在伺服器強制——admin:access 由 middleware 控管 /admin 入口，
 * 缺少它的其他權限無法在後台實際使用，故屬 UX 提醒而非安全邊界。
 */
function permissionDependencyIssues(role: RoleRow, permissions: Permission[]) {
  const names = new Map(permissions.map((permission) => [permission.key, permission.name]));
  const describe = (permissionKey: string, requires: string) =>
    `${names.get(permissionKey) ?? permissionKey}需要先啟用${names.get(requires) ?? requires}`;

  const granted = new Set(role.permissionKeys);
  const declaredIssues = permissionDependencyViolations(role.permissionKeys).map((violation) =>
    describe(violation.permissionKey, violation.requires)
  );
  const implicitAdminAccessIssues = role.permissionKeys
    .filter(
      (permissionKey) =>
        permissionKey !== "admin:access" &&
        !PERMISSION_DEPENDENCIES[permissionKey] &&
        !granted.has("admin:access")
    )
    .map((permissionKey) => describe(permissionKey, "admin:access"));

  return [...declaredIssues, ...implicitAdminAccessIssues];
}

function uniq(values: string[]) {
  return Array.from(new Set(values));
}

/**
 * 產生不與現有角色衝突的 key：base 未被占用即回傳，否則附加遞增序號（base_2、base_3…）。
 * 讓連續複製同一角色（base 為 `${key}_COPY`）不會撞唯一 key 而導致第二次複製失敗。
 */
export function uniqueRoleKey(existingKeys: string[], base: string): string {
  const existing = new Set(existingKeys);
  if (!existing.has(base)) return base;
  let suffix = 2;
  while (existing.has(`${base}_${suffix}`)) suffix += 1;
  return `${base}_${suffix}`;
}

export function RoleAdminClient({
  permissions,
  initialRoles,
  deletedRoles = [],
}: {
  permissions: Permission[];
  initialRoles: RoleRow[];
  deletedRoles?: DeletedRole[];
}) {
  const [roles, setRoles] = useState<RoleRow[]>(initialRoles);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<RoleRow | null>(null);

  const savedRows = useSavedRows(initialRoles, (role) => JSON.stringify([role.key, role.name, role.permissionKeys.toSorted()]));
  const hasUnsaved = roles.some(savedRows.isChanged);
  const unsaved = useUnsavedChanges(hasUnsaved);
  const [trash, setTrash] = useState(deletedRoles);
  // 復原的角色要重新整理後才回到清單，代稱仍須記住
  const [restoredKeys, setRestoredKeys] = useState<string[]>([]);
  const restoredAny = restoredKeys.length > 0;

  /** 新角色的代稱須避開清單、已刪除與剛復原的角色。 */
  const takenKeys = () => [
    ...roles.flatMap((role) => [role.key, savedRows.original(role.id)?.key ?? role.key]),
    ...trash.map((role) => role.key),
    ...restoredKeys,
  ];

  /** 還原單一角色為上次儲存的內容。 */
  function discard(role: RoleRow) {
    const original = savedRows.original(role.id);
    if (original) setRoles((previous) => previous.map((item) => item.id === role.id
      ? { ...item, key: original.key, name: original.name, permissionKeys: original.permissionKeys } : item));
  }

  // 依已儲存的名稱排序，編輯中卡片不移動
  const savedName = (role: RoleRow) => savedRows.original(role.id)?.name ?? role.name;
  const sorted = roles.toSorted((a, b) => savedName(a).localeCompare(savedName(b), "zh-Hant"));
  const permissionGroups = useMemo(() => groupPermissions(permissions), [permissions]);

  async function create(template?: RoleRow) {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(template
          ? { key: uniqueRoleKey(takenKeys(), `${template.key}_COPY`), name: `${template.name} 複本`, permissionKeys: template.permissionKeys }
          : { key: uniqueRoleKey(takenKeys(), "NEW_ROLE"), name: "新角色", permissionKeys: [] }),
      });
      const json = await parseApiResponse<RoleRow>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "新增失敗"));
      setRoles((prev) => [{ ...json.data, activeUserCount: 0 }, ...prev]);
      savedRows.markSaved({ ...json.data, activeUserCount: 0 });
      setFeedback({ tone: "success", message: "已新增" });
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "新增失敗") });
    } finally {
      setSaving(false);
    }
  }

  async function save(role: RoleRow) {
    setSaving(true);
    setFeedback(null);
    try {
      if (!role.key.trim() || !role.name.trim()) throw new Error("請填寫角色 key 與名稱");
      const res = await fetch(`/api/roles/${role.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: role.key.trim(),
          name: role.name.trim(),
          permissionKeys: uniq(role.permissionKeys),
        }),
      });
      const json = await parseApiResponse<RoleRow>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "儲存失敗"));
      setRoles((prev) => prev.map((r) => (r.id === role.id ? { ...json.data, activeUserCount: role.activeUserCount } : r)));
      savedRows.markSaved({ ...json.data, activeUserCount: role.activeUserCount });
      setFeedback({ tone: "success", message: `已儲存「${json.data.name}」` });
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "儲存失敗") });
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/roles/${id}`, { method: "DELETE" });
      const json = await parseApiResponse<{ ok: boolean }>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "刪除失敗"));
      const removed = roles.find((role) => role.id === id);
      if (removed) setTrash((prev) => [removed, ...prev]);
      setRoles((prev) => prev.filter((r) => r.id !== id));
      setFeedback({ tone: "success", message: "已刪除，可在下方的已刪除角色復原" });
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "刪除失敗") });
    } finally {
      setSaving(false);
      setPendingDelete(null);
    }
  }

  async function restore(role: DeletedRole) {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/roles/${role.id}`, { method: "PATCH" });
      const json = await parseApiResponse<{ id: string }>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "復原失敗"));
      setTrash((prev) => prev.filter((item) => item.id !== role.id));
      setRestoredKeys((previous) => [...previous, role.key]);
      setFeedback({ tone: "success", message: `已復原「${role.name}」，權限與刪除前相同。重新整理頁面後即可編輯。` });
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "復原失敗") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 admin-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-base-300">變更權限後，受影響的使用者下一次操作就會套用，不需重新登入。</div>
        <Button type="button" onClick={() => create()} disabled={saving}>
          新增角色
        </Button>
      </div>

      <div className="space-y-4">
        {sorted.map((role) => {
          const dependencyIssues = permissionDependencyIssues(role, permissions);
          const capabilityNames = permissions.filter((permission) => role.permissionKeys.includes(permission.key)).map((permission) => permission.name);
          return (
          <div key={role.id} role="group" aria-label={`角色 ${savedRows.original(role.id)?.name ?? role.name}`} className="space-y-4 rounded-lg border border-line bg-base-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-base-300">
              <span>{role.activeUserCount} 位啟用使用者</span>
              <div className="flex flex-wrap gap-2">
                <RevisionHistory resource="role" resourceId={role.id} name={savedRows.original(role.id)?.name ?? role.name} size="sm" unsaved={hasUnsaved} onReload={unsaved.reloadDiscardingChanges} />
                <Button type="button" size="sm" variant="secondary" disabled={saving} aria-label={`以 ${role.name} 為範本新增`} onClick={() => create(role)}>
                  複製範本
                </Button>
              </div>
            </div>
            <p className="text-sm text-base-300">能力摘要：{capabilityNames.length > 0 ? capabilityNames.join("、") : "尚未授予權限"}</p>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="grid gap-2">
                <span className="text-sm font-semibold text-primary">名稱</span>
                <input
                  className="admin-input"
                  disabled={saving}
                  value={role.name}
                  onChange={(e) =>
                    setRoles((prev) => prev.map((r) => (r.id === role.id ? { ...r, name: e.target.value } : r)))
                  }
                />
              </label>
              <label className="grid gap-2">
                <span className="text-sm font-semibold text-primary">Key</span>
                <input
                  className="admin-input"
                  disabled={saving}
                  value={role.key}
                  onChange={(e) =>
                    setRoles((prev) => prev.map((r) => (r.id === role.id ? { ...r, key: e.target.value } : r)))
                  }
                />
              </label>
              <div className="flex items-end justify-end gap-2">
                <Button type="button" size="sm" variant="primary" disabled={saving || dependencyIssues.length > 0} onClick={() => save(role)}>
                  儲存
                </Button>
                {savedRows.isChanged(role) ? <Button type="button" size="sm" variant="ghost" disabled={saving} aria-label={`取消編輯 ${savedRows.original(role.id)?.name}`} onClick={() => unsaved.requestDiscard(() => discard(role))}>取消</Button> : null}
                <Button type="button" size="sm" variant="danger" disabled={saving} onClick={() => setPendingDelete(role)}>
                  刪除
                </Button>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {permissionGroups.map((group) => <fieldset key={group.name} className="space-y-2 rounded-lg border border-line bg-surface p-3">
                <legend className="px-1 text-sm font-semibold text-primary">{group.name}</legend>
                {group.permissions.map((p) => {
                const checked = role.permissionKeys.includes(p.key);
                return (
                  <label key={p.key} className="flex items-center gap-3 text-sm text-primary">
                    <input
                      type="checkbox"
                      disabled={saving}
                      className="h-4 w-4 accent-primary"
                      checked={checked}
                      onChange={(e) =>
                        setRoles((prev) =>
                          prev.map((r) => {
                            if (r.id !== role.id) return r;
                            const next = e.target.checked
                              ? [...r.permissionKeys, p.key]
                              : r.permissionKeys.filter((k) => k !== p.key);
                            return { ...r, permissionKeys: next };
                          })
                        )
                      }
                    />
                    {p.name} <span className="text-xs text-base-300">({p.key})</span>
                  </label>
                );
              })}
              </fieldset>)}
            </div>
            {dependencyIssues.length > 0 ? <div role="alert" className="rounded-xl border border-warning-line bg-warning-soft p-3 text-sm text-warning">{dependencyIssues.join("；")}</div> : null}
          </div>
        );})}
        {sorted.length === 0 && <div className="text-sm text-base-300">尚無角色</div>}
      </div>

      {trash.length > 0 ? (
        <section aria-label="已刪除的角色" className="space-y-2 border-t border-line pt-4">
          <h2 className="font-semibold text-primary">已刪除的角色</h2>
          <ul className="space-y-2">
            {trash.map((role) => (
              <li key={role.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{role.name}（{role.key}）</span>
                <Button type="button" size="sm" variant="secondary" disabled={saving} aria-label={`復原角色 ${role.name}`} onClick={() => restore(role)}>復原</Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {feedback ? <AdminFeedback {...feedback} onRetry={restoredAny && feedback.tone === "success" && !hasUnsaved ? () => window.location.reload() : undefined} retryLabel="重新整理" /> : null}

      {unsaved.dialog}
      <ConfirmationDialog
        open={pendingDelete !== null}
        title="確認刪除角色"
        description={`即將刪除角色「${pendingDelete?.name ?? ""}」。若仍有啟用中的使用者使用此角色，系統會阻擋操作，請先重新指派使用者。刪除後可在本頁的「已刪除的角色」復原。`}
        confirmLabel="確認刪除"
        pending={saving}
        onConfirm={() => pendingDelete && remove(pendingDelete.id)}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}

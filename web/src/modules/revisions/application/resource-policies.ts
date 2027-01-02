import type { RevisionResource } from "../domain/revision";

type ResourcePolicy = {
  /** 多個權限代表具有任一項即可。 */
  permission: string | string[];
  audit: string;
  affectsPublic: boolean;
};

export function resourcePolicies(draftPermissions: string[]): Record<RevisionResource, ResourcePolicy> {
  const settings = { permission: "settings:manage", affectsPublic: true };
  // 還原有草稿流程的頁面只會寫入草稿，發布後才影響公開頁。
  const draft = { permission: draftPermissions, affectsPublic: false };
  return {
    homepage: { ...draft, audit: "site-appearance" },
    "site-settings": { ...settings, audit: "site-settings" },
    about: { ...draft, audit: "site-settings" },
    collaboration: { ...draft, audit: "site-page" },
    services: { ...draft, audit: "site-page" },
    tool: { permission: "posts:write", audit: "tool", affectsPublic: false },
    category: { permission: "categories:manage", audit: "category", affectsPublic: true },
    tag: { permission: "tags:manage", audit: "tag", affectsPublic: true },
    industry: { ...settings, audit: "industry" },
    role: { permission: "roles:manage", audit: "role", affectsPublic: false },
    user: { permission: "users:manage", audit: "user", affectsPublic: false },
  };
}

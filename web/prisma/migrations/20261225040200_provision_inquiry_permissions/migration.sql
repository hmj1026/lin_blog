-- Data migration: 冪等佈建 inquiries:manage 與 exports:download，只授予管理者；其他角色不變

INSERT INTO "Permission" ("key", "name")
VALUES ('inquiries:manage', '合作聯絡管理'), ('exports:download', '匯出下載')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionKey")
SELECT gen_random_uuid()::text, r."id", p."key"
FROM "Role" r
CROSS JOIN "Permission" p
WHERE r."key" = 'ADMIN'
  AND p."key" IN ('inquiries:manage', 'exports:download')
  AND NOT EXISTS (
    SELECT 1 FROM "RolePermission" rp
    WHERE rp."roleId" = r."id" AND rp."permissionKey" = p."key"
  );

-- 遞增全域 permissionsVersion，使既有 JWT 於下次請求刷新權限
UPDATE "PermissionVersion"
SET "value" = "value" + 1, "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'global';

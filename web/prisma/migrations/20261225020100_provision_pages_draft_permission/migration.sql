-- Data migration: 冪等佈建 pages:draft 權限，只授予管理者；其他角色不變

INSERT INTO "Permission" ("key", "name")
VALUES ('pages:draft', '頁面草稿')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionKey")
SELECT gen_random_uuid()::text, r."id", 'pages:draft'
FROM "Role" r
WHERE r."key" = 'ADMIN'
  AND NOT EXISTS (
    SELECT 1 FROM "RolePermission" rp
    WHERE rp."roleId" = r."id" AND rp."permissionKey" = 'pages:draft'
  );

-- 遞增全域 permissionsVersion，使既有 JWT 於下次請求刷新權限
UPDATE "PermissionVersion"
SET "value" = "value" + 1, "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'global';

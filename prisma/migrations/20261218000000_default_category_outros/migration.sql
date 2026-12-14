-- Nova categoria padrão "Outros" para todas as contas existentes.
-- Idempotente: só cria quando a conta ainda não possui o slug "outros".
INSERT INTO "Category" ("id", "userId", "name", "slug", "color", "icon", "kind", "isDefault", "createdAt")
SELECT
  'cat_outros_' || md5(u."id"),
  u."id",
  'Outros',
  'outros',
  '#94a3b8',
  'Shapes',
  'EXPENSE'::"CategoryKind",
  true,
  CURRENT_TIMESTAMP
FROM "User" u
WHERE NOT EXISTS (
  SELECT 1 FROM "Category" c WHERE c."userId" = u."id" AND c."slug" = 'outros'
);

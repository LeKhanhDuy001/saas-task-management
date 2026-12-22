-- Required for new deployments. No existing role or plan is overwritten.
BEGIN;

INSERT INTO "roles" ("name", "description")
VALUES
  ('Owner', 'Chủ sở hữu Workspace'),
  ('Admin', 'Quản trị viên Workspace'),
  ('Member', 'Thành viên Workspace')
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "plans" (
  "name", "price", "billing_cycle", "max_members", "max_boards",
  "max_storage_mb", "features", "stripe_price_id", "is_active"
) VALUES
  ('Free', 0.00, 'monthly', 3, 3, 100,
   '{"checklists":true,"labels":true,"attachments":true,"advancedDashboard":false}'::jsonb,
   NULL, true),
  ('Pro', 9.99, 'monthly', 30, 50, 10240,
   '{"checklists":true,"labels":true,"attachments":true,"advancedDashboard":true}'::jsonb,
   NULL, false)
ON CONFLICT ("name", "billing_cycle") DO NOTHING;

-- Existing custom configuration is never automatically replaced.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "plans" WHERE "name" = 'Free'
    AND "billing_cycle" = 'monthly' AND "price" = 0
    AND "is_active" AND "stripe_price_id" IS NULL
  ) THEN
    RAISE EXCEPTION 'No valid Free monthly plan; review existing configuration';
  END IF;
END
$$;

COMMIT;

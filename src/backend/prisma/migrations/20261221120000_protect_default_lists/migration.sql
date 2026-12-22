-- Preserve the identity of the four lists created with a new board.
ALTER TABLE "lists" ADD COLUMN "is_default" BOOLEAN NOT NULL DEFAULT false;

-- Legacy nested board creation uses the same transaction timestamp for board
-- and lists. Also preserve canonical names in old/seeded projects. This is
-- conservative: no existing list or card is removed by the migration.
UPDATE "lists" AS l
SET "is_default" = true
FROM "boards" AS b
WHERE l."board_id" = b."id"
  AND (
    l."created_at" = b."created_at"
    OR lower(btrim(l."name")) IN ('cần làm', 'đang làm', 'chờ duyệt', 'hoàn thành', 'done')
  );

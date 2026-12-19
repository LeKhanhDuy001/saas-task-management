BEGIN;

-- Existing boards may have had cards hard-deleted before history was tracked.
-- Do not falsely classify them as safe to delete.
ALTER TABLE "boards" ADD COLUMN "has_task_history" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "boards" ALTER COLUMN "has_task_history" SET DEFAULT false;

-- A card creation (or a move from another board outside the API) permanently
-- marks its destination board. This runs in the same transaction as the card.
CREATE FUNCTION mark_board_task_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "boards" AS b
    SET "has_task_history" = true
    FROM "lists" AS l
    WHERE l."id" = NEW."list_id"
      AND b."id" = l."board_id"
      AND NOT b."has_task_history";
    RETURN NEW;
END;
$$;

CREATE TRIGGER cards_mark_board_task_history
AFTER INSERT OR UPDATE OF "list_id" ON "cards"
FOR EACH ROW EXECUTE FUNCTION mark_board_task_history();

CREATE TABLE "board_deletion_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "board_name" VARCHAR(255) NOT NULL,
    "deleted_by" UUID NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "board_deletion_logs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "board_deletion_logs_board_id_key" ON "board_deletion_logs"("board_id");
CREATE INDEX "board_deletion_logs_workspace_id_deleted_at_idx"
    ON "board_deletion_logs"("workspace_id", "deleted_at");

COMMIT;

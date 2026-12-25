-- One ALTER, so the table is rewritten once and not seven times. Old score objects are kept
-- as JSON text, which unpackScore() still reads.
SET LOCAL statement_timeout = 0;--> statement-breakpoint
ALTER TABLE "balls"
  ALTER COLUMN "innings" SET DATA TYPE smallint,
  ALTER COLUMN "over" SET DATA TYPE smallint,
  ALTER COLUMN "ball_in_over" SET DATA TYPE smallint,
  ALTER COLUMN "runs_bat" SET DATA TYPE smallint,
  ALTER COLUMN "extras_runs" SET DATA TYPE smallint,
  ALTER COLUMN "total_runs" SET DATA TYPE smallint,
  ALTER COLUMN "score" SET DATA TYPE text;

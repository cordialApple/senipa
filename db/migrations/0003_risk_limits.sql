-- Moves the platform from an evaluation challenge to a risk-limited book.
-- Nothing is deleted: removed tables, columns and categories are kept in "archive".
CREATE SCHEMA IF NOT EXISTS "archive";--> statement-breakpoint
CREATE TABLE "archive"."funded_accounts" AS SELECT "id", "user_id", "funded_at", "evaluation_profit", "profit_split_pct", "status"::text AS "status" FROM "public"."funded_accounts";--> statement-breakpoint
CREATE TABLE "archive"."performance_stats" AS SELECT * FROM "public"."performance_stats";--> statement-breakpoint
CREATE TABLE "archive"."account_evaluations" AS SELECT "id", "user_id", "account_status"::text AS "account_status", "profit_target", "current_drawdown", "min_trades_required", "trades_taken" FROM "public"."accounts";--> statement-breakpoint
CREATE TABLE "archive"."market_categories" AS SELECT "id", "category"::text AS "category" FROM "public"."markets";--> statement-breakpoint
DROP TABLE "funded_accounts";--> statement-breakpoint
DROP TABLE "performance_stats";--> statement-breakpoint
DROP TYPE "public"."funded_account_status";--> statement-breakpoint

ALTER TYPE "public"."account_status" RENAME TO "account_status_old";--> statement-breakpoint
CREATE TYPE "public"."account_status" AS ENUM('ACTIVE', 'HALTED');--> statement-breakpoint
ALTER TABLE "accounts" RENAME COLUMN "account_status" TO "status";--> statement-breakpoint
ALTER TABLE "accounts" RENAME COLUMN "current_balance" TO "cash_balance";--> statement-breakpoint
ALTER TABLE "accounts" RENAME COLUMN "peak_balance" TO "high_water_mark";--> statement-breakpoint
ALTER TABLE "accounts" RENAME COLUMN "max_drawdown" TO "drawdown_limit";--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "status" TYPE "public"."account_status" USING (CASE "status"::text WHEN 'FAILED' THEN 'HALTED' ELSE 'ACTIVE' END)::"public"."account_status";--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';--> statement-breakpoint
DROP TYPE "public"."account_status_old";--> statement-breakpoint
ALTER TABLE "accounts" DROP COLUMN "profit_target", DROP COLUMN "current_drawdown", DROP COLUMN "min_trades_required", DROP COLUMN "trades_taken";--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "starting_balance" TYPE numeric(14, 2), ALTER COLUMN "cash_balance" TYPE numeric(14, 2), ALTER COLUMN "high_water_mark" TYPE numeric(14, 2), ALTER COLUMN "drawdown_limit" TYPE numeric(14, 2);--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "halted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_unique" UNIQUE("user_id");--> statement-breakpoint

ALTER TYPE "public"."market_category" RENAME TO "market_category_old";--> statement-breakpoint
CREATE TYPE "public"."market_category" AS ENUM('RATES', 'INFLATION', 'LABOR', 'CREDIT', 'EQUITIES', 'FX', 'COMMODITIES', 'OTHER');--> statement-breakpoint
ALTER TABLE "markets" ALTER COLUMN "category" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "markets" ALTER COLUMN "category" TYPE "public"."market_category" USING 'OTHER'::"public"."market_category";--> statement-breakpoint
ALTER TABLE "markets" ALTER COLUMN "category" SET DEFAULT 'OTHER';--> statement-breakpoint
DROP TYPE "public"."market_category_old";--> statement-breakpoint

-- Stored values were written as UTC, so convert them as UTC.
UPDATE "users" SET "created_at" = now() WHERE "created_at" IS NULL;--> statement-breakpoint
UPDATE "accounts" SET "created_at" = now() WHERE "created_at" IS NULL;--> statement-breakpoint
UPDATE "markets" SET "created_at" = now() WHERE "created_at" IS NULL;--> statement-breakpoint
UPDATE "trades" SET "created_at" = now() WHERE "created_at" IS NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "created_at" TYPE timestamp with time zone USING "created_at" AT TIME ZONE 'UTC', ALTER COLUMN "created_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "created_at" TYPE timestamp with time zone USING "created_at" AT TIME ZONE 'UTC', ALTER COLUMN "created_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "markets" ALTER COLUMN "created_at" TYPE timestamp with time zone USING "created_at" AT TIME ZONE 'UTC', ALTER COLUMN "created_at" SET NOT NULL, ALTER COLUMN "expiration_date" TYPE timestamp with time zone USING "expiration_date" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "trades" ALTER COLUMN "created_at" TYPE timestamp with time zone USING "created_at" AT TIME ZONE 'UTC', ALTER COLUMN "created_at" SET NOT NULL, ALTER COLUMN "closed_at" TYPE timestamp with time zone USING "closed_at" AT TIME ZONE 'UTC';--> statement-breakpoint

ALTER TABLE "markets" ALTER COLUMN "current_price" TYPE numeric(5, 4);--> statement-breakpoint
ALTER TABLE "markets" ADD CONSTRAINT "markets_price_range" CHECK ("markets"."current_price" between 0 and 1);--> statement-breakpoint
ALTER TABLE "trades" ALTER COLUMN "entry_price" TYPE numeric(5, 4), ALTER COLUMN "realized_pnl" TYPE numeric(14, 2);--> statement-breakpoint
ALTER TABLE "trades" ADD COLUMN "exit_price" numeric(5, 4);--> statement-breakpoint
ALTER TABLE "trades" ADD CONSTRAINT "trades_quantity_positive" CHECK ("trades"."quantity" > 0);--> statement-breakpoint
ALTER TABLE "trades" ADD CONSTRAINT "trades_entry_price_range" CHECK ("trades"."entry_price" between 0 and 1);--> statement-breakpoint
CREATE INDEX "trades_user_status_idx" ON "trades" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "trades_market_status_idx" ON "trades" USING btree ("market_id","status");--> statement-breakpoint

CREATE TYPE "public"."risk_event_type" AS ENUM('ORDER_ACCEPTED', 'ORDER_REJECTED', 'ACCOUNT_HALTED', 'ACCOUNT_RESET');--> statement-breakpoint
CREATE TABLE "risk_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"market_id" uuid,
	"event_type" "risk_event_type" NOT NULL,
	"code" text,
	"detail" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "risk_events" ADD CONSTRAINT "risk_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_events" ADD CONSTRAINT "risk_events_market_id_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."markets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "risk_events_user_created_idx" ON "risk_events" USING btree ("user_id","created_at");

CREATE TYPE "public"."funded_account_status" AS ENUM('ACTIVE', 'SUSPENDED');--> statement-breakpoint
CREATE TABLE "funded_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"funded_at" timestamp DEFAULT now() NOT NULL,
	"evaluation_profit" numeric(12, 2) NOT NULL,
	"profit_split_pct" numeric(5, 4) DEFAULT '0.80' NOT NULL,
	"status" "funded_account_status" DEFAULT 'ACTIVE' NOT NULL,
	CONSTRAINT "funded_accounts_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "funded_accounts" ADD CONSTRAINT "funded_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
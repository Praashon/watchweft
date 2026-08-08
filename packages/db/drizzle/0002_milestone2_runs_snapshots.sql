CREATE TYPE "public"."run_status" AS ENUM('SUCCEEDED_BASELINE', 'SUCCEEDED_UNCHANGED', 'SUCCEEDED_CHANGED', 'FAILED_RETRYABLE', 'FAILED_PERMANENT', 'BLOCKED', 'SELECTOR_REVIEW_REQUIRED');--> statement-breakpoint
CREATE TABLE "monitor_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"monitor_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"scheduled_key" text NOT NULL,
	"status" "run_status" NOT NULL,
	"adapter" "source_type" NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"duration_ms" integer NOT NULL,
	"http_status" integer,
	"error_code" text,
	"warning_codes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitor_runs_duration_nonneg_chk" CHECK ("monitor_runs"."duration_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"monitor_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"run_id" uuid NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"content_text" text NOT NULL,
	"structured_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"numeric_value" numeric(20, 6),
	"currency_code" text,
	"content_hash" text NOT NULL,
	"source_revision" text,
	"is_baseline" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "monitor_runs" ADD CONSTRAINT "monitor_runs_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_runs" ADD CONSTRAINT "monitor_runs_owner_id_app_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots" ADD CONSTRAINT "snapshots_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots" ADD CONSTRAINT "snapshots_owner_id_app_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots" ADD CONSTRAINT "snapshots_run_id_monitor_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."monitor_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "monitor_runs_monitor_scheduled_uidx" ON "monitor_runs" USING btree ("monitor_id","scheduled_key");--> statement-breakpoint
CREATE INDEX "monitor_runs_monitor_started_idx" ON "monitor_runs" USING btree ("monitor_id","started_at");--> statement-breakpoint
CREATE INDEX "monitor_runs_owner_started_idx" ON "monitor_runs" USING btree ("owner_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "snapshots_run_uidx" ON "snapshots" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "snapshots_monitor_captured_idx" ON "snapshots" USING btree ("monitor_id","captured_at");--> statement-breakpoint
CREATE INDEX "snapshots_owner_captured_idx" ON "snapshots" USING btree ("owner_id","captured_at");
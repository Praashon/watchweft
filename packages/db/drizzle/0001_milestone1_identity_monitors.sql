CREATE TYPE "public"."monitor_status" AS ENUM('ACTIVE', 'PAUSED', 'DEGRADED', 'SELECTOR_REVIEW_REQUIRED', 'ERROR');--> statement-breakpoint
CREATE TYPE "public"."source_type" AS ENUM('WEB_STATIC', 'WEB_PLAYWRIGHT', 'APP_APPLE_STORE', 'APP_FDROID', 'APP_GOOGLE_PLAY_EXPERIMENTAL', 'GITHUB_PROFILE', 'GITHUB_REPOSITORY');--> statement-breakpoint
CREATE TYPE "public"."webhook_processing_status" AS ENUM('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."webhook_provider" AS ENUM('CLERK', 'GITHUB');--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"source_type" "source_type" DEFAULT 'WEB_STATIC' NOT NULL,
	"target_url" text NOT NULL,
	"canonical_target" text NOT NULL,
	"adapter_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"selector_identity" jsonb,
	"status" "monitor_status" DEFAULT 'ACTIVE' NOT NULL,
	"interval_seconds" integer DEFAULT 1800 NOT NULL,
	"next_check_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"last_error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitors_interval_min_chk" CHECK ("monitors"."interval_seconds" >= 60),
	CONSTRAINT "monitors_failures_nonneg_chk" CHECK ("monitors"."consecutive_failures" >= 0)
);
--> statement-breakpoint
CREATE TABLE "app_users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text,
	"display_name" text,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_inbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "webhook_provider" NOT NULL,
	"provider_event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"payload_hash" text NOT NULL,
	"signature_status" text NOT NULL,
	"processing_status" "webhook_processing_status" DEFAULT 'RECEIVED' NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "monitors" ADD CONSTRAINT "monitors_owner_id_app_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_actor_created_idx" ON "audit_log" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "monitors_owner_status_idx" ON "monitors" USING btree ("owner_id","status");--> statement-breakpoint
CREATE INDEX "monitors_owner_created_idx" ON "monitors" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "monitors_due_active_idx" ON "monitors" USING btree ("next_check_at") WHERE "monitors"."status" = 'ACTIVE';--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_inbox_provider_event_uidx" ON "webhook_inbox" USING btree ("provider","provider_event_id");
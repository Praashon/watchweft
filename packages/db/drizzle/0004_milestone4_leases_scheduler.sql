CREATE TABLE "host_leases" (
	"host" text PRIMARY KEY NOT NULL,
	"in_flight_count" integer DEFAULT 0 NOT NULL,
	"next_allowed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_expires_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_leases_inflight_nonneg_chk" CHECK ("host_leases"."in_flight_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "host_policies" (
	"host" text PRIMARY KEY NOT NULL,
	"min_spacing_ms" integer DEFAULT 2000 NOT NULL,
	"max_concurrent" integer DEFAULT 2 NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"pause_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_policies_spacing_min_chk" CHECK ("host_policies"."min_spacing_ms" >= 250),
	CONSTRAINT "host_policies_concurrent_min_chk" CHECK ("host_policies"."max_concurrent" >= 1)
);
--> statement-breakpoint
DROP INDEX "monitors_due_active_idx";--> statement-breakpoint
ALTER TABLE "monitors" ADD COLUMN "last_source_revision" text;--> statement-breakpoint
CREATE INDEX "host_leases_expires_idx" ON "host_leases" USING btree ("lease_expires_at");--> statement-breakpoint
CREATE INDEX "monitors_due_active_idx" ON "monitors" USING btree ("next_check_at") WHERE "monitors"."status" IN ('ACTIVE', 'DEGRADED');
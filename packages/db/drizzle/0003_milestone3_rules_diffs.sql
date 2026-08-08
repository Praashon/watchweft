CREATE TYPE "public"."rule_event_outcome" AS ENUM('FIRED', 'MUTED_COOLDOWN', 'MUTED_DISARMED', 'MUTED_DUPLICATE', 'WARNING_UNCOMPARABLE');--> statement-breakpoint
CREATE TYPE "public"."rule_type" AS ENUM('ANY_TEXT_CHANGE', 'KEYWORD_APPEARS', 'KEYWORD_DISAPPEARS', 'NUMBER_BELOW', 'NUMBER_ABOVE', 'PRICE_DROP_AMOUNT', 'PRICE_DROP_PERCENT', 'VERSION_INCREASE');--> statement-breakpoint
CREATE TABLE "diff_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"monitor_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"previous_snapshot_id" uuid NOT NULL,
	"current_snapshot_id" uuid NOT NULL,
	"summary" text NOT NULL,
	"diff_payload" jsonb NOT NULL,
	"event_key" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitor_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"monitor_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"rule_type" "rule_type" NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"state" jsonb DEFAULT '{"armed":true,"lastMatched":false}'::jsonb NOT NULL,
	"cooldown_seconds" integer DEFAULT 0 NOT NULL,
	"cooldown_until" timestamp with time zone,
	"last_transition_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitor_rules_cooldown_nonneg_chk" CHECK ("monitor_rules"."cooldown_seconds" >= 0)
);
--> statement-breakpoint
CREATE TABLE "rule_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rule_id" uuid NOT NULL,
	"monitor_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"diff_event_id" uuid NOT NULL,
	"outcome" "rule_event_outcome" NOT NULL,
	"transition_key" text NOT NULL,
	"summary" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "diff_events" ADD CONSTRAINT "diff_events_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diff_events" ADD CONSTRAINT "diff_events_owner_id_app_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diff_events" ADD CONSTRAINT "diff_events_previous_snapshot_id_snapshots_id_fk" FOREIGN KEY ("previous_snapshot_id") REFERENCES "public"."snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diff_events" ADD CONSTRAINT "diff_events_current_snapshot_id_snapshots_id_fk" FOREIGN KEY ("current_snapshot_id") REFERENCES "public"."snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_rules" ADD CONSTRAINT "monitor_rules_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_rules" ADD CONSTRAINT "monitor_rules_owner_id_app_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_events" ADD CONSTRAINT "rule_events_rule_id_monitor_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."monitor_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_events" ADD CONSTRAINT "rule_events_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_events" ADD CONSTRAINT "rule_events_owner_id_app_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_events" ADD CONSTRAINT "rule_events_diff_event_id_diff_events_id_fk" FOREIGN KEY ("diff_event_id") REFERENCES "public"."diff_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "diff_events_event_key_uidx" ON "diff_events" USING btree ("event_key");--> statement-breakpoint
CREATE INDEX "diff_events_monitor_created_idx" ON "diff_events" USING btree ("monitor_id","created_at");--> statement-breakpoint
CREATE INDEX "diff_events_owner_created_idx" ON "diff_events" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "monitor_rules_monitor_enabled_idx" ON "monitor_rules" USING btree ("monitor_id","enabled");--> statement-breakpoint
CREATE INDEX "monitor_rules_owner_created_idx" ON "monitor_rules" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "rule_events_rule_transition_uidx" ON "rule_events" USING btree ("rule_id","transition_key");--> statement-breakpoint
CREATE INDEX "rule_events_monitor_created_idx" ON "rule_events" USING btree ("monitor_id","created_at");--> statement-breakpoint
CREATE INDEX "rule_events_owner_created_idx" ON "rule_events" USING btree ("owner_id","created_at");
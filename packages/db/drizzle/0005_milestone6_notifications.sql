CREATE TYPE "public"."notification_channel_type" AS ENUM('IN_APP', 'DISCORD', 'TELEGRAM', 'WEBHOOK', 'EMAIL', 'WEB_PUSH');--> statement-breakpoint
CREATE TYPE "public"."notification_delivery_state" AS ENUM('PENDING', 'IN_PROGRESS', 'SENT', 'RETRY_SCHEDULED', 'FAILED_PERMANENT', 'SUPPRESSED_DUPLICATE');--> statement-breakpoint
CREATE TABLE "notification_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"type" "notification_channel_type" NOT NULL,
	"label" text NOT NULL,
	"encrypted_config" jsonb,
	"masked_preview" text NOT NULL,
	"key_version" text DEFAULT 'v1' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"verified_at" timestamp with time zone,
	"last_test_status" text,
	"last_test_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outbox_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"attempt_number" integer NOT NULL,
	"status" "notification_delivery_state" NOT NULL,
	"provider_message_id" text,
	"http_status" integer,
	"error_code" text,
	"error_message" text,
	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "notification_deliveries_attempt_pos_chk" CHECK ("notification_deliveries"."attempt_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "notification_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"monitor_id" uuid NOT NULL,
	"diff_event_id" uuid NOT NULL,
	"rule_id" uuid NOT NULL,
	"rule_event_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"channel_type" "notification_channel_type" NOT NULL,
	"dedupe_key" text NOT NULL,
	"state" "notification_delivery_state" DEFAULT 'PENDING' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"provider_message_id" text,
	"last_error_code" text,
	"last_error_message" text,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_outbox_attempts_nonneg_chk" CHECK ("notification_outbox"."attempt_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "monitor_rules" ADD COLUMN "channel_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_channels" ADD CONSTRAINT "notification_channels_owner_id_app_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_outbox_id_notification_outbox_id_fk" FOREIGN KEY ("outbox_id") REFERENCES "public"."notification_outbox"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_owner_id_app_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_owner_id_app_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_monitor_id_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_diff_event_id_diff_events_id_fk" FOREIGN KEY ("diff_event_id") REFERENCES "public"."diff_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_rule_id_monitor_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."monitor_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_rule_event_id_rule_events_id_fk" FOREIGN KEY ("rule_event_id") REFERENCES "public"."rule_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_channel_id_notification_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."notification_channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_channels_owner_type_idx" ON "notification_channels" USING btree ("owner_id","type");--> statement-breakpoint
CREATE INDEX "notification_deliveries_outbox_attempt_idx" ON "notification_deliveries" USING btree ("outbox_id","attempt_number");--> statement-breakpoint
CREATE INDEX "notification_deliveries_owner_attempted_idx" ON "notification_deliveries" USING btree ("owner_id","attempted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_outbox_dedupe_uidx" ON "notification_outbox" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "notification_outbox_state_next_idx" ON "notification_outbox" USING btree ("state","next_attempt_at");--> statement-breakpoint
CREATE INDEX "notification_outbox_owner_created_idx" ON "notification_outbox" USING btree ("owner_id","created_at");
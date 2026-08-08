ALTER TABLE "diff_events" ADD COLUMN "visual_diff_payload" jsonb;--> statement-breakpoint
ALTER TABLE "monitors" ADD COLUMN "visual_mask_regions" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "asset_key" text;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "visual_diff_score" text;
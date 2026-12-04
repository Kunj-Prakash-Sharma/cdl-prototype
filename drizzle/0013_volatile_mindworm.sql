CREATE TABLE "catalog_audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text NOT NULL,
	"action" text NOT NULL,
	"course_slug" text,
	"lesson_id" uuid,
	"video_id" uuid
);
--> statement-breakpoint
CREATE INDEX "catalog_audit_created_idx" ON "catalog_audit_log" USING btree ("created_at");
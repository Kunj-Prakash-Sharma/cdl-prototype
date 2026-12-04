CREATE TABLE "offer_bar" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"coupon_id" uuid,
	"lead_text" text NOT NULL,
	"highlight" text NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offer_bar_single_row" CHECK ("offer_bar"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "offer_bar" ADD CONSTRAINT "offer_bar_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_bar" ADD CONSTRAINT "offer_bar_updated_by_auth_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."auth_user"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "offer_codes" ADD COLUMN "phone_key" text;--> statement-breakpoint
ALTER TABLE "offer_codes" ADD COLUMN "phone_last4" text;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_codes_offer_phone_unique" ON "offer_codes" USING btree ("offer_id","phone_key") WHERE "offer_codes"."phone_key" is not null and "offer_codes"."cancelled_at" is null;--> statement-breakpoint
CREATE INDEX "offer_codes_phone_key_idx" ON "offer_codes" USING btree ("phone_key") WHERE "offer_codes"."phone_key" is not null and "offer_codes"."used_at" is null and "offer_codes"."cancelled_at" is null;--> statement-breakpoint
ALTER TABLE "offer_codes" ADD CONSTRAINT "offer_codes_phone_pair" CHECK (("offer_codes"."phone_key" is null) = ("offer_codes"."phone_last4" is null));
CREATE TYPE "public"."course_state" AS ENUM('draft', 'published');--> statement-breakpoint
CREATE TABLE "courses" (
	"slug" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"tagline" text NOT NULL,
	"category" text NOT NULL,
	"level" text NOT NULL,
	"price" integer NOT NULL,
	"list_price" integer NOT NULL,
	"instructor_name" text NOT NULL,
	"riasec_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"cover_key" text,
	"state" "course_state" DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- The two real courses that lived in courses.ts move here with the same slugs, so lessons, buyers and progress keep
-- working. Values are the placeholders they had in code (the client has not sent real details). Safe to run twice.
INSERT INTO "courses" ("slug", "title", "tagline", "category", "level", "price", "list_price", "instructor_name", "riasec_types", "state", "published_at") VALUES
	('interview-modules', 'Interview Modules', 'Placeholder tagline: the client will provide this.', 'Communication', 'Beginner', 999, 1999, 'Instructor TBC', '{E,S}', 'published', now()),
	('resume-masterclass-modules', 'Resume Masterclass Modules', 'Placeholder tagline: the client will provide this.', 'Communication', 'Beginner', 999, 1999, 'Instructor TBC', '{C,E}', 'published', now())
ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint
-- Their page text used to fall back to courses.ts when no row existed; keep the same text as a row (never overwrite an edit).
INSERT INTO "course_content" ("course_slug", "description", "outcomes") VALUES
	('interview-modules', 'Placeholder description: the client will provide the real course text.', '{"Placeholder outcome: the client will provide these"}'),
	('resume-masterclass-modules', 'Placeholder description: the client will provide the real course text.', '{"Placeholder outcome: the client will provide these"}')
ON CONFLICT ("course_slug") DO NOTHING;

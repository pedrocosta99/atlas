CREATE TYPE "public"."map_rating" AS ENUM('good', 'mixed', 'poor');--> statement-breakpoint
CREATE TYPE "public"."map_run_status" AS ENUM('running', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."point_change" AS ENUM('kept', 'edited', 'removed');--> statement-breakpoint
CREATE TYPE "public"."point_rating" AS ENUM('supported', 'partly', 'unsupported');--> statement-breakpoint
CREATE TABLE "map_run_points" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"kind" "map_point_kind" NOT NULL,
	"term" text NOT NULL,
	"text" text NOT NULL,
	"quote" text NOT NULL,
	"change" "point_change" DEFAULT 'kept' NOT NULL,
	"rating" "point_rating",
	"comment" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "map_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source_id" uuid,
	"usage_id" uuid NOT NULL,
	"prompt_version" integer NOT NULL,
	"status" "map_run_status" DEFAULT 'running' NOT NULL,
	"dropped" integer DEFAULT 0 NOT NULL,
	"rating" "map_rating",
	"missing" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "book_maps" ADD COLUMN "run_id" uuid;--> statement-breakpoint
ALTER TABLE "map_run_points" ADD CONSTRAINT "map_run_points_run_id_map_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."map_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "map_runs" ADD CONSTRAINT "map_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "map_runs" ADD CONSTRAINT "map_runs_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "map_runs" ADD CONSTRAINT "map_runs_usage_id_ai_usage_id_fk" FOREIGN KEY ("usage_id") REFERENCES "public"."ai_usage"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "map_run_points_run_id_index" ON "map_run_points" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "map_runs_user_id_index" ON "map_runs" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "map_runs_source_id_index" ON "map_runs" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "map_runs_usage_id_index" ON "map_runs" USING btree ("usage_id");--> statement-breakpoint
ALTER TABLE "book_maps" ADD CONSTRAINT "book_maps_run_id_map_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."map_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "book_maps_run_id_index" ON "book_maps" USING btree ("run_id");
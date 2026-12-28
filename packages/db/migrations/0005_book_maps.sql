CREATE TYPE "public"."map_point_kind" AS ENUM('claim', 'argument', 'concept', 'objection');--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micros" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_cost" CHECK ("ai_usage"."cost_micros" >= 0)
);
--> statement-breakpoint
CREATE TABLE "book_map_points" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"map_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" "map_point_kind" NOT NULL,
	"term" text DEFAULT '' NOT NULL,
	"text" text NOT NULL,
	"block_id" uuid NOT NULL,
	"start_offset" integer NOT NULL,
	"end_offset" integer NOT NULL,
	"quote" text NOT NULL,
	CONSTRAINT "book_map_points_map_id_position_unique" UNIQUE("map_id","position"),
	CONSTRAINT "book_map_points_range" CHECK ("book_map_points"."start_offset" >= 0 and "book_map_points"."start_offset" < "book_map_points"."end_offset")
);
--> statement-breakpoint
CREATE TABLE "book_maps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"model" text NOT NULL,
	"dropped" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "book_maps_user_id_section_id_unique" UNIQUE("user_id","section_id"),
	CONSTRAINT "book_maps_source_id_id_unique" UNIQUE("source_id","id")
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "book_map_points" ADD CONSTRAINT "book_map_points_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "book_map_points" ADD CONSTRAINT "book_map_points_map_fk" FOREIGN KEY ("source_id","map_id") REFERENCES "public"."book_maps"("source_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "book_map_points" ADD CONSTRAINT "book_map_points_block_fk" FOREIGN KEY ("source_id","block_id") REFERENCES "public"."blocks"("source_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "book_maps" ADD CONSTRAINT "book_maps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "book_maps" ADD CONSTRAINT "book_maps_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "book_maps" ADD CONSTRAINT "book_maps_section_fk" FOREIGN KEY ("source_id","section_id") REFERENCES "public"."sections"("source_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_user_id_created_at_index" ON "ai_usage" USING btree ("user_id","created_at");
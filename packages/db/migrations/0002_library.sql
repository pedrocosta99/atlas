CREATE TYPE "public"."block_kind" AS ENUM('paragraph', 'heading', 'quote', 'footnote');--> statement-breakpoint
CREATE TYPE "public"."source_format" AS ENUM('epub', 'text', 'pdf');--> statement-breakpoint
CREATE TYPE "public"."source_status" AS ENUM('processing', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."visibility" AS ENUM('private', 'shared');--> statement-breakpoint
CREATE TABLE "blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" "block_kind" DEFAULT 'paragraph' NOT NULL,
	"text" text NOT NULL,
	"page" text,
	CONSTRAINT "blocks_source_id_position_unique" UNIQUE("source_id","position"),
	CONSTRAINT "blocks_source_id_id_unique" UNIQUE("source_id","id")
);
--> statement-breakpoint
CREATE TABLE "highlights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source_id" uuid NOT NULL,
	"start_block_id" uuid NOT NULL,
	"start_offset" integer NOT NULL,
	"end_block_id" uuid NOT NULL,
	"end_offset" integer NOT NULL,
	"quote" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "highlights_range" CHECK ("highlights"."start_offset" >= 0 and "highlights"."end_offset" > 0 and ("highlights"."start_block_id" <> "highlights"."end_block_id" or "highlights"."start_offset" < "highlights"."end_offset")),
	CONSTRAINT "highlights_quote" CHECK ("highlights"."quote" <> '')
);
--> statement-breakpoint
CREATE TABLE "reading_positions" (
	"user_id" text NOT NULL,
	"source_id" uuid NOT NULL,
	"block_id" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reading_positions_user_id_source_id_pk" PRIMARY KEY("user_id","source_id")
);
--> statement-breakpoint
CREATE TABLE "section_reads" (
	"user_id" text NOT NULL,
	"source_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "section_reads_user_id_section_id_pk" PRIMARY KEY("user_id","section_id")
);
--> statement-breakpoint
CREATE TABLE "sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"level" integer DEFAULT 1 NOT NULL,
	"title" text,
	CONSTRAINT "sections_source_id_position_unique" UNIQUE("source_id","position"),
	CONSTRAINT "sections_source_id_id_unique" UNIQUE("source_id","id")
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"title" text NOT NULL,
	"author" text,
	"language" text,
	"format" "source_format" NOT NULL,
	"file_key" text NOT NULL,
	"status" "source_status" DEFAULT 'processing' NOT NULL,
	"visibility" "visibility" DEFAULT 'private' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sources_file_key_unique" UNIQUE("file_key")
);
--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_section_fk" FOREIGN KEY ("source_id","section_id") REFERENCES "public"."sections"("source_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "highlights" ADD CONSTRAINT "highlights_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "highlights" ADD CONSTRAINT "highlights_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "highlights" ADD CONSTRAINT "highlights_start_block_fk" FOREIGN KEY ("source_id","start_block_id") REFERENCES "public"."blocks"("source_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "highlights" ADD CONSTRAINT "highlights_end_block_fk" FOREIGN KEY ("source_id","end_block_id") REFERENCES "public"."blocks"("source_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_positions" ADD CONSTRAINT "reading_positions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_positions" ADD CONSTRAINT "reading_positions_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_positions" ADD CONSTRAINT "reading_positions_block_fk" FOREIGN KEY ("source_id","block_id") REFERENCES "public"."blocks"("source_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section_reads" ADD CONSTRAINT "section_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section_reads" ADD CONSTRAINT "section_reads_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section_reads" ADD CONSTRAINT "section_reads_section_fk" FOREIGN KEY ("source_id","section_id") REFERENCES "public"."sections"("source_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sections" ADD CONSTRAINT "sections_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "blocks_section_id_index" ON "blocks" USING btree ("section_id");--> statement-breakpoint
CREATE INDEX "highlights_user_id_source_id_index" ON "highlights" USING btree ("user_id","source_id");--> statement-breakpoint
CREATE INDEX "section_reads_user_id_source_id_index" ON "section_reads" USING btree ("user_id","source_id");--> statement-breakpoint
CREATE INDEX "sources_owner_id_index" ON "sources" USING btree ("owner_id");
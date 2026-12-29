CREATE TABLE "note_passages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"note_id" uuid NOT NULL,
	"source_id" uuid,
	"source_title" text NOT NULL,
	"start_block_id" uuid,
	"start_offset" integer NOT NULL,
	"end_block_id" uuid,
	"end_offset" integer NOT NULL,
	"quote" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"text" text NOT NULL,
	"source_id" uuid,
	"source_title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "note_passages" ADD CONSTRAINT "note_passages_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_passages" ADD CONSTRAINT "note_passages_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_passages" ADD CONSTRAINT "note_passages_start_block_id_blocks_id_fk" FOREIGN KEY ("start_block_id") REFERENCES "public"."blocks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_passages" ADD CONSTRAINT "note_passages_end_block_id_blocks_id_fk" FOREIGN KEY ("end_block_id") REFERENCES "public"."blocks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_passages_note_id_index" ON "note_passages" USING btree ("note_id");--> statement-breakpoint
CREATE INDEX "note_passages_source_id_index" ON "note_passages" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "note_passages_start_block_id_index" ON "note_passages" USING btree ("start_block_id");--> statement-breakpoint
CREATE INDEX "note_passages_end_block_id_index" ON "note_passages" USING btree ("end_block_id");--> statement-breakpoint
CREATE INDEX "notes_user_id_source_id_index" ON "notes" USING btree ("user_id","source_id");--> statement-breakpoint
CREATE INDEX "notes_source_id_index" ON "notes" USING btree ("source_id");
ALTER TABLE "book_map_points" DROP CONSTRAINT "book_map_points_map_id_position_unique";--> statement-breakpoint
ALTER TABLE "book_map_points" ADD COLUMN "yours" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "book_map_points_map_id_position_index" ON "book_map_points" USING btree ("map_id","position");
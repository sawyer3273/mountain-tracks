CREATE TABLE `track_summits` (
	`id` text PRIMARY KEY NOT NULL,
	`track_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`name_source` text DEFAULT 'auto' NOT NULL,
	`elevation_m` real,
	`prominence_m` real,
	`distance_m` integer NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`osm_type` text,
	`osm_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "track_summits_kind_check" CHECK("track_summits"."kind" IN ('peak', 'pass')),
	CONSTRAINT "track_summits_name_source_check" CHECK("track_summits"."name_source" IN ('auto', 'osm', 'user'))
);
--> statement-breakpoint
CREATE INDEX `track_summits_track_id_idx` ON `track_summits` (`track_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `track_summits_track_kind_distance_unique` ON `track_summits` (`track_id`,`kind`,`distance_m`);

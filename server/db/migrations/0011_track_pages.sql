ALTER TABLE `tracks` ADD `slug` text;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `description` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `tracks_slug_unique` ON `tracks` (`slug`);
--> statement-breakpoint
CREATE TABLE `track_slug_history` (
	`id` text PRIMARY KEY NOT NULL,
	`track_id` text NOT NULL,
	`slug` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `track_slug_history_slug_unique` ON `track_slug_history` (`slug`);
--> statement-breakpoint
CREATE INDEX `track_slug_history_track_id_idx` ON `track_slug_history` (`track_id`);

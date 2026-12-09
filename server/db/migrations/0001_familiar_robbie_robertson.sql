CREATE TABLE `photo_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`center_lat` real,
	`center_lng` real,
	`bbox` text,
	`started_at` text,
	`ended_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `photo_groups_user_id_idx` ON `photo_groups` (`user_id`);--> statement-breakpoint
CREATE TABLE `photos` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`photo_key` text NOT NULL,
	`thumb_key` text NOT NULL,
	`lat` real,
	`lng` real,
	`taken_at` text,
	`track_id` text,
	`group_id` text,
	`position_source` text DEFAULT 'none' NOT NULL,
	`caption` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`group_id`) REFERENCES `photo_groups`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `photos_user_id_idx` ON `photos` (`user_id`);--> statement-breakpoint
CREATE INDEX `photos_track_id_idx` ON `photos` (`track_id`);--> statement-breakpoint
CREATE INDEX `photos_group_id_idx` ON `photos` (`group_id`);--> statement-breakpoint
CREATE INDEX `photos_user_pos_idx` ON `photos` (`user_id`,`lat`,`lng`);
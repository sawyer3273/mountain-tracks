ALTER TABLE `tracks` ADD `has_dawn` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `has_night` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `badge_max_elevation_m` real;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `badge_meta_version` integer;
--> statement-breakpoint
CREATE TABLE `user_badges` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`badge_code` text NOT NULL,
	`tier_code` text NOT NULL,
	`track_id` text,
	`earned_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "user_badges_tier_check" CHECK("user_badges"."tier_code" IN ('bronze', 'silver', 'gold', 'platinum', 'diamond'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_badges_user_badge_tier_unique` ON `user_badges` (`user_id`,`badge_code`,`tier_code`);
--> statement-breakpoint
CREATE INDEX `user_badges_user_id_idx` ON `user_badges` (`user_id`);
--> statement-breakpoint
CREATE INDEX `user_badges_track_id_idx` ON `user_badges` (`track_id`);
--> statement-breakpoint
CREATE TABLE `user_badge_progress` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`badge_code` text NOT NULL,
	`value` real DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_badge_progress_user_badge_unique` ON `user_badge_progress` (`user_id`,`badge_code`);
--> statement-breakpoint
CREATE INDEX `user_badge_progress_user_id_idx` ON `user_badge_progress` (`user_id`);
--> statement-breakpoint
CREATE TABLE `user_badge_seen` (
	`user_id` text PRIMARY KEY NOT NULL,
	`seen_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
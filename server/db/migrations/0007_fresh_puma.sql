CREATE TABLE `track_participants` (
	`id` text PRIMARY KEY NOT NULL,
	`track_id` text NOT NULL,
	`user_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`decided_at` text,
	`decided_by` text,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `track_participants_track_user_unique` ON `track_participants` (`track_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `track_participants_user_id_idx` ON `track_participants` (`user_id`);--> statement-breakpoint
CREATE INDEX `track_participants_track_status_idx` ON `track_participants` (`track_id`,`status`);
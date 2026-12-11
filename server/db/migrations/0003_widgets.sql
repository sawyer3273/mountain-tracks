CREATE TABLE `widget_views` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`track_id` text NOT NULL,
	`date` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `widgets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `widget_views_client_track_date_unique` ON `widget_views` (`client_id`,`track_id`,`date`);--> statement-breakpoint
CREATE INDEX `widget_views_date_idx` ON `widget_views` (`date`);--> statement-breakpoint
CREATE TABLE `widgets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`api_key` text NOT NULL,
	`allowed_domains` text DEFAULT '[]' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`settings` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `widgets_api_key_unique` ON `widgets` (`api_key`);--> statement-breakpoint
CREATE INDEX `widgets_user_id_idx` ON `widgets` (`user_id`);--> statement-breakpoint
ALTER TABLE `tracks` ADD `visibility` text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `plan` text DEFAULT 'free' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `plan_until` text;--> statement-breakpoint
ALTER TABLE `users` ADD `is_admin` integer DEFAULT false NOT NULL;
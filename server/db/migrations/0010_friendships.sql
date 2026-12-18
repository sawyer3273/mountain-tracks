CREATE TABLE `friendships` (
	`id` text PRIMARY KEY NOT NULL,
	`user_low_id` text NOT NULL,
	`user_high_id` text NOT NULL,
	`requester_id` text NOT NULL,
	`addressee_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`responded_at` text,
	FOREIGN KEY (`user_low_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_high_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requester_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`addressee_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "friendships_status_check" CHECK("friendships"."status" IN ('pending', 'accepted', 'declined')),
	CONSTRAINT "friendships_pair_check" CHECK("friendships"."user_low_id" < "friendships"."user_high_id"),
	CONSTRAINT "friendships_self_check" CHECK("friendships"."requester_id" <> "friendships"."addressee_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `friendships_pair_unique` ON `friendships` (`user_low_id`,`user_high_id`);--> statement-breakpoint
CREATE INDEX `friendships_addressee_status_idx` ON `friendships` (`addressee_id`,`status`);--> statement-breakpoint
CREATE INDEX `friendships_requester_status_idx` ON `friendships` (`requester_id`,`status`);--> statement-breakpoint
ALTER TABLE `users` ADD `friends_visibility` text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `show_friends_count` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `companions_visibility` text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `show_in_companions` integer DEFAULT true NOT NULL;
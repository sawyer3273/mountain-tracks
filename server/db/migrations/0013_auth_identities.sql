CREATE TABLE `auth_identities` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_user_id` text NOT NULL,
	`email` text,
	`created_at` text NOT NULL,
	`last_login_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT `auth_identities_provider_check` CHECK(`provider` IN ('vk', 'yandex'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_identities_provider_user_unique` ON `auth_identities` (`provider`, `provider_user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_identities_user_provider_unique` ON `auth_identities` (`user_id`, `provider`);
--> statement-breakpoint
CREATE INDEX `auth_identities_user_id_idx` ON `auth_identities` (`user_id`);

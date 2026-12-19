ALTER TABLE `tracks` ADD `reverse_appended_at` text;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `reverse_appended_by` text;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `reverse_backup_gpx_path` text;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `show_reverse_note` integer DEFAULT true NOT NULL;

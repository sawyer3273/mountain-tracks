ALTER TABLE `tracks` ADD `difficulty_status` text;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `difficulty_score` real;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `difficulty_level` text;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `max_elevation_m` real;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `min_elevation_m` real;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `avg_slope_pct` real;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `max_slope_pct` real;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `steep_share_pct` real;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `steep_share35_pct` real;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `steep_descent_share_pct` real;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `estimated_time_h` real;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `difficulty_version` integer;
--> statement-breakpoint
ALTER TABLE `tracks` ADD `difficulty_updated_at` text;
--> statement-breakpoint
CREATE INDEX `tracks_difficulty_level_idx` ON `tracks` (`difficulty_level`, `difficulty_score`);

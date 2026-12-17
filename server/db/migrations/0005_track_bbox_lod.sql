ALTER TABLE `tracks` ADD `min_lat` real;--> statement-breakpoint
ALTER TABLE `tracks` ADD `max_lat` real;--> statement-breakpoint
ALTER TABLE `tracks` ADD `min_lon` real;--> statement-breakpoint
ALTER TABLE `tracks` ADD `max_lon` real;--> statement-breakpoint
ALTER TABLE `tracks` ADD `geom_low` text;--> statement-breakpoint
ALTER TABLE `tracks` ADD `geom_mid` text;--> statement-breakpoint
CREATE INDEX `tracks_bbox_idx` ON `tracks` (`min_lat`,`max_lat`,`min_lon`,`max_lon`);--> statement-breakpoint
UPDATE `tracks` SET `min_lat` = json_extract(`bbox`, '$[0][1]'), `max_lat` = json_extract(`bbox`, '$[1][1]'), `min_lon` = json_extract(`bbox`, '$[0][0]'), `max_lon` = json_extract(`bbox`, '$[1][0]') WHERE `bbox` IS NOT NULL AND json_valid(`bbox`);--> statement-breakpoint
UPDATE `tracks` SET `geom_low` = `simplified_coords`, `geom_mid` = `simplified_coords` WHERE `simplified_coords` IS NOT NULL;
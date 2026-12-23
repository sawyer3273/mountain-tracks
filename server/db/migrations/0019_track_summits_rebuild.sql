-- Пересборка track_summits под текущий код. В некоторых базах таблица уже
-- появилась из раннего прототипа блока «Вершины рядом»: с колонками kind
-- ('peak' | 'pass'), name_source, prominence_m, osm_type/osm_id и метками
-- перевалов. Нашему коду нужен только список вершин трека из OSM, поэтому
-- таблица пересоздаётся; прототипные метки не используются и теряются.
DROP TABLE IF EXISTS `track_summits`;
--> statement-breakpoint
CREATE TABLE `track_summits` (
	`id` text PRIMARY KEY NOT NULL,
	`track_id` text NOT NULL,
	`name` text NOT NULL,
	`elevation_m` integer NOT NULL,
	`distance_m` integer NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `track_summits_track_id_idx` ON `track_summits` (`track_id`);

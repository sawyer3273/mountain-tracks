ALTER TABLE `tracks` ADD `cover_photo_id` text REFERENCES `photos`(`id`) ON UPDATE no action ON DELETE set null;

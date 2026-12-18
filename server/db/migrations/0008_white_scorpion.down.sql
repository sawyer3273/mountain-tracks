-- Откат миграции 0008 (комментарии, уведомления, блокировки).
-- Применяется вручную при необходимости: Drizzle выполняет только прямые миграции.
-- Таблицы независимы от существующих данных треков и фото, поэтому откат их не затрагивает.
DROP TABLE IF EXISTS `user_blocks`;
DROP TABLE IF EXISTS `notifications`;
DROP TABLE IF EXISTS `comment_reports`;
DROP TABLE IF EXISTS `comment_pins`;
DROP TABLE IF EXISTS `comments`;

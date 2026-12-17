# Задача: внедрить лендинг и брендинг Hikeshot в Mountain Tracks

Папка `design/hikeshot/` содержит готовые материалы. Это справочник, не трогай её содержимое.

## Состав
- `landing/` — статический прототип лендинга (index.html, style.css, app.js, assets/). Это эталон вёрстки и анимаций.
- Логотип: `landing/assets/icon.svg` и `landing/favicon.svg`. Слово HikeShot набирается текстом Inter 800, Shot цветом Trail Coral.
- `Hikeshot-brandbook.md` — старый брендбук. Палитра и шрифты в нём устарели, действует палитра ниже, голос бренда остаётся.

## Что сделать
1. Скопировать логотипы и иконки в `public/brand/`, favicon.svg в `public/favicon.svg`, фото лендинга в `public/landing/`.
2. Вынести цвета в CSS-переменные в `assets/css/tokens.css` и подключить в `nuxt.config`:
   --night #14243A, --lime #DDF45A, --coral #FF6858, --paper #F4F2EB, --topo #C9D5E2.
3. Подключить шрифты Inter (400–800, с осью opsz). Поддержку кириллицы сохранить.
4. Перенести лендинг в Nuxt 3: страница `pages/index.vue`, секции отдельными компонентами в `components/landing/` (Hero, Problem, HowItWorks, Why, Compare, Trust, Join, SiteFooter). Разметку, тексты и стили взять из `landing/`.
5. Поведение из `landing/app.js` переписать как composable или `onMounted` в компонентах: шапка с фоном после скролла, подсветка шагов через IntersectionObserver и состояние телефона, появление блоков при прокрутке. Учесть `prefers-reduced-motion`.
6. Форму ранней записи подключить к серверному маршруту `server/api/waitlist.post.ts`: проверка почты, запись в SQLite (таблица waitlist: id, email unique, created_at), ответ JSON. Отдельно, не ломая текущую схему базы.
7. Существующую карту приложения не переносить на главную. Её страница остаётся по текущему адресу (уточни по `pages/`), на лендинге ссылка «Открыть карту» не нужна.
8. Добавить title, description, og-теги и favicon через `useHead` / `useSeoMeta`.

## Ограничения
- Тексты не менять без необходимости, голос спокойный, без слов «покоряй», «экстрим».
- Не добавлять выдуманные цифры и отзывы.
- Не обновлять зависимости и не менять существующие маршруты API.
- Проверить `npm run build`, адаптив 375 и 1280 px.

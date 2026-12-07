# Проект
Mountain Tracks: Nuxt 3 + Vue 3 (Composition API, <script setup>), JavaScript.
Просмотр и загрузка GPX-треков на карте (Leaflet, OpenStreetMap).

# Команды
- npm install
- npm run dev
- npm run build

# Правила
- Компоненты в components/, страницы в pages/
- Leaflet работает только на клиенте: оборачивать в <ClientOnly>
- Стили scoped, интерфейс адаптивный
- Коммиты маленькие, по одной задаче
- Плагин leaflet.heat подключать только на клиенте, динамическим import внутри onMounted, после leaflet. Новые зависимости больше не добавлять
- Не нужно чистить папку data

# Границы
- Не менять nuxt.config и package.json без вопроса
- Новые зависимости добавлять только после согласования
- После правок проверять, что npm run build проходит
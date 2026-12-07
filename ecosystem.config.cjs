// PM2-конфиг для продакшн-запуска собранного приложения на сервере.
//
// Подготовка на сервере:
//   npm ci
//   npm run build                                  # создаёт .output/server/index.mjs
//   pm2 start ecosystem.config.cjs                 # первый запуск
//   pm2 reload ecosystem.config.cjs --update-env   # после пересборки / смены env
//   pm2 save                                       # запомнить список процессов
//   pm2 startup systemd -u $USER --hp $HOME         # один раз: автозапуск после ребута
//
// SESSION_SECRET и прочие переменные берутся из `.env` в корне проекта: файл
// передаётся Node флагом --env-file (Nitro сам `.env` не читает). После правки
// `.env` нужен перезапуск процесса: pm2 reload ecosystem.config.cjs --update-env.
//
// По умолчанию приложение слушает 0.0.0.0:3000 (доступно снаружи).
// Если впереди nginx, слушаем только loopback и наружу отдаёт он:
//   HOST=127.0.0.1 pm2 reload ecosystem.config.cjs --update-env
//
// Важно: pm2 должен быть запущен тем же Node.js (>= 20), которым собирали проект
// (например, из nvm). После смены версии Node: pm2 update.
const fs = require('node:fs')
const path = require('node:path')

// Каталог проекта = каталог этого файла, поэтому путь на сервере может быть любым
const projectDir = __dirname
const logDir = path.join(projectDir, 'logs')

const host = process.env.HOST || '0.0.0.0'
const port = process.env.PORT || '3000'

// `.env` читает только CLI Nuxt (nuxi dev/preview), а собранный Nitro-сервер — нет,
// поэтому при запуске через pm2 передаём файл самому Node флагом --env-file.
// Переменные, заданные в окружении pm2, имеют приоритет над значениями из файла.
const dotenvPath = path.join(projectDir, '.env')
const interpreterArgs = [
  '--enable-source-maps',
  fs.existsSync(dotenvPath) ? `--env-file=${dotenvPath}` : null
]
  .filter(Boolean)
  .join(' ')

module.exports = {
  apps: [
    {
      name: 'mountain-tracks',
      cwd: projectDir,
      // Абсолютный путь: pm2 не зависит от того, из какого каталога его вызвали
      script: path.join(projectDir, '.output/server/index.mjs'),
      interpreter_args: interpreterArgs,
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '300M',
      // Nitro-серверу нужно время, чтобы закрыть соединения при reload/stop
      kill_timeout: 5000,
      listen_timeout: 10000,
      time: true,
      merge_logs: true,
      error_file: path.join(logDir, 'error.log'),
      out_file: path.join(logDir, 'out.log'),
      env: {
        NODE_ENV: 'production',
        HOST: host,
        PORT: port
      }
    }
  ]
}

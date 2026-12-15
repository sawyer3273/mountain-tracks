// Оркестратор: исследователь -> исполнитель (в git worktree) -> ревьюер -> до N доработок.
// Каждая роль — отдельный запуск `cline --json` с чистым контекстом.
//
// Запуск (из любой папки):
//   node orchestrator.mjs "Добавить фильтр треков по сложности" --repo /путь/к/mountain-tracks
//
// Параметры:
//   --repo <путь>      корень проекта (по умолчанию текущая папка), должен быть git-репозиторием
//   --rounds <N>       сколько раз можно отправить на доработку по замечаниям ревьюера (по умолчанию 1)
//   --timeout <сек>    лимит на один запуск cline (по умолчанию 900)
// Переменные окружения: CLINE_BIN (по умолчанию "cline").
//
// Оркестратор ничего не вливает в основную ветку: результат остаётся в ветке feature/<slug>
// в отдельном каталоге worktree. Вы читаете diff сами и решаете, что делать дальше.
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, writeFile, access, symlink } from 'node:fs/promises'
import path from 'node:path'

const git = promisify(execFile)
const CLINE = process.env.CLINE_BIN || 'cline'
const MAX_DIFF_CHARS = 60_000

// ---------- аргументы ----------
const args = process.argv.slice(2)
const flag = (name, def) => {
  const i = args.indexOf(name)
  if (i === -1) return def
  return args.splice(i, 2)[1]
}
const repo = path.resolve(flag('--repo', process.cwd()))
const maxRounds = Number(flag('--rounds', 1))
const timeoutSec = Number(flag('--timeout', 900))
const task = args.join(' ').trim()
if (!task) {
  console.error('Использование: node orchestrator.mjs "задача" [--repo путь] [--rounds N] [--timeout сек]')
  process.exit(1)
}

console.log(`[оркестратор] старт. Проект: ${repo}`)

// ---------- вспомогательное ----------
const slug = task
  .toLowerCase()
  .replace(/[^a-z0-9]+/gi, '-')
  .replace(/^-|-$/g, '')
  .slice(0, 30) || 'task'
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12)
const branch = `feature/${slug}-${stamp}`
const worktree = path.join(path.dirname(repo), `${path.basename(repo)}-worktrees`, `${slug}-${stamp}`)
const logDir = path.join(repo, '.orchestrator', `${stamp}-${slug}`)

const log = (msg) => console.log(`\n[оркестратор] ${msg}`)
const g = async (cwd, ...a) => (await git('git', a, { cwd, maxBuffer: 50 * 1024 * 1024 })).stdout

// Запуск cline в безынтерактивном режиме. Возвращает сырой вывод.
function runCline(prompt, cwd, label) {
  return new Promise((resolve, reject) => {
    const child = spawn(CLINE, ['--json', '--cwd', cwd, '--timeout', String(timeoutSec), prompt], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('error', reject)
    // страховка поверх собственного таймаута cline
    const killer = setTimeout(() => child.kill('SIGTERM'), (timeoutSec + 30) * 1000)
    child.on('close', async (code) => {
      clearTimeout(killer)
      await writeFile(path.join(logDir, `${label}.raw.log`), out + (err ? `\n--- stderr ---\n${err}` : ''))
      if (code !== 0 && !out.trim()) return reject(new Error(`${label}: cline завершился с кодом ${code}\n${err}`))
      resolve(out)
    })
  })
}

// Формат --json мы не знаем наверняка, поэтому достаём итоговый текст «с запасом»:
// берём последний JSON-объект со строковым полем из списка; если не получилось — хвост вывода.
function extractText(raw) {
  const keys = ['result', 'summary', 'text', 'message', 'content']
  let found = ''
  for (const line of raw.split('\n')) {
    const t = line.trim()
    if (!t.startsWith('{')) continue
    try {
      const obj = JSON.parse(t)
      for (const k of keys) {
        if (typeof obj[k] === 'string' && obj[k].trim()) {
          found = obj[k].trim()
          break
        }
      }
    } catch {}
  }
  return found || raw.trim().slice(-6000)
}

async function role(label, prompt, cwd) {
  log(`${label}: запуск...`)
  const raw = await runCline(prompt, cwd, label)
  const text = extractText(raw)
  await writeFile(path.join(logDir, `${label}.txt`), text)
  log(`${label}: готово (${text.length} символов)`)
  return text
}

// ---------- промпты ролей ----------
const RULES = 'Следуй правилам из AGENTS.md. Не читай и не выводи .env и секреты. Не ходи за пределы каталога проекта.'

const researcherPrompt = (t) =>
  `Роль: исследователь. ${RULES}
Ничего не изменяй, только читай код.
Задача разработчика: ${t}
Выдай короткую сводку для исполнителя (до 40 строк): 1) какие файлы нужно менять и почему, 2) какие функции и компоненты переиспользовать, 3) план из 3-6 шагов, 4) риски и что проверить.`

const implementerPrompt = (t, research) =>
  `Роль: исполнитель. ${RULES}
Задача: ${t}

Сводка исследователя:
${research}

Сделай минимальные изменения, не затрагивай лишнее. Если в проекте есть тесты и сборка, запусти их и исправь ошибки. Категорически не делай git commit, git add, git push и не меняй ветку: коммиты делает только человек.
В конце выведи: что изменено, что проверено, что не проверено.`

const fixPrompt = (t, review) =>
  `Роль: исполнитель, доработка. ${RULES}
Исходная задача: ${t}

Замечания ревьюера:
${review}

Исправь только перечисленные замечания, не расширяй объём работы. Категорически не делай git commit и git push.
В конце выведи, что исправлено.`

const reviewerPrompt = (t, diff) =>
  `Роль: ревьюер. ${RULES}
Ничего не изменяй. Проверь diff на соответствие задаче, баги, безопасность (доступ к чужим данным, секреты, ввод от пользователя), стиль проекта и лишние изменения.
Задача: ${t}

Diff:
${diff}

Ответ начни строго строкой "VERDICT: APPROVE" или "VERDICT: CHANGES". Дальше список замечаний с файлами; если замечаний нет, напиши коротко почему изменения подходят.`

// ---------- основной поток ----------
async function main() {
  await g(repo, 'rev-parse', '--is-inside-work-tree') // убеждаемся, что это git-репозиторий
  await mkdir(logDir, { recursive: true })
  log(`Задача: ${task}`)
  log(`Логи: ${logDir}`)

  // 1. Исследователь работает в основном каталоге, только читает.
  const research = await role('1-researcher', researcherPrompt(task), repo)

  // 2. Отдельная ветка и каталог для исполнителя.
  await mkdir(path.dirname(worktree), { recursive: true })
  await g(repo, 'worktree', 'add', '-b', branch, worktree)
  const base = (await g(worktree, 'rev-parse', 'HEAD')).trim()
  log(`Worktree: ${worktree} (ветка ${branch})`)
  // В новом worktree нет node_modules: подключаем их из основного каталога ссылкой.
  try {
    await access(path.join(repo, 'node_modules'))
    await symlink(path.join(repo, 'node_modules'), path.join(worktree, 'node_modules'), 'dir')
  } catch {}

  // 3. Исполнитель.
  await role('2-implementer', implementerPrompt(task, research), worktree)

  // 4. Ревью и доработки.
  let verdict = 'UNKNOWN'
  let review = ''
  for (let round = 0; round <= maxRounds; round++) {
    await g(worktree, 'add', '-A')
    // Ссылка node_modules не должна попасть в индекс, даже если .gitignore её не покрывает.
    try {
      await g(worktree, 'reset', '-q', '--', 'node_modules')
    } catch {}
    let diff = await g(worktree, 'diff', base) // всё от базового коммита, даже если агент закоммитил сам
    if (!diff.trim()) {
      log('Исполнитель не оставил изменений. Останавливаюсь.')
      return
    }
    if (diff.length > MAX_DIFF_CHARS) diff = diff.slice(0, MAX_DIFF_CHARS) + '\n...[diff обрезан]'

    review = await role(`3-reviewer-r${round}`, reviewerPrompt(task, diff), worktree)
    verdict = /VERDICT:\s*APPROVE/i.test(review) ? 'APPROVE' : /VERDICT:\s*CHANGES/i.test(review) ? 'CHANGES' : 'UNKNOWN'
    log(`Вердикт ревьюера: ${verdict}`)
    if (verdict !== 'CHANGES' || round === maxRounds) break

    await role(`4-fix-r${round + 1}`, fixPrompt(task, review), worktree)
  }

  // 5. Итог для человека.
  const stat = await g(worktree, 'diff', base, '--stat')
  console.log(`
==================== ИТОГ ====================
Вердикт ревьюера: ${verdict}
Ветка:    ${branch}
Каталог:  ${worktree}
Изменения относительно базового коммита ${base.slice(0, 8)}:
${stat}
Дальше вы:
  cd ${worktree}
  git diff ${base.slice(0, 8)}        # весь diff ветки, даже если агент делал коммиты
  git reset --soft ${base.slice(0, 8)}  # (по желанию) свернуть коммиты агента в один неотправленный набор правок
  npm test && npm run build
  git commit -m "..."      # если всё хорошо
Убрать результат: git worktree remove --force ${worktree} && git branch -D ${branch}
Отчёты ролей: ${logDir}
==============================================`)
}

main().catch((e) => {
  console.error('Ошибка:', e.message)
  process.exit(1)
})

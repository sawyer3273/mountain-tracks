// Локальный интерфейс для оркестратора. Без зависимостей.
// Запуск: node ui-server.mjs   -> откройте ссылку, которую он напечатает.
// Слушает только 127.0.0.1, доступ по случайному токену из ссылки.
import http from 'node:http'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, readdir, stat } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const git = promisify(execFile)
const HERE = path.dirname(fileURLToPath(import.meta.url))
const ORCH = path.join(HERE, 'orchestrator.mjs')
const PORT = Number(process.env.UI_PORT) || 4777
const DEFAULT_REPO = path.resolve(process.env.MT_REPO || process.cwd())
const TOKEN = randomBytes(16).toString('hex')

const runs = new Map() // id -> { child, lines, clients, done, code, logDir }

const send = (res, code, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  res.end(typeof body === 'string' ? body : JSON.stringify(body))
}
const readBody = (req) =>
  new Promise((resolve, reject) => {
    let d = ''
    req.on('data', (c) => {
      d += c
      if (d.length > 100_000) reject(new Error('Слишком большой запрос'))
    })
    req.on('end', () => {
      try { resolve(d ? JSON.parse(d) : {}) } catch (e) { reject(e) }
    })
  })

async function assertRepo(repo) {
  const r = path.resolve(String(repo || ''))
  await git('git', ['rev-parse', '--is-inside-work-tree'], { cwd: r })
  return r
}
// каталог логов обязан лежать внутри <repo>/.orchestrator
function safeLogDir(repo, dir) {
  const base = path.join(repo, '.orchestrator') + path.sep
  const full = path.resolve(String(dir || ''))
  if (!full.startsWith(base)) throw new Error('Недопустимый каталог')
  return full
}
async function readIf(file) {
  try { return await readFile(file, 'utf8') } catch { return '' }
}

async function loadResult(repo, dir) {
  const logDir = safeLogDir(repo, dir)
  const result = JSON.parse((await readIf(path.join(logDir, 'result.json'))) || 'null')
  const files = (await readdir(logDir)).filter((f) => f.endsWith('.txt')).sort()
  const reports = {}
  for (const f of files) reports[f.replace('.txt', '')] = await readIf(path.join(logDir, f))
  let diff = ''
  if (result?.worktree && result?.base) {
    try {
      await git('git', ['add', '-A'], { cwd: result.worktree })
      await git('git', ['reset', '-q', '--', 'node_modules'], { cwd: result.worktree }).catch(() => {})
      diff = (await git('git', ['diff', result.base], { cwd: result.worktree, maxBuffer: 50 * 1024 * 1024 })).stdout
    } catch (e) { diff = 'Не удалось получить diff: ' + e.message }
  }
  return { result, reports, diff }
}

async function listHistory(repo) {
  const root = path.join(repo, '.orchestrator')
  let names = []
  try { names = (await readdir(root)).sort().reverse() } catch {}
  const out = []
  for (const n of names.slice(0, 30)) {
    const dir = path.join(root, n)
    try { if (!(await stat(dir)).isDirectory()) continue } catch { continue }
    const r = JSON.parse((await readIf(path.join(dir, 'result.json'))) || 'null')
    const st = r ? null : JSON.parse((await readIf(path.join(dir, 'state.json'))) || 'null')
    out.push({
      dir,
      name: n,
      task: r?.task || st?.task || '(без названия)',
      verdict: r?.verdict || (st ? 'ПРЕРВАН' : '—'),
      branch: r?.branch || st?.branch || '',
      resumable: !r && Boolean(st),
    })
  }
  return out
}

function startRun({ task, repo, rounds, timeout, resume }) {
  const id = randomBytes(6).toString('hex')
  const args = resume
    ? [ORCH, '--resume', resume, '--repo', repo, '--rounds', String(rounds), '--timeout', String(timeout)]
    : [ORCH, task, '--repo', repo, '--rounds', String(rounds), '--timeout', String(timeout)]
  const child = spawn(process.execPath, args, { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] })
  const run = { child, lines: [], clients: new Set(), done: false, code: null, logDir: '' }
  runs.set(id, run)
  const push = (text) => {
    for (const line of text.split('\n')) {
      if (!line.trim()) continue
      run.lines.push(line)
      const m = line.match(/Логи:\s*(.+)$/)
      if (m) run.logDir = m[1].trim()
      for (const c of run.clients) c.write('data: ' + JSON.stringify({ type: 'line', text: line }) + '\n\n')
    }
  }
  child.stdout.on('data', (d) => push(String(d)))
  child.stderr.on('data', (d) => push(String(d)))
  child.on('close', (code) => {
    run.done = true
    run.code = code
    for (const c of run.clients) {
      c.write('data: ' + JSON.stringify({ type: 'done', code, logDir: run.logDir }) + '\n\n')
      c.end()
    }
  })
  return id
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x')
    // защита от запросов с чужих сайтов: проверяем Host и токен
    const host = req.headers.host || ''
    if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) return send(res, 403, { error: 'host' })
    if (url.searchParams.get('t') !== TOKEN) return send(res, 403, 'Нужна ссылка с токеном из терминала', 'text/plain; charset=utf-8')

    if (req.method === 'GET' && url.pathname === '/') {
      return send(res, 200, PAGE.replace('__DEFAULT_REPO__', JSON.stringify(DEFAULT_REPO)), 'text/html; charset=utf-8')
    }
    if (req.method === 'GET' && url.pathname === '/api/history') {
      const repo = await assertRepo(url.searchParams.get('repo'))
      return send(res, 200, await listHistory(repo))
    }
    if (req.method === 'GET' && url.pathname === '/api/result') {
      const repo = await assertRepo(url.searchParams.get('repo'))
      return send(res, 200, await loadResult(repo, url.searchParams.get('dir')))
    }
    if (req.method === 'POST' && url.pathname === '/api/run') {
      const b = await readBody(req)
      const task = String(b.task || '').trim()
      const resume = String(b.resume || '').trim()
      if (!task && !resume) return send(res, 400, { error: 'Пустая задача' })
      if (resume && !/^[A-Za-z0-9._-]+$/.test(resume)) return send(res, 400, { error: 'Недопустимое имя запуска' })
      const repo = await assertRepo(b.repo)
      const rounds = Math.min(Math.max(parseInt(b.rounds, 10) || 0, 0), 3)
      const timeout = Math.min(Math.max(parseInt(b.timeout, 10) || 900, 60), 3600)
      return send(res, 200, { id: startRun({ task, repo, rounds, timeout, resume }) })
    }
    let m = url.pathname.match(/^\/api\/run\/([a-f0-9]+)\/(events|stop)$/)
    if (m) {
      const run = runs.get(m[1])
      if (!run) return send(res, 404, { error: 'нет такого запуска' })
      if (m[2] === 'stop' && req.method === 'POST') {
        run.child.kill('SIGTERM')
        return send(res, 200, { ok: true })
      }
      if (m[2] === 'events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
        for (const line of run.lines) res.write('data: ' + JSON.stringify({ type: 'line', text: line }) + '\n\n')
        if (run.done) {
          res.write('data: ' + JSON.stringify({ type: 'done', code: run.code, logDir: run.logDir }) + '\n\n')
          return res.end()
        }
        run.clients.add(res)
        req.on('close', () => run.clients.delete(res))
        return
      }
    }
    if (req.method === 'POST' && url.pathname === '/api/discard') {
      const b = await readBody(req)
      const repo = await assertRepo(b.repo)
      const { result } = await loadResult(repo, b.dir)
      if (!result?.worktree) return send(res, 400, { error: 'нет результата' })
      await git('git', ['worktree', 'remove', '--force', result.worktree], { cwd: repo })
      await git('git', ['branch', '-D', result.branch], { cwd: repo })
      return send(res, 200, { ok: true })
    }
    send(res, 404, { error: 'not found' })
  } catch (e) {
    send(res, 500, { error: e.message })
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Интерфейс оркестратора: http://127.0.0.1:${PORT}/?t=${TOKEN}`)
  console.log(`Проект по умолчанию: ${DEFAULT_REPO}`)
})

const PAGE = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Оркестратор агентов</title>
<style>
  :root { --bg:#f6f7f9; --card:#fff; --text:#1b1f24; --muted:#5b6570; --line:#d9dee4; --accent:#2457d6; --ok:#1a7f37; --bad:#b42318; --warn:#9a6700; }
  * { box-sizing: border-box; }
  body { margin:0; font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--text); }
  main { max-width:1000px; margin:0 auto; padding:20px 16px 60px; }
  h1 { font-size:22px; margin:0 0 4px; } h2 { font-size:16px; margin:0 0 10px; }
  p.sub { color:var(--muted); margin:0 0 16px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:16px; margin-bottom:16px; }
  label { display:block; font-weight:600; margin:10px 0 4px; font-size:14px; }
  input, textarea { width:100%; padding:8px 10px; border:1px solid var(--line); border-radius:8px; font:inherit; background:#fff; color:var(--text); }
  textarea { min-height:70px; resize:vertical; }
  .row { display:flex; gap:12px; flex-wrap:wrap; } .row > div { flex:1; min-width:140px; }
  button { font:inherit; padding:8px 14px; border-radius:8px; border:1px solid var(--line); background:#fff; color:var(--text); cursor:pointer; }
  button.primary { background:var(--accent); border-color:var(--accent); color:#fff; font-weight:600; }
  button.danger { color:var(--bad); border-color:var(--bad); }
  button:disabled { opacity:.5; cursor:not-allowed; }
  .actions { margin-top:14px; display:flex; gap:10px; flex-wrap:wrap; }
  .stages { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px; }
  .stage { padding:4px 10px; border-radius:999px; border:1px solid var(--line); color:var(--muted); font-size:13px; }
  .stage.run { border-color:var(--accent); color:var(--accent); font-weight:600; }
  .stage.done { border-color:var(--ok); color:var(--ok); }
  pre { margin:0; padding:12px; background:#0f1419; color:#e6e9ed; border-radius:8px; overflow:auto; max-height:360px; font:13px/1.45 ui-monospace,Menlo,Consolas,monospace; white-space:pre-wrap; word-break:break-word; }
  .diff .add { color:#7ee787; } .diff .del { color:#ff8b85; } .diff .hunk { color:#79c0ff; } .diff .file { color:#f2cc60; font-weight:600; }
  .badge { display:inline-block; padding:2px 10px; border-radius:999px; font-size:13px; font-weight:600; border:1px solid var(--line); }
  .badge.APPROVE { color:var(--ok); border-color:var(--ok); } .badge.CHANGES { color:var(--warn); border-color:var(--warn); } .badge.UNKNOWN,.badge.NO_CHANGES,.badge.ПРЕРВАН { color:var(--bad); border-color:var(--bad); }
  .tabs { display:flex; gap:6px; flex-wrap:wrap; margin:10px 0; } .tabs button.on { background:var(--accent); color:#fff; border-color:var(--accent); }
  .hist button { display:block; width:100%; text-align:left; margin-bottom:6px; }
  .muted { color:var(--muted); font-size:13px; }
  .hidden { display:none; }
</style></head>
<body><main>
<h1>Оркестратор агентов</h1>
<p class="sub">Исследователь, исполнитель, ревьюер. Результат остаётся в отдельной ветке, в основную ничего не вливается.</p>

<section class="card">
  <h2>Новая задача</h2>
  <label for="task">Задача</label>
  <textarea id="task" placeholder="Например: добавить сортировку списка треков по длине"></textarea>
  <label for="repo">Каталог проекта</label>
  <input id="repo">
  <div class="row">
    <div><label for="rounds">Кругов доработки (0–3)</label><input id="rounds" type="number" min="0" max="3" value="1"></div>
    <div><label for="timeout">Таймаут одного запуска, сек</label><input id="timeout" type="number" min="60" max="3600" value="900"></div>
  </div>
  <div class="actions">
    <button class="primary" id="start">Запустить</button>
    <button class="danger hidden" id="stop">Остановить</button>
  </div>
</section>

<section class="card hidden" id="progress">
  <h2>Ход работы</h2>
  <div class="stages" id="stages"></div>
  <pre id="log"></pre>
</section>

<section class="card hidden" id="resultCard">
  <h2>Результат <span id="verdict"></span></h2>
  <div class="muted" id="meta"></div>
  <div class="tabs" id="tabs"></div>
  <pre id="view"></pre>
  <div class="actions"><button class="danger hidden" id="discard">Удалить ветку и worktree</button></div>
</section>

<section class="card">
  <h2>Прошлые запуски</h2>
  <div class="hist" id="hist"><span class="muted">Пока пусто</span></div>
</section>
</main>
<script>
var TOKEN = new URLSearchParams(location.search).get('t');
var $ = function (id) { return document.getElementById(id); };
$('repo').value = __DEFAULT_REPO__;
var currentRun = null, currentDir = null, currentData = null, es = null;

function api(path, opts) {
  var sep = path.indexOf('?') === -1 ? '?' : '&';
  return fetch(path + sep + 't=' + TOKEN, opts).then(function (r) {
    return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; });
  });
}
function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

var STAGES = [['researcher', 'Исследователь'], ['implementer', 'Исполнитель'], ['reviewer', 'Ревьюер'], ['fix', 'Доработка']];
function renderStages(state) {
  $('stages').innerHTML = STAGES.map(function (s) {
    var st = state[s[0]] || '';
    return '<span class="stage ' + st + '">' + s[1] + (st === 'run' ? ' …' : st === 'done' ? ' ✓' : '') + '</span>';
  }).join('');
}

function start(resumeName) {
  var task = $('task').value.trim();
  if (!resumeName && !task) { alert('Введите задачу'); return; }
  $('start').disabled = true;
  $('resultCard').classList.add('hidden');
  $('progress').classList.remove('hidden');
  $('log').textContent = '';
  var state = {}; renderStages(state);
  api('/api/run', { method: 'POST', body: JSON.stringify({ task: resumeName ? '' : task, resume: resumeName || '', repo: $('repo').value, rounds: $('rounds').value, timeout: $('timeout').value }) })
    .then(function (r) {
      currentRun = r.id; $('stop').classList.remove('hidden');
      es = new EventSource('/api/run/' + r.id + '/events?t=' + TOKEN);
      es.onmessage = function (e) {
        var m = JSON.parse(e.data);
        if (m.type === 'line') {
          var log = $('log'); log.textContent += m.text + '\\n'; log.scrollTop = log.scrollHeight;
          var s = m.text.match(/\\d-(researcher|implementer|reviewer|fix)\\S*:\\s*(запуск|готово)/);
          if (s) { state[s[1]] = s[2] === 'запуск' ? 'run' : 'done'; renderStages(state); }
        } else if (m.type === 'done') {
          es.close(); $('stop').classList.add('hidden'); $('start').disabled = false;
          if (m.logDir) showResult(m.logDir); else $('log').textContent += '\\nЗапуск завершён с кодом ' + m.code + '\\n';
          loadHistory();
        }
      };
    })
    .catch(function (e) { alert('Ошибка: ' + e.message); $('start').disabled = false; });
}

function colorDiff(t) {
  return t.split('\\n').map(function (l) {
    var c = '';
    if (l.indexOf('diff --git') === 0) c = 'file'; else if (l.indexOf('@@') === 0) c = 'hunk';
    else if (l[0] === '+' && l.indexOf('+++') !== 0) c = 'add'; else if (l[0] === '-' && l.indexOf('---') !== 0) c = 'del';
    return '<span class="' + c + '">' + esc(l) + '</span>';
  }).join('\\n');
}
var TITLES = { diff: 'Diff' };
function showResult(dir) {
  currentDir = dir;
  api('/api/result?repo=' + encodeURIComponent($('repo').value) + '&dir=' + encodeURIComponent(dir)).then(function (d) {
    currentData = d;
    $('resultCard').classList.remove('hidden');
    var r = d.result;
    $('verdict').innerHTML = r ? '<span class="badge ' + r.verdict + '">' + r.verdict + '</span>' : '<span class="badge UNKNOWN">нет результата</span>';
    $('meta').textContent = r ? ('Ветка: ' + r.branch + ' · Каталог: ' + r.worktree + ' · База: ' + String(r.base || '').slice(0, 8)) : 'Запуск не дошёл до конца, смотрите журнал выше.';
    $('discard').classList.toggle('hidden', !(r && r.worktree));
    var names = ['diff'].concat(Object.keys(d.reports));
    $('tabs').innerHTML = names.map(function (n) { return '<button data-n="' + n + '">' + (TITLES[n] || n) + '</button>'; }).join('');
    Array.prototype.forEach.call($('tabs').children, function (b) { b.onclick = function () { tab(b.getAttribute('data-n')); }; });
    tab('diff');
  }).catch(function (e) { alert('Ошибка: ' + e.message); });
}
function tab(n) {
  Array.prototype.forEach.call($('tabs').children, function (b) { b.classList.toggle('on', b.getAttribute('data-n') === n); });
  var v = $('view');
  if (n === 'diff') { v.className = 'diff'; v.innerHTML = currentData.diff ? colorDiff(currentData.diff) : 'Изменений нет'; }
  else { v.className = ''; v.textContent = currentData.reports[n] || ''; }
}

function loadHistory() {
  api('/api/history?repo=' + encodeURIComponent($('repo').value)).then(function (list) {
    $('hist').innerHTML = list.length ? '' : '<span class="muted">Пока пусто</span>';
    list.forEach(function (it) {
      var b = document.createElement('button');
      b.innerHTML = '<strong>' + esc(it.task) + '</strong> <span class="badge ' + it.verdict + '">' + it.verdict + '</span><br><span class="muted">' + esc(it.name) + '</span>';
      if (it.resumable) {
        b.innerHTML += '<br><span class="muted">Запуск прерван. Нажмите, чтобы продолжить с того же места.</span>';
        b.onclick = function () {
          if (!confirm('Продолжить прерванный запуск «' + it.task + '»? Готовые этапы будут пропущены.')) return;
          window.scrollTo(0, 0); start(it.name);
        };
      } else {
        b.onclick = function () { showResult(it.dir); window.scrollTo(0, document.body.scrollHeight); };
      }
      $('hist').appendChild(b);
    });
  }).catch(function () {});
}

$('start').onclick = function () { start(); };
$('stop').onclick = function () { if (currentRun) api('/api/run/' + currentRun + '/stop', { method: 'POST' }); };
$('discard').onclick = function () {
  if (!confirm('Удалить ветку и каталог worktree с результатом агента? Основной проект не затрагивается.')) return;
  api('/api/discard', { method: 'POST', body: JSON.stringify({ repo: $('repo').value, dir: currentDir }) })
    .then(function () { $('resultCard').classList.add('hidden'); loadHistory(); })
    .catch(function (e) { alert('Ошибка: ' + e.message); });
};
$('repo').onchange = loadHistory;
loadHistory();
</script></body></html>`
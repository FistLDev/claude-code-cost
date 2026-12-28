#!/usr/bin/env node
/* Сколько стоит ваш Claude Code. Читает журналы ~/.claude/projects на этом компьютере
   и считает их по ценам API. Ничего не отправляет в сеть и не меняет файлы.
   Запуск: node claude-cost.js [--days 30] [--rate 83.45] [--hide] [--json]
   https://smena-api.ru/guides/claude-code-cost · лицензия MIT */

// USD per 1M tokens, platform.claude.com/docs/en/about-claude/pricing, 28.12.2026:
// input, cache write 5 min, cache write 1 h, cache read, output.
const PRICES = {
  'fable-5-2': [8, 10, 16, .2, 40], 'fable-5-1': [10, 12.5, 20, .25, 50], 'fable-5': [10, 12.5, 20, 1, 50],
  'opus-5-6': [4, 5, 8, .2, 20], 'opus-5-5': [4, 5, 8, .2, 20], 'opus-5': [5, 6.25, 10, .5, 25],
  'opus-4-8': [5, 6.25, 10, .5, 25], 'opus-4-7': [5, 6.25, 10, .5, 25], 'opus-4-6': [5, 6.25, 10, .5, 25],
  'opus-4-5': [5, 6.25, 10, .5, 25], 'opus-4-1': [15, 18.75, 30, 1.5, 75], 'opus-4': [15, 18.75, 30, 1.5, 75],
  'sonnet-5-6': [2, 2.5, 4, .1, 10], 'sonnet-5-5': [2, 2.5, 4, .1, 10], 'sonnet-5': [2, 2.5, 4, .2, 10],
  'sonnet-4-6': [3, 3.75, 6, .3, 15], 'sonnet-4-5': [3, 3.75, 6, .3, 15], 'sonnet-4': [3, 3.75, 6, .3, 15],
  'haiku-5-5': [.1, .125, .2, .01, .5], 'haiku-4-5': [1, 1.25, 2, .1, 5],
};
const HAIKU_LONG = [.5, .625, 1, .05, 2.5]; // Haiku 5.5, prompts over 100 000 tokens
const RATE = 83.45; // roubles per dollar, Bank of Russia, 21.12.2026
const SMENA = 26.775; // smena-api.ru: roubles charged per official dollar of Claude usage

function priceOf(model, prompt) {
  // claude-opus-5-6, claude-opus-4-5-20251101, anthropic/claude-opus-5.6, claude-opus-5-5-high
  const m = /(fable|opus|sonnet|haiku)-(\d)(?:[-.](\d)(?!\d))?/.exec(String(model));
  if (!m) return null;
  const id = m[1] + '-' + m[2] + (m[3] ? '-' + m[3] : '');
  return id === 'haiku-5-5' && prompt > 100000 ? HAIKU_LONG : PRICES[id] || null;
}

function measure(u, model) {
  const hour = u.cache_creation?.ephemeral_1h_input_tokens || 0;
  const write = Math.max(u.cache_creation_input_tokens || 0, hour);
  const fresh = u.input_tokens || 0, read = u.cache_read_input_tokens || 0, out = u.output_tokens || 0;
  const context = fresh + write + read, p = priceOf(model, context);
  const k = (u.speed === 'fast' ? 2 : 1) / 1e6;
  return { context, out, known: !!p,
    usd: p ? { fresh: fresh * p[0] * k, write: ((write - hour) * p[1] + hour * p[2]) * k, read: read * p[3] * k, out: out * p[4] * k }
           : { fresh: 0, write: 0, read: 0, out: 0 } };
}

const total = usd => usd.fresh + usd.write + usd.read + usd.out;

async function main() {
  const [fs, os, path, readline] = await Promise.all(['node:fs', 'node:os', 'node:path', 'node:readline'].map(m => import(m)));
  const args = process.argv.slice(2), has = f => args.includes(f);
  const value = (f, d) => {
    if (!has(f)) return d;
    const n = Number(String(args[args.indexOf(f) + 1]).replace(',', '.'));
    if (!(n > 0)) { console.error(`После ${f} нужно число больше нуля.`); process.exit(1); }
    return n;
  };
  if (has('--help') || has('-h')) {
    console.log('node claude-cost.js [--days 30] [--rate 83.45] [--hide] [--json]\n\n--days  только последние N дней\n--rate  рублей за доллар\n--hide  не показывать названия папок\n--json  итог в JSON, без названий папок');
    return;
  }
  const days = value('--days', 0), rate = value('--rate', RATE), since = days ? Date.now() - days * 864e5 : 0;
  const homes = (process.env.CLAUDE_CONFIG_DIR || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!homes.length) homes.push(path.join(os.homedir(), '.claude'), path.join(os.homedir(), '.config', 'claude'));

  const files = [];
  const walk = dir => {
    let list;
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else if (e.name.endsWith('.jsonl')) files.push(p);
    }
  };
  homes.forEach(h => walk(path.join(h, 'projects')));

  // One answer is written to the log several times, once per block: keep the last record.
  const calls = new Map();
  for (const file of files) {
    if (since && fs.statSync(file).mtimeMs < since) continue;
    const lines = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.includes('"assistant"')) continue;
      let d;
      try { d = JSON.parse(line); } catch { continue; }
      const m = d.message, at = Date.parse(d.timestamp);
      if (d.type !== 'assistant' || !m?.usage || m.model === '<synthetic>' || !at || at < since) continue;
      const id = m.id ? m.id + '|' + (d.requestId || '') : file + '|' + d.uuid, old = calls.get(id);
      if (old && (old.usage.output_tokens || 0) > (m.usage.output_tokens || 0)) continue;
      calls.set(id, { usage: m.usage, model: m.model, at, session: d.sessionId || file, cwd: d.cwd || '' });
    }
  }
  if (!calls.size) {
    console.log(files.length ? 'За этот период запросов в журналах нет.' : 'Журналы не найдены. Искал здесь: ' + homes.map(h => path.join(h, 'projects')).join(', '));
    return;
  }

  const sum = { fresh: 0, write: 0, read: 0, out: 0 }, models = {}, sessions = {}, dates = new Set(), unknown = {};
  const sizes = [[0, 100000], [100000, 300000], [300000, Infinity]].map(([from, to]) => ({ from, to, n: 0, usd: 0 }));
  let first = Infinity, last = 0;
  for (const c of calls.values()) {
    const r = measure(c.usage, c.model), usd = total(r.usd);
    first = Math.min(first, c.at); last = Math.max(last, c.at);
    dates.add(new Date(c.at).toLocaleDateString('sv'));
    const s = sessions[c.session] ||= { usd: 0, n: 0, peak: 0, start: c.at, end: c.at, cwd: c.cwd };
    s.usd += usd; s.n++; s.peak = Math.max(s.peak, r.context); s.start = Math.min(s.start, c.at); s.end = Math.max(s.end, c.at);
    if (!r.known) { unknown[c.model] = (unknown[c.model] || 0) + 1; continue; }
    for (const k in sum) sum[k] += r.usd[k];
    const m = models[c.model] ||= { usd: 0, n: 0 };
    m.usd += usd; m.n++;
    const z = sizes.find(z => r.context >= z.from && r.context < z.to);
    z.n++; z.usd += usd;
  }
  const all = total(sum), chats = Object.values(sessions).sort((a, b) => b.usd - a.usd);
  const median = chats.map(s => s.usd).sort((a, b) => a - b)[Math.floor(chats.length / 2)];
  const top = Math.max(1, Math.round(chats.length / 10)), topShare = chats.slice(0, top).reduce((n, s) => n + s.usd, 0) / (all || 1);

  if (has('--json')) {
    console.log(JSON.stringify({ from: new Date(first).toISOString(), to: new Date(last).toISOString(), active_days: dates.size,
      sessions: chats.length, requests: calls.size, rate, usd: all, rub: all * rate, rub_smena: all * SMENA, parts: sum, models,
      context: sizes.map(z => ({ from: z.from, to: z.to === Infinity ? null : z.to, requests: z.n, usd: z.usd })),
      median_session_usd: median, top_tenth: { sessions: top, share: topShare }, max_session: { usd: chats[0].usd, requests: chats[0].n, peak: chats[0].peak }, unknown }, null, 2));
    return;
  }

  const num = (n, d = 0) => n.toLocaleString('ru-RU', { maximumFractionDigits: d, minimumFractionDigits: d });
  const rub = usd => { const n = usd * rate; return num(n, n < 100 ? 2 : 0) + ' ₽'; };
  const pct = n => num(all ? 100 * n / all : 0) + '%';
  const date = t => new Date(t).toLocaleDateString('ru-RU');
  const row = (a, b, c = '') => console.log('  ' + a.padEnd(34) + b.padStart(13) + (c && '   ' + c));
  console.log(`\nClaude Code: ${date(first)} – ${date(last)}`);
  console.log(`Дней с работой: ${dates.size}, чатов: ${chats.length}, запросов к модели: ${num(calls.size)}\n`);
  console.log(`По ценам API Anthropic: ${rub(all)} ($${num(all, 2)}, курс ${num(rate, 2)})`);
  console.log('Это оценка по токенам, а не чек. По подписке вы платите её цену.\n');
  console.log('На что ушло');
  row('Чтение контекста из кэша', rub(sum.read), pct(sum.read));
  row('Запись контекста в кэш', rub(sum.write), pct(sum.write));
  row('Новый текст без кэша', rub(sum.fresh), pct(sum.fresh));
  row('Ответы модели', rub(sum.out), pct(sum.out));
  console.log('\nМодели');
  for (const [name, m] of Object.entries(models).sort((a, b) => b[1].usd - a[1].usd)) row(name, rub(m.usd), num(m.n) + ' запр.');
  console.log('\nСредний запрос по размеру контекста');
  for (const z of sizes) if (z.n) row(z.to === Infinity ? 'от 300 тыс. токенов' : z.from ? '100–300 тыс. токенов' : 'до 100 тыс. токенов', rub(z.usd / z.n), num(z.n) + ' запр.');
  console.log('\nСамые дорогие чаты');
  chats.slice(0, 5).forEach((s, i) => row(date(s.start) + ' · ' + (has('--hide') ? 'чат ' + (i + 1) : path.basename(s.cwd) || 'без папки').slice(0, 20), rub(s.usd), `${num(s.n)} запр., пик ${num(s.peak / 1000)} тыс.`));
  console.log(`\nОбычный чат: ${rub(median)}. Самые дорогие ${top} из ${chats.length} забрали ${num(100 * topShare)}% суммы.`);
  if (Object.keys(unknown).length) console.log('Не посчитаны, нет цены: ' + Object.entries(unknown).map(([m, n]) => `${m} (${n})`).join(', '));
  console.log(`\nТе же токены по ценам Смены: ${num(all * SMENA)} ₽ · https://smena-api.ru/guides/claude-code-cost\n`);
}

main().catch(e => { console.error('Не получилось: ' + e.message); process.exit(1); });

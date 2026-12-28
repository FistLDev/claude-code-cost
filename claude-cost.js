#!/usr/bin/env node
/* Сколько стоит ваш Claude Code. Читает журналы ~/.claude/projects на этом компьютере
   и считает их по ценам API. Ничего не отправляет в сеть и не меняет файлы.
   Запуск: node claude-cost.js [--days 30] [--rate 83.45] [--hide] [--json] [--lang en]
   What your Claude Code usage costs at API prices. Local logs only, no network: --lang en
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

const TEXT = {
  ru: {
    help: 'node claude-cost.js [--days 30] [--rate 83.45] [--hide] [--json] [--lang en]\n\n--days  только последние N дней\n--rate  рублей за доллар\n--hide  не показывать названия папок\n--json  итог в JSON, без названий папок\n--lang  язык вывода: ru или en (en считает в долларах)',
    number: f => `После ${f} нужно число больше нуля.`,
    empty: 'За этот период запросов в журналах нет.', missing: 'Журналы не найдены. Искал здесь: ',
    counts: (d, c, n) => `Дней с работой: ${d}, чатов: ${c}, запросов к модели: ${n}`,
    sum: (money, usd, rate) => `По ценам API Anthropic: ${money} ($${usd}, курс ${rate})`,
    estimate: 'Это оценка по токенам, а не чек. По подписке вы платите её цену.',
    parts: 'На что ушло', read: 'Чтение контекста из кэша', write: 'Запись контекста в кэш', fresh: 'Новый текст без кэша', out: 'Ответы модели',
    models: 'Модели', requests: n => n + ' запр.',
    average: 'Средний запрос по размеру контекста', sizes: ['до 100 тыс. токенов', '100–300 тыс. токенов', 'от 300 тыс. токенов'],
    top: 'Самые дорогие чаты', chat: 'чат ', folder: 'без папки', peak: n => `пик ${n} тыс.`,
    median: (m, top, all, share) => `Обычный чат: ${m}. Самые дорогие ${top} из ${all} забрали ${share}% суммы.`,
    unknown: 'Не посчитаны, нет цены: ', failed: 'Не получилось: ',
    end: smena => `Те же токены по ценам Смены: ${smena} ₽ · https://smena-api.ru/guides/claude-code-cost`,
  },
  en: {
    help: 'node claude-cost.js --lang en [--days 30] [--hide] [--json]\n\n--days  only the last N days\n--hide  hide folder names\n--json  totals as JSON, without folder names\n--lang  output language: ru or en (en counts in dollars)\n--rate  roubles per dollar, used by the Russian output and JSON',
    number: f => `${f} needs a number above zero.`,
    empty: 'No requests in the logs for this period.', missing: 'No logs found. Looked in: ',
    counts: (d, c, n) => `Active days: ${d}, chats: ${c}, model requests: ${n}`,
    sum: money => `At Anthropic API prices: ${money}`,
    estimate: 'This is an estimate from token counts, not a bill. On a subscription you pay its price.',
    parts: 'Where it went', read: 'Reading context from cache', write: 'Writing context to cache', fresh: 'New uncached input', out: 'Model output',
    models: 'Models', requests: n => n + ' req.',
    average: 'Average request by context size', sizes: ['under 100k tokens', '100k–300k tokens', '300k tokens and up'],
    top: 'Most expensive chats', chat: 'chat ', folder: 'no folder', peak: n => `peak ${n}k`,
    median: (m, top, all, share) => `Median chat: ${m}. The top ${top} of ${all} took ${share}% of the total.`,
    unknown: 'Not counted, price unknown: ', failed: 'Failed: ',
    end: () => 'https://github.com/FistLDev/claude-code-cost',
  },
};
const LANG = process.argv.includes('--lang') ? process.argv[process.argv.indexOf('--lang') + 1] : 'ru';
const T = LANG === 'ru' || LANG === 'en' ? TEXT[LANG] : null;

const total = usd => usd.fresh + usd.write + usd.read + usd.out;

async function main() {
  const [fs, os, path, readline] = await Promise.all(['node:fs', 'node:os', 'node:path', 'node:readline'].map(m => import(m)));
  const args = process.argv.slice(2), has = f => args.includes(f);
  if (!T) { console.error('--lang: ru / en'); process.exit(1); }
  const value = (f, d) => {
    if (!has(f)) return d;
    const n = Number(String(args[args.indexOf(f) + 1]).replace(',', '.'));
    if (!(n > 0)) { console.error(T.number(f)); process.exit(1); }
    return n;
  };
  if (has('--help') || has('-h')) {
    console.log(T.help);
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
    console.log(files.length ? T.empty : T.missing + homes.map(h => path.join(h, 'projects')).join(', '));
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

  const en = LANG === 'en', locale = en ? 'en-US' : 'ru-RU';
  const num = (n, d = 0) => n.toLocaleString(locale, { maximumFractionDigits: d, minimumFractionDigits: d });
  const money = usd => {
    if (en) return '$' + num(usd, usd > 0 && usd < 1 ? 3 : usd < 100 ? 2 : 0);
    const n = usd * rate;
    return num(n, n < 100 ? 2 : 0) + ' ₽';
  };
  const pct = n => num(all ? 100 * n / all : 0) + '%';
  const date = t => en ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : new Date(t).toLocaleDateString('ru-RU');
  const row = (a, b, c = '') => console.log('  ' + a.padEnd(34) + b.padStart(13) + (c && '   ' + c));
  console.log(`\nClaude Code: ${date(first)} – ${date(last)}`);
  console.log(T.counts(dates.size, chats.length, num(calls.size)) + '\n');
  console.log(T.sum(money(all), num(all, 2), num(rate, 2)));
  console.log(T.estimate + '\n');
  console.log(T.parts);
  for (const k of ['read', 'write', 'fresh', 'out']) row(T[k], money(sum[k]), pct(sum[k]));
  console.log('\n' + T.models);
  for (const [name, m] of Object.entries(models).sort((a, b) => b[1].usd - a[1].usd)) row(name, money(m.usd), T.requests(num(m.n)));
  console.log('\n' + T.average);
  sizes.forEach((z, i) => { if (z.n) row(T.sizes[i], money(z.usd / z.n), T.requests(num(z.n))); });
  console.log('\n' + T.top);
  chats.slice(0, 5).forEach((s, i) => row(date(s.start) + ' · ' + (has('--hide') ? T.chat + (i + 1) : path.basename(s.cwd) || T.folder).slice(0, 20), money(s.usd), `${T.requests(num(s.n))}, ${T.peak(num(s.peak / 1000))}`));
  console.log('\n' + T.median(money(median), top, chats.length, num(100 * topShare)));
  if (Object.keys(unknown).length) console.log(T.unknown + Object.entries(unknown).map(([m, n]) => `${m} (${n})`).join(', '));
  console.log('\n' + T.end(num(all * SMENA)) + '\n');
}

main().catch(e => { console.error((T || TEXT.en).failed + e.message); process.exit(1); });

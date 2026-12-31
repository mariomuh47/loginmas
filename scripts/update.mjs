// Pulls event data from three sites into docs/data.json. Node 20+, no dependencies.
// If a source fails, its previous events are kept and the page shows a warning.
import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../docs/data.json', import.meta.url));
const UA = 'gacha-timeline (personal, non-commercial; runs 4x a day)';
const FIX = process.env.FIXTURES; // optional folder of saved responses, for testing

async function get(url, fixture) {
  if (FIX) return readFile(`${FIX}/${fixture}`, 'utf8');
  const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

/* ---------- Genshin Impact: Paimon.moe's open-source data file ---------- */
// The file is JavaScript. It is read as text, never executed.
// start/end are server-local. startAsia means the start is UTC+8 on every server.
async function genshin() {
  const src = await get('https://raw.githubusercontent.com/MadeBaruna/paimon-moe/main/src/data/timeline.js', 'genshin.js');
  const field = (b, k) => {
    const m = b.match(new RegExp(`^\\s*${k}:\\s*(['"])(.*?)\\1,\\s*$`, 'm'));
    return m ? m[2].replace(/\\(['"])/g, '$1') : null;
  };
  const out = [];
  for (const [, b] of src.matchAll(/\n    \{\n([\s\S]*?)\n    \},/g)) {
    const name = field(b, 'name'), start = field(b, 'start'), end = field(b, 'end');
    if (!name || !start) continue;
    const type = /banner/i.test(name) ? 'Banner'
      : /battle pass/i.test(name) ? 'Pass'
      : /spiral abyss|imaginarium|stygian/i.test(name) ? 'Challenge' : 'Event';
    out.push({
      game: 'genshin', type, time: 'server', start: start.replace(' ', 'T'), end: end && end.replace(' ', 'T'),
      name: name.replace(/ - (Weapon |Chronicled Wish )?Banner$/, (_, k) => (k ? ` (${k.trim()})` : '')).replace(/^Battle Pass - /, 'Battle Pass: '),
      ...(/timezoneDependent:\s*true/.test(b) && { startAsia: true }),
      url: field(b, 'url') || 'https://paimon.moe/timeline',
    });
  }
  return out;
}

/* ---------- Blue Archive Global: ba.joexyz.online public API ---------- */
const BOSS = { ShiroKuro: 'Shiro & Kuro', KAITEN: 'Kaiten', TheFuryOfSet: 'The Fury of Set' };
const MODE = { Raid: 'Total Assault', EliminateRaid: 'Grand Assault', TimeAttackDungeon: 'Joint Firing Drill', MultiFloorRaid: 'Final Restriction Release' };
const words = (s) => BOSS[s] || String(s).replace(/([a-z])([A-Z])/g, '$1 $2');

async function blueArchive() {
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const { data } = JSON.parse(await get(
    `https://ba.joexyz.online/api/v1/roadmap?categories=banner,raid,event,frr,story&from=${day(-14)}&to=${day(150)}`, 'ba.json'));
  const out = [], banners = new Map();
  for (const x of data) {
    const base = {
      game: 'ba', time: 'utc', start: x.startDate, end: !x.endDate || x.endDate >= '2090' ? null : x.endDate,
      url: 'https://ba.joexyz.online/global/roadmap',
    };
    if (x.kind === 'banner') {
      // The API has one item per student: join those that run together.
      const key = `${x.name || ''}|${x.startDate}|${x.endDate}`;
      if (!banners.has(key)) { const b = { ...base, type: 'Banner', label: x.name, who: [] }; banners.set(key, b); out.push(b); }
      banners.get(key).who.push(...(x.students || []).map((s) => s.name));
    } else if (x.kind === 'event') {
      out.push({ ...base, type: 'Event', name: x.name + (x.type === 'Reprint' ? ' (rerun)' : '') });
    } else if (x.kind === 'story') {
      out.push({ ...base, type: 'Story', name: x.label ? `${x.label}: ${x.name}` : x.name });
    } else {
      const boss = x.raidBoss || x.multiFloorRaidBoss || x.worldRaidBoss || x.timeAttackDungeonType;
      out.push({ ...base, type: 'Challenge', name: `${MODE[x.type] || 'Raid'}: ${words(boss)}` });
    }
  }
  return out.map(({ who, label, ...e }) => (who ? { ...e, name: (label ? `${label}: ` : '') + who.join(', ') } : e));
}

/* ---------- Arknights: Endfield: labels on endfieldtools.dev/events ---------- */
// Each bar has a label such as "Precious Scarlet · Rossi · RE-Factor Headhunting · Dec 16 – Jan 7".
const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const D = '(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\\d{1,2})';
const WHEN = new RegExp(`^(From )?${D}(?:, (\\d\\d:\\d\\d))?(?: [–-] (?:${D}|(\\d\\d:\\d\\d)))?$`);
const unescape = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
// Things that happen outside the game: streams, social giveaways, shows, shops and web pages.
const OUTSIDE = /livestream|broadcast|giveaway on|\bbooth\b|festival|pop-?up|exhibition|\bcaf[eé]\b|\bzoo\b|skport|guide page|\b(japan|korea|taiwan|usa|china|tokyo|seoul)\b/i;
const two = (n) => String(n).padStart(2, '0');

function parseEndfield(html, now = new Date()) {
  const seen = new Map();
  for (const m of html.matchAll(/\s(?:aria-label|title)=(?:"([^"]*)"|'([^']*)')/g)) {
    const parts = unescape(m[1] ?? m[2]).split(' · ').map((s) => s.trim());
    if (parts.length < 3) continue;
    const w = parts.pop().match(WHEN);
    if (!w) continue;
    const kind = parts.pop();
    const [, open, m1, d1, t1, m2, d2, t2] = w;
    // Labels have no year: use the one that puts the start closest to today.
    const y = [-1, 0, 1].map((i) => now.getUTCFullYear() + i)
      .sort((a, b) => Math.abs(Date.UTC(a, MON[m1] - 1, d1) - now) - Math.abs(Date.UTC(b, MON[m1] - 1, d1) - now))[0];
    const start = `${y}-${two(MON[m1])}-${two(d1)}`;
    let end = null;
    if (m2) end = `${MON[m2] < MON[m1] ? y + 1 : y}-${two(MON[m2])}-${two(d2)}`;
    else if (!open) end = start; // a single day
    const name = parts.filter((p, i) => i === 0 || !parts[0].includes(p)).join(' · ');
    const all = `${name} ${kind}`;
    const type = /headhunting|arsenal issue|re-factor issue/i.test(all) ? 'Banner'
      : /protocol pass/i.test(kind) ? 'Pass'
      : /echoes of war|challenge/i.test(kind) ? 'Challenge'
      : /^gift$/i.test(kind) ? 'Gift'
      : /livestream|maintenance/i.test(kind) ? 'Notice' : 'Event';
    const e = { game: 'endfield', type, name, ...(OUTSIDE.test(all) && { outside: true }), url: 'https://endfieldtools.dev/events/' };
    if (t1) Object.assign(e, { time: 'utc', start: new Date(`${start}T${t1}:00+08:00`).toISOString(), end: t2 ? new Date(`${start}T${t2}:00+08:00`).toISOString() : null, ...(!t2 && type === 'Notice' && { moment: true }) });
    else Object.assign(e, { time: 'date', start, end });
    // The site lists some events twice, in two sections.
    const key = `${parts[0]}|${start}|${end}`;
    if (!seen.has(key)) seen.set(key, e);
  }
  return [...seen.values()];
}

async function endfield() {
  const url = 'https://endfieldtools.dev/events/';
  let found = [];
  try { found = parseEndfield(await get(url, 'endfield.html')); } catch (e) { if (FIX) throw e; console.log('endfield plain fetch:', e.message); }
  if (found.length >= 5 || FIX) return found;
  // Labels not in the raw HTML: let headless Chrome (preinstalled on GitHub's runners) draw the page.
  // The site picks a server from the time zone, so ask as Asia (UTC+8) to match the dates above.
  const { stdout } = await promisify(execFile)(process.env.CHROME || 'google-chrome',
    ['--headless=new', '--disable-gpu', '--virtual-time-budget=15000', '--dump-dom', url],
    { env: { ...process.env, TZ: 'Asia/Shanghai' }, maxBuffer: 5e7, timeout: 90000 });
  return parseEndfield(stdout);
}

/* ---------- Run ---------- */
const prev = await readFile(OUT, 'utf8').then(JSON.parse).catch(() => ({ sources: {}, events: [] }));
const now = new Date().toISOString();
const sources = {}, events = [];
for (const [game, fn] of Object.entries({ genshin, ba: blueArchive, endfield })) {
  try {
    const list = await fn();
    if (list.length < 5) throw new Error(`only ${list.length} events found; the site may have changed`);
    events.push(...list);
    sources[game] = { ok: true, updated: now };
    console.log(`${game}: ${list.length} events`);
  } catch (e) {
    events.push(...prev.events.filter((x) => x.game === game));
    sources[game] = { ok: false, updated: prev.sources[game]?.updated || null };
    console.log(`::warning::${game} failed, kept old data: ${e.message}`);
  }
}
events.sort((a, b) => a.start.localeCompare(b.start));
await writeFile(OUT, JSON.stringify({ sources, events }, null, 1) + '\n');
if (!Object.values(sources).some((s) => s.ok)) process.exit(1);

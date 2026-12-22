/**
 * GET /catalogo — serves the static page with the perfume list already in the
 * HTML, so search engines (and no-JS visitors) see the names without running
 * catalogo.js. catalogo.js empties #cat-content on load, so users see no change.
 *
 * Sources mirror what catalogo.js shows:
 *   scripts/catalogo-data.js   base list (designer / niche / ultra-niche)
 *   scripts/fragrance-data.js  Vency originals
 *   KV catalog_requests_v1     perfumes the admin added (approved only)
 *   KV archived/deleted ids    removed from the list
 * No redeploy needed when Tony adds, archives or deletes a perfume.
 */

const LABELS = [
  ['vency', 'Creaciones Vency'],
  ['disenador', 'Diseñador'],
  ['nicho', 'Nicho'],
  ['ultra-nicho', 'Ultra nicho'],
];

const slugify = s => String(s).toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const unq = s => s.replace(/\\(.)/g, '$1');
const Q = "'((?:[^'\\\\]|\\\\.)*)'";

// Strings are plain JS literals in the data files; no eval in Workers, so regex.
function parseBase(js) {
  const re = new RegExp(`\\{\\s*brand:\\s*${Q},\\s*name:\\s*${Q},\\s*cat:\\s*${Q}`, 'g');
  const out = [];
  for (const m of js.matchAll(re)) out.push({ brand: unq(m[1]), name: unq(m[2]), cat: m[3] });
  return out;
}

function parseOriginals(js) {
  const re = new RegExp(`id:\\s*${Q},\\s*name:\\s*${Q},\\s*category:\\s*'original-blend'`, 'g');
  return [...js.matchAll(re)].map(m => ({ id: unq(m[1]), name: unq(m[2]) }));
}

// Vency interpretations of well-known perfumes: the catalog shows each one
// merged with its reference perfume, so the reference is listed once.
function parseIcons(js) {
  const re = new RegExp(
    `id:\\s*${Q},\\s*name:\\s*${Q},\\s*category:\\s*'icon-series',\\s*cat:\\s*${Q}(?:(?!\\bid:)[\\s\\S])*?inspiration:\\s*\\{\\s*name:\\s*(?:${Q}|"([^"]*)"),\\s*brand:\\s*${Q}`, 'g');
  return [...js.matchAll(re)].map(m => ({ id: unq(m[1]), name: unq(m[2]), cat: m[3], refName: unq(m[4] ?? m[5]), refBrand: unq(m[6]) }));
}

async function readJson(kv, key) {
  try { const raw = await kv.get(key); return raw ? JSON.parse(raw) : []; } catch { return []; }
}

function buildList(groups) {
  // Out of sight (no flash, no layout shift) while catalogo.js builds the real
  // grid and removes this; shown as a plain list only when JS is off.
  const parts = [
    '<style>#seo-catalog{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}</style>',
    '<noscript><style>#seo-catalog{position:static;width:auto;height:auto;overflow:visible;clip:auto;white-space:normal;padding:1rem 3rem;columns:3 16rem}#seo-catalog ul{list-style:none;padding:0;margin:0 0 1rem}#seo-catalog h2{font-size:1.1rem}</style></noscript>',
    '<div id="seo-catalog">',
  ];
  for (const [cat, label] of LABELS) {
    const items = groups[cat];
    if (!items || !items.length) continue;
    parts.push(`<section><h2>${esc(label)}</h2><ul>`);
    for (const it of items) parts.push(`<li><a href="#${esc(it.id)}">${esc(it.label)}</a></li>`);
    parts.push('</ul></section>');
  }
  parts.push('</div>');
  return parts.join('');
}

export async function onRequestGet({ request, env }) {
  const asset = await env.ASSETS.fetch(request);
  if (!asset.ok || !(asset.headers.get('content-type') || '').includes('text/html')) return asset;

  let html = '';
  try {
    const origin = new URL(request.url).origin;
    const [base, orig] = await Promise.all([
      env.ASSETS.fetch(new Request(origin + '/scripts/catalogo-data.js')).then(r => r.text()),
      env.ASSETS.fetch(new Request(origin + '/scripts/fragrance-data.js')).then(r => r.text()),
    ]);
    const kv = env.VENCY_CATALOG;
    const [added, archived, deleted] = kv
      ? await Promise.all([
          readJson(kv, 'catalog_requests_v1'),
          readJson(kv, 'archived_base_ids'),
          readJson(kv, 'deleted_base_ids'),
        ])
      : [[], [], []];
    const hidden = new Set([...archived, ...deleted]);

    const groups = { vency: [], disenador: [], nicho: [], 'ultra-nicho': [] };
    for (const o of parseOriginals(orig)) if (!hidden.has(o.id)) groups.vency.push({ id: o.id, label: o.name });
    const icons = parseIcons(orig);
    const merged = new Set(icons.map(i => slugify(i.refBrand + '-' + i.refName)));
    for (const i of icons) {
      if (!hidden.has(i.id) && groups[i.cat]) groups[i.cat].push({ id: i.id, label: `${i.name} (${i.refBrand} ${i.refName})` });
    }
    for (const b of parseBase(base)) {
      const id = slugify(b.brand + '-' + b.name);
      if (!hidden.has(id) && !merged.has(id) && groups[b.cat]) groups[b.cat].push({ id, label: `${b.brand} ${b.name}` });
    }
    for (const e of added) {
      if (e.status !== 'approved' || hidden.has(e.id) || !groups[e.cat] || /^dummy\b/i.test(e.brand)) continue;
      groups[e.cat].push({ id: e.id, label: `${e.brand} ${e.name}` });
    }
    html = buildList(groups);
  } catch { /* on any failure serve the page unchanged */ }

  const res = new HTMLRewriter()
    .on('#cat-content', { element(el) { if (html) el.append(html, { html: true }); } })
    .transform(asset);
  return res;
}

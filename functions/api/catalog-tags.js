/**
 * GET  /api/catalog-tags — returns { tags: { [id]: { nuevo: bool, temporada: '' | 'verano' | 'invierno' | 'todo' } } }
 * POST /api/catalog-tags — admin, body: { tok, id, nuevo: bool, temporada: string }
 *   nuevo=false and temporada='' removes the entry.
 */
import { requireAdmin, PRODUCT_ID_RE } from '../_lib/auth.js';

const KV_KEY = 'catalog_tags';
const MAX_ENTRIES = 1000;
const SEASONS = ['verano', 'invierno', 'todo'];

export async function onRequestGet(context) {
  const raw = await context.env.VENCY_CATALOG.get(KV_KEY);
  return Response.json({ tags: raw ? JSON.parse(raw) : {} }, {
    headers: { 'Cache-Control': 'no-store' }
  });
}

export async function onRequestPost(context) {
  let body;
  try { body = await context.request.json(); } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const denied = await requireAdmin(context.env, body && body.tok);
  if (denied) return denied;

  const { id, nuevo, temporada } = body;
  if (typeof id !== 'string' || !PRODUCT_ID_RE.test(id)) {
    return Response.json({ error: 'Missing id' }, { status: 400 });
  }
  if (temporada && !SEASONS.includes(temporada)) {
    return Response.json({ error: 'Invalid temporada' }, { status: 400 });
  }

  const raw = await context.env.VENCY_CATALOG.get(KV_KEY);
  const tags = raw ? JSON.parse(raw) : {};

  if (!nuevo && !temporada) {
    delete tags[id];
  } else {
    const exists = Object.prototype.hasOwnProperty.call(tags, id);
    if (!exists && Object.keys(tags).length >= MAX_ENTRIES) {
      return Response.json({ error: 'Too many entries' }, { status: 400 });
    }
    tags[id] = { nuevo: !!nuevo, temporada: temporada || '' };
  }

  await context.env.VENCY_CATALOG.put(KV_KEY, JSON.stringify(tags));
  return Response.json({ ok: true });
}

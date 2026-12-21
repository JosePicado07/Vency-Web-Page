/**
 * GET  /api/catalog-reviews — public: { reviews: { [id]: [{ rid, estrellas, texto, alias, fecha }] } }
 * POST /api/catalog-reviews — admin only:
 *   { tok, action: 'add', id, estrellas, texto, alias, fecha, consentimiento: true }
 *   { tok, action: 'delete', id, rid }
 * Solo se publican reseñas que el admin carga con consentimiento del cliente.
 * No hay envío público todavía (sin eso no hay spam ni datos de terceros).
 */
import { requireAdmin, PRODUCT_ID_RE } from '../_lib/auth.js';

const KV_KEY = 'catalog_reviews';
const MAX_IDS = 1000;
const MAX_PER_ID = 50;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function onRequestGet(context) {
  const raw = await context.env.VENCY_CATALOG.get(KV_KEY);
  return Response.json({ reviews: raw ? JSON.parse(raw) : {} }, {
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

  const { id, action } = body;
  if (typeof id !== 'string' || !PRODUCT_ID_RE.test(id)) {
    return Response.json({ error: 'Missing id' }, { status: 400 });
  }

  const raw = await context.env.VENCY_CATALOG.get(KV_KEY);
  const all = raw ? JSON.parse(raw) : {};
  const hasId = Object.prototype.hasOwnProperty.call(all, id);

  if (action === 'delete') {
    if (!hasId) return Response.json({ ok: true });
    all[id] = all[id].filter(r => r.rid !== body.rid);
    if (!all[id].length) delete all[id];
  } else if (action === 'add') {
    const estrellas = Number(body.estrellas);
    const texto = typeof body.texto === 'string' ? body.texto.trim() : '';
    const alias = typeof body.alias === 'string' ? body.alias.trim() : '';
    const fecha = typeof body.fecha === 'string' ? body.fecha : '';
    if (body.consentimiento !== true) {
      return Response.json({ error: 'Falta consentimiento del cliente' }, { status: 400 });
    }
    if (!Number.isInteger(estrellas) || estrellas < 1 || estrellas > 5) {
      return Response.json({ error: 'Estrellas inválidas' }, { status: 400 });
    }
    if (!texto || texto.length > 500 || !alias || alias.length > 40 || !DATE_RE.test(fecha)) {
      return Response.json({ error: 'Texto, alias o fecha inválidos' }, { status: 400 });
    }
    if (!hasId && Object.keys(all).length >= MAX_IDS) {
      return Response.json({ error: 'Too many entries' }, { status: 400 });
    }
    const list = hasId ? all[id] : [];
    if (list.length >= MAX_PER_ID) return Response.json({ error: 'Too many reviews' }, { status: 400 });
    list.push({ rid: crypto.randomUUID(), estrellas, texto, alias, fecha });
    list.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
    all[id] = list;
  } else {
    return Response.json({ error: 'Invalid action' }, { status: 400 });
  }

  await context.env.VENCY_CATALOG.put(KV_KEY, JSON.stringify(all));
  return Response.json({ ok: true });
}

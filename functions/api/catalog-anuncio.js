/**
 * GET  /api/catalog-anuncio  — público, devuelve { id } del perfume anunciado, o { id: null }
 * POST /api/catalog-anuncio  — admin, body: { tok, id, activo: bool }
 *
 * Se guarda un solo id: anunciar otro perfume reemplaza al anterior. Apagar un
 * perfume que ya no es el anunciado no cambia nada.
 */
import { requireAdmin, PRODUCT_ID_RE } from '../_lib/auth.js';

const KV_KEY = 'catalog_anuncio';

export async function onRequestGet(context) {
  const id = await context.env.VENCY_CATALOG.get(KV_KEY);
  return Response.json({ id: id || null }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function onRequestPost(context) {
  let body;
  try { body = await context.request.json(); } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const denied = await requireAdmin(context.env, body && body.tok);
  if (denied) return denied;

  const { id, activo } = body;
  if (typeof id !== 'string' || !PRODUCT_ID_RE.test(id)) {
    return Response.json({ error: 'Missing id' }, { status: 400 });
  }
  if (typeof activo !== 'boolean') {
    return Response.json({ error: 'Invalid activo' }, { status: 400 });
  }

  const kv = context.env.VENCY_CATALOG;
  const actual = (await kv.get(KV_KEY)) || null;
  if (activo) {
    if (actual !== id) await kv.put(KV_KEY, id);
    return Response.json({ ok: true, id });
  }
  if (actual === id) {
    await kv.put(KV_KEY, '');
    return Response.json({ ok: true, id: null });
  }
  return Response.json({ ok: true, id: actual });
}

/**
 * GET  /api/catalog-liquidacion — público, { items: { [id]: { pct, hasta } } }, solo las vigentes
 * POST /api/catalog-liquidacion — admin
 *   body: { tok, id, activo: true, pct: 20|30|40|50, hasta: 'AAAA-MM-DD' } enciende o cambia
 *   body: { tok, id, activo: false } apaga
 */
import { requireAdmin, PRODUCT_ID_RE } from '../_lib/auth.js';
import { KV_KEY, PORCENTAJES, hoyCR, leerVigentes } from '../_lib/liquidacion.js';

const MAX_DIAS = 90;

export async function onRequestGet(context) {
  return Response.json({ items: await leerVigentes(context.env.VENCY_CATALOG) }, {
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

  const { id, activo, pct, hasta } = body;
  if (typeof id !== 'string' || !PRODUCT_ID_RE.test(id)) {
    return Response.json({ error: 'Missing id' }, { status: 400 });
  }
  if (typeof activo !== 'boolean') {
    return Response.json({ error: 'Invalid activo' }, { status: 400 });
  }
  if (activo) {
    if (!PORCENTAJES.includes(pct)) return Response.json({ error: 'Invalid pct' }, { status: 400 });
    const esFecha = typeof hasta === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(hasta)
      && !Number.isNaN(Date.parse(hasta)) && new Date(hasta).toISOString().slice(0, 10) === hasta;
    if (!esFecha || hasta < hoyCR() || hasta > hoyCR(Date.now() + MAX_DIAS * 86400000)) {
      return Response.json({ error: 'Invalid hasta' }, { status: 400 });
    }
  }

  // Al guardar se descartan las vencidas, así la lista no crece sola.
  const kv = context.env.VENCY_CATALOG;
  const items = await leerVigentes(kv);
  if (activo) items[id] = { pct, hasta };
  else delete items[id];
  await kv.put(KV_KEY, JSON.stringify(items));
  return Response.json({ ok: true, items });
}

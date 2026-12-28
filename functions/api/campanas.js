/**
 * GET  /api/campanas[?codigo=X] — público: { items, codigo, hayCodigos }, solo lo vigente hoy.
 *   Los códigos no se listan: `codigo` viene lleno solo si X es válido.
 * POST /api/campanas — admin, siempre responde { ok, campanas } con todas:
 *   { tok, accion: 'listar' }
 *   { tok, accion: 'guardar', campana: { id?, nombre, pct, desde, hasta, ambito, codigo } }
 *   { tok, accion: 'borrar', id }
 */
import { requireAdmin } from '../_lib/auth.js';
import { hoyCR } from '../_lib/liquidacion.js';
import { KV_KEY, PORCENTAJES, AMBITOS, leerCampanas, campanasVigentes, normalizarCodigo } from '../_lib/campanas.js';

const MAX_CAMPANAS = 50;
const MAX_DIAS = 90;
const DIA = 86400000;

export async function onRequestGet(context) {
  const codigo = new URL(context.request.url).searchParams.get('codigo');
  return Response.json(await campanasVigentes(context.env.VENCY_CATALOG, codigo), {
    headers: { 'Cache-Control': 'no-store' }
  });
}

function esFecha(f) {
  return typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(f))
    && new Date(f).toISOString().slice(0, 10) === f;
}

/** Devuelve la campaña limpia, o el nombre del campo que está mal. */
function validar(c) {
  if (!c || typeof c !== 'object') return 'campana';
  const nombre = typeof c.nombre === 'string' ? c.nombre.trim().replace(/\s+/g, ' ') : '';
  if (!nombre || nombre.length > 40 || /[<>]/.test(nombre)) return 'nombre';
  if (!PORCENTAJES.includes(c.pct)) return 'pct';
  if (!esFecha(c.desde) || !esFecha(c.hasta) || c.hasta < c.desde || c.hasta < hoyCR()) return 'fechas';
  if (Date.parse(c.hasta) - Date.parse(c.desde) > MAX_DIAS * DIA || c.desde > hoyCR(Date.now() + 366 * DIA)) return 'fechas';
  if (!AMBITOS.includes(c.ambito)) return 'ambito';
  const codigo = normalizarCodigo(c.codigo || '');
  if (codigo && !/^[A-Z0-9]{4,20}$/.test(codigo)) return 'codigo';
  return { nombre, pct: c.pct, desde: c.desde, hasta: c.hasta, ambito: c.ambito, codigo };
}

export async function onRequestPost(context) {
  let body;
  try { body = await context.request.json(); } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const denied = await requireAdmin(context.env, body && body.tok);
  if (denied) return denied;

  const kv = context.env.VENCY_CATALOG;
  let campanas = await leerCampanas(kv);

  if (body.accion === 'guardar') {
    const limpia = validar(body.campana);
    if (typeof limpia === 'string') return Response.json({ error: 'Invalid ' + limpia }, { status: 400 });
    const id = body.campana.id;
    if (id !== undefined && !campanas.some((c) => c.id === id)) {
      return Response.json({ error: 'Not found' }, { status: 404 });
    }
    // Dos campañas con el mismo código y fechas cruzadas: no se sabría cuál aplicar.
    if (limpia.codigo && campanas.some((c) => c.id !== id && c.codigo === limpia.codigo
      && c.desde <= limpia.hasta && c.hasta >= limpia.desde)) {
      return Response.json({ error: 'codigo_repetido' }, { status: 409 });
    }
    if (id === undefined && campanas.length >= MAX_CAMPANAS) {
      return Response.json({ error: 'Too many entries' }, { status: 400 });
    }
    if (id === undefined) campanas.push({ id: crypto.randomUUID(), ...limpia });
    else campanas = campanas.map((c) => (c.id === id ? { id, ...limpia } : c));
    await kv.put(KV_KEY, JSON.stringify(campanas));
  } else if (body.accion === 'borrar') {
    campanas = campanas.filter((c) => c.id !== body.id);
    await kv.put(KV_KEY, JSON.stringify(campanas));
  } else if (body.accion !== 'listar') {
    return Response.json({ error: 'Invalid accion' }, { status: 400 });
  }
  return Response.json({ ok: true, campanas });
}

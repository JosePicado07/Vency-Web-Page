/**
 * Campañas: descuentos con nombre y fechas que el admin programa, para toda la
 * tienda o para los perfumes de una temporada. Sin código se aplican solas; con
 * código, solo a quien lo escribe.
 *
 * KV `campanas`: [{ id, nombre, pct, desde, hasta, ambito, codigo }]
 *
 * Los descuentos nunca se suman: a cada perfume le toca el mayor entre su
 * liquidación, las campañas vigentes y el código.
 */
import { hoyCR, leerVigentes } from './liquidacion.js';

export const KV_KEY = 'campanas';
export const PORCENTAJES = [10, 15, 20, 25, 30, 40, 50];
export const AMBITOS = ['todo', 'verano', 'invierno'];

export async function leerCampanas(kv) {
  const raw = kv ? await kv.get(KV_KEY) : null;
  return raw ? JSON.parse(raw) : [];
}

export function normalizarCodigo(c) {
  return typeof c === 'string' ? c.trim().toUpperCase() : '';
}

/** Vigentes hoy, listas para la tienda: `ids` null = todos los perfumes. */
export async function campanasVigentes(kv, codigo) {
  const hoy = hoyCR();
  const vigentes = (await leerCampanas(kv)).filter((c) => c.desde <= hoy && c.hasta >= hoy);
  const buscado = normalizarCodigo(codigo);
  const elegida = buscado ? vigentes.find((c) => c.codigo === buscado) : null;
  const automaticas = vigentes.filter((c) => !c.codigo);

  let tags = {};
  if ([...automaticas, elegida].some((c) => c && c.ambito !== 'todo')) {
    tags = JSON.parse((await kv.get('catalog_tags')) || '{}');
  }
  const publica = (c) => ({
    nombre: c.nombre, pct: c.pct, hasta: c.hasta, ambito: c.ambito,
    ids: c.ambito === 'todo' ? null : Object.keys(tags).filter((id) => tags[id].temporada === c.ambito),
  });
  return {
    items: automaticas.map(publica),
    codigo: elegida ? { ...publica(elegida), codigo: elegida.codigo } : null,
    hayCodigos: vigentes.some((c) => c.codigo),
  };
}

/** `para(id)` da el mejor descuento vigente ({ pct }) o null; `para(id, false)` ignora el código. `codigoValido` es false si el código no sirve. */
export async function leerDescuentos(kv, codigo) {
  const liquidacion = await leerVigentes(kv);
  const { items, codigo: conCodigo } = await campanasVigentes(kv, codigo);
  return {
    codigoValido: !normalizarCodigo(codigo) || !!conCodigo,
    para(id, usarCodigo = true) {
      const campanas = conCodigo && usarCodigo ? [...items, conCodigo] : items;
      const propia = Object.prototype.hasOwnProperty.call(liquidacion, id) ? liquidacion[id] : null;
      return campanas.reduce(
        (mejor, c) => ((!c.ids || c.ids.includes(id)) && (!mejor || c.pct > mejor.pct) ? c : mejor), propia
      );
    },
  };
}

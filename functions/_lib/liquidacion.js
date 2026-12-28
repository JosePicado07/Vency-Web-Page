/**
 * Liquidación: descuento por perfume que el admin enciende hasta una fecha.
 * KV `catalog_liquidacion`: { [id]: { pct, hasta: 'AAAA-MM-DD' } }
 *
 * El último día cuenta completo, en hora de Costa Rica. Al pasar, el perfume
 * vuelve solo a su precio normal: aquí ya no se devuelve.
 */
export const KV_KEY = 'catalog_liquidacion';
export const PORCENTAJES = [20, 30, 40, 50];

/** Fecha de hoy en Costa Rica (UTC-6, sin horario de verano), AAAA-MM-DD. */
export function hoyCR(ahora = Date.now()) {
  return new Date(ahora - 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Solo las vigentes. */
export async function leerVigentes(kv) {
  const raw = kv ? await kv.get(KV_KEY) : null;
  const hoy = hoyCR();
  return Object.fromEntries(Object.entries(raw ? JSON.parse(raw) : {}).filter(([, l]) => l.hasta >= hoy));
}

/** Precio rebajado, a la centena hacia abajo. Misma cuenta que VencyPrecio en src/scripts/fragrance-data.js. */
export function rebajar(precio, liq) {
  return liq ? Math.floor((precio * (100 - liq.pct)) / 10000) * 100 : precio;
}

/**
 * Total de los decants de un mismo nivel: cada 3 valen el precio de set, y los
 * que están en liquidación salen del set cuando eso le conviene al cliente.
 * unidades = precio unitario ya rebajado de cada decant.
 */
export function totalDecants(unidades, decant, set3) {
  const u = [...unidades].sort((a, b) => a - b);
  let mejor = Infinity, sueltos = 0;
  for (let k = 0; k <= u.length; k++) {
    const n = u.length - k;
    mejor = Math.min(mejor, sueltos + Math.floor(n / 3) * set3 + (n % 3) * decant);
    if (u[k] >= decant) break;
    sueltos += u[k];
  }
  return mejor;
}

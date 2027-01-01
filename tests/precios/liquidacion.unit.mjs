/**
 * Liquidación: validación, vencimiento y que la tienda y el servidor cobren igual.
 * Correr:  node --test tests/precios/*.unit.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createKV } from '../tilopay/d1-shim.mjs';
import * as api from '../../functions/api/catalog-liquidacion.js';
import { hoyCR } from '../../functions/_lib/liquidacion.js';
import { priceOrder, PRICES } from '../../functions/_lib/catalog.js';
import { PRODUCT_TIERS } from '../../functions/_lib/catalog-products.js';

const ADMIN = 'clave-admin-de-prueba-1234';
const dia = (n) => hoyCR(Date.now() + n * 86400000);
const nuevoEnv = (items) => ({
  ADMIN_TOKEN: ADMIN,
  VENCY_CATALOG: createKV(items ? { catalog_liquidacion: JSON.stringify(items) } : {}),
});
const post = (env, body) => api.onRequestPost({
  env, request: new Request('https://vency.test/api/catalog-liquidacion', { method: 'POST', body: JSON.stringify({ tok: ADMIN, ...body }) }),
});
const vigentes = async (env) => (await (await api.onRequestGet({ env })).json()).items;

// VencyPrecio tal como lo carga el navegador.
function tienda(items) {
  const w = {
    fetch: () => Promise.reject(new Error('sin red')), localStorage: { getItem: () => null, setItem() {} },
    dispatchEvent() {}, CustomEvent: class {},
  };
  w.window = w;
  vm.runInNewContext(readFileSync(new URL('../../src/scripts/fragrance-data.js', import.meta.url), 'utf8'), w);
  w.VencyPrecio.usar(items);
  return w;
}

const DIS = Object.keys(PRODUCT_TIERS).filter((k) => PRODUCT_TIERS[k] === 'disenador');
const NIC = Object.keys(PRODUCT_TIERS).filter((k) => PRODUCT_TIERS[k] === 'nicho');

test('valida porcentaje, fecha e id; enciende, cambia y apaga', async () => {
  const env = nuevoEnv();
  const bien = { id: 'a', activo: true, pct: 30, hasta: dia(10) };
  for (const mal of [{ id: '<b>' }, { activo: 'si' }, { pct: 35 }, { pct: '30' }, { hasta: dia(-1) }, { hasta: dia(91) },
    { hasta: '2027-02-31' }, { hasta: 'mañana' }, { hasta: undefined }]) {
    assert.equal((await post(env, { ...bien, ...mal })).status, 400, JSON.stringify(mal));
  }
  assert.deepEqual(await vigentes(env), {});
  assert.equal((await post(env, bien)).status, 200);
  await post(env, { ...bien, pct: 50, hasta: dia(0) });
  assert.deepEqual(await vigentes(env), { a: { pct: 50, hasta: dia(0) } });
  await post(env, { id: 'a', activo: false });
  assert.deepEqual(await vigentes(env), {});
});

test('vence sola: el último día cuenta y al siguiente vuelve el precio normal', async () => {
  const items = { [DIS[0]]: { pct: 50, hasta: dia(-1) }, [DIS[1]]: { pct: 50, hasta: dia(0) } };
  const env = nuevoEnv(items);
  assert.deepEqual(Object.keys(await vigentes(env)), [DIS[1]]);
  const total = async (id) => (await priceOrder([{ id, format: '30ml', quantity: 1 }], 'local', env.VENCY_CATALOG)).total;
  assert.equal(await total(DIS[0]), 12900);
  assert.equal(await total(DIS[1]), 6400);
  const w = tienda(items);
  assert.equal(w.VencyPrecio.unidad(DIS[0], '30ml', 'disenador'), 12900);
  assert.equal(w.VencyPrecio.unidad(DIS[1], '30ml', 'disenador'), 6400);
});

test('decants: el cliente paga lo más conveniente entre el set y la liquidación', () => {
  const total = (pct, n, liq) => tienda(Object.fromEntries(DIS.slice(0, liq).map((id) => [id, { pct, hasta: dia(5) }])))
    .VencyPrecio.decants(DIS.slice(0, n).map((id) => ({ id, type: 'disenador' }))).total;
  assert.equal(total(20, 1, 1), 4000);
  assert.equal(total(20, 3, 1), 12900); // suelto daría 14.000: gana el set
  assert.equal(total(50, 3, 1), 12500); // 2.500 + 5.000 + 5.000: gana la liquidación
  assert.equal(total(20, 4, 1), 16900); // el rebajado suelto y los otros tres en set
  assert.equal(total(50, 3, 3), 7500);
  assert.equal(total(20, 3, 0), 12900);
});

test('la tienda y el servidor dan el mismo total', async () => {
  let semilla = 7;
  const azar = (n) => (semilla = (semilla * 1103515245 + 12345) % 2147483648) % n;
  const ids = [...DIS.slice(0, 4), ...NIC.slice(0, 4)];
  for (let i = 0; i < 300; i++) {
    const items = {};
    ids.forEach((id) => { if (azar(2)) items[id] = { pct: [20, 30, 40, 50][azar(4)], hasta: dia(azar(5) - 1) }; });
    const lines = ids.filter(() => azar(2)).map((id) => ({ id, format: ['decant', 'decant', '30ml', '100ml'][azar(4)], quantity: 1 + azar(4) }));
    if (!lines.length) continue;
    const w = tienda(items), sel = [];
    let frascos = 0;
    lines.forEach((l) => {
      const type = PRODUCT_TIERS[l.id];
      if (l.format === 'decant') for (let k = 0; k < l.quantity; k++) sel.push({ id: l.id, type });
      else frascos += l.quantity * w.VencyPrecio.unidad(l.id, l.format, type);
    });
    const { subtotal } = await priceOrder(lines, 'local', nuevoEnv(items).VENCY_CATALOG);
    assert.equal(w.VencyPrecio.decants(sel).total + frascos, subtotal, JSON.stringify({ items, lines }));
  }
});

test('las listas de precios de la tienda y del servidor son iguales', () => {
  const v = JSON.parse(JSON.stringify(tienda({}).VENCY_PRICES));
  assert.deepEqual({ decant: v.decant, set3: v.set3, '30ml': v.b30, '100ml': v.b100, shipping: v.shipping, freeShipping: v.freeShipping }, PRICES);
});

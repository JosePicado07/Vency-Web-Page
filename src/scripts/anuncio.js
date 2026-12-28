/**
 * Anuncio de fragancia nueva (inicio y catálogo): la foto del perfume en una
 * tarjeta al centro, con la página difuminada detrás. Se cierra con la X, tocando
 * fuera, con Escape o con el gesto de atrás de Android.
 *
 * El admin elige el perfume con "Anunciar en la tienda"; aquí se muestra una
 * vez por visitante y por perfume. Foto, nombre y notas salen del catálogo, así
 * que un cambio en la ficha se refleja solo. No aparece si el perfume está
 * agotado, archivado o eliminado.
 *
 * /?anuncio=<id> lo muestra siempre y no lo marca como visto: es el enlace
 * "Ver cómo queda" del admin.
 */
(function () {
  'use strict';

  var SEEN_KEY = 'vency_anuncio_visto';
  var DELAY = 1200;
  var DEFAULT_IMG = 'assets/images/default-bottle.jpg';
  var testId = new URLSearchParams(location.search).get('anuncio');

  if (!window.HTMLDialogElement) return;
  // Quien llega con enlace directo a un perfume ya va a ver su ficha.
  if (!testId && location.hash) return;

  function getJson(url, fallback) {
    return fetch(url).then(function (r) { return r.json(); }).catch(function () { return fallback; });
  }
  function seenList() {
    try { var l = JSON.parse(localStorage.getItem(SEEN_KEY)); return Array.isArray(l) ? l : []; } catch (e) { return []; }
  }
  function markSeen(ids) {
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(seenList().concat(ids).slice(-20))); } catch (e) {}
  }
  function loadScript(src) {
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = src; s.onload = s.onerror = resolve;
      document.head.appendChild(s);
    });
  }
  function loadStyles() {
    return new Promise(function (resolve, reject) {
      var l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = 'styles/anuncio.css?v=1';
      l.onload = resolve; l.onerror = reject;
      document.head.appendChild(l);
    });
  }

  function key(brand, name) { return (brand || '').trim().toLowerCase() + '|' + (name || '').trim().toLowerCase(); }

  // "Notas. Frase": en la ficha las notas son lo que va antes del primer punto.
  function onlyNotes(text) { return String(text || '').split('. ')[0].replace(/\.$/, ''); }
  function joinLabels(labels) {
var l = (labels || []).map(function (n, i) { return i ? n.charAt(0).toLowerCase() + n.slice(1) : n; });
    var last = l.pop() || '';
    return l.length ? l.join(', ') + (/^h?i(?!e)/i.test(last) ? ' e ' : ' y ') + last : last;
  }

  function fromKv(e) {
    var own = e.badge ? e.badge === 'creacion-propia' : (e.cat === 'creacion-propia' || e.cat === 'original-blend');
    var label = e.badge === 'inspirado-en' ? 'Inspirado en' : 'Inspiración';
    return {
      id: e.id, name: e.name, notes: onlyNotes(e.notes),
      origin: own ? '' : label + (e.brand ? ' · ' + e.brand : ''),
      image: e.imageId ? '/api/catalog-image/' + e.imageId : DEFAULT_IMG
    };
  }

  // Perfumes fijos: los de la casa (fragrance-data.js) y el catálogo completo (catalogo-data.js).
  function fromBase(id) {
    var own = (window.VENCY_CATALOG || []).filter(function (f) { return f.id === id; })[0];
    if (own) {
      var icon = own.category === 'icon-series' && own.inspiration;
      return {
        id: id, name: icon ? own.inspiration.name : own.name, notes: joinLabels(own.noteLabels),
        origin: icon ? 'Inspiración · ' + own.inspiration.brand : '',
        image: own.image || DEFAULT_IMG, key: key(icon && own.inspiration.brand, icon ? own.inspiration.name : own.name),
        soldOut: !!own.soldOut
      };
    }
    var item = (window.VENCY_FULL_CATALOG || []).filter(function (f) {
      return window.slugify(f.brand + '-' + f.name) === id;
    })[0];
    if (!item) return null;
    return {
      id: id, name: item.name, notes: onlyNotes(item.notes),
      origin: 'Inspiración · ' + item.brand,
      image: item.image || DEFAULT_IMG, key: key(item.brand, item.name), soldOut: !!item.soldOut
    };
  }

  // Misma regla del catálogo: con inventario registrado y todo en cero, está agotado.
  function outOfStock(id, inv) {
    var tracked = ['decant', '30ml', '100ml'].map(function (f) { return inv[id + ':' + f]; }).filter(Boolean);
    return tracked.length > 0 && tracked.every(function (s) { return !s.oil_ml; });
  }

  function resolve(id) {
    return Promise.all([
      getJson('/api/catalog-request', []),
      getJson('/api/availability', {}),
      getJson('/api/catalog-archive', {}),
      getJson('/api/inventory', {}),
      window.VENCY_FULL_CATALOG ? null : loadScript('scripts/catalogo-data.js?v=53')
    ]).then(function (r) {
      var entries = Array.isArray(r[0]) ? r[0] : [];
      var hidden = [].concat(r[1].unavailable || [], r[2].archived || [], r[2].deleted || []);
      if (hidden.indexOf(id) !== -1) return null;

      var kv = entries.filter(function (e) { return e.id === id; })[0];
      if (!kv) {
        var base = fromBase(id);
        if (!base) return null;
        // Si el admin editó un perfume fijo, el catálogo muestra la versión editada, con otro id.
        kv = entries.filter(function (e) { return key(e.brand, e.name) === base.key; })[0];
        if (!kv) return base.soldOut || outOfStock(id, r[3].inventory || {}) ? null : base;
        if (hidden.indexOf(kv.id) !== -1) return null;
      }
      return fromKv(kv);
    });
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  // Frasco recortado (fondo blanco o transparente) en vez de foto con escena:
  // se ven claras o vacías las cuatro esquinas.
  function isCutout(img) {
    try {
      var c = document.createElement('canvas');
      c.width = c.height = 16;
      var g = c.getContext('2d');
      g.drawImage(img, 0, 0, 16, 16);
      return [[0, 0], [15, 0], [0, 15], [15, 15]].every(function (xy) {
        var px = g.getImageData(xy[0], xy[1], 1, 1).data;
        return px[3] < 25 || Math.min(px[0], px[1], px[2]) > 242;
      });
    } catch (e) { return false; }
  }

  // No interrumpe si la persona ya abrió el menú, la búsqueda, el carrito, el quiz o una ficha.
  function busy() {
    return !!document.querySelector('.nav.is-open, [role="dialog"].is-open, [class*="overlay"].is-open');
  }

  function show(p) {
    var d = el('dialog', 'anuncio');
    d.setAttribute('aria-labelledby', 'anuncio-name');
    d.tabIndex = -1;

    function dismiss() {
      if (d.classList.contains('is-out')) return;
      d.classList.add('is-out');
      setTimeout(function () { d.close(); }, 220);
    }

    var link = el('a', 'anuncio__link');
    link.href = 'catalogo#' + p.id;
    link.addEventListener('click', function (e) {
      // En el catálogo la ficha ya está en la página: se abre sin recargar.
      var li = document.getElementById(p.id);
      var see = li && li.querySelector('.cat-entry__see');
      if (!see) return;
      e.preventDefault();
      d.close();
      see.click();
    });

    var img = el('img', 'anuncio__img');
    img.alt = '';
    img.onerror = function () { img.onerror = null; img.src = DEFAULT_IMG; };
    img.onload = function () { img.classList.toggle('anuncio__img--bottle', isCutout(img)); };
    img.src = p.image.replace(/^(assets\/.*\/)([^/]+)\.(?:png|jpe?g)$/i, '$1_webp/$2-800.webp');
    link.appendChild(img);

    var text = el('span', 'anuncio__text');
    text.appendChild(el('span', 'anuncio__kicker', 'Nueva fragancia'));
    var name = el('span', 'anuncio__name' + (p.name.length > 22 ? ' anuncio__name--long' : ''), p.name);
    name.id = 'anuncio-name';
    text.appendChild(name);
    if (p.origin) text.appendChild(el('span', 'anuncio__origin', p.origin));
    if (p.notes) text.appendChild(el('span', 'anuncio__notes', p.notes));
    text.appendChild(el('span', 'anuncio__cta', 'Descubrir'));
    link.appendChild(text);
    d.appendChild(link);

    var close = el('button', 'anuncio__close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Cerrar anuncio');
    close.innerHTML = '<span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></span>';
    close.addEventListener('click', dismiss);
    d.appendChild(close);

    // El fondo difuminado es parte del <dialog>: un toque ahí llega con el propio <dialog> como destino.
    d.addEventListener('click', function (e) { if (e.target === d) dismiss(); });
    d.addEventListener('close', function () { d.remove(); });

    document.body.appendChild(d);
    d.showModal();
    d.focus({ preventScroll: true }); // en la tarjeta, sin resaltar un botón
  }

  function start() {
    var wait = new Promise(function (r) { setTimeout(r, DELAY); });
    (testId ? Promise.resolve({ id: testId }) : getJson('/api/catalog-anuncio', {})).then(function (a) {
      if (!a.id || (!testId && seenList().indexOf(a.id) !== -1)) return;
      return resolve(a.id).then(function (p) {
        if (!p) return;
        // Un perfume fijo editado después cambia de id: cuenta como visto con cualquiera de los dos.
        if (!testId && seenList().indexOf(p.id) !== -1) return;
        return Promise.all([loadStyles(), wait]).then(function () {
          if (!testId && busy()) return;
          show(p);
          if (!testId) markSeen(p.id === a.id ? [p.id] : [p.id, a.id]);
        });
      });
    }).catch(function () {});
  }

  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start);
})();

(function () {
  'use strict';

  var overlay = document.querySelector('.js-cart-overlay');
  var drawer  = document.querySelector('.js-cart-drawer');
  var close   = drawer && drawer.querySelector('.js-cart-close');
  var body    = drawer && drawer.querySelector('.js-cart-body');
  var count   = drawer && drawer.querySelector('.js-cart-count');
  var totalEl = drawer && drawer.querySelector('.js-cart-total');
  var upsell  = drawer && drawer.querySelector('.js-cart-upsell');
  if (!overlay || !drawer || !body) return;

  // Always read fresh — fragrance-data.js may load in a different position
  // on different pages. Caching once at IIFE init lost the rail on pages
  // where script order put cart-drawer first.
  //
  // window.VENCY_CATALOG only covers Vency's own line (icon-series +
  // creación propia). Most of the catalog (designer/nicho/ultra-nicho)
  // lives in window.VENCY_FULL_CATALOG with no id field of its own, so it
  // must be merged in here too, or any cart item / upsell candidate from
  // that list resolves to nothing (raw id as name, broken image).
  var slugify_ = window.slugify || function (s) { return s.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''); };
  function getCatalog() {
    var vency = window.VENCY_CATALOG || [];
    var full  = (window.VENCY_FULL_CATALOG || []).map(function (f) {
      return {
        id: slugify_((f.brand || '') + '-' + f.name),
        name: (f.brand || '') + ' · ' + f.name,
        image: f.image || 'assets/images/default-bottle.jpg',
        notes: [],
        tier: f.cat || 'vency' /* el nivel decide el precio, igual que en el servidor */
      };
    });
    return vency.map(function (f) {
      var isIcon = f.category === 'icon-series' && f.inspiration;
      return isIcon ? Object.assign({}, f, { name: f.inspiration.brand + ' · ' + f.inspiration.name }) : f;
    }).concat(full);
  }

  /* La versión de 400 px: las originales pesan de más para una miniatura. */
  function miniatura(src) { return window.toWebp400 ? window.toWebp400(src) : src; }

  var catalogMap = null;
  function getCatalogMap() {
    if (!catalogMap) {
      catalogMap = {};
      getCatalog().forEach(function (f) { catalogMap[f.id] = f; });
    }
    return catalogMap;
  }

  /* Varias páginas no cargan el catálogo de marcas y sus perfumes salían sin foto en el
     carrito. Si hay algo en el carrito, se pide cuando la página ya terminó de cargar. */
  function pedirCatalogo() {
    if (window.VENCY_FULL_CATALOG || pedirCatalogo.pedido) return;
    var c = getCart();
    if (!c || !((c.selection || []).length + (c.bottles || []).length)) return;
    pedirCatalogo.pedido = true;
    var s = document.createElement('script');
    s.src = 'scripts/catalogo-data.js';
    s.onload = function () {
      catalogMap = null;
      if (drawer.classList.contains('is-open')) renderCart();
    };
    document.body.appendChild(s);
  }
  if (document.readyState === 'complete') pedirCatalogo();
  else window.addEventListener('load', pedirCatalogo);

  var _openTrigger = null;
  var _drawerUnavailSet = new Set();

  function openCart(triggerEl) {
    _openTrigger = triggerEl || null;
    overlay.classList.add('is-open');
    drawer.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    pedirCatalogo();
    renderCart();
    entradaCarrito();
    setTimeout(function () { if (close) close.focus(); }, 60);
    fetch('/api/availability')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        _drawerUnavailSet = new Set(data.unavailable || []);
        if (_drawerUnavailSet.size > 0 && drawer.classList.contains('is-open')) renderCart();
      })
      .catch(function () {});
  }

  var CURVA = 'cubic-bezier(0.16, 1, 0.3, 1)';
  function sinMov() { return !Element.prototype.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  /* Lo que hay en el carrito entra en ola mientras el panel se abre. */
  function entradaCarrito() {
    if (sinMov()) return;
    Array.prototype.slice.call(body.children, 0, 8).forEach(function (el, i) {
      el.animate([{ opacity: 0, transform: 'translateX(28px)' }, { opacity: 1, transform: 'none' }],
        { duration: 560, delay: 90 + i * 45, easing: CURVA, fill: 'backwards' });
    });
  }
  /* Al quitar uno, sale hacia el lado y los de abajo suben a ocupar su lugar. */
  var _saliendo = false;
  function sacarItem(item) {
    if (!item || sinMov()) { _saliendo = false; renderCart(); return; }
    var items = Array.prototype.slice.call(body.querySelectorAll('.cart-item'));
    var pos = items.indexOf(item);
    var tops = items.map(function (el) { return el.getBoundingClientRect().top; });
    tops.splice(pos, 1);
    item.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(48px)' }],
      { duration: 180, easing: 'ease-out', fill: 'forwards' });
    setTimeout(function () {
      _saliendo = false;
      renderCart();
      Array.prototype.forEach.call(body.querySelectorAll('.cart-item'), function (el, i) {
        var d = tops[i] - el.getBoundingClientRect().top;
        if (d) el.animate([{ transform: 'translateY(' + d + 'px)' }, { transform: 'none' }], { duration: 420, easing: CURVA });
      });
    }, 180);
  }

  function closeCart() {
    overlay.classList.remove('is-open');
    drawer.classList.remove('is-open');
    document.body.style.overflow = '';
    if (_openTrigger) { _openTrigger.focus(); _openTrigger = null; }
  }

  /* Deslizar hacia la derecha cierra el carrito: sigue el dedo y, si no llega, vuelve a su lugar. */
  (function () {
    var sx = 0, sy = 0, dx = 0, lx = 0, lt = 0, vx = 0, raf = 0, resetT = 0;
    var activo = false, decided = false, drag = false;
    var sinMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)');
    function reset() {
      clearTimeout(resetT); cancelAnimationFrame(raf); raf = 0;
      drawer.style.transition = ''; drawer.style.transform = '';
      overlay.style.transition = ''; overlay.style.opacity = '';
    }
    function paint() {
      raf = 0;
      var x = Math.max(0, dx);
      drawer.style.transform = 'translateX(' + x + 'px)';
      overlay.style.opacity = String(1 - Math.min(1, x / drawer.offsetWidth));
    }
    drawer.addEventListener('touchstart', function (e) {
      var t = e.touches[0];
      /* El borde izquierdo es del gesto "atrás" del teléfono; la fila de sugerencias se desliza sola. */
      activo = e.touches.length === 1 && !sinMovimiento.matches && t.clientX > 24 &&
        drawer.classList.contains('is-open') && !e.target.closest('.cart-drawer__upsell-items');
      if (!activo) { if (drag) { drag = false; reset(); } return; }
      reset();
      sx = t.clientX; sy = t.clientY; dx = 0; lx = 0; vx = 0; lt = e.timeStamp;
      decided = false; drag = false;
    }, { passive: true });
    drawer.addEventListener('touchmove', function (e) {
      if (!activo) return;
      dx = e.touches[0].clientX - sx;
      var dy = e.touches[0].clientY - sy;
      if (!decided) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        decided = true;
        drag = dx > 0 && Math.abs(dx) > Math.abs(dy);
        if (drag) { drawer.style.transition = 'none'; overlay.style.transition = 'none'; }
      }
      if (!drag) return;
      var dt = e.timeStamp - lt;
      if (dt > 0) { vx = 0.6 * ((dx - lx) / dt) + 0.4 * vx; lx = dx; lt = e.timeStamp; } /* px/ms, suavizada */
      if (e.cancelable) e.preventDefault();
      if (!raf) raf = requestAnimationFrame(paint);
    }, { passive: false });
    drawer.addEventListener('touchend', function () {
      if (!drag) return;
      drag = false;
      cancelAnimationFrame(raf); raf = 0;
      if (dx > drawer.offsetWidth * 0.35 || (vx > 0.3 && dx > 24)) {
        var ms = Math.round(Math.min(260, Math.max(140, (drawer.offsetWidth - dx) / Math.max(vx, 1.2))));
        drawer.style.transition = 'transform ' + ms + 'ms ease-out';
        overlay.style.transition = 'opacity ' + ms + 'ms ease-out';
        drawer.style.transform = 'translateX(100%)';
        overlay.style.opacity = '0';
        closeCart();
        resetT = setTimeout(reset, ms + 60);
      } else { reset(); }
    }, { passive: true });
    drawer.addEventListener('touchcancel', function () { if (drag) { drag = false; reset(); } }, { passive: true });
  })();

  close.addEventListener('click', closeCart);
  overlay.addEventListener('click', closeCart);
  document.addEventListener('keydown', function (e) {
    if (!drawer.classList.contains('is-open')) return;
    if (e.key === 'Escape') { closeCart(); return; }
    if (e.key === 'Tab') {
      var focusable = Array.prototype.slice.call(
        drawer.querySelectorAll('a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])')
      );
      if (focusable.length === 0) return;
      var first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  function getCart() {
    try {
      var raw = localStorage.getItem('vency_cart_v1');
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) { return null; }
  }

  function renderCart() {
    if (_saliendo) return; /* sacarItem() vuelve a dibujar al terminar */
    var cart = getCart();
    var selection = (cart && cart.selection) || [];
    var bottles   = (cart && cart.bottles) || [];

    var totalItems = selection.length + bottles.reduce(function (s, b) { return s + (b.qty || 1); }, 0);
    if (count) count.textContent = totalItems + ' ' + (totalItems === 1 ? 'artículo' : 'artículos');

    if (totalItems === 0) {
      body.innerHTML =
        '<div class="cart-drawer__empty">' +
          '<p class="cart-drawer__empty-text">Tu viaje olfativo comienza aquí.</p>' +
          '<a href="catalogo.html" class="btn btn--primary">Explorar la tienda</a>' +
        '</div>';
      if (totalEl) totalEl.textContent = '';
      renderUpsell();
      return;
    }

    var _PP = window.VENCY_PRICES || {};
    function _priceForType(t) { return (_PP.decant && _PP.decant[t]) || (_PP.decant && _PP.decant.vency) || 6000; }
    function _setForType(t)   { return (_PP.set3   && _PP.set3[t])   || (_PP.set3   && _PP.set3.vency)   || 14900; }
    function _savingsForType(t) { return 3 * _priceForType(t) - _setForType(t); }

    var itemsHtml = '';
    var total = 0;

    var cmap = getCatalogMap();

    // Group decants by type for correct set pricing
    var _dGroups = {};
    selection.forEach(function (s) { var t = s.type || 'vency'; _dGroups[t] = (_dGroups[t] || 0) + 1; });
    var _dKeys = Object.keys(_dGroups);
    var decantCount = selection.length;
    var _drem = decantCount % 3, _dsets = Math.floor(decantCount / 3);
    var _dSingleType = _dKeys.length === 1;
    var _dSavings = 0;
    _dKeys.forEach(function (t) {
      var n = _dGroups[t];
      total += Math.floor(n / 3) * _setForType(t) + (n % 3) * _priceForType(t);
      _dSavings += Math.floor(n / 3) * _savingsForType(t);
    });

    if (decantCount > 0) {
      var isComplete = _drem === 0;
      var nudge = isComplete
        ? (_dsets > 1 ? _dsets + ' sets completos' : 'Set completo') + ' · ahorrás ₡' + formatPrice(_dSavings)
        : 'Añadí ' + (3 - _drem) + ' más y armá ' + (_dsets > 0 ? 'otro' : 'el') + ' set' + (_dSingleType ? ' por ₡' + formatPrice(_setForType(_dKeys[0])) : '');
      itemsHtml += '<p class="cart-drawer__bundle-badge' + (isComplete ? ' cart-drawer__bundle-badge--complete' : '') + '">' + nudge + '</p>';
    }

    selection.forEach(function (s) {
      var frag = cmap[s.id];
      var name = s.name || (frag ? frag.name : s.id);
      var img  = frag ? miniatura(frag.image) : '';
      var itemPrice = _priceForType(s.type || 'vency');
      var dBlocked = _drawerUnavailSet.has(s.id);
      itemsHtml +=
        '<div class="cart-item' + (dBlocked ? ' cart-item--agotado' : '') + '">' +
          '<img src="' + img + '" alt="" class="cart-item__img" loading="lazy" onload="this.classList.toggle(\'es-escena\', this.naturalWidth >= this.naturalHeight)">' +
          '<div class="cart-item__info">' +
            '<div class="cart-item__name">' + escHtml(name) + (dBlocked ? '<span class="cart-agotado-tag">No disponible</span>' : '') + '</div>' +
            '<div class="cart-item__variant">Decant · 10 ml</div>' +
            '<div class="cart-item__qty">₡' + formatPrice(itemPrice) + '</div>' +
            '<button class="cart-item__remove js-cart-remove" type="button"' +
              ' data-remove-type="decant" data-remove-id="' + escHtml(s.id) + '"' +
              ' aria-label="Quitar ' + escHtml(name) + '">Quitar</button>' +
          '</div>' +
          '<div class="cart-item__price">₡' + formatPrice(itemPrice) + '</div>' +
        '</div>';
    });

    bottles.forEach(function (b) {
      var frag = cmap[b.id];
      var name = b.name || (frag ? frag.name : b.id);
      var img  = frag ? miniatura(frag.image) : '';
      var qty = b.qty || 1;
      var unitPrice = b.price || 0;
      total += unitPrice * qty;
      var bBlocked = _drawerUnavailSet.has(b.id);
      itemsHtml +=
        '<div class="cart-item' + (bBlocked ? ' cart-item--agotado' : '') + '">' +
          '<img src="' + img + '" alt="" class="cart-item__img" loading="lazy" onload="this.classList.toggle(\'es-escena\', this.naturalWidth >= this.naturalHeight)">' +
          '<div class="cart-item__info">' +
            '<div class="cart-item__name">' + escHtml(name) + (bBlocked ? '<span class="cart-agotado-tag">No disponible</span>' : '') + '</div>' +
            '<div class="cart-item__variant">Frasco · ' + escHtml(b.fmt || '30ml') + (qty > 1 ? ' · ' + qty + ' uds' : '') + '</div>' +
            '<div class="cart-item__qty">₡' + formatPrice(unitPrice) + (qty > 1 ? ' c/u' : '') + '</div>' +
            '<button class="cart-item__remove js-cart-remove" type="button"' +
              ' data-remove-type="bottle" data-remove-id="' + escHtml(b.id) + '" data-remove-fmt="' + escHtml(b.fmt || '') + '"' +
              ' aria-label="Quitar ' + escHtml(name) + '">Quitar</button>' +
          '</div>' +
          '<div class="cart-item__price">₡' + formatPrice(unitPrice * qty) + '</div>' +
        '</div>';
    });

    body.innerHTML = itemsHtml;

    if (totalEl) totalEl.textContent = '₡' + formatPrice(total);
    renderUpsell();
  }

  function renderUpsell() {
    if (!upsell) return;
    var cart = getCart();
    var inCartIds = {};
    if (cart) {
      (cart.selection || []).forEach(function (s) { inCartIds[s.id] = true; });
      (cart.bottles || []).forEach(function (b) { inCartIds[b.id] = true; });
    }

    var catalog = getCatalog();
    var candidates = catalog.filter(function (f) { return !inCartIds[f.id]; });
    if (candidates.length === 0) { upsell.innerHTML = ''; return; }

    // Score each candidate by how many notes it shares with the items
    // already in the cart. The set of notes is gathered across every cart
    // item (Vency lookup by id; entries we can't resolve simply contribute
    // nothing). Ties are broken randomly so the rail still feels alive.
    var cartNotes = {};
    var cmap = getCatalogMap();
    Object.keys(inCartIds).forEach(function (id) {
      var frag = cmap[id];
      if (frag && Array.isArray(frag.notes)) {
        frag.notes.forEach(function (n) { cartNotes[n] = true; });
      }
    });

    var ranked;
    if (Object.keys(cartNotes).length === 0) {
      // Cart is empty or items have no resolvable notes → keep it random (Fisher-Yates).
      ranked = candidates.slice();
      for (var i = ranked.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = ranked[i]; ranked[i] = ranked[j]; ranked[j] = tmp;
      }
    } else {
      ranked = candidates.map(function (f) {
        var fNotes = Array.isArray(f.notes) ? f.notes : [];
        var overlap = 0;
        for (var i = 0; i < fNotes.length; i++) if (cartNotes[fNotes[i]]) overlap++;
        return { frag: f, score: overlap, tie: Math.random() };
      }).sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        return a.tie - b.tie;
      }).map(function (x) { return x.frag; });
    }

    var show = ranked.slice(0, 8);

    var arrowSvg =
      '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
        '<polyline points="7,2 3,6 7,10"/>' +
      '</svg>';
    var arrowNextSvg =
      '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
        '<polyline points="5,2 9,6 5,10"/>' +
      '</svg>';

    upsell.innerHTML =
      '<div class="cart-drawer__upsell-head">' +
        '<div class="cart-drawer__upsell-label">Completa con</div>' +
        '<div class="cart-drawer__upsell-meta">Decant 10 ml · desde ₡5.000</div>' +
      '</div>' +
      '<div class="cart-drawer__upsell-wrap">' +
        '<button class="cart-upsell-arrow cart-upsell-arrow--prev" type="button" aria-label="Anterior">' + arrowSvg + '</button>' +
        '<div class="cart-drawer__upsell-items">' +
          show.map(function (f) {
            return '<button type="button" class="cart-upsell-item" data-upsell-id="' + f.id + '" data-upsell-name="' + escHtml(f.name) + '" data-upsell-tier="' + escHtml(f.tier || 'vency') + '">' +
              '<img src="' + miniatura(f.image) + '" alt="" class="cart-upsell-item__img" loading="lazy" onload="this.classList.toggle(\'es-escena\', this.naturalWidth >= this.naturalHeight)">' +
              '<span class="cart-upsell-item__name">' + escHtml(f.name) + '</span>' +
            '</button>';
          }).join('') +
        '</div>' +
        '<button class="cart-upsell-arrow cart-upsell-arrow--next" type="button" aria-label="Siguiente">' + arrowNextSvg + '</button>' +
      '</div>';

    wireUpsellArrows();
  }

  function wireUpsellArrows() {
    var itemsEl = upsell && upsell.querySelector('.cart-drawer__upsell-items');
    var prev = upsell && upsell.querySelector('.cart-upsell-arrow--prev');
    var next = upsell && upsell.querySelector('.cart-upsell-arrow--next');
    if (!itemsEl || !prev || !next) return;

    function scrollBy(dir) {
      var itemW = 96;
      itemsEl.scrollBy({ left: dir * itemW, behavior: 'smooth' });
    }

    prev.addEventListener('click', function () { scrollBy(-1); });
    next.addEventListener('click', function () { scrollBy(1); });
  }

  function addUpsellToCart(id, name, tier) {
    if (!id) return;
    try {
      var raw = localStorage.getItem('vency_cart_v1');
      var cart = raw ? JSON.parse(raw) : { selection: [], bottles: [], ref: null, pending: null };
      cart.selection.push({ id: id, name: name, type: tier || 'vency' });
      localStorage.setItem('vency_cart_v1', JSON.stringify(cart));
      window.dispatchEvent(new CustomEvent('vency-cart-update'));
      renderCart();
    } catch (e) {}
  }

  if (upsell) {
    upsell.addEventListener('click', function (e) {
      var item = e.target.closest('.cart-upsell-item');
      if (!item) return;
      var id = item.getAttribute('data-upsell-id');
      var name = item.getAttribute('data-upsell-name');
      addUpsellToCart(id, name, item.getAttribute('data-upsell-tier'));
    });
  }

  function formatPrice(n) {
    if (!n) return '0';
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  var escHtml = window.escHtml;

  var cartTriggers = document.querySelectorAll('.js-cart-trigger');
  cartTriggers.forEach(function (t) {
    t.addEventListener('click', function (e) { openCart(e.currentTarget); });
  });

  var onCarritoPage = document.body.classList.contains('page-carrito');
  var navCart = document.querySelector('.js-nav-cart');
  if (navCart && !onCarritoPage) {
    navCart.addEventListener('click', function (e) { e.preventDefault(); openCart(e.currentTarget); });
  }

  window.addEventListener('storage', function (e) {
    if (e.key === 'vency_cart_v1' && drawer.classList.contains('is-open')) renderCart();
  });
  document.addEventListener('visibilitychange', function () {
    if (drawer.classList.contains('is-open')) renderCart();
  });
  window.addEventListener('vency-cart-update', function () {
    if (drawer.classList.contains('is-open')) renderCart();
    updateMiniTray();
  });
  drawer.addEventListener('cart-render', renderCart);

  /* ── Mini tray (only on catalog pages that have the format modal) ── */
  var miniTray = null;
  if (!document.getElementById('dc-tray') && document.querySelector('.js-fmt-overlay')) {
    miniTray = document.createElement('div');
    miniTray.className = 'cart-mini-tray js-cart-mini-tray';
    miniTray.innerHTML =
      '<span class="cart-mini-tray__summary js-mini-tray-summary"></span>' +
      '<button class="btn btn--primary cart-mini-tray__btn js-mini-tray-open" type="button">Ver carrito</button>';
    document.body.appendChild(miniTray);
    miniTray.querySelector('.js-mini-tray-open').addEventListener('click', openCart);
  }

  function updateMiniTray() {
    if (!miniTray) return;
    var cart = getCart();
    var selection = (cart && cart.selection) || [];
    var bottles   = (cart && cart.bottles) || [];
    var n = selection.length + bottles.reduce(function (s, b) { return s + (b.qty || 1); }, 0);
    var _mPP = window.VENCY_PRICES || {};
    function _mPrice(t) { return (_mPP.decant && _mPP.decant[t]) || (_mPP.decant && _mPP.decant.vency) || 6000; }
    function _mSet(t)   { return (_mPP.set3   && _mPP.set3[t])   || (_mPP.set3   && _mPP.set3.vency)   || 14900; }
    var _mGroups = {};
    selection.forEach(function (s) { var t = s.type||'vency'; _mGroups[t]=(_mGroups[t]||0)+1; });
    var decTotal = 0;
    Object.keys(_mGroups).forEach(function (t) { var n=_mGroups[t]; decTotal += Math.floor(n/3)*_mSet(t) + (n%3)*_mPrice(t); });
    var botTotal = bottles.reduce(function (s, b) { return s + (b.price || 0) * (b.qty || 1); }, 0);
    var total = decTotal + botTotal;
    miniTray.classList.toggle('cart-mini-tray--visible', n > 0);
    var summaryEl = miniTray.querySelector('.js-mini-tray-summary');
    if (summaryEl) summaryEl.textContent = n + (n === 1 ? ' artículo' : ' artículos') + ' · ₡' + formatPrice(total);
  }

  updateMiniTray();

  body.addEventListener('click', function (e) {
    var btn = e.target.closest('.js-cart-remove');
    if (!btn || _saliendo) return;
    try {
      var raw = localStorage.getItem('vency_cart_v1');
      var cart = raw ? JSON.parse(raw) : { selection: [], bottles: [] };
      var type  = btn.dataset.removeType;
      var rmId  = btn.dataset.removeId;
      var i;
      if (type === 'decant') {
        for (i = cart.selection.length - 1; i >= 0; i--) {
          if (cart.selection[i].id === rmId) { cart.selection.splice(i, 1); break; }
        }
      } else if (type === 'bottle') {
        var fmt = btn.dataset.removeFmt;
        for (i = cart.bottles.length - 1; i >= 0; i--) {
          if (cart.bottles[i].id === rmId && cart.bottles[i].fmt === fmt) { cart.bottles.splice(i, 1); break; }
        }
      }
      localStorage.setItem('vency_cart_v1', JSON.stringify(cart));
      _saliendo = true;
      window.dispatchEvent(new CustomEvent('vency-cart-update'));
      sacarItem(btn.closest('.cart-item'));
    } catch (err) { _saliendo = false; }
  });

})();

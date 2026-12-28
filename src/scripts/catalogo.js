(function () {
  'use strict';

  var catalog   = window.VENCY_FULL_CATALOG || [];
  var _unavailable = new Set();
  var _kvEntries = [];
  var _inventory = {};
  var filters   = { cat: 'todos', gender: 'todos', q: '', ocasion: 'todos', vencyCat: 'todos', liq: 'todos' };

  // Parse ?category=X from URL and apply initial filter
  var urlParams = new URLSearchParams(location.search);
  var urlCat = urlParams.get('category');
  switch (urlCat) {
    case 'original':
      filters.cat = 'vency';
      filters.vencyCat = 'todos';
      break;
    case 'disenador':
      filters.cat = 'disenador';
      filters.vencyCat = 'ocultar';
      break;
    case 'niche':
      filters.cat = 'nicho';
      filters.vencyCat = 'ocultar';
      break;
    case 'ultra':
      filters.cat = 'ultra-nicho';
      filters.vencyCat = 'ocultar';
      break;
    case 'liquidacion': /* enlace para compartir la liquidación */
      filters.liq = 'si';
      break;
    default:
      filters.cat = 'todos';
      filters.vencyCat = 'todos';
  }

  /* ── Format selector modal ─────────────────────────────────────────
     openFmtModal(frag) where frag = { id, name, image }. */
  var _fmtTrigger  = null;
  var FMT_IMAGES   = window.VENCY_FMT_IMAGES;
  Object.keys(FMT_IMAGES).forEach(function (k) {
    var pre = new Image(); pre.src = FMT_IMAGES[k];
  });

  /* Nicho Icon Series ships in a gendered bottle; disenador ships in the
     Botella Normal bottle; ultra-nicho reuses the nicho unisex bottle
     (every ultra-nicho fragrance is unisex); creación propia keeps the
     single generic 100ml shot. */
  function get100mlImage(frag) {
    if (frag && frag.vencyCat === 'nicho') {
      if (frag.gender === 'mujer')  return FMT_IMAGES['100ml-nicho-mujer'];
      if (frag.gender === 'hombre') return FMT_IMAGES['100ml-nicho-hombre'];
      return FMT_IMAGES['100ml-nicho-unisex'];
    }
    if (frag && frag.vencyCat === 'ultra-nicho') {
      return FMT_IMAGES['100ml-nicho-unisex'];
    }
    if (frag && frag.vencyCat === 'disenador') {
      if (frag.gender === 'hombre') return FMT_IMAGES['100ml-disenador-hombre'];
      if (frag.gender === 'mujer')  return FMT_IMAGES['100ml-disenador-mujer'];
    }
    return FMT_IMAGES['100ml'];
  }

  var fmtOverlay  = document.querySelector('.js-fmt-overlay');
  var fmtModal    = fmtOverlay && fmtOverlay.querySelector('.js-fmt-modal');
  var fmtClose    = fmtModal && fmtModal.querySelector('.js-fmt-close');
  var fmtImg      = fmtModal && fmtModal.querySelector('.js-fmt-img');
  var _fmtImgTimer = null;
  var _fmtTransitionHandler = null;
  var _preloadCache = {};
  var _upgradeImg = null;

  function to400Src(p) {
    return p ? p.replace(/^(.*\/)([^/]+)\.(?:png|jpe?g|avif)$/i, '$1_webp/$2-400.webp') : '';
  }
  function to800Src(p) {
    return p ? p.replace(/^(.*\/)([^/]+)\.(?:png|jpe?g|avif)$/i, '$1_webp/$2-800.webp') : '';
  }
  function preload800(imagePath) {
    var src = to800Src(imagePath);
    if (!src || _preloadCache[src]) return;
    var img = new Image();
    img.src = src;
    _preloadCache[src] = img;
  }
  var fmtImgBadge = fmtModal && fmtModal.querySelector('.js-fmt-img-badge');
  var fmtName     = fmtModal && fmtModal.querySelector('.js-fmt-name');
  var fmtInspo    = fmtModal && fmtModal.querySelector('.js-fmt-inspo');
  var fmtHistory  = fmtModal && fmtModal.querySelector('.js-fmt-history');
  var fmtPhrase   = fmtModal && fmtModal.querySelector('.js-fmt-phrase');
  var fmtNotes    = fmtModal && fmtModal.querySelector('.js-fmt-notes');

  /* Pestañas del modal: Formatos (compra) y Reseñas (solo si hay reseñas). */
  var CURVA = 'cubic-bezier(0.16, 1, 0.3, 1)'; /* --ease-expo, la curva de la casa */
  var _sinMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)');
  function sinMov() { return _sinMovimiento.matches || !Element.prototype.animate; }

  /* La línea ocre es una sola y se desliza de una pestaña a otra. */
  var fmtTabs = fmtModal && fmtModal.querySelector('.js-fmt-tabs');
  var fmtLinea = null;
  if (fmtTabs) {
    fmtLinea = document.createElement('span');
    fmtLinea.className = 'fmt-tabs__linea';
    fmtLinea.setAttribute('aria-hidden', 'true');
    fmtTabs.appendChild(fmtLinea);
    fmtTabs.classList.add('tiene-linea');
  }
  function moverLinea(animada) {
    var on = fmtTabs && fmtTabs.querySelector('.fmt-tab.is-on');
    if (!on) return;
    if (!animada) fmtLinea.style.transition = 'none';
    fmtLinea.style.transform = 'translateX(' + on.offsetLeft + 'px) scaleX(' + on.offsetWidth / 100 + ')';
    if (!animada) { void fmtLinea.offsetWidth; fmtLinea.style.transition = ''; }
  }

  var _altoAnim = null; /* la hoja cambia de alto deslizándose, no de golpe */
  function setFmtTab(tab, animate) {
    if (!fmtModal) return;
    var tabs = Array.prototype.slice.call(fmtModal.querySelectorAll('.js-fmt-tab'));
    var antes = tabs.findIndex(function (b) { return b.classList.contains('is-on'); });
    var ahora = tabs.findIndex(function (b) { return b.getAttribute('data-tab') === tab; });
    var alto = fmtModal.offsetHeight;
    fmtModal.style.setProperty('--panel-dx', (ahora < antes ? -22 : 22) + 'px');
    fmtModal.querySelectorAll('.js-fmt-tab').forEach(function (b) {
      var on = b.getAttribute('data-tab') === tab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    fmtModal.querySelectorAll('.js-fmt-panel').forEach(function (p) {
      p.hidden = p.getAttribute('data-panel') !== tab;
      p.classList.toggle('is-enter', !!animate && !p.hidden); /* solo si el usuario cambia de pestaña, no al abrir */
    });
    moverLinea(!!animate);
    var dif = fmtModal.offsetHeight - alto;
    if (animate && dif && !sinMov() && window.innerWidth < 700) {
      if (_altoAnim) _altoAnim.cancel();
      _altoAnim = fmtModal.animate([{ transform: 'translateY(' + dif + 'px)' }, { transform: 'none' }], { duration: 420, easing: CURVA });
    }
  }
  if (fmtModal) fmtModal.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('.js-fmt-tab');
    if (t && !t.hidden) setFmtTab(t.getAttribute('data-tab'), true);
  });

  /* Reseñas en el modal: vienen de /api/catalog-reviews (solo aprobadas por el admin). */
  var _reviews = {};
  function renderFmtReviews(list) {
    var btn = fmtModal && fmtModal.querySelector('.js-fmt-tab[data-tab="resenas"]');
    var ul  = fmtModal && fmtModal.querySelector('.js-fmt-reviews');
    if (!btn || !ul) return;
    btn.hidden = !list.length;
    btn.textContent = 'Reseñas' + (list.length ? ' (' + list.length + ')' : '');
    ul.innerHTML = list.map(function (r) {
      var n = Math.max(0, Math.min(5, Number(r.estrellas) || 0));
      return '<li class="fmt-review"><div class="fmt-review__head"><span class="fmt-review__stars">' +
        '\u2605'.repeat(n) + '\u2606'.repeat(5 - n) + '</span><span>' + escHtml(r.fecha || '') + '</span></div>' +
        '<p>' + escHtml(r.texto || '') + '</p><p class="fmt-review__alias">\u2014 ' + escHtml(r.alias || 'Cliente') + '</p></li>';
    }).join('');
    moverLinea(false);
  }
  var fmtOptions  = fmtModal && fmtModal.querySelector('.js-fmt-options');
  var fmtConfirm  = fmtModal && fmtModal.querySelector('.js-fmt-confirm');
  var fmtFrag    = null;

  /* ── Cambio de formato ────────────────────────────────────────────
     Las fotos están en fila, como en un estante: la del perfume, el decant,
     el de 30 y el de 100. Al elegir, el estante corre hacia ese lado. */
  var fmtMarco = fmtImg && fmtImg.parentNode;
  var _formatoIdx = -1; /* -1 = foto del perfume */
  var _fotoTurno = 0;
  var _soltarX = 0; /* dónde soltó el dedo la foto */
  function quitarFotoVieja() {
    fmtMarco.querySelectorAll('.fmt-modal__img-sale').forEach(function (g) { g.remove(); });
    fmtImg.getAnimations && fmtImg.getAnimations().forEach(function (a) { if (a.id === 'estante') a.cancel(); });
  }
  function cambiarFoto(src, idx, desdeX) {
    var turno = ++_fotoTurno, dir = idx >= _formatoIdx ? 1 : -1;
    _formatoIdx = idx;
    if (_viaje) _viaje.terminar();
    quitarFotoVieja();
    if (sinMov()) { fmtImg.style.transform = ''; fmtImg.src = src; return; }
    var pre = new Image();
    pre.src = src;
    var mover = function () {
      if (turno !== _fotoTurno || !fmtFrag) return;
      var ancho = fmtMarco.offsetWidth, x = desdeX || 0;
      var sale = document.createElement('img');
      sale.className = 'fmt-modal__img fmt-modal__img-sale';
      sale.alt = '';
      sale.src = fmtImg.currentSrc || fmtImg.src;
      fmtMarco.insertBefore(sale, fmtImg);
      fmtImg.style.transform = '';
      fmtImg.src = src;
      var op = { duration: 620, easing: CURVA, fill: 'both', id: 'estante' };
      sale.animate([
        { transform: 'translateX(' + x + 'px)', opacity: 1 },
        { transform: 'translateX(' + (-dir * ancho) + 'px) scale(0.82)', opacity: 0 }
      ], op).onfinish = function () { sale.remove(); };
      fmtImg.animate([
        { transform: 'translateX(' + (x + dir * ancho) + 'px) scale(0.82)', opacity: 0 },
        { transform: 'none', opacity: 1 }
      ], op).onfinish = function () { this.cancel(); };
    };
    if (pre.decode) pre.decode().then(mover, mover); else mover();
  }

  /* El resaltado también es uno solo y se desliza de una fila a otra. */
  var fmtMarca = null;
  if (fmtOptions) {
    fmtMarca = document.createElement('span');
    fmtMarca.className = 'fmt-modal__marca';
    fmtMarca.setAttribute('aria-hidden', 'true');
    fmtOptions.insertBefore(fmtMarca, fmtOptions.firstChild);
    fmtOptions.classList.add('tiene-marca');
  }
  function moverMarca(fila) {
    if (!fila) { fmtMarca.classList.remove('is-on'); return; }
    var primera = !fmtMarca.classList.contains('is-on');
    if (primera) fmtMarca.style.transition = 'none';
    fmtMarca.style.height = fila.offsetHeight + 'px';
    fmtMarca.style.transform = 'translateY(' + fila.offsetTop + 'px)';
    if (primera) { void fmtMarca.offsetWidth; fmtMarca.style.transition = ''; }
    fmtMarca.classList.add('is-on');
  }

  if (fmtOverlay && fmtModal) {
    fmtClose.addEventListener('click', closeFmtModal);
    fmtOverlay.addEventListener('click', function (e) {
      if (e.target === fmtOverlay) closeFmtModal();
    });
    document.addEventListener('keydown', function (e) {
      if (!fmtOverlay.classList.contains('is-open')) return;
      if (e.key === 'Escape') { closeFmtModal(); return; }
      if (e.key === 'Tab') {
        var focusable = Array.prototype.slice.call(
          fmtModal.querySelectorAll('button:not([disabled]),[href],input,[tabindex]:not([tabindex="-1"])')
        ).filter(function (el) { return !el.closest('[hidden]'); });
        if (!focusable.length) return;
        var first = focusable[0], last = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first) { e.preventDefault(); last.focus(); }
        } else {
          if (document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }
    });
    fmtOptions.addEventListener('change', function (e) {
      fmtOptions.querySelectorAll('.fmt-option').forEach(function (o) {
        o.classList.toggle('is-selected', o.querySelector('input').checked);
      });
      moverMarca(fmtOptions.querySelector('.is-selected'));
      fmtConfirm.disabled = false;
      fmtConfirm.textContent = 'Añadir al carrito';
      /* Cancel any pending 800px upgrade — format image takes over. */
      if (_upgradeImg) { _upgradeImg.onload = _upgradeImg.onerror = null; _upgradeImg = null; }
      var checked = fmtOptions.querySelector('input:checked');
      var img = fmtModal && fmtModal.querySelector('.js-fmt-img');
      var fmtSrc = checked && (checked.value === '100ml' ? get100mlImage(fmtFrag) : FMT_IMAGES[checked.value]);
      if (fmtImgBadge) fmtImgBadge.hidden = !etiquetaDe(fmtFrag); /* la etiqueta se queda en todos los formatos */
      if (checked && img && fmtSrc) {
        clearTimeout(_fmtImgTimer);
        cambiarFoto(fmtSrc, Array.prototype.indexOf.call(fmtOptions.querySelectorAll('input'), checked), _soltarX);
      }
    });
    fmtConfirm.addEventListener('click', function () {
      if (!fmtFrag) return;
      var selected = fmtOptions.querySelector('input:checked');
      if (!selected || fmtConfirm.classList.contains('is-listo')) return; /* un doble toque no añade dos */
      window.VencyCart.addItem(fmtFrag, selected.value);
      if (sinMov()) { closeFmtModal(); return; }
      fmtConfirm.classList.add('is-listo');
      fmtConfirm.textContent = 'Añadido';
      var abierta = fmtFrag;
      setTimeout(function () {
        if (fmtFrag !== abierta) return; /* ya la cerraron */
        viajeAlCarrito();
        closeFmtModal();
      }, 420);
    });

    /* Gestos táctiles (se escuchan en todo el fondo, la hoja puede quedar baja si el contenido es corto):
       arrastrar hacia abajo cierra; deslizar a los lados DENTRO de la hoja cambia de pestaña. */
    (function () {
      var sx = 0, sy = 0, dy = 0, ly = 0, lt = 0, vy = 0, top = 0, raf = 0, resetT = 0;
      var decided = false, horiz = false, drag = false, inSheet = false, enFoto = false;
      /* Deslizar sobre la foto cambia de formato; en los extremos la foto se resiste. */
      function vecino(dx) {
        var ops = fmtOptions.querySelectorAll('input');
        return ops[_formatoIdx + (dx < 0 ? 1 : -1)] || null;
      }
      function volverFoto() {
        var t = fmtImg.style.transform;
        fmtImg.style.transform = '';
        if (t && !sinMov()) fmtImg.animate([{ transform: t }, { transform: 'none' }], { duration: 380, easing: CURVA });
      }
      function reset() {
        clearTimeout(resetT); cancelAnimationFrame(raf); raf = 0;
        fmtModal.style.transition = ''; fmtModal.style.transform = ''; fmtModal.style.willChange = '';
        fmtOverlay.style.transition = ''; fmtOverlay.style.opacity = '';
      }
      /* Una sola escritura por cuadro: sigue el refresco de la pantalla (60/90/120 Hz) sin trabajo de más. */
      function paint() {
        raf = 0;
        fmtModal.style.transform = 'translateY(' + Math.max(0, dy) + 'px)';
        fmtOverlay.style.opacity = String(1 - Math.min(1, Math.max(0, dy) / fmtModal.offsetHeight) * 0.7);
      }
      fmtOverlay.addEventListener('touchstart', function (e) {
        if (e.touches.length !== 1) return;
        clearTimeout(resetT);
        if (_viaje) _viaje.terminar();
        if (_altoAnim) { _altoAnim.cancel(); _altoAnim = null; }
        inSheet = !!e.target.closest('.fmt-modal');
        enFoto = !!e.target.closest('.fmt-modal__img-wrap') && !fmtModal.querySelector('.js-fmt-panel[data-panel="formatos"]').hidden;
        sx = e.touches[0].clientX; sy = e.touches[0].clientY;
        dy = 0; ly = 0; lt = e.timeStamp; vy = 0;
        top = fmtModal.scrollTop; decided = false; horiz = false; drag = false;
      }, { passive: true });
      fmtOverlay.addEventListener('touchmove', function (e) {
        if (e.touches.length !== 1) return;
        var dx = e.touches[0].clientX - sx;
        dy = e.touches[0].clientY - sy;
        if (!decided) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          decided = true;
          horiz = Math.abs(dx) > Math.abs(dy);
          drag = !horiz && dy > 0 && top <= 0; /* solo si el contenido está arriba del todo */
          if (drag) {
            fmtModal.style.transition = 'none'; fmtOverlay.style.transition = 'none';
            fmtModal.style.willChange = 'transform';
          }
        }
        if (enFoto && horiz && !sinMov()) {
          if (e.cancelable) e.preventDefault();
          fmtImg.style.transform = 'translateX(' + (vecino(dx) ? dx : dx * 0.25) + 'px)';
          return;
        }
        if (drag) {
          var dt = e.timeStamp - lt;
          if (dt > 0) { vy = 0.6 * ((dy - ly) / dt) + 0.4 * vy; ly = dy; lt = e.timeStamp; } /* px/ms, suavizada */
          if (e.cancelable) e.preventDefault(); /* el navegador no debe empezar su scroll ni "tirar para recargar" */
          if (!raf) raf = requestAnimationFrame(paint);
        }
      }, { passive: false });
      fmtOverlay.addEventListener('touchend', function (e) {
        var dx = e.changedTouches[0].clientX - sx;
        if (drag) {
          drag = false;
          cancelAnimationFrame(raf); raf = 0;
          if (dy > 70 || (vy > 0.3 && dy > 15)) { /* arrastre largo o gesto rápido */
            /* La duración depende de lo que falta y de la velocidad del dedo (tiempo, no cuadros). */
            var ms = Math.round(Math.min(200, Math.max(120, (fmtModal.offsetHeight - dy) / Math.max(vy, 1.2))));
            fmtModal.style.transition = 'transform ' + ms + 'ms ease-out';
            fmtOverlay.style.transition = 'opacity ' + ms + 'ms ease-out';
            fmtModal.style.transform = 'translateY(100%)';
            fmtOverlay.style.opacity = '0';
            closeFmtModal(false, true); /* la hoja se lleva la foto con el dedo */
            resetT = setTimeout(reset, ms + 150);
          } else { reset(); } /* vuelve con la transición normal de la hoja */
          return;
        }
        if (enFoto && decided && horiz) {
          var op = vecino(dx);
          if (op && Math.abs(dx) > 40) {
            _soltarX = sinMov() ? 0 : dx;
            op.checked = true;
            op.dispatchEvent(new Event('change', { bubbles: true }));
            _soltarX = 0;
          } else { volverFoto(); }
          return;
        }
        if (inSheet && decided && horiz && Math.abs(dx) > 60) {
          var tabs = Array.prototype.slice.call(fmtModal.querySelectorAll('.js-fmt-tab')).filter(function (t) { return !t.hidden; });
          var cur = tabs.findIndex(function (t) { return t.classList.contains('is-on'); });
          var next = tabs[cur + (dx < 0 ? 1 : -1)];
          if (next) setFmtTab(next.getAttribute('data-tab'), true);
        }
      }, { passive: true });
      fmtOverlay.addEventListener('touchcancel', function () { drag = false; reset(); if (enFoto) volverFoto(); }, { passive: true });
    })();
  }

  /* ── La foto viaja de la tarjeta a la ficha y vuelve ──────────────
     Una copia vuela por encima (solo transform); la foto de la tarjeta queda
     vacía mientras la ficha está abierta, como si fuera el mismo objeto. */
  var _origenImg = null; /* foto de la tarjeta de donde salió */
  var _viaje = null;     /* { terminar } mientras hay una copia en el aire */

  /* Rectángulo de la foto ya pintada (object-fit: contain + padding). */
  function rectFoto(img) {
    var r = img.getBoundingClientRect(), cs = getComputedStyle(img);
    var pl = parseFloat(cs.paddingLeft), pt = parseFloat(cs.paddingTop);
    var w = r.width - pl - parseFloat(cs.paddingRight), h = r.height - pt - parseFloat(cs.paddingBottom);
    var esc = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    var fw = img.naturalWidth * esc, fh = img.naturalHeight * esc;
    return { left: r.left + pl + (w - fw) / 2, top: r.top + pt + (h - fh) / 2, width: fw, height: fh };
  }
  function enPantalla(r) {
    return r.width > 0 && r.top + r.height > 0 && r.top < innerHeight && r.left + r.width > 0 && r.left < innerWidth;
  }
  function mostrarOrigen() {
    if (_origenImg) _origenImg.style.visibility = '';
    _origenImg = null;
  }
  function viajar(src, desde, hasta, ms, alTerminar) {
    var c = document.createElement('div');
    c.className = 'fmt-viaje';
    c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'left:' + hasta.left + 'px;top:' + hasta.top + 'px;width:' + hasta.width + 'px;height:' + hasta.height + 'px';
    var im = document.createElement('img');
    im.src = src; im.alt = '';
    c.appendChild(im);
    document.body.appendChild(c);
    var hecho = false;
    var v = { terminar: function () {
      if (hecho) return;
      hecho = true;
      if (_viaje === v) _viaje = null;
      alTerminar();
      c.remove();
    } };
    _viaje = v;
    var a = c.animate([
      { transform: 'translate(' + (desde.left - hasta.left) + 'px,' + (desde.top - hasta.top) + 'px) scale(' + (desde.width / hasta.width) + ')' },
      { transform: 'none' }
    ], { duration: ms, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'both' });
    a.onfinish = v.terminar;
    setTimeout(v.terminar, ms + 200); /* respaldo: la foto real nunca queda oculta */
  }
  function viajeDeIda(img) {
    if (!img || _sinMovimiento.matches || !img.animate || !img.complete || !img.naturalWidth || !fmtImg.naturalWidth) return;
    var desde = rectFoto(img);
    if (!enPantalla(desde)) return;
    /* Mide dónde va a quedar la foto con la hoja ya quieta y la devuelve a su punto de partida. */
    fmtModal.style.transition = 'none'; fmtModal.style.transform = 'none';
    fmtModal.scrollTop = 0;
    var hasta = rectFoto(fmtImg);
    fmtModal.style.transform = '';
    void fmtModal.offsetHeight;
    fmtModal.style.transition = '';
    if (!hasta.width) return;
    _origenImg = img;
    img.style.visibility = 'hidden';
    fmtImg.style.visibility = 'hidden';
    fmtModal.classList.add('is-llegando');
    viajar(img.currentSrc || img.src, desde, hasta, 440, function () {
      fmtImg.style.visibility = '';
      fmtModal.classList.remove('is-llegando');
    });
  }
  /* Devuelve true si la foto vuelve volando; si no, la tarjeta la recupera de una vez. */
  function viajeDeVuelta() {
    var img = _origenImg;
    if (!img || _sinMovimiento.matches || !img.isConnected || !fmtImg.naturalWidth) return false;
    if (fmtOptions.querySelector('input:checked')) return false; /* ya muestra la foto del formato, no la del perfume */
    var desde = rectFoto(fmtImg), hasta = rectFoto(img);
    if (!enPantalla(desde) || !enPantalla(hasta)) return false;
    fmtImg.style.visibility = 'hidden';
    viajar(img.currentSrc || img.src, desde, hasta, 380, function () {
      fmtImg.style.visibility = '';
      if (_origenImg === img) mostrarOrigen(); else img.style.visibility = '';
    });
    return true;
  }

  /* Al añadir, la foto cae en el carrito: el del menú en PC, la barra de abajo en el teléfono. */
  function viajeAlCarrito() {
    var desde = rectFoto(fmtImg);
    if (!fmtImg.naturalWidth || !enPantalla(desde)) return;
    var destino = document.querySelector('.js-nav-cart-count:not([hidden])');
    var r = destino && destino.getBoundingClientRect();
    if (!r || !r.width || !enPantalla(r)) {
      destino = document.querySelector('.dc-tray, .js-cart-mini-tray');
      r = { left: 28, top: innerHeight - 56, width: 36, height: 36 };
    }
    var c = document.createElement('div'), im = document.createElement('img');
    c.className = 'fmt-viaje fmt-viaje--carrito';
    c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'left:' + desde.left + 'px;top:' + desde.top + 'px;width:' + desde.width + 'px;height:' + desde.height + 'px';
    im.src = fmtImg.currentSrc || fmtImg.src; im.alt = '';
    c.appendChild(im);
    document.body.appendChild(c);
    var esc = 34 / desde.width;
    var x = r.left + r.width / 2 - desde.left - 17, y = r.top + r.height / 2 - desde.top - desde.height * esc / 2;
    /* Dos ejes con curvas distintas: la foto cae en arco. */
    c.animate([{ transform: 'none' }, { transform: 'translateX(' + x + 'px)' }], { duration: 560, easing: 'cubic-bezier(0.3, 0, 0.3, 1)', fill: 'both' });
    var a = im.animate([
      { transform: 'none', opacity: 1 },
      { opacity: 1, offset: 0.8 },
      { transform: 'translateY(' + y + 'px) scale(' + esc + ')', opacity: 0 }
    ], { duration: 560, easing: 'cubic-bezier(0.55, 0, 0.45, 1)', fill: 'both' });
    a.onfinish = function () {
      c.remove();
      if (destino && destino.classList.contains('js-nav-cart-count')) {
        destino.animate([{ transform: 'scale(1.45)' }, { transform: 'none' }], { duration: 480, easing: CURVA });
      }
    };
    setTimeout(function () { c.remove(); }, 800);
  }

  /* La misma etiqueta que muestra la tarjeta: INSPIRACIÓN, CREACIÓN PROPIA… */
  function etiquetaDe(frag) {
    return (frag && (frag.etiqueta || (frag.inspo ? 'INSPIRACIÓN' : ''))) || '';
  }

  function openFmtModal(frag, origenImg) {
    if (!fmtOverlay || !fmtModal || !fmtImg || !fmtName || !fmtOptions) return;
    /* Cancel any in-flight timers / upgrade from a previous open. */
    if (_viaje) _viaje.terminar();
    mostrarOrigen();
    clearTimeout(_fmtImgTimer);
    if (_fmtTransitionHandler) {
      fmtImg.removeEventListener('transitionend', _fmtTransitionHandler);
      _fmtTransitionHandler = null;
    }
    if (_upgradeImg) { _upgradeImg.onload = _upgradeImg.onerror = null; _upgradeImg = null; }
    fmtImg.onload = fmtImg.onerror = null;
    fmtFrag = frag;

    var src400 = frag.image ? to400Src(frag.image) : 'assets/images/_webp/default-bottle-400.webp';
    var src800 = frag.image ? to800Src(frag.image) : 'assets/images/_webp/default-bottle-400.webp';

    /* Show 400px immediately — guaranteed cached since the card already displayed it. */
    fmtImg.src = src400;
    fmtImg.style.opacity = '1';

    /* Upgrade to 800px: instant if preloaded, otherwise load in background and swap silently. */
    var cached800 = _preloadCache[src800] && _preloadCache[src800].complete && _preloadCache[src800].naturalWidth > 0;
    if (cached800) {
      fmtImg.src = src800;
    } else {
      _upgradeImg = new Image();
      _upgradeImg.onload = function () {
        if (fmtFrag === frag) fmtImg.src = src800;
        _upgradeImg = null;
      };
      _upgradeImg.onerror = function () { _upgradeImg = null; };
      _upgradeImg.src = src800;
    }
    fmtImg.alt = frag.name || '';
    fmtName.textContent = frag.name || '';
    /* Etiquetas del admin (Nuevo / temporada), en una línea sobre el nombre. */
    var tg = _tags[frag.id] || {};
    var desc = window.VencyPrecio.desc(frag.id);
    var tagParts = [];
    if (desc) tagParts.push(desc.nombre + ' −' + desc.pct + '%');
    if (tg.nuevo) tagParts.push('Nuevo');
    if (tg.temporada) tagParts.push({ verano: 'Verano', invierno: 'Invierno', todo: 'Todo el año' }[tg.temporada]);
    var tagLine = fmtName.parentNode.querySelector('.fmt-modal__tags');
    if (!tagLine) {
      tagLine = document.createElement('p');
      tagLine.className = 'fmt-modal__tags';
      fmtName.parentNode.insertBefore(tagLine, fmtName);
    }
    tagLine.textContent = tagParts.join(' · ');
    tagLine.hidden = !tagParts.length;
    renderFmtReviews(_reviews[frag.id] || []);
    /* Pestaña "Notas e historia": notas del perfume + historia corta del admin. */
    var storyText = tg.historia || (window.VENCY_STORIES || {})[frag.id] || '';
    var notesText = frag.notes || '';
    var storyBtn  = fmtModal.querySelector('.js-fmt-tab[data-tab="historia"]');
    var story     = fmtModal.querySelector('.js-fmt-story');
    if (storyBtn) storyBtn.hidden = !(storyText || notesText);
    if (story) {
      story.innerHTML = '';
      [['Notas', notesText, 'fmt-story__notes'], ['A qué huele', storyText, 'fmt-story__text']].forEach(function (s) {
        if (!s[1]) return;
        var lb = document.createElement('p');
        lb.className = 'fmt-story__label';
        lb.textContent = s[0];
        var tx = document.createElement('p');
        tx.className = s[2];
        tx.textContent = s[1];
        story.appendChild(lb);
        story.appendChild(tx);
      });
    }
    setFmtTab('formatos');
    if (fmtHistory) {
      if (frag.href) {
        fmtHistory.href = frag.href;
        fmtHistory.hidden = false;
      } else {
        fmtHistory.hidden = true;
      }
    }
    if (fmtImgBadge) {
      fmtImgBadge.textContent = etiquetaDe(frag);
      fmtImgBadge.hidden = !etiquetaDe(frag);
    }
    if (fmtInspo) {
      if (frag.inspo) { fmtInspo.textContent = frag.inspo; fmtInspo.hidden = false; }
      else { fmtInspo.hidden = true; }
    }
    if (fmtPhrase) {
      if (frag.phrase) { fmtPhrase.textContent = frag.phrase; fmtPhrase.hidden = false; }
      else { fmtPhrase.hidden = true; }
    }
    /* Las notas ya no van arriba: viven en la pestaña "Notas e historia". */
    if (fmtNotes) fmtNotes.hidden = true;
    var tier = frag.cat || 'vency';
    var elD   = document.getElementById('js-fmt-price-decant');
    var el30  = document.getElementById('js-fmt-price-30ml');
    var el100 = document.getElementById('js-fmt-price-100ml');
    if (elD)   elD.innerHTML   = window.VencyPrecio.html(frag.id, 'decant', tier);
    if (el30)  el30.innerHTML  = window.VencyPrecio.html(frag.id, '30ml', tier);
    if (el100) el100.innerHTML = window.VencyPrecio.html(frag.id, '100ml', tier);
    var liqNota = document.getElementById('js-fmt-liq');
    if (liqNota) {
      liqNota.textContent = desc
        ? (desc.codigo ? 'Precio con el código ' + desc.codigo : desc.nombre + ': precio') + ' hasta el ' + window.VencyPrecio.fecha(desc.hasta) + '.'
        : '';
      liqNota.hidden = !desc;
    }
    fmtOptions.querySelectorAll('input').forEach(function (r) { r.checked = false; });
    fmtOptions.querySelectorAll('.fmt-option').forEach(function (o) { o.classList.remove('is-selected'); });
    fmtConfirm.disabled = true;
    fmtConfirm.classList.remove('is-listo');
    fmtConfirm.textContent = 'Elegí un formato';
    _fotoTurno++; _formatoIdx = -1;
    quitarFotoVieja();
    fmtImg.style.transform = '';
    moverMarca(null);
    /* El contenido entra por partes, detrás de la foto. */
    clearTimeout(_entradaTimer);
    fmtModal.classList.remove('is-entrando');
    void fmtModal.offsetWidth;
    fmtModal.classList.add('is-entrando');
    _entradaTimer = setTimeout(function () { fmtModal.classList.remove('is-entrando'); }, 900);
    _fmtTrigger = document.activeElement;
    fmtModal.style.transition = ''; fmtModal.style.transform = ''; fmtOverlay.style.transition = ''; fmtOverlay.style.opacity = ''; /* limpia restos de un arrastre previo */
    viajeDeIda(origenImg);
    fmtOverlay.classList.add('is-open');
    /* El gesto/botón "atrás" del celular cierra el modal en vez de salir de la página. */
    if (!_fmtHist) { history.pushState({ vencyFmt: 1 }, ''); _fmtHist = true; }
    if (fmtClose) fmtClose.focus({ preventScroll: true });
  }

  var _fmtHist = false;
  var _entradaTimer = null;
  /* fromPop === true: cierre disparado por "atrás" (la entrada de historial ya se quitó). */
  function closeFmtModal(fromPop, sinViaje) {
    if (!fmtOverlay) return;
    if (_viaje) _viaje.terminar();
    if (sinViaje || !viajeDeVuelta()) mostrarOrigen();
    if (_upgradeImg) { _upgradeImg.onload = _upgradeImg.onerror = null; _upgradeImg = null; }
    fmtOverlay.classList.remove('is-open');
    fmtFrag = null;
    if (_fmtTrigger) { _fmtTrigger.focus(); _fmtTrigger = null; }
    if (_fmtHist) {
      _fmtHist = false;
      if (fromPop !== true) history.back(); /* cierre con X, fondo, Escape o al añadir: quita la entrada */
    }
  }
  window.addEventListener('popstate', function () {
    if (_fmtHist && fmtOverlay && fmtOverlay.classList.contains('is-open')) closeFmtModal(true);
  });

  var countEl   = document.querySelector('.js-cat-count');
  var emptyEl   = document.querySelector('.cat-empty');

  /* ── Helpers ─────────────────────────────────────────── */
  var slug    = window.slugify;
  var escHtml = window.escHtml;

  /* First 12 rendered images load eagerly (above fold); rest are lazy. */
  var _imgIdx = 0;
  function imgLoadAttrs() {
    var i = _imgIdx++;
    return i < 12
      ? 'loading="eager" fetchpriority="' + (i < 4 ? 'high' : 'auto') + '"'
      : 'loading="lazy"';
  }

  /* Build srcset for responsive image serving:
     200w → mobile 2-col (~175px), 400w → tablet/desktop 4-col (~350px).
     sizes: 50vw on phones, 25vw on 640px+ screens.
     Accepts either a -400.webp path or a .png/.jpg path. */
  function imgSrcset(src) {
    var src400 = /-400\.webp$/.test(src)
      ? src
      : src.replace(/^(.*\/)([^/]+)\.(?:png|jpe?g|avif)$/i, '$1_webp/$2-400.webp');
    // Solo 400w: las variantes -200.webp no existen en el repo (daban 404 en móvil).
    return 'srcset="' + src400 + ' 400w" sizes="(min-width: 640px) 25vw, 50vw"';
  }

  function debounce(fn, ms) {
    var t;
    return function () { clearTimeout(t); t = setTimeout(fn, ms); };
  }

  /* Entrance: rows reveal in waves as they enter the viewport.
     CSS holds the pre-state (only under prefers-reduced-motion: no-preference). */
  var rowObserver = ('IntersectionObserver' in window)
    ? new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (!e.isIntersecting) return;
          e.target.classList.add('is-in');
          rowObserver.unobserve(e.target);
        });
      }, { rootMargin: '0px 0px -40px 0px', threshold: 0.04 })
    : null;

  function observeRow(el) {
    if (!rowObserver) { el.classList.add('is-in'); return; }
    // Already in viewport — show immediately, no animation (avoids loading flash)
    if (el.getBoundingClientRect().top < window.innerHeight - 40) {
      el.classList.add('is-in');
    } else {
      rowObserver.observe(el);
    }
  }

  /* Format rail: set toggle (left) + buy-bottle zone (right).
     Two distinct zones so "add to set" and "buy a frasco" don't collide. */
  function buildRail(dataName, ariaName, isInv, cat) {
    var _P   = window.VENCY_PRICES;
    var tier = cat || 'vency';
    var p30  = _P.b30[tier]  || _P.b30.vency;
    var p100 = _P.b100[tier] || _P.b100.vency;
    return '<div class="fmt-rail' + (isInv ? ' fmt-rail--inv' : '') + '" data-fragrance-name="' + dataName + '">' +
        '<button class="fmt-rail__set dblock__trigger" aria-pressed="false" aria-label="Agregar ' + ariaName + ' al Set de 3 Decants">' +
          '<span class="fmt-rail__set-mark" aria-hidden="true"></span>' +
          '<span class="fmt-rail__set-main">' +
            '<span class="fmt-rail__set-title">Añadir al set</span>' +
            '<span class="fmt-rail__set-meta">Decant 10 ml · ' + window.fmtCRC(_P.decant[tier] || _P.decant.vency) + '</span>' +
            '<span class="fmt-rail__hint js-set-hint" hidden></span>' +
          '</span>' +
        '</button>' +
        '<div class="fmt-rail__buy">' +
          '<span class="fmt-rail__buy-label">o frasco completo</span>' +
          '<button class="fmt-rail__btn fmt-rail__buy-btn" data-fmt="30ml" data-price="' + p30 + '" aria-pressed="false" aria-label="Comprar frasco 30 ml de ' + ariaName + ' por ' + window.fmtCRC(p30) + '">' +
            '<span class="fmt-rail__label">Frasco · 30 ML</span>' +
            '<span class="fmt-rail__price">' + window.fmtCRC(p30) + '</span>' +
          '</button>' +
          '<button class="fmt-rail__btn fmt-rail__buy-btn" data-fmt="100ml" data-price="' + p100 + '" aria-pressed="false" aria-label="Comprar frasco 100 ml de ' + ariaName + ' por ' + window.fmtCRC(p100) + '">' +
            '<span class="fmt-rail__label">Frasco · 100 ML</span>' +
            '<span class="fmt-rail__price">' + window.fmtCRC(p100) + '</span>' +
          '</button>' +
        '</div>' +
      '</div>';
  }

  /* ── Shared vency-entry builder ─────────────────────── */
  function buildVencyEntries(container, fragrances) {
    if (!container || !fragrances.length) return;

    var inventory = _inventory;
    var hasInventory = inventory && Object.keys(inventory).length > 0;

    var html = '<ul class="cat-brand__list">';
    fragrances.forEach(function (frag) {
      var isIcon    = frag.category === 'icon-series';
      var badgeText = isIcon ? 'ICON' : 'VENCY';
      var badgeClass = isIcon ? 'cat-badge--icon' : 'cat-badge--original';
      var notes     = frag.noteLabels.join(' · ');
      var searchStr = (frag.name + ' ' + (frag.inspiration ? frag.inspiration.name + ' ' + frag.inspiration.brand : '') + ' ' + frag.notes.join(' ')).toLowerCase();
      var ocasion   = frag.ocasion.join(' ');
      var fname     = escHtml(isIcon && frag.inspiration ? frag.inspiration.name : frag.name);

      var inspoLine = (isIcon && frag.inspiration)
        ? '<span class="vency-compact__ref">· ' + escHtml(frag.inspiration.brand) + '</span> '
        : '';

      // Calculate soldOut dynamically from current inventory
      var dk = frag.id + ':decant';
      var bk30 = frag.id + ':30ml';
      var bk100 = frag.id + ':100ml';
      // Only sold-out when admin tracks this id (any key present) AND all formats are zero.
      // Untracked = unknown = assume in-stock.
      var tracked = hasInventory && ((dk in inventory) || (bk30 in inventory) || (bk100 in inventory));
      var soldOut = _unavailable.has(frag.id)
                 || _archivedBase.has(frag.id)
                 || (tracked && (!inventory[dk] || !inventory[dk].oil_ml)
                             && (!inventory[bk30] || !inventory[bk30].oil_ml)
                             && (!inventory[bk100] || !inventory[bk100].oil_ml));
      if (soldOut) return;
      var railHtmlVency = buildRail(fname, fname, false, 'vency');

      var thumbSrc = frag.image
        ? frag.image.replace(/^(.*\/)([^/]+)\.(?:png|jpe?g)$/i, '$1_webp/$2-400.webp')
        : 'assets/images/_webp/default-bottle-400.webp';

      var inspoText = (isIcon && frag.inspiration)
        ? escHtml(frag.inspiration.brand)
        : '';

      html +=
        '<li class="cat-entry cat-entry--vency' + (isIcon ? ' cat-entry--icon' : '') + '"' +
          ' id="' + frag.id + '"' +
          ' data-fragrance-id="' + frag.id + '"' +
          ' data-fragrance-name="' + fname + '"' +
          ' data-fragrance-cat="vency"' +
          ' data-fragrance-vency-cat="' + frag.category + '"' +
          ' data-fragrance-notes="' + escHtml(notes) + '"' +
          ' data-fragrance-img="' + escHtml(frag.image || 'assets/images/default-bottle.jpg') + '"' +
          (inspoText ? ' data-fragrance-inspo="' + inspoText + '"' : '') +
          ' data-search="' + escHtml(searchStr) + '"' +
          ' data-ocasion="' + ocasion + '"' +
          '>' +
          '<button class="cat-entry__card cat-entry__see" type="button"' +
            ' aria-haspopup="dialog" aria-label="Ver ficha de ' + fname + '">' +
            '<span class="cat-entry__img-wrap">' +
              '<img class="cat-entry__img" src="' + thumbSrc + '" ' + imgSrcset(thumbSrc) + ' alt="' + fname + '" ' + imgLoadAttrs() +
                ' onerror="this.onerror=null;this.src=\'assets/images/default-bottle.jpg\';">' +
              '<span class="cat-entry__img-badge">' + (isIcon ? 'INSPIRACIÓN' : 'CREACIÓN PROPIA') + '</span>' +
            '</span>' +
            '<span class="cat-entry__info">' +
              '<span class="cat-entry__provenance">' + (isIcon ? 'ICON SERIES' : 'VENCY ATELIER') + '</span>' +
              '<span class="cat-entry__name">' + fname + '</span>' +
              (isIcon && frag.inspiration
                ? '<span class="cat-entry__inspo">' + escHtml(frag.inspiration.brand) + '</span>'
                : '') +
            '</span>' +
          '</button>' +
          railHtmlVency +
        '</li>';
    });
    html += '</ul>';

    container.innerHTML = html;
    container.querySelectorAll('.cat-entry').forEach(function (el, idx) {
      el.style.setProperty('--entry-delay', (Math.min(idx, 8) * 45) + 'ms');
      observeRow(el);
    });
  }

  function buildVencySection() {
    var vencyCatalog = window.VENCY_CATALOG || [];
    buildVencyEntries(
      document.getElementById('vency-compact-entries'),
      vencyCatalog.filter(function (f) { return f.category !== 'icon-series'; })
    );
  }

  /* ── Build DOM ───────────────────────────────────────── */
  var SECTIONS = [
    { cat: 'disenador',      el: 'disenador',      title: 'Diseñador',      desc: 'Grandes casas de diseño · interpretaciones propias' },
    { cat: 'nicho',          el: 'nicho',           title: 'Nicho',          desc: 'Perfumería de autor · sin compromiso' },
    { cat: 'ultra-nicho',    el: 'ultra-nicho',     title: 'Ultra Nicho',    desc: 'Composiciones de coleccionista' },
    { cat: 'creacion-propia', el: 'creacion-propia', title: 'Creación Propia', desc: 'Fórmulas exclusivas Vency' },
  ];

  function buildSections() {
    var container = document.getElementById('cat-content');
    if (!container) return;
    container.innerHTML = '';

    // Same inventory bridge as Vency entries — compute sold-out at render time
    // so the state is right on first paint (no late "AGOTADO popping in on scroll").
    var inv = _inventory;
    var hasInv = inv && Object.keys(inv).length > 0;
    function isItemSoldOut(id) {
      if (_unavailable.has(id) || _archivedBase.has(id)) return true;
      if (!hasInv) return false;
      var dk = id + ':decant', bk30 = id + ':30ml', bk100 = id + ':100ml';
      var tracked = (dk in inv) || (bk30 in inv) || (bk100 in inv);
      if (!tracked) return false;
      return (!inv[dk]   || !inv[dk].oil_ml)
          && (!inv[bk30] || !inv[bk30].oil_ml)
          && (!inv[bk100]|| !inv[bk100].oil_ml);
    }

    var iconSeries = (window.VENCY_CATALOG || []).filter(function (f) { return f.category === 'icon-series'; });

    SECTIONS.forEach(function (sec) {
      var brands = {};
      catalog.forEach(function (item) {
        if (item.cat !== sec.cat) return;
        var bKey = (item.brand || '').toUpperCase();
        if (!brands[bKey]) brands[bKey] = [];
        brands[bKey].push(item);
      });

      /* Merge icon-series entries into their inspiration brand group */
      iconSeries.forEach(function (frag) {
        if (frag.cat !== sec.cat) return;
        var brandKey = frag.inspiration.brand.toUpperCase();
        /* Try to match an existing brand group (catalog brands are uppercase) */
        var existingKey = null;
        Object.keys(brands).forEach(function (b) {
          if (b.toUpperCase() === brandKey) existingKey = b;
        });
        var key = existingKey || brandKey;
        if (!brands[key]) brands[key] = [];
        brands[key].push({ _isIcon: true, _frag: frag });
      });

      /* Merge KV entries — KV overrides replace matching static entries */
      _kvEntries.forEach(function (entry) {
        var entryCat = entry.cat === 'original-blend' ? 'creacion-propia' : (entry.cat && entry.cat !== 'vency' ? entry.cat : 'disenador');
        if (entryCat !== sec.cat) return;
        var brandKey = (entry.brand || '').trim().toUpperCase();
        var existingKey = null;
        Object.keys(brands).forEach(function (b) {
          if (b.toUpperCase() === brandKey) existingKey = b;
        });
        var key = existingKey || brandKey;
        if (!brands[key]) brands[key] = [];
        var eName = (entry.name || '').toLowerCase().trim();
        var matchIdx = -1;
        brands[key].forEach(function (item, i) {
          if (item._isIcon) return;
          var n = item._isKV
            ? (item._entry.name || '').toLowerCase().trim()
            : (item.name || '').toLowerCase().trim();
          if (n === eName) matchIdx = i;
        });
        if (matchIdx !== -1) {
          brands[key][matchIdx] = { _isKV: true, _entry: entry };
        } else {
          brands[key].push({ _isKV: true, _entry: entry });
        }
      });

      var brandNames = Object.keys(brands);
      if (!brandNames.length) return;

      var section = document.createElement('section');
      section.className = 'cat-section cat-section--' + sec.el;
      section.dataset.cat = sec.cat;

      var hdr = document.createElement('div');
      hdr.className = 'cat-section__header';
      hdr.innerHTML = '<h2 class="cat-section__title">' + sec.title + '</h2>'
        + (sec.desc ? '<p class="cat-section__desc">' + sec.desc + '</p>' : '');
      section.appendChild(hdr);

      brandNames.forEach(function (brand) {
        var group = document.createElement('div');
        group.className = 'cat-brand';
        group.dataset.brand = slug(brand);

        /* Skip the heading when the entry has no brand (avoids an empty <h3>) */
        if (brand) {
          var bName = document.createElement('h3');
          bName.className = 'cat-brand__name';
          bName.textContent = brand;
          group.appendChild(bName);
        }

        var list = document.createElement('ul');
        list.className = 'cat-brand__list';

        brands[brand].forEach(function (item, itemIdx) {
          var li = document.createElement('li');
          var isInv = sec.cat === 'ultra-nicho';

          /* ── KV-added entry (admin Catálogo tab) ── */
          if (item._isKV) {
            var kv = item._entry;
            if (_unavailable.has(kv.id)) return;
            var kvImg = kv.imageId
              ? '/api/catalog-image/' + kv.imageId
              : 'assets/images/_webp/default-bottle-400.webp';
            var kvName   = escHtml(kv.name);
            var kvBrand  = escHtml(kv.brand || '');
            var kvFullName = kvBrand ? kvBrand + ' \xb7 ' + kvName : kvName;
            var kvNotes  = (kv.notes || '').replace(/\s*,\s*/g, ' · ');

            li.id = kv.id;
            li.className = 'cat-entry';
            li.dataset.cat           = kv.cat === 'original-blend' ? 'creacion-propia' : (kv.cat || 'disenador');
            li.dataset.gender        = kv.gender || 'unisex';
            li.dataset.fragranceId   = kv.id;
            li.dataset.fragranceName = kvBrand ? kv.brand + ' · ' + kv.name : kv.name;
            li.dataset.fragranceCat  = kv.cat === 'original-blend' ? 'creacion-propia' : (kv.cat || 'disenador');
            li.dataset.fragranceImg  = kv.imageId ? '/api/catalog-image/' + kv.imageId : 'assets/images/default-bottle.jpg';
            li.dataset.fragranceNotes = kvNotes;
            li.dataset.fragranceInspo = kvBrand ? kvBrand + ' · ' + kvName : kvName;
            li.dataset.search = (kv.name + ' ' + (kv.brand || '') + ' ' + (kv.notes || '')).toLowerCase();
            li.dataset.ocasion = '';

            var kvRail = buildRail(kvFullName, kvName, isInv, sec.cat);
            var kvBadgeLabel = kv.badge === 'inspiracion-elevada' ? 'INSPIRACIÓN'
              : kv.badge === 'creacion-propia' ? 'CREACIÓN PROPIA'
              : kv.badge === 'inspirado-en' ? 'INSPIRADO EN'
              : sec.cat === 'creacion-propia' ? 'CREACIÓN PROPIA'
              : 'INSPIRACIÓN';
            li.innerHTML =
              '<button class="cat-entry__card cat-entry__see" type="button"' +
                ' aria-haspopup="dialog" aria-label="Ver ficha de ' + kvName + '">' +
                '<span class="cat-entry__img-wrap">' +
                  '<img class="cat-entry__img" src="' + kvImg + '" alt="' + kvName + '" loading="lazy"' +
                    ' onerror="this.onerror=null;this.src=\'assets/images/default-bottle.jpg\';">' +
                  (sec.cat !== 'vency' ? '<span class="cat-entry__img-badge">' + kvBadgeLabel + '</span>' : '') +
                '</span>' +
                '<span class="cat-entry__info">' +
                  '<span class="cat-entry__provenance">' + escHtml(sec.title.toUpperCase()) + '</span>' +
                  '<span class="cat-entry__name">' + kvName + '</span>' +
                  (kv.brand ? '<span class="cat-entry__inspo">' + kvBrand + '</span>' : '') +
                '</span>' +
              '</button>' +
              kvRail;

            li.style.setProperty('--entry-delay', (Math.min(itemIdx, 8) * 45) + 'ms');
            list.appendChild(li);
            return;
          }

          /* ── Icon-series entry ── */
          if (item._isIcon) {
            var frag = item._frag;
            var fname = escHtml(frag.inspiration.name);
            var thumbSrc = frag.image
              ? frag.image.replace(/^(.*\/)([^/]+)\.(?:png|jpe?g)$/i, '$1_webp/$2-400.webp')
              : 'assets/images/_webp/default-bottle-400.webp';
            var notes = frag.noteLabels.join(' · ');

            if (_unavailable.has(frag.id) || _archivedBase.has(frag.id)) return;

            li.id = frag.id;
            li.className = 'cat-entry cat-entry--icon';
            li.dataset.cat    = sec.cat;
            li.dataset.gender = frag.gender || 'unisex';
            li.dataset.fragranceId   = frag.id;
            li.dataset.fragranceName = frag.inspiration.name;
            li.dataset.fragranceCat  = 'vency';
            li.dataset.fragranceVencyCat = 'icon-series';
            li.dataset.fragranceImg  = frag.image || 'assets/images/default-bottle.jpg';
            li.dataset.fragranceInspo = escHtml(frag.inspiration.brand);
            li.dataset.fragranceNotes = notes;
            li.dataset.search = (frag.inspiration.name + ' ' + frag.name + ' ' + frag.inspiration.brand + ' ' + frag.notes.join(' ')).toLowerCase();
            li.dataset.ocasion = frag.ocasion.join(' ');

            var railHtmlIcon = buildRail(fname, fname, false, 'vency');
            li.innerHTML =
              '<button class="cat-entry__card cat-entry__see" type="button"' +
                ' aria-haspopup="dialog" aria-label="Ver ficha de ' + fname + '">' +
                '<span class="cat-entry__img-wrap">' +
                  '<img class="cat-entry__img" src="' + thumbSrc + '" ' + imgSrcset(thumbSrc) + ' alt="' + fname + '" ' + imgLoadAttrs() +
                    ' onerror="this.onerror=null;this.src=\'assets/images/default-bottle.jpg\';">' +
                  '<span class="cat-entry__img-badge">INSPIRACIÓN</span>' +
                '</span>' +
                '<span class="cat-entry__info">' +
                  '<span class="cat-entry__provenance">ICON SERIES</span>' +
                  '<span class="cat-entry__name">' + fname + '</span>' +
                  '<span class="cat-entry__inspo">' + escHtml(frag.inspiration.brand) + '</span>' +
                '</span>' +
              '</button>' +
              railHtmlIcon;

            li.style.setProperty('--entry-delay', (Math.min(itemIdx, 8) * 45) + 'ms');
            list.appendChild(li);
            return;
          }

          /* ── Regular catalog entry ── */
          li.className = 'cat-entry';
          li.dataset.cat    = item.cat;
          li.dataset.gender = item.gender;

          var interp = item.vencyInterpretation;
          var genderLabel = {mujer:'Mujer',hombre:'Hombre',unisex:'Unisex'}[item.gender] || item.gender;

          var displayName  = interp ? interp.name : item.name;
          var fragranceName = interp ? escHtml(interp.name) : escHtml(item.brand) + ' · ' + escHtml(item.name);

          li.id = interp ? interp.id : slug(item.brand + '-' + item.name);
          li.dataset.fragranceId   = li.id;
          li.dataset.fragranceName = interp ? interp.name : item.brand + ' · ' + item.name;
          li.dataset.fragranceCat  = sec.cat;
          li.dataset.fragranceInspo = escHtml(item.name) + ' · ' + escHtml(item.brand);
          var rawNotes = item.notes || '';
          var dotIdx   = rawNotes.indexOf('. ');
          li.dataset.fragranceNotes  = dotIdx !== -1 ? rawNotes.slice(0, dotIdx) : rawNotes;
          li.dataset.fragrancePhrase = dotIdx !== -1 ? rawNotes.slice(dotIdx + 2) : '';
          li.dataset.fragranceImg = item.image || 'assets/images/default-bottle.jpg';
          var extThumbSrc = item.image
            || (interp
              ? 'assets/images/inspirations/_webp/' + interp.id + '-400.webp'
              : 'assets/images/_webp/default-bottle-400.webp');
          li.dataset.search        = (item.name + ' ' + item.brand + (interp ? ' ' + interp.name : '')).toLowerCase();

          if (!!item.soldOut || isItemSoldOut(li.dataset.fragranceId)) return;
          var railHtml = buildRail(fragranceName, escHtml(item.name), isInv, sec.cat);

          li.innerHTML =
            '<button class="cat-entry__card cat-entry__see" type="button"' +
              ' aria-haspopup="dialog" aria-label="Ver ficha de ' + escHtml(displayName) + '">' +
              '<span class="cat-entry__img-wrap">' +
                '<img class="cat-entry__img" src="' + extThumbSrc + '" ' + imgSrcset(extThumbSrc) + ' alt="' + escHtml(displayName) + '" ' + imgLoadAttrs() +
                  ' onerror="this.onerror=null;this.src=\'assets/images/default-bottle.jpg\';">' +
                '<span class="cat-entry__img-badge">INSPIRACIÓN</span>' +
              '</span>' +
              '<span class="cat-entry__info">' +
                '<span class="cat-entry__provenance">' + escHtml(sec.title.toUpperCase()) + '</span>' +
                '<span class="cat-entry__name">' + escHtml(displayName) + '</span>' +
                (interp
                  ? '<span class="cat-entry__inspo">' + escHtml(item.name) + ' · ' + escHtml(item.brand) + '</span>'
                  : '') +
              '</span>' +
            '</button>' +
            railHtml;

          li.style.setProperty('--entry-delay', (Math.min(itemIdx, 8) * 45) + 'ms');
          list.appendChild(li);
        });

        group.appendChild(list);
        section.appendChild(group);
      });

      container.appendChild(section);
    });
  }

  function updateExternalSectionVisibility() {
    document.querySelectorAll('.cat-section:not(.cat-section--vency)').forEach(function (sec) {
      var secCat   = sec.dataset.cat;
      var catMatch = (filters.cat === 'todos' || filters.cat === secCat);
      var secTotal = 0;
      sec.querySelectorAll('.cat-brand').forEach(function (brand) {
        var brandVisible = 0;
        brand.querySelectorAll('.cat-entry').forEach(function (e) {
          if (!e.classList.contains('cat-entry--hidden')) { brandVisible++; secTotal++; }
        });
        brand.classList.toggle('cat-brand--hidden', brandVisible === 0 || !catMatch);
      });
      sec.style.display = (catMatch && secTotal > 0) ? '' : 'none';
    });
  }

  /* ── Cached DOM references ──────────────────────────── */
  var catSectionNodes = null;
  function getCatSections() {
    if (!catSectionNodes) {
      catSectionNodes = document.querySelectorAll('.cat-section');
    }
    return catSectionNodes;
  }

  /* ── Filter + render ─────────────────────────────────── */
  function liqMatch(entry) { return filters.liq === 'todos' || !!window.VencyPrecio.liq(entry.id); }

  function render() {
    var sections = getCatSections();
    // ponytail: no lazy reveal — all entries are already in DOM; pagination saved nothing.
    var entries = document.querySelectorAll('.cat-section:not(.cat-section--vency) .cat-entry');
    entries.forEach(function (entry) {
      var sec      = entry.closest('.cat-section');
      var secCat   = sec ? sec.dataset.cat : '';
      var catMatch = (filters.cat === 'todos' || filters.cat === secCat);
      var gMatch   = (filters.gender === 'todos' || entry.dataset.gender === filters.gender);
      var qMatch   = !filters.q || entry.dataset.search.indexOf(filters.q) !== -1;
      var show = catMatch && gMatch && qMatch && liqMatch(entry);
      entry.classList.toggle('cat-entry--hidden', !show);
      if (show) entry.classList.add('is-in');
    });
    updateExternalSectionVisibility();

    /* === Vency originals === */
    var vencySection = sections.length ? document.querySelector('.cat-section--vency') : null;
    var vencyVisible = 0;
    (document.querySelectorAll('#vency-compact-entries .cat-entry--vency[data-search]') || []).forEach(function (entry) {
      var catMatch     = (filters.cat === 'todos' || filters.cat === 'vency');
      var qMatch       = !filters.q || entry.dataset.search.indexOf(filters.q) !== -1;
      var ocasionMatch = (filters.ocasion === 'todos' ||
        (entry.dataset.ocasion && entry.dataset.ocasion.indexOf(filters.ocasion) !== -1));
      var show = catMatch && qMatch && ocasionMatch && liqMatch(entry);
      entry.style.display = show ? '' : 'none';
      if (show) vencyVisible++;
    });
    if (vencySection) vencySection.style.display = vencyVisible > 0 ? '' : 'none';

    /* === Count + empty === */
    var externalVisible = 0;
    for (var i = 0; i < entries.length; i++) {
      if (!entries[i].classList.contains('cat-entry--hidden')) externalVisible++;
    }
    var grandTotal = externalVisible + vencyVisible;
    if (countEl) countEl.textContent = grandTotal + (grandTotal === 1 ? ' fragancia' : ' fragancias');
    if (emptyEl) {
      emptyEl.classList.toggle('is-visible', grandTotal === 0);
      emptyEl.setAttribute('aria-hidden', String(grandTotal !== 0));
    }
  }


  /* ── Filter panel toggle ─────────────────────────────── */
  function wireFilterToggle() {
    var toggleBtn = document.querySelector('.js-filter-toggle');
    var panel     = document.getElementById('cat-filter-panel');
    if (!toggleBtn || !panel) return;

    if (location.search.indexOf('filter=1') !== -1) {
      panel.hidden = false;
      toggleBtn.setAttribute('aria-expanded', 'true');
    }

    toggleBtn.addEventListener('click', function () {
      var isOpen = !panel.hidden;
      panel.hidden = isOpen;
      toggleBtn.setAttribute('aria-expanded', String(!isOpen));
    });
  }

  function updateFilterBadge() {
    var badge     = document.querySelector('.js-filter-badge');
    var clearBtn  = document.querySelector('.js-filter-clear');
    var count = (filters.cat !== 'todos' ? 1 : 0)
              + (filters.gender !== 'todos' ? 1 : 0)
              + (filters.ocasion !== 'todos' ? 1 : 0)
              + (filters.vencyCat !== 'todos' ? 1 : 0)
              + (filters.liq !== 'todos' ? 1 : 0);
    if (badge)    { badge.textContent = count > 0 ? count : ''; badge.hidden = count === 0; }
    if (clearBtn) { clearBtn.hidden = count === 0; }
  }

  /* Al filtrar, las tarjetas que quedan a la vista entran en ola corta. */
  function olaTarjetas() {
    if (sinMov()) return;
    var n = 0, lista = document.querySelectorAll('.cat-entry:not(.cat-entry--hidden)');
    for (var i = 0; i < lista.length && n < 12; i++) {
      var r = lista[i].getBoundingClientRect();
      if (!enPantalla(r)) { if (n) break; continue; }
      lista[i].animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }],
        { duration: 480, delay: n++ * 30, easing: CURVA, fill: 'backwards' });
    }
  }

  function clearFilters() {
    filters.cat    = 'todos';
    filters.gender = 'todos';
    filters.ocasion = 'todos';
    filters.vencyCat = 'todos';
    filters.liq = 'todos';
    pintarBotonLiq();
    document.querySelectorAll('.cat-pill[data-filter]').forEach(function (p) {
      var active = p.dataset.value === 'todos';
      p.classList.toggle('is-active', active);
      p.setAttribute('aria-pressed', String(active));
    });
    updateFilterBadge();
    render();
    olaTarjetas();
  }

  /* Botón "Liquidación": un filtro más, a la vista, que solo existe mientras haya perfumes rebajados. */
  var liqBtn = document.querySelector('.js-filter-liq');
  function pintarBotonLiq() {
    if (!liqBtn) return;
    liqBtn.hidden = !document.querySelector('.cat-entry--liq') && filters.liq === 'todos';
    liqBtn.classList.toggle('is-active', filters.liq !== 'todos');
    liqBtn.setAttribute('aria-pressed', String(filters.liq !== 'todos'));
  }
  if (liqBtn) liqBtn.addEventListener('click', function () {
    filters.liq = filters.liq === 'todos' ? 'si' : 'todos';
    pintarBotonLiq();
    updateFilterBadge();
    render();
    olaTarjetas();
  });

  function wireClearBtn() {
    var btn = document.querySelector('.js-filter-clear');
    if (btn) btn.addEventListener('click', clearFilters);
  }

  /* ── Wire filter pills ───────────────────────────────── */
  function wirePills() {
    var panel     = document.getElementById('cat-filter-panel');
    var toggleBtn = document.querySelector('.js-filter-toggle');

    document.querySelectorAll('.cat-pill[data-filter]').forEach(function (pill) {
      pill.addEventListener('click', function () {
        var dim = pill.dataset.filter;
        var val = pill.dataset.value;
        filters[dim] = val;
        document.querySelectorAll('.cat-pill[data-filter="' + dim + '"]').forEach(function (p) {
          var active = p.dataset.value === val;
          p.classList.toggle('is-active', active);
          p.setAttribute('aria-pressed', String(active));
        });
        updateFilterBadge();
        render();
        olaTarjetas();
      });
    });
  }

  /* ── Wire search ─────────────────────────────────────── */
  function wireSearch() {
    var input = document.getElementById('cat-search');
    if (!input) return;
    input.addEventListener('input', debounce(function () {
      filters.q = input.value.trim().toLowerCase();
      render();
    }, 200));
  }

/* ── Format journey (URL param ?fmt=decant|30ml|100ml) ── */
  var fmtMatch = location.search.match(/[?&]fmt=(decant|30ml|100ml)(?:&|$)/);
  if (fmtMatch) document.body.classList.add('fmt--' + fmtMatch[1]);

  /* Sync filter pills to initial URL-param state */
  function syncPillsToFilters() {
    Object.keys(filters).forEach(function (dim) {
      var val = filters[dim];
      document.querySelectorAll('.cat-pill[data-filter="' + dim + '"]').forEach(function (p) {
        var active = p.dataset.value === val;
        p.classList.toggle('is-active', active);
        p.setAttribute('aria-pressed', String(active));
      });
    });
  }

  /* ── Etiquetas del admin (Liquidación / Nuevo / temporada) ─────────── */
  // Una sola pasada después de pintar: cubre todas las rutas de tarjeta
  // (originales, íconos, aprobadas por clientes, diseñador/nicho).
  function applyTags() {
    var names = { verano: 'Verano', invierno: 'Invierno', todo: 'Todo el año' };
    document.querySelectorAll('li.cat-entry[id]').forEach(function (li) {
      var tg = _tags[li.id] || {};
      var liq = window.VencyPrecio.liq(li.id);
      var desc = window.VencyPrecio.desc(li.id);
      // Un descuento en toda la tienda se anuncia una vez, arriba; en la tarjeta basta el precio.
      var franja = desc && (desc.nombre === 'Liquidación' || desc.ids);
      var imgWrap = li.querySelector('.cat-entry__img-wrap');
      var info = li.querySelector('.cat-entry__info');
      if (!imgWrap || !info || li.querySelector('.cat-entry__tags, .cat-entry__season')) return;
      // Descuento y "Nuevo": franja sobre la foto. Precio rebajado y temporada: línea debajo del nombre.
      if (franja || tg.nuevo) {
        var wrap = document.createElement('span');
        wrap.className = 'cat-entry__tags';
        wrap.innerHTML = (franja ? '<span class="cat-entry__tag cat-entry__tag--liq">' + escHtml(desc.nombre) + ' −' + desc.pct + '%</span>' : '') +
          (tg.nuevo ? '<span class="cat-entry__tag">Nuevo</span>' : '');
        imgWrap.appendChild(wrap);
      }
      if (liq) li.classList.add('cat-entry--liq');
      if (franja) li.classList.add('cat-entry--franja');
      if (desc) {
        var precio = document.createElement('span');
        precio.className = 'cat-entry__precio';
        precio.innerHTML = 'Decant ' + window.VencyPrecio.html(li.id, 'decant', li.dataset.fragranceCat);
        info.appendChild(precio);
      }
      if (tg.temporada) {
        var season = document.createElement('span');
        season.className = 'cat-entry__season';
        season.textContent = names[tg.temporada];
        info.appendChild(season);
      }
    });
    pintarBotonLiq();
    pintarCampanas();
  }

  /* Una línea por campaña vigente, bajo el título del catálogo. */
  function pintarCampanas() {
    var caja = document.querySelector('.js-cat-campanas');
    if (!caja) return;
    var donde = { todo: 'en toda la tienda', verano: 'en perfumes de verano', invierno: 'en perfumes de invierno' };
    var P = window.VencyPrecio, lista = P.campanas().concat(P.codigo() || []);
    caja.innerHTML = lista.map(function (c) {
      return '<p class="cat-campana"><strong>' + escHtml(c.nombre) + '</strong> ' + c.pct + '% ' + donde[c.ambito] +
        (c.codigo ? ' con el código ' + escHtml(c.codigo) : '') + ', hasta el ' + P.fecha(c.hasta) + '. No se suma a otros descuentos ni al set de 3.</p>';
    }).join('');
    caja.hidden = !lista.length;
  }

  /* ── Init ────────────────────────────────────────────── */
  function initCatalog() {
    buildVencySection();
    buildSections();
    syncPillsToFilters();
    wireFilterToggle();
    wirePills();
    wireClearBtn();
    wireSearch();
    render();
  }

  // Expose rebuild so catalog-request.js can merge dynamic entries after the fact
  window.__vencyRebuildCatalog = function () {
    catalog = window.VENCY_FULL_CATALOG || [];
    buildSections();
    render();
    applyTags();
  };

  var _archivedBase = new Set();
  var _tags = {};
  Promise.all([
    fetch('/api/availability').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    fetch('/api/catalog-request').then(function (r) { return r.json(); }).catch(function () { return []; }),
    fetch('/api/catalog-archive').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    fetch('/api/inventory').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    fetch('/api/catalog-tags').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    fetch('/api/catalog-reviews').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    window.VencyPrecio.listo
  ]).then(function (results) {
    _unavailable  = new Set((results[0].unavailable) || []);
    _kvEntries    = Array.isArray(results[1]) ? results[1] : [];
    _archivedBase = new Set((results[2].archived) || []);
    (results[2].deleted || []).forEach(function (id) { _archivedBase.add(id); });
    _inventory    = (results[3] && results[3].inventory) || {};
    _tags         = (results[4] && results[4].tags) || {};
    _reviews      = (results[5] && results[5].reviews) || {};
    initCatalog();
    applyTags();
    updateFilterBadge();

    // Hash navigation from quiz or external links — MUST run after
    // initCatalog() so the DOM is already populated with <li id="…">.
    if (location.hash) {
      (function () {
        var el = document.getElementById(location.hash.slice(1));
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        var seeBtn = el.querySelector('.cat-entry__see');
        if (seeBtn) seeBtn.click();
      })();
    }
  });

  // Gentle polling: refresh availability every 45s so items the admin
  // marks unavailable mid-session are caught before checkout.
  setInterval(function () {
    fetch('/api/availability').then(function (r) { return r.json(); }).then(function (data) {
      var fresh = new Set(data.unavailable || []);
      var oldSize = _unavailable.size;
      _unavailable = fresh;
      if (fresh.size <= oldSize) return;
      // Some items became unavailable — check if any are in the current cart
      var cart;
      try { cart = JSON.parse(localStorage.getItem('vency_cart_v1')); } catch (e) {}
      if (!cart) return;
      var hit = [];
      (cart.selection || []).forEach(function (s) { if (fresh.has(s.id)) hit.push(s.name); });
      (cart.bottles || []).forEach(function (b) { if (fresh.has(b.id)) hit.push(b.name); });
        if (hit.length > 0) {
        alert('Estos perfumes ya no est\u00e1n disponibles:\n' + hit.join('\n') + '\n\nQu\u00edtalos del carrito para continuar.');
        try { window.dispatchEvent(new Event('storage')); } catch (e) {}
      }
    }).catch(function () {});
  }, 45000);

  // Wire card clicks → open the format modal. (Was previously inside
  // wireFragPanel, which got stripped in the dead-code cleanup. The
  // modal driver itself is at the top of this file.)
  /* Preload 800px as cards scroll into view — so upgrade is instant by tap time. */
  if ('IntersectionObserver' in window) {
    var _preloadObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        preload800(entry.target.dataset.fragranceImg || '');
        _preloadObserver.unobserve(entry.target);
      });
    }, { rootMargin: '300px' });
    document.querySelectorAll('[data-fragrance-img]').forEach(function (el) {
      _preloadObserver.observe(el);
    });
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.cat-entry__see');
    if (!btn) return;
    var card = btn.closest('[data-fragrance-id]');
    if (card) {
      var etiqueta = card.querySelector('.cat-entry__img-badge');
      /* card.dataset.cat / .gender carry the real tier (nicho/disenador/
         ultra-nicho/creación propia) and gender for EVERY catalog card —
         icon-series and regular external-brand interpretations alike —
         set by buildSections(). That's what picks the 100ml bottle photo,
         so every nicho/disenador fragrance gets it, not just Vency's own
         Icon Series originals. */
      openFmtModal({
        id:       card.dataset.fragranceId,
        name:     card.dataset.fragranceName,
        cat:      card.dataset.fragranceCat || 'vency',
        image:    card.dataset.fragranceImg,
        href:     card.dataset.fragranceHref || null,
        inspo:    card.dataset.fragranceInspo || null,
        notes:    card.dataset.fragranceNotes || '',
        phrase:   card.dataset.fragrancePhrase || '',
        gender:   card.dataset.gender || null,
        vencyCat: card.dataset.cat || null,
        etiqueta: etiqueta ? etiqueta.textContent.trim() : ''
      }, e.isTrusted ? btn.querySelector('.cat-entry__img') : null); /* abierta por enlace (#id): la página aún se está moviendo */
    }
  });



})();

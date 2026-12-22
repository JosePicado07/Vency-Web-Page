(function () {
  'use strict';

  var overlay = document.querySelector('.js-quiz-overlay');
  var modal   = overlay && overlay.querySelector('.js-quiz-modal');
  if (!overlay || !modal) return;
  var bodyEl = modal.querySelector('.js-quiz-body');
  if (!bodyEl) return;

  var currentStep = 0;
  var answers     = {};

  var QUESTIONS = [
    {
      q: '¿Qué sensación querés que tu fragancia te transmita?',
      options: [
        { value: 'fresco',   label: 'Energía y frescura',    desc: 'Cítricos, verdes, acuáticos' },
        { value: 'calido',   label: 'Calidez y confort',     desc: 'Vainilla, ámbar, especias' },
        { value: 'elegante', label: 'Elegancia y misterio',  desc: 'Maderas, cuero, incienso' },
        { value: 'delicado', label: 'Delicadeza y suavidad', desc: 'Florales, atalcados, suaves' },
      ]
    },
    {
      q: '¿Qué tipo de notas te atraen más?',
      options: [
        { value: 'citrico',   label: 'Cítricos',  desc: 'Limón, naranja, bergamota, pomelo' },
        { value: 'floral',    label: 'Flores',    desc: 'Rosa, jazmín, lavanda, lirio' },
        { value: 'especiado', label: 'Especias',  desc: 'Canela, cardamomo, pimienta, azafrán' },
        { value: 'amaderado', label: 'Maderas',   desc: 'Sándalo, cedro, oud, pachulí' },
      ]
    },
    {
      q: '¿En qué momento pensás usar la fragancia?',
      options: [
        { value: 'dia',       label: 'De día',               desc: 'Para el trabajo, el día a día' },
        { value: 'noche',     label: 'De noche',             desc: 'Salidas, cenas, eventos' },
        { value: 'cualquier', label: 'Cualquier momento',    desc: 'Una fragancia versátil' },
        { value: 'especial',  label: 'Ocasiones especiales', desc: 'Algo único y memorable' },
      ]
    },
    {
      q: '¿Qué intensidad preferís?',
      options: [
        { value: 'sutil',    label: 'Sutil y cercana',        desc: 'Que se note al abrazar' },
        { value: 'moderada', label: 'Moderada',               desc: 'Que se note al saludar' },
        { value: 'fuerte',   label: 'Fuerte y con presencia', desc: 'Que se note al entrar' },
      ]
    },
  ];

  // Weighted scoring: each answer value contributes points to one or more profiles.
  // Only Q1 values matched RESULTS keys before — Q2-Q4 were silently ignored.
  var SCORES = {
    // Q1 — sensation
    fresco:    { fresco: 3 },
    calido:    { calido: 3 },
    elegante:  { elegante: 3 },
    delicado:  { delicado: 3 },
    // Q2 — notes
    citrico:   { fresco: 3, delicado: 1 },
    floral:    { delicado: 3, fresco: 1 },
    especiado: { calido: 2, elegante: 2 },
    amaderado: { elegante: 3, calido: 1 },
    // Q3 — moment
    dia:       { fresco: 2, delicado: 1 },
    noche:     { elegante: 2, calido: 2 },
    cualquier: { fresco: 1, calido: 1 },
    especial:  { elegante: 2, calido: 1 },
    // Q4 — intensity
    sutil:     { delicado: 2, fresco: 1 },
    moderada:  { fresco: 1, delicado: 1, calido: 1 },
    fuerte:    { elegante: 2, calido: 2 },
  };

  var RESULTS = {
    fresco: {
      title: 'Perfil Fresco y Vibrante',
      desc: 'Preferís fragancias limpias, energéticas y revitalizantes. Las notas cítricas, acuáticas y verdes son tu estilo. Ideales para climas cálidos y uso diurno.',
      familias: 'Cítrica · Fresca · Aromática',
      recs: ['citrus-enigma', 'citrus-melody', 'citrus-nirvana', 'fresh-coast', 'fresh-signature', 'luminous-dream', 'smoky-mandarin', 'aurum-mirage']
    },
    calido: {
      title: 'Perfil Cálido y Envolvente',
      desc: 'Te atraen las fragancias dulces, cremosas y reconfortantes. Vainilla, ámbar, especias y gourmand te definen. Perfectas para la noche y climas frescos.',
      familias: 'Oriental · Gourmand · Especiada',
      recs: ['after-effect', 'fireside-memory', 'apple-whisper', 'last-light', 'vanille-skin', 'silver-veil', 'golden-heritage', 'jagger-index', 'phantom-ratio', 'aurum-mirage', 'queen-essence']
    },
    elegante: {
      title: 'Perfil Sofisticado y Enigmático',
      desc: 'Buscás profundidad, carácter y distinción. Las maderas nobles, el cuero, el incienso y el oud son tu territorio. Fragancias con personalidad y estela.',
      familias: 'Amaderada · Oriental · Cuero',
      recs: ['dark-sinner', 'exotic-contrast', 'sacred-oud', 'santal-code', 'nomad-ritual', 'smoky-mandarin', 'phantom-ratio']
    },
    delicado: {
      title: 'Perfil Floral y Refinado',
      desc: 'Las flores te hablan. Preferís composiciones elegantes y suaves. Rosas, jazmines y pétalos suaves son tus aliados olfativos.',
      familias: 'Floral · Atalcada · Verde',
      recs: ['rose-desire', 'dream-trap', 'vency-rouge', 'cherry-desire', 'queen-essence', 'rouge-elixir', 'santal-embrace', 'infusion-carmesi', 'aurum-mirage', 'vanille-skin']
    },
  };

  var BACK_ICON = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7"/></svg>';

  function getResult() {
    var totals = { fresco: 0, calido: 0, elegante: 0, delicado: 0 };
    Object.keys(answers).forEach(function (step) {
      var pts = SCORES[answers[step]] || {};
      Object.keys(pts).forEach(function (profile) {
        totals[profile] += pts[profile];
      });
    });
    var top = 'fresco', max = -1;
    Object.keys(totals).forEach(function (p) {
      if (totals[p] > max) { max = totals[p]; top = p; }
    });
    return RESULTS[top];
  }

  // Ids the shop does not sell right now (archived, deleted or sold out).
  // The quiz only recommends what is active, so a failed lookup means NO
  // recommendations (null), never a possibly-archived one.
  var blockedP = null;
  function loadBlocked() {
    if (blockedP) return blockedP;
    function j(url) { return fetch(url).then(function (r) { if (!r.ok) throw 0; return r.json(); }); }
    blockedP = Promise.all([j('/api/catalog-archive'), j('/api/availability')]).then(function (r) {
      return new Set([].concat(r[0].archived || [], r[0].deleted || [], r[1].unavailable || []));
    }).catch(function () { blockedP = null; return null; });
    return blockedP;
  }

  function getRecFrags(ids, blocked) {
    var catalog = window.VENCY_CATALOG || [];
    var out = [];
    if (!blocked) return out;
    ids.forEach(function (id) {
      if (blocked.has(id)) return;
      for (var i = 0; i < catalog.length; i++) {
        if (catalog[i].id === id) { out.push(catalog[i]); break; }
      }
    });
    return out;
  }

  var esc = window.escHtml;

  var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function transitionStep(fn) {
    if (reducedMotion) { fn(); return; }
    bodyEl.classList.add('is-exit');
    setTimeout(function () {
      bodyEl.classList.remove('is-exit');
      bodyEl.classList.add('is-enter');
      fn();
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          bodyEl.classList.remove('is-enter');
        });
      });
    }, 180);
  }

  function renderStep() {
    if (currentStep >= QUESTIONS.length) { showResult(); return; }
    var q = QUESTIONS[currentStep];

    var backHtml = currentStep > 0
      ? '<button class="quiz-back js-quiz-back" type="button" aria-label="Pregunta anterior">'
          + BACK_ICON + ' Anterior'
        + '</button>'
      : '';

    var optHtml = '';
    q.options.forEach(function (opt) {
      optHtml +=
        '<button class="quiz-option js-quiz-opt" type="button" data-value="' + opt.value + '">'
          + '<span class="quiz-option__dot" aria-hidden="true"></span>'
          + '<span class="quiz-option__text">'
            + '<span class="quiz-option__label">' + esc(opt.label) + '</span>'
            + '<span class="quiz-option__desc">' + esc(opt.desc) + '</span>'
          + '</span>'
        + '</button>';
    });

    bodyEl.innerHTML =
      '<div class="quiz-step">'
        + backHtml
        + '<p class="quiz-counter">PASO ' + (currentStep + 1) + ' · ' + QUESTIONS.length + '</p>'
        + '<h3 class="quiz-question">' + esc(q.q) + '</h3>'
        + '<div class="quiz-options" role="group" aria-label="' + esc(q.q) + '">'
          + optHtml
        + '</div>'
      + '</div>';
  }

  function showResult() {
    loadBlocked().then(function (blocked) {
      if (currentStep < QUESTIONS.length) return; // restarted meanwhile
      renderResult(blocked);
    });
  }

  function renderResult(blocked) {
    var r    = getResult();
    var recs = getRecFrags(r.recs || [], blocked);

    var recsHtml = '';
    if (recs.length) {
      var items = recs.map(function (f) {
        var thumb = (f.image || '').replace(/^(.*\/)([^/]+)\.(?:png|jpe?g)$/i, '$1_webp/$2-400.webp');
        var displayName = (f.inspiration && f.inspiration.name) ? f.inspiration.name : f.name;
        return '<a href="catalogo.html#' + f.id + '" class="quiz-rec">'
          + '<img src="' + thumb + '" alt="' + esc(displayName) + '" class="quiz-rec__img" loading="lazy">'
          + '<span class="quiz-rec__name">' + esc(displayName) + '</span>'
        + '</a>';
      }).join('');
      recsHtml =
        '<div class="quiz-recs">'
          + '<p class="quiz-recs__label">Para vos</p>'
          + '<div class="quiz-recs__strip">' + items + '</div>'
        + '</div>';
    }

    bodyEl.innerHTML =
      '<div class="quiz-step quiz-step--result">'
        + '<p class="quiz-counter">Tu perfil olfativo</p>'
        + '<h3 class="quiz-result__title">' + esc(r.title) + '</h3>'
        + '<hr class="quiz-result__divider" aria-hidden="true">'
        + '<p class="quiz-result__desc">' + esc(r.desc) + '</p>'
        + '<p class="quiz-result__familias">' + esc(r.familias) + '</p>'
        + recsHtml
        + '<a href="catalogo.html" class="quiz-result__cta">Explorar en la tienda</a>'
        + '<button class="quiz-result__restart js-quiz-restart" type="button">Volver a empezar</button>'
      + '</div>';
  }

  var _scrollY = 0;

  function openQuiz() {
    currentStep = 0;
    answers = {};
    loadBlocked();
    overlay.classList.add('is-open');
    _scrollY = window.scrollY;
    document.body.style.cssText += ';overflow:hidden;position:fixed;top:-' + _scrollY + 'px;width:100%';
    renderStep();
    setTimeout(function () {
      var first = bodyEl.querySelector('.js-quiz-opt, .js-quiz-back');
      if (first) first.focus();
    }, 60);
  }

  function closeQuiz() {
    overlay.classList.remove('is-open');
    document.body.style.overflow = '';
    document.body.style.position = '';
    document.body.style.top      = '';
    document.body.style.width    = '';
    window.scrollTo(0, _scrollY);
    var trigger = document.querySelector('.js-quiz-trigger');
    if (trigger) trigger.focus();
  }

  if (location.hash === '#quiz') openQuiz();

  var trigger = document.querySelector('.js-quiz-trigger');
  if (trigger) trigger.addEventListener('click', function (e) { e.preventDefault(); openQuiz(); });

  var closeBtn = modal.querySelector('.js-quiz-close');
  if (closeBtn) closeBtn.addEventListener('click', closeQuiz);

  overlay.addEventListener('click', function (e) {
    if (e.target === overlay) closeQuiz();
  });

  function getFocusable(el) {
    return el.querySelectorAll('a[href], button, input, [tabindex]:not([tabindex="-1"])');
  }

  document.addEventListener('keydown', function (e) {
    if (!overlay.classList.contains('is-open')) return;
    if (e.key === 'Escape') { closeQuiz(); return; }
    if (e.key === 'Tab') {
      var focusable = getFocusable(modal);
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
  });

  modal.addEventListener('click', function (e) {
    var opt = e.target.closest('.js-quiz-opt');
    if (opt) {
      modal.querySelectorAll('.js-quiz-opt').forEach(function (o) {
        o.style.pointerEvents = 'none';
      });
      opt.classList.add('is-selected');
      answers[currentStep] = opt.dataset.value;
      setTimeout(function () {
        currentStep++;
        transitionStep(renderStep);
      }, 220);
      return;
    }

    var back = e.target.closest('.js-quiz-back');
    if (back && currentStep > 0) {
      currentStep--;
      transitionStep(renderStep);
      return;
    }

    var restart = e.target.closest('.js-quiz-restart');
    if (restart) {
      currentStep = 0;
      answers = {};
      transitionStep(renderStep);
    }
  });
})();

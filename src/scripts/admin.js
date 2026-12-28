(function () {
  'use strict';

  var EXEC_URL      = 'https://script.google.com/macros/s/AKfycbzWaJCz7Db-SG9a_RqeCyksJ92VndoAa-uXfJnEfqEfaMe45Xle48H-jsJg8Aj2lNLu/exec';
  var TOKEN_KEY     = 'vency_seller_token';
  var _P        = window.VENCY_PRICES;
  var P         = window.VencyPrecio;
  /* Un perfume fijo que el admin editó se vende en la web con otro id: ahí están sus descuentos. */
  var _webId    = {};
  function descDe(id)      { return P.desc(_webId[id] || id); }
  function notaDesc(id)    { return P.nota(_webId[id] || id); }
  function decantPrice(s)  { return P.rebajar(P.lista('decant', s.cat), descDe(s.id)); }
  function bottlePrice(b)  { return P.rebajar(b.lista, descDe(b.id)); }
  var B30_PRICE     = _P.b30;
  var B100_PRICE    = _P.b100;
  var CAL_GREEN = 50000;   /* ₡1.5M / 30 days — good day */
  var CAL_MILD  = 35000;   /* mid-point */
  var CAL_RED   = 20000;   /* ₡0.6M / 30 days — bad day */
  var PAGE_SIZE        = 12;
  var SALES_PREVIEW    = 5;
  var LOW_OIL_ML       = 30;
  var topFragranceName = null;
  var AVAIL_KEY = 'vency_avail_v1';
  function getAvailMap() { try { return JSON.parse(localStorage.getItem(AVAIL_KEY)) || {}; } catch(e) { return {}; } }
  function getAvail(id) { return getAvailMap()[id] !== false; }
  function setAvail(id, val) { var m = getAvailMap(); if (val) delete m[id]; else m[id] = false; localStorage.setItem(AVAIL_KEY, JSON.stringify(m)); }
  var CONC_PRESETS     = [
    { label: 'EDC',    pct: 3  },
    { label: 'EDT',    pct: 10 },
    { label: 'EDP',    pct: 20 },
    { label: 'Parfum', pct: 35 },
    { label: 'Extrait',pct: 40 }
  ];

  function computeCapacity(oil_ml, pct) {
    if (!pct || pct <= 0) return { decant: 0, ml30: 0, ml100: 0 };
    var f = pct / 100;
    return { decant: Math.floor(oil_ml / (f * 10)), ml30: Math.floor(oil_ml / (f * 30)), ml100: Math.floor(oil_ml / (f * 100)) };
  }

  function concLabel(pct) {
    if (pct <= 0)  return '';
    if (pct <= 3)  return 'Eau Fra\xeeche';
    if (pct <= 5)  return 'EDC';
    if (pct <= 15) return 'EDT';
    if (pct <= 20) return 'EDP';
    if (pct <= 40) return 'Parfum';
    return 'Extrait';
  }

  /* ── State ── */
  var selection          = [];   // [{ id, name, invKey }]
  var bottles            = [];   // [{ id, name, fmt, price, invKey }]
  var token              = '';
  var activeMonth        = new Date();
  activeMonth.setDate(1);
  activeMonth.setHours(0, 0, 0, 0);
  var activePeriod       = 'hoy';
  var activeMode         = 'vender';
  var catalog            = [];
  var filteredCatalog    = [];
  var activeFilter       = 'todos';
  var fragPage           = 0;
  var fragObserver       = null;
  var inventory          = {};
  var invFilteredCatalog = [];
  var invPage            = 0;
  var invObserver        = null;
  var _archivedBase      = new Set();
  var _deletedBase       = new Set();
  var _tags              = {};
  var _reviews           = {};
  var solAllItems        = [];
  var solFilteredList    = [];
  var solPage            = 0;
  var solObserver        = null;
  var showArchivedSol    = false;
  var _panelPrevFocus    = null;
  var _metricsInterval   = null;
  var _prevSelectedCell  = null;
  var calDailyTotals     = {};
  var selectedCalDay     = null;
  var allSales           = [];
  var monthSalesCache    = { month: null, sales: [] };

  /* ── DOM refs ── */
  var gate          = document.getElementById('js-gate');
  var gateForm      = document.getElementById('js-gate-form');
  var gateInput     = document.getElementById('js-gate-input');
  var gateBtn       = document.getElementById('js-gate-btn');
  var gateError     = document.getElementById('js-gate-error');
  var gateEye       = document.getElementById('js-gate-eye');
  var app           = document.getElementById('js-app');
  var metricsEl     = document.getElementById('js-metrics');
  var monthNavEl    = document.getElementById('js-month-nav');
  var monthPrevBtn  = document.getElementById('js-month-prev');
  var monthNextBtn  = document.getElementById('js-month-next');
  var monthLabelEl  = document.getElementById('js-month-label');
  var salesListEl      = document.getElementById('js-sales-list');
  var salesEmptyEl     = document.getElementById('js-sales-empty');
  var salesToggleBtn   = document.getElementById('js-sales-toggle');
  var salesToggleLblEl = document.getElementById('js-sales-toggle-label');
  var salesBodyEl      = document.getElementById('js-sales-body');
  var salesShowmoreBtn = document.getElementById('js-sales-showmore');
  var logoutBtn     = document.getElementById('js-logout');
  var installBtn    = document.getElementById('js-install');
  var searchInput   = document.getElementById('js-search');
  var fragList      = document.getElementById('js-frag-list');
  var fragSentinel  = document.getElementById('js-frag-sentinel');

  // Texto "a qué huele" de un perfume: el guardado en el admin, o si no hay, el borrador de stories-data.js.
  function storyOf(it) {
    return ((_tags[it.id] || {}).historia || (window.VENCY_STORIES || {})[it.id] || '').trim();
  }

  // Exportar / importar los textos "a qué huele" en Excel (.xlsx). También se importa CSV o JSON.
  // Importa solo las filas que cambiaron; conserva Nuevo/temporada; empareja por id (o marca+nombre).
  (function setupStoryExport() {
    var anchor = document.querySelector('.sol-show-archived-row'); /* pestaña Catálogo */
    if (!anchor || !anchor.parentNode) return;
    var excelP = null;
    function loadExcel() { /* ExcelJS pesa ~900 KB: solo se carga al exportar/importar */
      if (window.ExcelJS) return Promise.resolve();
      if (!excelP) excelP = new Promise(function (ok, fail) {
        var s = document.createElement('script');
        s.src = 'scripts/vendor/exceljs.min.js?v=1'; s.onload = ok; s.onerror = function () { excelP = null; fail(new Error('exceljs')); };
        document.head.appendChild(s);
      });
      return excelP;
    }
    function parseCsv(text) {
      text = text.replace(/^\uFEFF/, '');
      var first = text.split(/\r?\n/, 1)[0];
      var sep = [';', ',', '\t'].sort(function (a, b) { return first.split(b).length - first.split(a).length; })[0];
      var rows = [], row = [], cell = '', q = false, i, c;
      for (i = 0; i < text.length; i++) {
        c = text[i];
        if (q) {
          if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
        } else if (c === '"') q = true;
        else if (c === sep) { row.push(cell); cell = ''; }
        else if (c === '\n' || c === '\r') {
          if (c === '\r' && text[i + 1] === '\n') i++;
          row.push(cell); cell = ''; if (row.some(function (x) { return x.trim(); })) rows.push(row); row = [];
        } else cell += c;
      }
      row.push(cell); if (row.some(function (x) { return x.trim(); })) rows.push(row);
      return rows;
    }
    function rowsToList(rows) { /* filas (la primera es la cabecera) -> [{id, brand, name, texto}] */
      var head = rows.shift().map(function (h) { return String(h).trim().toLowerCase(); });
      var col = function (names) { for (var k = 0; k < names.length; k++) { var ix = head.indexOf(names[k]); if (ix >= 0) return ix; } return -1; };
      var ci = col(['id']), cb = col(['marca', 'brand']), cn = col(['nombre', 'name']), ct = col(['texto', 'texto_final']);
      if (ct < 0 || (ci < 0 && (cb < 0 || cn < 0))) throw new Error('columnas');
      return rows.map(function (r) {
        return { id: ci >= 0 ? r[ci] : '', brand: cb >= 0 ? r[cb] : '', name: cn >= 0 ? r[cn] : '', texto: r[ct] };
      });
    }
    function readFile(f) {
      if (/\.xlsx$/i.test(f.name)) {
        return loadExcel().then(function () { return f.arrayBuffer(); }).then(function (buf) {
          var wb = new window.ExcelJS.Workbook();
          return wb.xlsx.load(buf).then(function () {
            var ws = wb.worksheets[0], rows = [];
            ws.eachRow({ includeEmpty: false }, function (r) {
              var a = [];
              for (var c = 1; c <= ws.columnCount; c++) a.push(String(r.getCell(c).text || ''));
              rows.push(a);
            });
            return rowsToList(rows);
          });
        });
      }
      return f.text().then(function (txt) {
        if (/^\s*[\[{]/.test(txt)) { var l = JSON.parse(txt); if (!Array.isArray(l)) throw new Error('formato'); return l; }
        return rowsToList(parseCsv(txt));
      });
    }
    function prettyNotes(n) { /* "citrus,limon" -> "Citrus · Limon" (solo si vienen como lista simple) */
      n = String(n || '');
      if (!/^[\w\u00C0-\u017F\-]+(,[\w\u00C0-\u017F\-]+)*$/.test(n)) return n;
      return n.split(',').map(function (x) { x = x.replace(/-/g, ' '); return x.charAt(0).toUpperCase() + x.slice(1); }).join(' \u00B7 ');
    }
    function buildWorkbook() {
      var INK = 'FF1F2A24', CREAM = 'FFFAF6EC', LINE = 'FFE0DACB';
      var wb = new window.ExcelJS.Workbook();
      var ws = wb.addWorksheet('Textos', { views: [{ state: 'frozen', xSplit: 3, ySplit: 1, zoomScale: 110 }] });
      ws.columns = [
        { header: 'Revisado', key: 'rev', width: 11 }, { header: 'Marca', key: 'marca', width: 22 },
        { header: 'Nombre', key: 'nombre', width: 24 }, { header: 'Notas', key: 'notas', width: 34 },
        { header: 'Texto', key: 'texto', width: 70 }, { header: 'Letras', key: 'letras', width: 8 },
        { header: 'id', key: 'id', width: 22 }
      ];
      var items = solAllItems.slice().sort(function (a, b) {
        return ((a.brand || 'Vency') + ' ' + a.name).toLowerCase().localeCompare(((b.brand || 'Vency') + ' ' + b.name).toLowerCase());
      });
      items.forEach(function (it, i) {
        var n = i + 2;
        ws.addRow({ rev: '', marca: it.brand || 'Vency', nombre: it.name, notas: prettyNotes(it.notes), texto: storyOf(it), letras: { formula: 'LEN(E' + n + ')' }, id: it.id });
      });
      var last = items.length + 1;
      ws.getRow(1).height = 24;
      ws.getRow(1).eachCell(function (c, col) {
        c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INK } };
        c.alignment = { vertical: 'middle', horizontal: (col === 1 || col === 6) ? 'center' : 'left' };
      });
      for (var r = 2; r <= last; r++) {
        ws.getRow(r).eachCell({ includeEmpty: true }, function (c, col) {
          c.alignment = { wrapText: true, vertical: 'top', horizontal: (col === 1 || col === 6) ? 'center' : 'left' };
          c.border = { bottom: { style: 'thin', color: { argb: LINE } } };
          if (col === 2) c.font = { bold: true };
          if (col === 4) c.font = { size: 10, color: { argb: 'FF6B6B6B' } };
          if (col === 5) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CREAM } }; /* columna editable */
          if (col === 7) c.font = { size: 9, color: { argb: 'FFAAAAAA' } };
        });
        ws.getCell('A' + r).dataValidation = { type: 'list', allowBlank: true, formulae: ['"\u2713 Ok,\u270E Corregido"'] };
      }
      ws.autoFilter = 'A1:G' + last;
      ws.addConditionalFormatting({ ref: 'A2:A' + last, rules: [
        { type: 'expression', formulae: ['LEFT($A2,1)="\u2713"'], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFDDEFD9' } }, font: { color: { argb: 'FF2F6B2F' }, bold: true } } },
        { type: 'expression', formulae: ['LEFT($A2,1)="\u270E"'], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFF6E3C8' } }, font: { color: { argb: 'FF9C5B2E' }, bold: true } } }
      ] });
      ws.addConditionalFormatting({ ref: 'F2:F' + last, rules: [
        { type: 'cellIs', operator: 'greaterThan', formulae: ['600'], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFF8D0D0' } }, font: { color: { argb: 'FFB00020' }, bold: true } } }
      ] });
      var wi = wb.addWorksheet('C\u00F3mo usar');
      wi.getColumn(1).width = 100;
      [['Textos "a qu\u00E9 huele" \u00B7 Vency Atelier', 1], ['', 0],
       ['1. En la hoja "Textos", lee cada fila: Marca, Nombre y Notas te dicen de qu\u00E9 perfume es.', 0],
       ['2. La columna Texto (fondo crema) es lo que ve el cliente. Si est\u00E1 bien, d\u00E9jalo. Si no, escribe encima.', 0],
       ['3. En "Revisado" elige: \u2713 Ok (sin cambios) o \u270E Corregido (lo cambiaste). Sirve para llevar la cuenta.', 0],
       ['4. "Letras" cuenta los caracteres. M\u00E1ximo 600; si pasa, se pone en rojo y no se podr\u00E1 importar.', 0],
       ['5. No cambies la columna id (gris, al final): es la que usa el admin para saber de qu\u00E9 perfume es cada texto.', 0], ['', 0],
       ['Para subirlo al admin:', 1],
       ['Guarda el archivo como Excel (.xlsx) y, en el admin, pesta\u00F1a Cat\u00E1logo > Importar. Solo se guardan las filas que cambiaron.', 0]
      ].forEach(function (l, i) {
        var c = wi.getCell(i + 1, 1);
        c.value = l[0]; c.font = { bold: !!l[1], size: i === 0 ? 13 : 11, color: { argb: INK } }; c.alignment = { wrapText: true, vertical: 'top' };
      });
      return wb;
    }
    var exportBtn = document.createElement('button');
    exportBtn.type = 'button'; exportBtn.className = 'sol-btn sol-btn--edit'; exportBtn.textContent = 'Exportar Excel';
    exportBtn.addEventListener('click', function () {
      exportBtn.disabled = true;
      loadExcel().then(function () { return buildWorkbook().xlsx.writeBuffer(); }).then(function (buf) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        a.download = 'textos-a-que-huele.xlsx';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
        showToast('Exportados ' + solAllItems.length + ' perfumes');
      }).catch(function () { showToast('No se pudo generar el Excel. Int\u00E9ntalo de nuevo.', true); })
        .then(function () { exportBtn.disabled = false; });
    });
    var file = document.createElement('input');
    file.type = 'file'; file.accept = '.xlsx,.csv,.txt,.json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,application/json'; file.hidden = true;
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'sol-btn sol-btn--edit'; btn.textContent = 'Importar';
    btn.addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () {
      var f = file.files[0]; file.value = '';
      if (!f) return;
      readFile(f).then(function (list) {
        var byId = {}, byKey = {};
        solAllItems.forEach(function (it) {
          byId[it.id] = it;
          byKey[(it.brand || '').toLowerCase() + '|' + it.name.toLowerCase()] = it;
        });
        var todo = [], missing = 0, same = 0, empty = 0, tooLong = 0;
        list.forEach(function (e) {
          var it = byId[String(e.id || '').trim()] || byKey[String(e.brand || '').trim().toLowerCase() + '|' + String(e.name || '').trim().toLowerCase()];
          var texto = String(e.texto || '').trim();
          if (!it) { missing++; return; }
          if (!texto) { empty++; return; }
          if (texto.length > 600) { tooLong++; return; }
          if (texto === storyOf(it)) { same++; return; }
          todo.push({ id: it.id, texto: texto });
        });
        var resumen = 'sin cambios: ' + same + ', vac\u00EDos: ' + empty + ', m\u00E1s de 600 caracteres: ' + tooLong + ', sin coincidencia: ' + missing;
        if (!todo.length) { showToast('Nada que importar (' + resumen + ')', true); return; }
        if (!window.confirm('Se guardar\u00E1n ' + todo.length + ' textos cambiados (' + resumen + '). \u00BFContinuar?')) return;
        var done = 0, failed = 0;
        return todo.reduce(function (p, t) {
          return p.then(function () {
            var tg = _tags[t.id] || {};
            return fetch('/api/catalog-tags', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: t.id, nuevo: !!tg.nuevo, temporada: tg.temporada || '', historia: t.texto, tok: token })
            }).then(function (r) {
              if (!r.ok) { failed++; return; }
              _tags[t.id] = { nuevo: !!tg.nuevo, temporada: tg.temporada || '', historia: t.texto }; done++;
            }).catch(function () { failed++; });
          });
        }, Promise.resolve()).then(function () {
          showToast('Importados: ' + done + (failed ? ' \u00B7 con error: ' + failed : ''), !!failed);
          renderCatList(searchInput ? searchInput.value : '');
        });
      }).catch(function () { showToast('Archivo inv\u00E1lido (necesita columnas id o marca+nombre, y texto)', true); });
    });
    var bar = document.createElement('div');
    bar.className = 'sol-texts-bar';
    var info = document.createElement('div');
    info.className = 'sol-texts-bar__info';
    info.innerHTML = '<strong>Textos "a qu\u00E9 huele"</strong><span>Desc\u00E1rgalos todos en Excel, corr\u00EDgelos y s\u00FAbelos de nuevo. Solo se guardan los que cambiaron.</span>';
    var btns = document.createElement('div');
    btns.className = 'sol-texts-bar__btns';
    btns.appendChild(exportBtn); btns.appendChild(btn); btns.appendChild(file);
    bar.appendChild(info); bar.appendChild(btns);
    anchor.parentNode.insertBefore(bar, anchor);
  })();
  var invListEl     = document.getElementById('js-inv-list');
  var invSentinel   = document.getElementById('js-inv-sentinel');
  var invHintEl     = document.getElementById('js-inv-hint');
  var adminTrayEl   = document.getElementById('js-admin-tray');
  var traySlots     = document.getElementById('js-slots');
  var trayBottles   = document.getElementById('js-bottles-list');
  var totalEl       = document.getElementById('js-total');
  var openPanelBtn  = document.getElementById('js-open-panel');
  var adminPanelEl  = document.getElementById('js-admin-panel');
  var panelSheet    = document.getElementById('js-panel-sheet');
  var closePanelBtn = document.getElementById('js-close-panel');
  var panelSummary  = document.getElementById('js-panel-summary');
  var panelTotalEl  = document.getElementById('js-panel-total');
  var registerBtn   = document.getElementById('js-register');
  var noteEl        = document.getElementById('js-nota');
  var toastEl       = document.getElementById('js-toast');
  var modePanelVender       = document.getElementById('js-mode-vender');
  var modePanelInv          = document.getElementById('js-mode-inventario');
  var modePanelSolicitudes  = document.getElementById('js-mode-solicitudes');
  var solListEl             = document.getElementById('js-sol-list');
  var solSentinel           = document.getElementById('js-sol-sentinel');
  var solHintEl             = document.getElementById('js-sol-hint');
  var solEmptyEl            = document.getElementById('js-sol-empty');
  var showArchivedToggle    = document.getElementById('js-sol-show-archived');

  /* ── Helpers ── */
  var colones     = window.fmtCRC;
  var generateRef = window.generateRef;

  function decantTotal() {
    // Precio de set y liquidación: misma cuenta que la tienda
    return P.decants(selection.map(function (s) { return { id: _webId[s.id] || s.id, type: s.cat }; })).total;
  }

  function cartTotal() {
    return decantTotal() + bottles.reduce(function (s, b) { return s + bottlePrice(b); }, 0);
  }

  function canRegister() { return selection.length > 0 || bottles.length > 0; }

  function buildItems() {
    var items = [];
    if (selection.length === 3 && selection.every(function (s) { return (s.cat || 'vency') === (selection[0].cat || 'vency'); })) {
      var names = selection.map(function (s) {
        return s.name + notaDesc(s.id) + (s.pct ? ' (' + s.pct + '%)' : '');
      }).join(', ');
      items.push({ label: 'Set de 3 Decants (10 ml): ' + names, price: decantTotal() });
    } else {
      selection.forEach(function (s) {
        var c = s.pct ? ' \xb7 ' + concLabel(s.pct) + ' (' + s.pct + '%)' : '';
        items.push({ label: s.name + ' \xb7 Decant 10 ml' + notaDesc(s.id) + c, price: decantPrice(s) });
      });
    }
    bottles.forEach(function (b) {
      var c = b.pct ? ' \xb7 ' + concLabel(b.pct) + ' (' + b.pct + '%)' : '';
      items.push({ label: b.name + ' \xb7 Frasco ' + (b.fmt === '30ml' ? '30 ml' : '100 ml') + notaDesc(b.id) + c, price: bottlePrice(b) });
    });
    return items;
  }

  function formatMonthParam(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function formatMonthDisplay(d) {
    return d.toLocaleDateString('es-CR', { month: 'long', year: 'numeric' }).toUpperCase();
  }

  /* ── Sales calendar ── */

  function calGrade(total) {
    if (!total)             return 'empty';
    if (total >= CAL_GREEN) return 'hot';
    if (total >= CAL_MILD)  return 'warm';
    if (total >= CAL_RED)   return 'mild';
    return 'cold';
  }

  function calShort(n) {
    if (n >= 1000000) return '₡' + (n / 1000000).toFixed(1) + 'M';
    if (n >= 1000)    return '₡' + Math.round(n / 1000) + 'k';
    return '₡' + n;
  }

  function renderCalendar() {
    var calEl = document.getElementById('js-admin-cal');
    if (!calEl) return;

    var y   = activeMonth.getFullYear();
    var m   = activeMonth.getMonth();
    var now = new Date();

    var firstDow    = new Date(y, m, 1).getDay();
    var daysInMonth = new Date(y, m + 1, 0).getDate();

    function p2(n) { return n < 10 ? '0' + n : '' + n; }

    var DAY_HDR = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
    var calCollapsed = localStorage.getItem('vency_cal_collapsed') === '1';
    var html = '<button class="admin-cal__toggle js-cal-toggle" type="button" aria-expanded="' + !calCollapsed + '">'
      + '<span class="label">VENTAS POR DÍA</span>'
      + '<span class="admin-cal__scale">'
      + '<span class="admin-cal__pip admin-cal__pip--cold"></span>₡20k bajo'
      + '&ensp;<span class="admin-cal__pip admin-cal__pip--hot"></span>₡50k alto'
      + '</span>'
      + '<svg class="admin-cal__chevron" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3,5 7,9 11,5"/></svg>'
      + '</button>';

    html += '<div class="admin-cal__body"' + (calCollapsed ? ' hidden' : '') + '>';
    html += '<div class="admin-cal__grid" role="grid" aria-label="Ventas ' + formatMonthDisplay(activeMonth) + '">';

    DAY_HDR.forEach(function (d) {
      html += '<div class="admin-cal__hdr" role="columnheader">' + d + '</div>';
    });

    for (var f = 0; f < firstDow; f++) {
      html += '<div class="admin-cal__cell admin-cal__cell--filler" role="gridcell" aria-hidden="true"></div>';
    }

    for (var day = 1; day <= daysInMonth; day++) {
      var dk       = y + '-' + p2(m + 1) + '-' + p2(day);
      var total    = calDailyTotals[dk] || 0;
      var isFuture = new Date(y, m, day) > now;
      var isToday  = now.getFullYear() === y && now.getMonth() === m && now.getDate() === day;
      var grade    = isFuture ? 'future' : calGrade(total);
      var isSelected = selectedCalDay === dk;
      var cls = 'admin-cal__cell admin-cal__cell--' + grade
              + (isToday    ? ' admin-cal__cell--today'    : '')
              + (isSelected ? ' admin-cal__cell--selected' : '');
      var amtHtml  = (total > 0 && !isFuture) ? '<span class="admin-cal__amt">' + calShort(total) + '</span>' : '';
      html += '<div class="' + cls + '" role="gridcell" data-date="' + dk + '" aria-label="' + day
            + (total ? ' ' + colones(total) : ' sin ventas') + '">'
            + '<span class="admin-cal__day">' + day + '</span>'
            + amtHtml
            + '</div>';
    }

    html += '</div></div>'; /* close grid + body */
    calEl.innerHTML = html;
    calEl.hidden = false;

    calEl.querySelector('.js-cal-toggle').addEventListener('click', function () {
      var body      = calEl.querySelector('.admin-cal__body');
      var collapsed = !body.hidden;
      body.hidden   = collapsed;
      this.setAttribute('aria-expanded', String(!collapsed));
      localStorage.setItem('vency_cal_collapsed', collapsed ? '1' : '0');
    });
  }

  function setupCalDayClick() {
    var calEl = document.getElementById('js-admin-cal');
    if (!calEl) return;
    calEl.addEventListener('click', function (e) {
      if (e.target.closest('.js-cal-toggle')) return;
      var cell = e.target.closest('[data-date]');
      if (!cell) return;
      var dk = cell.dataset.date;
      selectedCalDay = selectedCalDay === dk ? null : dk;
      if (_prevSelectedCell) _prevSelectedCell.classList.remove('admin-cal__cell--selected');
      if (selectedCalDay) { cell.classList.add('admin-cal__cell--selected'); _prevSelectedCell = cell; }
      else { _prevSelectedCell = null; }

      /* Deselect: restore current period's list */
      if (!selectedCalDay) {
        renderSalesList(allSales);
        return;
      }

      /* Open PEDIDOS immediately so scroll lands */
      salesBodyEl.hidden = false;
      salesBodyEl.getBoundingClientRect();
      salesBodyEl.classList.add('is-open');
      if (salesToggleBtn) {
        salesToggleBtn.setAttribute('aria-expanded', 'true');
        salesToggleBtn.classList.add('is-open');
      }
      if (salesToggleBtn) salesToggleBtn.scrollIntoView({ behavior: 'smooth', block: 'start' });

      /* Use cached month sales — instant if pre-warm already ran */
      var dk = selectedCalDay;
      if (monthSalesCache.month === activeMonth) {
        renderSalesList(monthSalesCache.sales.filter(function (s) { return s.fecha === dk; }));
      } else {
        fetch(EXEC_URL, {
          method: 'POST',
          body: JSON.stringify({ action: 'summary', token: token, period: 'mes', month: formatMonthParam(activeMonth) })
        })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          monthSalesCache = { month: activeMonth, sales: d.sales || [] };
          renderSalesList(monthSalesCache.sales.filter(function (s) { return s.fecha === dk; }));
        })
        .catch(function () {});
      }
    });
  }

  function filterSales() {
    if (!selectedCalDay) return allSales;
    return allSales.filter(function (s) { return s.fecha === selectedCalDay; });
  }

  function isLightColor(oklchStr) {
    var m = /oklch\(\s*([\d.]+)%/.exec(oklchStr || '');
    return m ? parseFloat(m[1]) > 55 : false;
  }

  /* ── Catalog builder ──
     Admin renders ~200 thumbnails, so prefer the 400-wide WebP variants
     generated by build-images.js (~5-15 KB each) over the source PNG (~1 MB).
     External entries inherit their image from vencyInterpretation when set;
     onerror in buildFragRow falls back to the default bottle. */
  function buildCatalog() {
    var toWebp400 = window.toWebp400;
    function keyFor(brand, name) { return (brand || '').toLowerCase() + '|' + name.toLowerCase(); }
    var vency = (window.VENCY_CATALOG || []).map(function (f) {
      var isIcon = f.category === 'icon-series' && f.inspiration;
      var n = isIcon ? f.inspiration.name : f.name;
      var b = isIcon ? f.inspiration.brand : '';
      return {
        _type: 'vency',
        id: f.id,
        name: n,
        brand: b,
        isIcon: isIcon,
        soldOut: !!f.soldOut,
        image: toWebp400(f.image),
        characterColor: f.characterColor || null,
        notes: f.notes || '',
        cat: (f.category === 'icon-series' && f.cat) ? f.cat : (f.category || ''),
        gender: f.gender || ''
      };
    });
    var ext = (window.VENCY_FULL_CATALOG || []).map(function (f) {
      var interpId = f.vencyInterpretation && f.vencyInterpretation.id;
      var img = interpId
        ? 'assets/images/inspirations/_webp/' + interpId + '-400.webp'
        : toWebp400(f.image);
      var slugify = window.slugify || function (s) { return s.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''); };
      var id = interpId || slugify((f.brand || '') + '-' + f.name);
      return {
        _type: 'decant',
        id: id,
        name: f.name,
        brand: f.brand || '',
        cat: f.cat,
        image: img,
        notes: f.notes || '',
        gender: f.gender || ''
      };
    });
    // Build index of static entries so KV overrides can patch image instead of being dropped
    var staticAll = vency.concat(ext).filter(function (f) { return !_deletedBase.has(f.id); });
    var staticIdx = {};
    staticAll.forEach(function (f, i) { staticIdx[keyFor(f.brand, f.name)] = i; });
    var newKv = [];
    _kvCatalogEntries.forEach(function (e) {
      var k = keyFor(e.brand || '', e.name);
      var idx = staticIdx[k];
      if (idx !== undefined) {
        _webId[staticAll[idx].id] = e.id;
        if (e.imageId) staticAll[idx].image = '/api/catalog-image/' + e.imageId;
      } else {
        newKv.push({
          _type: 'decant',
          _isKV: true,
          id: e.id,
          name: e.name,
          brand: e.brand || '',
          cat: e.cat || 'disenador',
          notes: e.notes || '',
          gender: e.gender || '',
          image: e.imageId ? '/api/catalog-image/' + e.imageId : 'assets/images/_webp/default-bottle-400.webp'
        });
      }
    });
    catalog = staticAll.concat(newKv);
  }

  function invKey(frag, fmt) {
    if (frag._type === 'vency') return frag.id + ':' + fmt;
    return (frag.brand || '') + '|' + frag.name + ':' + fmt;
  }

  function updateCatFilterCounts(el) {
    var counts = { todos: catalog.length, disenador: 0, nicho: 0, 'ultra-nicho': 0, 'creacion-propia': 0 };
    catalog.forEach(function (f) {
      var c = (f.cat === 'original-blend') ? 'creacion-propia' : f.cat;
      if (c && counts[c] !== undefined) counts[c]++;
      else if (c === 'creacion-propia') counts['creacion-propia']++;
    });
    el.querySelectorAll('.admin-cat-btn').forEach(function (btn) {
      var n = counts[btn.dataset.filter];
      if (n === undefined) return;
      var span = btn.querySelector('.admin-cat-count');
      if (!span) { span = document.createElement('span'); span.className = 'admin-cat-count'; btn.appendChild(span); }
      span.textContent = n;
    });
  }

  /* ── Token gate ── */
  function getToken()   { return localStorage.getItem(TOKEN_KEY) || ''; }
  function saveToken(t) { localStorage.setItem(TOKEN_KEY, t); }
  function clearToken() { localStorage.removeItem(TOKEN_KEY); }

  /* ── XSS sanitization — use shared escHtml from fragrance-data.js (escapes &<>"') ── */
  var escapeHtml_ = window.escHtml;

  function showGate() {
    gate.hidden = false;
    app.hidden  = true;
    app.classList.remove('is-visible');
    gateError.hidden    = true;
    gateInput.value     = '';
    gateBtn.disabled    = false;
    gateBtn.textContent = 'Entrar';
    setTimeout(function () { gateInput.focus(); }, 80);
  }

  function showApp(t) {
    token = t;
    gate.hidden = false;
    app.hidden  = false;
    gate.hidden = true;
    app.getBoundingClientRect();
    app.classList.add('is-visible');
    window.scrollTo(0, 0);
    setupPeriodTabs();
    setupModeTabs();
    monthNavEl.hidden = activePeriod !== 'mes';
    updateMonthNav();
    renderCalendar();
    setupCalDayClick();
    renderFragList('');
    renderInvList('');
    loadMetrics();
    loadInventory();
    _metricsInterval = setInterval(loadMetrics, 60000);
    if (salesToggleBtn) salesToggleBtn.addEventListener('click', toggleSalesSection);
    if (salesShowmoreBtn) salesShowmoreBtn.addEventListener('click', showAllSales);

    /* Category filter chips */
    var catFiltersEl = document.getElementById('js-cat-filters');
    if (catFiltersEl) {
      updateCatFilterCounts(catFiltersEl);
      catFiltersEl.addEventListener('click', function (e) {
        var btn = e.target.closest('.admin-cat-btn');
        if (!btn) return;
        activeFilter = btn.dataset.filter;
        catFiltersEl.querySelectorAll('.admin-cat-btn').forEach(function (b) {
          b.classList.toggle('admin-cat-btn--active', b === btn);
          b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
        });
        if (activeMode === 'vender') renderFragList(searchInput.value);
        else if (activeMode === 'solicitudes') {
          if (solHintEl.hidden) renderCatList(searchInput.value);
          // else: still loading — loadSolicitudes() will call renderCatList with activeFilter when done
        } else renderInvList(searchInput.value);
      });
    }

    if (salesListEl) salesListEl.addEventListener('click', function (e) {
      var moreBtn = e.target.closest('.sale-row__more');
      if (moreBtn) {
        var row = moreBtn.closest('.sale-row');
        var expanded = row.classList.toggle('is-expanded');
        moreBtn.textContent = expanded ? 'ver menos' : 'ver m\xe1s';
        return;
      }
      var confBtn   = e.target.closest('.sale-row__confirm');
      if (confBtn) { confirmSale(confBtn); return; }
      var cancelBtn = e.target.closest('.sale-row__cancel');
      if (cancelBtn) { cancelOrder(cancelBtn); return; }
      var abortBtn = e.target.closest('.sale-row__cancel-abort');
      if (abortBtn) abortCancel(abortBtn);
    });
  }

  function showGateError() {
    gateError.hidden = false;
    gateError.classList.remove('is-shaking');
    gateError.getBoundingClientRect();
    gateError.classList.add('is-shaking');
    gateError.addEventListener('animationend', function () {
      gateError.classList.remove('is-shaking');
    }, { once: true });
  }

  function validateToken(t, cb) {
    fetch(EXEC_URL, {
      method: 'POST',
      body: JSON.stringify({ action: 'summary', token: t, month: formatMonthParam(activeMonth) })
    })
    .then(function (r) { return r.text(); })
    .then(function (txt) {
      try {
        var d = JSON.parse(txt);
        cb(typeof d.today === 'number' || typeof d.month === 'number');
      } catch (e) { cb(false); }
    })
    .catch(function () { cb(false); });
  }

  gateForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var entered = gateInput.value.trim();
    if (!entered) return;
    gateError.hidden    = true;
    gateBtn.disabled    = true;
    gateBtn.textContent = 'Validando...';
    validateToken(entered, function (ok) {
      if (ok) { saveToken(entered); showApp(entered); }
      else {
        gateBtn.disabled    = false;
        gateBtn.textContent = 'Entrar';
        showGateError();
        gateInput.select();
      }
    });
  });

  gateEye.addEventListener('click', function () {
    var showing = gateInput.type === 'text';
    gateInput.type = showing ? 'password' : 'text';
    gateEye.setAttribute('aria-label', showing ? 'Mostrar contraseña' : 'Ocultar contraseña');
    gateEye.querySelector('svg').innerHTML = showing
      ? '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'
      : '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>';
  });

  /* PWA install */
  var _installPrompt = null;

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    _installPrompt = e;
    installBtn.hidden = false;
  });

  installBtn.addEventListener('click', function () {
    if (!_installPrompt) return;
    _installPrompt.prompt();
    _installPrompt.userChoice.then(function () { _installPrompt = null; installBtn.hidden = true; });
  });

  window.addEventListener('appinstalled', function () { installBtn.hidden = true; });

  logoutBtn.addEventListener('click', function () {
    clearToken();
    if (_metricsInterval) { clearInterval(_metricsInterval); _metricsInterval = null; }
    selection = []; bottles = [];
    closePanel(true);
    adminTrayEl.hidden = true;
    showGate();
  });

  /* ── Scroll-to-top ── */
  var scrollTopBtn = document.getElementById('js-scroll-top');
  window.addEventListener('scroll', function () {
    scrollTopBtn.hidden = window.scrollY < 300;
  }, { passive: true });
  scrollTopBtn.addEventListener('click', function () {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  /* ── Month navigation ── */
  function updateMonthNav() {
    var now      = new Date();
    var nowStart = new Date(now.getFullYear(), now.getMonth(), 1);
    monthLabelEl.textContent = formatMonthDisplay(activeMonth);
    monthNextBtn.disabled    = activeMonth >= nowStart;
  }

  monthPrevBtn.addEventListener('click', function () {
    activeMonth = new Date(activeMonth.getFullYear(), activeMonth.getMonth() - 1, 1);
    updateMonthNav();
    loadMetrics();
  });

  monthNextBtn.addEventListener('click', function () {
    var now      = new Date();
    var nowStart = new Date(now.getFullYear(), now.getMonth(), 1);
    var next     = new Date(activeMonth.getFullYear(), activeMonth.getMonth() + 1, 1);
    if (next <= nowStart) { activeMonth = next; updateMonthNav(); loadMetrics(); }
  });

  /* ── Period tabs ── */
  var PERIOD_LABELS = { hoy: 'HOY', semana: 'ESTA SEMANA', mes: 'ESTE MES' };

  function setupPeriodTabs() {
    var tabs = document.querySelectorAll('.metrics__period-tab');
    Array.prototype.forEach.call(tabs, function (tab) {
      tab.addEventListener('click', function () {
        activePeriod = tab.dataset.period;
        Array.prototype.forEach.call(tabs, function (t) {
          t.classList.toggle('metrics__period-tab--active', t === tab);
          t.setAttribute('aria-selected', String(t === tab));
        });
        monthNavEl.hidden = activePeriod !== 'mes';
        loadMetrics();
      });
    });
    var refreshBtn = document.getElementById('js-refresh');
    if (refreshBtn) refreshBtn.addEventListener('click', function () {
      refreshBtn.classList.add('metrics__refresh-btn--spin');
      loadMetrics();
      setTimeout(function () { refreshBtn.classList.remove('metrics__refresh-btn--spin'); }, 600);
    });
  }

  /* ── Mode tabs ── */
  function resetCatFilter() {
    activeFilter = 'todos';
    var catEl = document.getElementById('js-cat-filters');
    if (!catEl) return;
    catEl.querySelectorAll('.admin-cat-btn').forEach(function (b) {
      var on = b.dataset.filter === 'todos';
      b.classList.toggle('admin-cat-btn--active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  function setupModeTabs() {
    var tabs = document.querySelectorAll('.mode-tab');
    Array.prototype.forEach.call(tabs, function (tab) {
      tab.addEventListener('click', function () {
        activeMode = tab.dataset.mode;
        Array.prototype.forEach.call(tabs, function (t) {
          t.classList.toggle('mode-tab--active', t === tab);
          t.setAttribute('aria-selected', String(t === tab));
        });
        modePanelVender.hidden      = activeMode !== 'vender';
        modePanelInv.hidden         = activeMode !== 'inventario';
        modePanelSolicitudes.hidden = activeMode !== 'solicitudes';
        searchInput.value = '';
        resetCatFilter();
        if (activeMode === 'vender')      renderFragList('');
        else if (activeMode === 'inventario') renderInvList('');
        else if (activeMode === 'solicitudes') loadSolicitudes();
      });
    });
  }

  /* ── Metrics ── */
  function loadMetrics() {
    var offline   = document.getElementById('js-metrics-offline');
    var periodLbl = document.getElementById('js-period-label');
    var periodVal = document.getElementById('js-metric-period');
    metricsEl.classList.add('loading');
    if (periodLbl) periodLbl.textContent = PERIOD_LABELS[activePeriod] || activePeriod.toUpperCase();
    fetch(EXEC_URL, {
      method: 'POST',
      body: JSON.stringify({ action: 'summary', token: token, period: activePeriod, month: formatMonthParam(activeMonth) })
    })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      metricsEl.classList.remove('loading');
      offline.hidden = true;
      if (periodVal) periodVal.textContent = colones(d.month || 0);
      document.getElementById('js-metric-web').textContent      = colones(d.web      || 0);
      document.getElementById('js-metric-local').textContent    = colones(d.local    || 0);
      document.getElementById('js-metric-efectivo').textContent = colones(d.efectivo || 0);
      document.getElementById('js-metric-sinpe').textContent    = colones(d.sinpe    || 0);
      var pendEl = document.getElementById('js-metric-web-pending');
      if (pendEl) {
        pendEl.hidden      = !(d.webPendiente > 0);
        pendEl.textContent = d.webPendiente > 0 ? colones(d.webPendiente) + ' sin confirmar' : '';
      }
      renderTop(d.fragrances || {});
      allSales = d.sales || [];
      calDailyTotals = d.daily || {};
      if (activePeriod === 'mes') {
        monthSalesCache = { month: activeMonth, sales: allSales };
      }
      renderCalendar();
      renderSalesList(filterSales());
    })
    .catch(function (err) {
      metricsEl.classList.remove('loading');
      offline.hidden = false;
      console.error('[Metrics load failed]', err);
      var rb = document.getElementById('js-refresh');
      if (rb) rb.disabled = false;
    });
  }

  function renderTop(fragrances) {
    var topEl   = document.getElementById('js-metric-top');
    var entries = Object.keys(fragrances).map(function (k) { return { name: k, count: fragrances[k] }; });
    if (!entries.length) { topEl.textContent = ''; topFragranceName = null; return; }
    entries.sort(function (a, b) { return b.count - a.count; });
    topFragranceName = entries[0].name;
    topEl.innerHTML = '<strong>Top:</strong> ' + entries.slice(0, 3).map(function (e) {
      return escapeHtml_(e.name) + ' \xd7' + e.count;
    }).join(' \xb7 ');
  }

  function renderSalesList(sales) {
    if (!salesListEl || !salesEmptyEl) return;
    salesListEl.innerHTML = '';

    /* Update toggle label with count */
    if (salesToggleLblEl) {
      var pendingCount = sales.filter(function (s) { return s.estado === 'pendiente'; }).length;
      var labelParts;
      if (selectedCalDay) {
        var cd = new Date(selectedCalDay + 'T12:00:00');
        labelParts = [cd.toLocaleDateString('es-CR', { day: 'numeric', month: 'long' }).toUpperCase()];
      } else {
        labelParts = ['PEDIDOS'];
      }
      if (sales.length) {
        labelParts.push(sales.length + (sales.length === 1 ? ' venta' : ' ventas'));
        if (pendingCount) labelParts.push(pendingCount + ' por confirmar');
      }
      salesToggleLblEl.textContent = labelParts.join('\xa0\xb7\xa0');
    }

    if (!sales.length) {
      salesEmptyEl.hidden = false;
      salesListEl.hidden  = true;
      if (salesShowmoreBtn) salesShowmoreBtn.hidden = true;
      return;
    }
    salesEmptyEl.hidden = true;
    salesListEl.hidden  = false;
    var pagoClass = { 'SINPE': 'sinpe', 'Efectivo': 'efectivo', 'Tarjeta': 'tarjeta' };
    sales.forEach(function (s, idx) {
      var isPending  = s.estado === 'pendiente';
      var isOverflow = idx >= SALES_PREVIEW;
      var row = document.createElement('div');
      row.className = 'sale-row' + (isPending ? ' sale-row--pending' : '') + (isOverflow ? ' sale-row--overflow' : '');
      row.hidden    = isOverflow;
      row.dataset.ref = s.ref;
      var pc      = pagoClass[s.pago] || '';
      var rawParts = s.raw ? s.raw.split(' | ') : [];
      var hasMore  = rawParts.length > 1 || (s.raw && s.raw.length > s.items.length + 2);
      var fullHtml = hasMore
        ? rawParts.map(function (p) { return '<span class="sale-row__item-line">' + escapeHtml_(p.trim()) + '</span>'; }).join('')
        : '';
      row.innerHTML =
        '<span class="sale-row__ref">'  + escapeHtml_(s.ref)  + '</span>' +
        '<span class="sale-row__hora">' + escapeHtml_(s.hora) + '</span>' +
        '<span class="sale-row__items">' +
          '<span class="sale-row__items-preview">' + escapeHtml_(s.items) + '</span>' +
          (hasMore
            ? '<span class="sale-row__items-full"><span class="sale-row__items-full__inner">' + fullHtml + '</span></span>' +
              '<button class="sale-row__more" type="button">ver m\xe1s</button>'
            : '') +
        '</span>' +
        '<span class="sale-row__meta">' +
          '<span class="sale-row__total">'                           + colones(s.total) + '</span>' +
          '<span class="sale-row__pago sale-row__pago--' + pc + '">' + escapeHtml_(s.pago) + '</span>' +
          '<div class="sale-row__actions">' +
            '<button class="sale-row__cancel" type="button" aria-label="Eliminar pedido ' + escapeHtml_(s.ref) + '">Eliminar</button>' +
            '<button class="sale-row__cancel-abort" type="button" hidden aria-label="No, cancelar eliminaci\xf3n">No</button>' +
            (isPending ? '<button class="sale-row__confirm" type="button" aria-label="Confirmar pedido ' + escapeHtml_(s.ref) + '">Confirmar</button>' : '') +
          '</div>' +
        '</span>';
      salesListEl.appendChild(row);
    });

    /* Show/hide the "ver más" button */
    if (salesShowmoreBtn) {
      var overflow = sales.length - SALES_PREVIEW;
      salesShowmoreBtn.hidden = overflow <= 0;
      if (overflow > 0) {
        salesShowmoreBtn.textContent = 'Ver ' + overflow + ' m\xe1s';
      }
    }
  }

  function confirmSale(btn) {
    var row = btn.closest('.sale-row');
    var ref = row && row.dataset.ref;
    if (!ref) return;
    btn.disabled    = true;
    btn.textContent = '…';
    fetch(EXEC_URL, {
      method: 'POST',
      body: JSON.stringify({ action: 'confirm', token: token, ref: ref })
    })
    .then(function (r) { return r.text(); })
    .then(function (txt) {
      if (txt.trim() === 'ok') {
        row.classList.remove('sale-row--pending');
        btn.remove();
        showToast('Pedido ' + ref + ' confirmado');
        loadMetrics();
      } else {
        btn.disabled    = false;
        btn.textContent = 'Confirmar';
        showToast('Error (' + txt.trim() + '). Intent\xe1 de nuevo.', true);
      }
    })
    .catch(function () {
      btn.disabled    = false;
      btn.textContent = 'Confirmar';
      showToast('Sin conexi\xf3n. Intent\xe1 de nuevo.', true);
    });
  }

  function _armCancel(btn) {
    var actions = btn.closest('.sale-row__actions');
    var armRow  = btn.closest('.sale-row');
    btn.textContent = 'S\xed, eliminar';
    btn.setAttribute('aria-label', 'S\xed, eliminar pedido ' + (armRow ? armRow.dataset.ref : ''));
    btn.classList.add('sale-row__cancel--armed');
    var abort   = actions && actions.querySelector('.sale-row__cancel-abort');
    var confirm = actions && actions.querySelector('.sale-row__confirm');
    if (abort)   abort.hidden   = false;
    if (confirm) confirm.hidden = true;
    btn._cancelTimer = setTimeout(function () { abortCancel(abort || btn); }, 3500);
  }

  function abortCancel(ref) {
    /* ref can be the abort btn or the cancel btn */
    var actions = ref.closest('.sale-row__actions');
    if (!actions) return;
    var cancelBtn = actions.querySelector('.sale-row__cancel');
    var abortBtn  = actions.querySelector('.sale-row__cancel-abort');
    var confBtn   = actions.querySelector('.sale-row__confirm');
    clearTimeout(cancelBtn && cancelBtn._cancelTimer);
    if (cancelBtn) {
      var abortRow = cancelBtn.closest('.sale-row');
      cancelBtn.textContent = 'Eliminar';
      cancelBtn.setAttribute('aria-label', 'Eliminar pedido ' + (abortRow ? abortRow.dataset.ref : ''));
      cancelBtn.classList.remove('sale-row__cancel--armed');
      cancelBtn.disabled = false;
    }
    if (abortBtn)  abortBtn.hidden  = true;
    if (confBtn)   confBtn.hidden   = false;
  }

  function cancelOrder(btn) {
    var row = btn.closest('.sale-row');
    var ref = row && row.dataset.ref;
    if (!ref) return;
    if (!btn.classList.contains('sale-row__cancel--armed')) {
      _armCancel(btn);
      return;
    }
    /* Armed → execute */
    clearTimeout(btn._cancelTimer);
    var actions = btn.closest('.sale-row__actions');
    if (actions) actions.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
    btn.textContent = '…';
    fetch(EXEC_URL, {
      method: 'POST',
      body: JSON.stringify({ action: 'cancel', token: token, ref: ref })
    })
    .then(function (r) { return r.text(); })
    .then(function (txt) {
      if (txt.trim() === 'ok') {
        row.remove();
        showToast('Pedido ' + ref + ' eliminado');
        loadMetrics();
        loadInventory();
      } else {
        abortCancel(btn);
        showToast('Error (' + txt.trim() + '). Intent\xe1 de nuevo.', true);
      }
    })
    .catch(function () {
      abortCancel(btn);
      showToast('Sin conexi\xf3n. Intent\xe1 de nuevo.', true);
    });
  }

  /* ── Sales section collapse ── */

  function toggleSalesSection() {
    var isOpen = !salesBodyEl.hidden;
    if (isOpen) {
      salesBodyEl.classList.remove('is-open');
      salesBodyEl.addEventListener('transitionend', function () {
        salesBodyEl.hidden = true;
      }, { once: true });
      salesToggleBtn.setAttribute('aria-expanded', 'false');
      salesToggleBtn.classList.remove('is-open');
    } else {
      salesBodyEl.hidden = false;
      salesBodyEl.getBoundingClientRect();
      salesBodyEl.classList.add('is-open');
      salesToggleBtn.setAttribute('aria-expanded', 'true');
      salesToggleBtn.classList.add('is-open');
    }
  }

  function showAllSales() {
    salesListEl.querySelectorAll('.sale-row--overflow').forEach(function (row) {
      row.classList.remove('sale-row--overflow');
      row.hidden = false;
    });
    salesShowmoreBtn.hidden = true;
  }

  /* ── Inventory loading ── */
  function loadInventory() {
    invHintEl.textContent = 'Cargando inventario...';
    invHintEl.hidden = false;
    fetch(EXEC_URL, {
      method: 'POST',
      body: JSON.stringify({ action: 'inventory', token: token })
    })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      inventory = d || {};
      invHintEl.hidden = true;
      renderFragList(searchInput.value);
      syncInvDisplay();
      renderInvList(searchInput.value);
    })
    .catch(function () {
      invHintEl.textContent = 'Sin conexi\xf3n — inventario no disponible.';
    });
  }

  function batchUpdateStock(updates) {
    fetch(EXEC_URL, {
      method: 'POST',
      body: JSON.stringify({ action: 'stock', token: token, updates: updates })
    })
    .then(function (r) { return r.text(); })
    .then(function (txt) {
      if (txt.trim() !== 'ok') showToast('Stock no se guard\xf3 (' + txt.trim() + ')', true);
    })
    .catch(function () { showToast('Sin conexi\xf3n — stock no guardado', true); });
  }

  function decrementSaleStock() {
    var updates = [];
    selection.forEach(function (s) {
      if (!inventory[s.id] || !s.pct) return;
      var delta_ml = -(s.pct / 100) * 10;
      inventory[s.id].oil_ml = Math.max(0, (inventory[s.id].oil_ml || 0) + delta_ml);
      updates.push({ key: s.id, delta_ml: delta_ml });
    });
    bottles.forEach(function (b) {
      if (!inventory[b.id] || !b.pct) return;
      var fmtMl    = b.fmt === '30ml' ? 30 : 100;
      var delta_ml = -(b.pct / 100) * fmtMl;
      inventory[b.id].oil_ml = Math.max(0, (inventory[b.id].oil_ml || 0) + delta_ml);
      updates.push({ key: b.id, delta_ml: delta_ml });
    });
    if (updates.length) batchUpdateStock(updates);
  }

  /* ── POS — dblock builders ── */

  fragList.addEventListener('click', function (e) {
    var btn = e.target.closest('button');
    if (btn) {
      if (btn.classList.contains('js-decant-btn'))
        toggleDecant(btn.dataset.id, btn.dataset.name, btn.dataset.invkey, btn.dataset.cat);
      if (btn.classList.contains('js-bottle-btn'))
        toggleBottle(btn.dataset.id, btn.dataset.name, btn.dataset.fmt,
          btn.dataset.price ? parseInt(btn.dataset.price, 10) : undefined,
          btn.dataset.invkey);
      return;
    }
    // Tap on image / name still shortcuts to decant — but not if footer button row was tapped
    var card = e.target.closest('.dblock--admin');
    if (!card || e.target.closest('.dblock__footer')) return;
    var decantBtn = card.querySelector('.js-decant-btn');
    if (decantBtn && !decantBtn.disabled) {
      toggleDecant(decantBtn.dataset.id, decantBtn.dataset.name, decantBtn.dataset.invkey, decantBtn.dataset.cat);
    }
  });

  function buildFragRow(frag) {
    var el = document.createElement('div');

    if (frag._type === 'vency') {
      var dk       = invKey(frag, 'decant');
      var bk30     = invKey(frag, '30ml');
      var bk100    = invKey(frag, '100ml');
      var vb30Price  = _P.b30.vency;
      var vb100Price = _P.b100.vency;
      var color = frag.characterColor || 'oklch(28% 0.04 180)';
      var light = isLightColor(color);

      el.className = 'dblock dblock--admin' + (light ? ' dblock--admin-light' : '');
      el.style.cssText = '--dblock-color:' + color;
      el.dataset.fragId = frag.id;
      if (!getAvail(frag.id)) el.classList.add('dblock--soldout');

      var imgSrc = frag.image || 'assets/images/_webp/default-bottle-400.webp';
      var imgHtml = '<div class="dblock__img-wrap"><img src="' + imgSrc + '" alt="" loading="lazy" onerror="this.onerror=null;this.src=\'assets/images/default-bottle.jpg\';"></div>';

      el.innerHTML =
        '<div class="dblock__top">' +
          imgHtml +
          '<div class="dblock__content">' +
            (frag.isIcon ? '<span class="dblock__brand">INSPIRACIÓN · ' + escapeHtml_(frag.brand) + '</span>' : '') +
            '<h3 class="dblock__name">' + escapeHtml_(frag.name) + '</h3>' +
          '</div>' +
        '</div>' +
        '<div class="dblock__footer admin-fmt-rail">' +
          '<button class="admin-fmt-btn admin-fmt-btn--decant js-decant-btn"' +
            ' data-id="' + escapeHtml_(frag.id) + '" data-name="' + escapeHtml_(frag.name) + '" data-invkey="' + escapeHtml_(dk) + '" data-cat="vency"' +
            ' type="button" aria-label="' + escapeHtml_(frag.name) + ' \xb7 Decant" aria-pressed="false">DECANT</button>' +
          '<button class="admin-fmt-btn js-bottle-btn" data-id="' + escapeHtml_(frag.id) + '" data-name="' + escapeHtml_(frag.name) + '" data-fmt="30ml" data-price="' + vb30Price + '" data-invkey="' + escapeHtml_(bk30) + '" type="button" aria-label="' + escapeHtml_(frag.name) + ' \xb7 30ML" aria-pressed="false">30ML</button>' +
          '<button class="admin-fmt-btn js-bottle-btn" data-id="' + escapeHtml_(frag.id) + '" data-name="' + escapeHtml_(frag.name) + '" data-fmt="100ml" data-price="' + vb100Price + '" data-invkey="' + escapeHtml_(bk100) + '" type="button" aria-label="' + escapeHtml_(frag.name) + ' \xb7 100ML" aria-pressed="false">100ML</button>' +
        '</div>';

    } else {
      var b30Price  = B30_PRICE[frag.cat]  || B30_PRICE['disenador'];
      var b100Price = B100_PRICE[frag.cat] || B100_PRICE['disenador'];
      var fullName  = (frag.brand ? frag.brand + ' ' : '') + frag.name;
      var dKey      = invKey(frag, 'decant');
      var b30Key    = invKey(frag, '30ml');
      var b100Key   = invKey(frag, '100ml');
      var catCls    = 'dblock--ext-' + (frag.cat || 'disenador');

      var extImgSrc = frag.image || 'assets/images/_webp/default-bottle-400.webp';
      var extImgHtml = '<div class="dblock__img-wrap"><img src="' + extImgSrc + '" alt="" loading="lazy" onerror="this.onerror=null;this.src=\'assets/images/default-bottle.jpg\';"></div>';

      el.className = 'dblock dblock--admin ' + catCls;
      el.dataset.fragId = frag.id;
      if (!getAvail(frag.id)) el.classList.add('dblock--soldout');
      el.innerHTML =
        '<div class="dblock__top">' +
          extImgHtml +
          '<div class="dblock__content">' +
            (frag.brand ? '<span class="dblock__brand">' + escapeHtml_(frag.brand) + '</span>' : '') +
            '<h3 class="dblock__name">' + escapeHtml_(frag.name) + '</h3>' +
          '</div>' +
        '</div>' +
        '<div class="dblock__footer admin-fmt-rail">' +
          '<button class="admin-fmt-btn admin-fmt-btn--decant js-decant-btn" data-id="' + escapeHtml_(frag.id) + '" data-name="' + escapeHtml_(fullName) + '" data-invkey="' + escapeHtml_(dKey) + '" data-cat="' + escapeHtml_(frag.cat || 'disenador') + '" type="button" aria-label="' + escapeHtml_(fullName) + ' \xb7 Decant" aria-pressed="false">DECANT</button>' +
          '<button class="admin-fmt-btn js-bottle-btn" data-id="' + frag.id + '" data-name="' + fullName + '" data-fmt="30ml" data-price="' + b30Price + '" data-invkey="' + b30Key + '" type="button" aria-label="' + escapeHtml_(fullName) + ' \xb7 30ML" aria-pressed="false">30ML</button>' +
          '<button class="admin-fmt-btn js-bottle-btn" data-id="' + frag.id + '" data-name="' + fullName + '" data-fmt="100ml" data-price="' + b100Price + '" data-invkey="' + b100Key + '" type="button" aria-label="' + escapeHtml_(fullName) + ' \xb7 100ML" aria-pressed="false">100ML</button>' +
        '</div>';
    }

    return el;
  }

  function appendFragPage() {
    var start = fragPage * PAGE_SIZE;
    var slice = filteredCatalog.slice(start, start + PAGE_SIZE);
    var frag  = document.createDocumentFragment();
    slice.forEach(function (f) { frag.appendChild(buildFragRow(f)); });
    fragList.appendChild(frag);
    fragPage++;
    syncFragBtns();
    if (fragPage * PAGE_SIZE >= filteredCatalog.length && fragObserver) {
      fragObserver.disconnect();
      fragObserver = null;
    }
  }

  function catMatch(f) {
    if (activeFilter === 'todos' || activeFilter === 'archived') return true;
    if (activeFilter === 'creacion-propia') return f.cat === 'creacion-propia' || f.cat === 'original-blend';
    return f._type === 'decant' && f.cat === activeFilter;
  }

  function renderFragList(query) {
    var q = (query || '').trim().toLowerCase();
    filteredCatalog = catalog.filter(function (f) {
      if (!catMatch(f)) return false;
      if (!q) return true;
      var t = f.name.toLowerCase() + (f.brand ? ' ' + f.brand.toLowerCase() : '');
      return t.indexOf(q) !== -1;
    });

    fragPage = 0;
    fragList.innerHTML = '';

    if (!filteredCatalog.length) {
      var empty = document.createElement('p');
      empty.className = 'dblock-empty';
      empty.textContent = q ? 'Sin resultados para "' + query + '".' : 'No hay fragancias.';
      fragList.appendChild(empty);
      return;
    }

    if (fragObserver) { fragObserver.disconnect(); fragObserver = null; }
    appendFragPage();

    if (filteredCatalog.length > PAGE_SIZE) {
      fragObserver = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) appendFragPage();
      }, { rootMargin: '120px' });
      fragObserver.observe(fragSentinel);
    }
  }

  function debounce(fn, ms) {
    var t;
    return function () { var args = arguments, ctx = this; clearTimeout(t); t = setTimeout(function () { fn.apply(ctx, args); }, ms); };
  }

  function runSearch() {
    if (activeMode === 'vender') renderFragList(searchInput.value);
    else if (activeMode === 'solicitudes') renderCatList(searchInput.value);
    else renderInvList(searchInput.value);
  }

  searchInput.addEventListener('input', debounce(runSearch, 150));
  searchInput.addEventListener('search', runSearch);

  /* ── Cart ── */
  function defaultPct(id) {
    return (inventory[id] && inventory[id].pct) || 20;
  }

  function toggleDecant(id, name, ik, cat) {
    var idx = selection.findIndex(function (s) { return s.id === id; });
    if (idx !== -1) { selection.splice(idx, 1); }
    else {
      var item = { id: id, name: name, invKey: ik, cat: cat || 'vency', pct: defaultPct(id) };
      if (selection.length < 3) selection.push(item);
      else selection[2] = item;
    }
    syncCart();
  }

  function toggleBottle(id, name, fmt, priceOverride, ik) {
    var idx = bottles.findIndex(function (b) { return b.id === id && b.fmt === fmt; });
    if (idx !== -1) { bottles.splice(idx, 1); }
    else {
      var lista = priceOverride !== undefined ? priceOverride : _P.b30.vency;
      bottles.push({ id: id, name: name, fmt: fmt, lista: lista, invKey: ik, pct: defaultPct(id) });
    }
    syncCart();
  }

  function syncCart() {
    syncTray();
    syncFragBtns();
    var total = cartTotal();
    totalEl.textContent      = colones(total);
    panelTotalEl.textContent = colones(total);
    registerBtn.disabled     = !canRegister();
    adminTrayEl.hidden       = !canRegister();
  }

  function syncTray() {
    traySlots.innerHTML = '';
    selection.forEach(function (s, i) {
      var chip = document.createElement('button');
      chip.className   = 'admin-tray__slot-chip';
      chip.textContent = s.name;
      chip.dataset.idx = i;
      chip.type        = 'button';
      chip.title       = 'Quitar ' + s.name;
      chip.setAttribute('aria-label', 'Quitar ' + s.name);
      traySlots.appendChild(chip);
    });

    trayBottles.innerHTML = '';
    bottles.forEach(function (b, i) {
      var chip = document.createElement('button');
      chip.className   = 'admin-tray__bottle-chip';
      chip.textContent = b.name.split(' ')[0] + ' \xb7 ' + b.fmt;
      chip.dataset.idx = i;
      chip.type        = 'button';
      chip.title       = 'Quitar ' + b.name;
      chip.setAttribute('aria-label', 'Quitar ' + b.name);
      trayBottles.appendChild(chip);
    });
  }

  traySlots.addEventListener('click', function (e) {
    var chip = e.target.closest('.admin-tray__slot-chip');
    if (!chip) return;
    selection.splice(Number(chip.dataset.idx), 1);
    syncCart();
  });

  trayBottles.addEventListener('click', function (e) {
    var chip = e.target.closest('.admin-tray__bottle-chip');
    if (!chip) return;
    bottles.splice(Number(chip.dataset.idx), 1);
    syncCart();
  });

  function syncFragBtns() {
    fragList.querySelectorAll('.dblock--admin').forEach(function (card) {
      var trigger = card.querySelector('.js-decant-btn');
      if (!trigger) return;
      var id     = trigger.dataset.id;
      var inCart = selection.some(function (s) { return s.id === id; });
      card.classList.toggle('dblock--selected', inCart);
      card.classList.toggle('dblock--dimmed', selection.length === 3 && !inCart);
      var decantRailBtn = card.querySelector('.admin-fmt-btn.js-decant-btn');
      if (decantRailBtn) {
        decantRailBtn.classList.toggle('admin-fmt-btn--active', inCart);
        decantRailBtn.setAttribute('aria-pressed', inCart ? 'true' : 'false');
      }

      if (!card.classList.contains('dblock--soldout')) {
        var entry = inventory[id];
        var noStock = entry && entry.pct > 0 && computeCapacity(entry.oil_ml || 0, entry.pct).decant === 0;
        trigger.disabled = !inCart && noStock;
      }

      card.querySelectorAll('.js-bottle-btn').forEach(function (btn) {
        var inB   = bottles.some(function (b) { return b.id === id && b.fmt === btn.dataset.fmt; });
        btn.classList.toggle('admin-fmt-btn--active', inB);
        btn.setAttribute('aria-pressed', inB ? 'true' : 'false');
        var entry = inventory[id];
        if (entry && entry.pct > 0) {
          var cap    = computeCapacity(entry.oil_ml || 0, entry.pct);
          var fmtCap = btn.dataset.fmt === '30ml' ? cap.ml30 : cap.ml100;
          btn.disabled = !inB && fmtCap === 0;
        }
      });
    });
  }

  /* ── Shared modal helpers (focus trap + restore) ── */
  function _trapModalTab(e) {
    if (e.key !== 'Tab') return;
    var focusable = Array.prototype.slice.call(
      this.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')
    ).filter(function (el) { return !el.hidden && el.offsetParent !== null; });
    if (!focusable.length) return;
    var first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last.focus(); } }
    else            { if (document.activeElement === last)  { e.preventDefault(); first.focus(); } }
  }

  function openModal(modalEl, firstFocusEl) {
    modalEl._prevFocus = document.activeElement;
    modalEl.hidden = false;
    var sheet = modalEl.querySelector('.sol-modal__sheet');
    if (sheet) sheet.addEventListener('keydown', _trapModalTab);
    if (firstFocusEl) firstFocusEl.focus();
  }

  function closeModal(modalEl) {
    var sheet = modalEl.querySelector('.sol-modal__sheet');
    if (sheet) sheet.removeEventListener('keydown', _trapModalTab);
    modalEl.hidden = true;
    if (modalEl._prevFocus && document.contains(modalEl._prevFocus)) { modalEl._prevFocus.focus(); }
    modalEl._prevFocus = null;
  }

  /* ── Panel open / close ── */
  function openPanel() {
    _panelPrevFocus = document.activeElement;
    syncPanelSummary();
    adminPanelEl.hidden = false;
    panelSheet.classList.remove('is-closing');
    closePanelBtn.focus();
  }

  function closePanel(immediate) {
    if (adminPanelEl.hidden) return;
    function restoreFocus() { if (_panelPrevFocus) _panelPrevFocus.focus(); }
    if (immediate) { adminPanelEl.hidden = true; restoreFocus(); return; }
    panelSheet.classList.add('is-closing');
    panelSheet.addEventListener('animationend', function () {
      adminPanelEl.hidden = true;
      panelSheet.classList.remove('is-closing');
      restoreFocus();
    }, { once: true });
  }

  /* Focus trap — keep Tab cycling within the open panel */
  adminPanelEl.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab' || adminPanelEl.hidden) return;
    var focusable = Array.prototype.slice.call(
      panelSheet.querySelectorAll('button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])')
    ).filter(function (el) { return !el.hidden; });
    if (!focusable.length) return;
    var first = focusable[0];
    var last  = focusable[focusable.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first) { e.preventDefault(); last.focus(); }
    } else {
      if (document.activeElement === last)  { e.preventDefault(); first.focus(); }
    }
  });

  function concPickerHtml(activePct, type, idx) {
    return '<div class="conc-picker" role="group" aria-label="Concentraci\xf3n">' +
      CONC_PRESETS.map(function (p) {
        return '<button class="conc-btn' + (p.pct === activePct ? ' conc-btn--active' : '') + '"' +
          ' type="button" data-pct="' + p.pct + '" data-type="' + type + '" data-idx="' + idx + '">' +
          p.label + '</button>';
      }).join('') +
    '</div>';
  }

  function oilCostHtml(pct, volMl, type, idx) {
    var ml = pct ? ((pct / 100) * volMl).toFixed(1) : '0';
    return '<span class="conc-oil-cost js-oil-cost" data-type="' + type + '" data-idx="' + idx + '">' +
      ml + ' ml aceite</span>';
  }

  function syncPanelSummary() {
    panelSummary.innerHTML = '';
    var isSet = selection.length === 3;

    if (isSet) {
      var setPrice = decantTotal();
      var hdr = document.createElement('div');
      hdr.className = 'admin-panel__set-row';
      hdr.innerHTML = '<span>Set de 3 Decants (10 ml)</span>' +
        '<span class="admin-panel__line-price">' + colones(setPrice) + '</span>';
      panelSummary.appendChild(hdr);
    }

    selection.forEach(function (s, idx) {
      var el = document.createElement('div');
      el.className = 'admin-panel__item' + (isSet ? ' admin-panel__item--set' : '');
      el.dataset.type = 'decant'; el.dataset.idx = idx;
      var hasInv = !!inventory[s.id];
      el.innerHTML =
        '<div class="panel-item__head">' +
          '<span class="panel-item__name">' + escapeHtml_(s.name + notaDesc(s.id)) + '</span>' +
          (!isSet ? '<span class="admin-panel__line-price">' + colones(decantPrice(s)) + '</span>' : '') +
        '</div>' +
        (hasInv ? concPickerHtml(s.pct, 'decant', idx) + oilCostHtml(s.pct, 10, 'decant', idx) : '');
      panelSummary.appendChild(el);
    });

    bottles.forEach(function (b, idx) {
      var el = document.createElement('div');
      el.className = 'admin-panel__item';
      el.dataset.type = 'bottle'; el.dataset.idx = idx;
      var fmtMl  = b.fmt === '30ml' ? 30 : 100;
      var hasInv = !!inventory[b.id];
      el.innerHTML =
        '<div class="panel-item__head">' +
          '<div><span class="panel-item__name">' + escapeHtml_(b.name) + '</span>' +
          '<span class="panel-item__sub">Frasco ' + (b.fmt === '30ml' ? '30 ml' : '100 ml') + notaDesc(b.id) + '</span></div>' +
          '<span class="admin-panel__line-price">' + colones(bottlePrice(b)) + '</span>' +
        '</div>' +
        (hasInv ? concPickerHtml(b.pct, 'bottle', idx) + oilCostHtml(b.pct, fmtMl, 'bottle', idx) : '');
      panelSummary.appendChild(el);
    });
  }

  panelSummary.addEventListener('click', function (e) {
    var btn = e.target.closest('.conc-btn');
    if (!btn) return;
    var type = btn.dataset.type;
    var idx  = parseInt(btn.dataset.idx, 10);
    var pct  = parseFloat(btn.dataset.pct);

    if (type === 'decant') selection[idx].pct = pct;
    else bottles[idx].pct = pct;

    btn.closest('.conc-picker').querySelectorAll('.conc-btn').forEach(function (b) {
      b.classList.toggle('conc-btn--active', parseFloat(b.dataset.pct) === pct);
    });

    var item   = btn.closest('.admin-panel__item');
    var costEl = item && item.querySelector('.js-oil-cost');
    if (costEl) {
      var fmtMl = type === 'decant' ? 10 : (bottles[idx] && bottles[idx].fmt === '30ml' ? 30 : 100);
      costEl.textContent = ((pct / 100) * fmtMl).toFixed(1) + ' ml aceite';
    }
  });

  openPanelBtn.addEventListener('click', openPanel);
  closePanelBtn.addEventListener('click', function () { closePanel(false); });
  document.getElementById('js-panel-backdrop').addEventListener('click', function () { closePanel(false); });

  /* Close on Escape */
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!adminPanelEl.hidden) { closePanel(false); return; }
    var editModal = document.getElementById('js-sol-modal');
    if (editModal && !editModal.hidden) {
      var ae = document.activeElement, tag = ae ? ae.tagName : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (ae && ae.closest && ae.closest('.vency-select')) return;
      closeModal(editModal); return;
    }
    var delModal  = document.getElementById('js-del-modal');
    if (delModal  && !delModal.hidden)  { closeModal(delModal); }
  });

  /* ── Register sale ── */
  registerBtn.addEventListener('click', function () {
    if (!canRegister()) return;
    var total = cartTotal();
    registerBtn.disabled    = true;
    registerBtn.textContent = 'Registrando...';

    var ref   = generateRef();
    var items = buildItems().map(function (i) { return i.label; }).join(' | ');
    var pago  = document.querySelector('input[name="pago"]:checked').value;
    var nota  = noteEl.value.trim();

    fetch(EXEC_URL, {
      method: 'POST',
      body: JSON.stringify({
        ref: ref, items: items, total: total,
        pago: pago, entrega: 'En sitio', canal: 'Local', cliente: nota, token: token
      })
    })
    .then(function (r) { return r.text(); })
    .then(function (txt) {
      registerBtn.textContent = 'Confirmar';
      if (txt.trim() === 'ok') {
        decrementSaleStock();
        showToast('Venta registrada \xb7 ' + ref + ' \xb7 ' + colones(total));
        resetCart();
        loadMetrics();
        syncInvDisplay();
        setTimeout(function () { closePanel(true); }, 2200);
      } else {
        showToast('Error (' + txt + '). Intent\xe1 de nuevo.', true);
        registerBtn.disabled = false;
      }
    })
    .catch(function () {
      registerBtn.textContent = 'Confirmar';
      showToast('Sin conexi\xf3n. Anot\xe1 la venta y registr\xe1 cuando tengas internet.', true);
      registerBtn.disabled = false;
    });
  });

  /* Código de descuento en la venta del local: se quita solo al registrar la venta. */
  var ventaCodForm = document.getElementById('js-venta-codigo');
  var ventaCodIn   = document.getElementById('js-venta-codigo-input');
  var ventaCodMsg  = document.getElementById('js-venta-codigo-msg');
  function quitarCodigoVenta() {
    P.quitarCodigo();
    ventaCodIn.value = '';
    ventaCodMsg.textContent = '';
  }
  ventaCodForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var cod = ventaCodIn.value.trim();
    if (!cod) { quitarCodigoVenta(); syncCart(); syncPanelSummary(); return; }
    P.refrescar(cod).then(function (r) {
      ventaCodMsg.textContent = r === 'ok' ? 'C\u00F3digo ' + P.codigo().codigo + ' aplicado (' + P.codigo().pct + '%). No se suma a otros descuentos ni al set.'
        : r === 'invalido' ? 'Ese c\u00F3digo no existe o no est\u00E1 vigente.' : 'Sin conexi\u00F3n: no se pudo revisar el c\u00F3digo.';
      syncCart(); syncPanelSummary();
    });
  });

  function resetCart() {
    selection = []; bottles = [];
    noteEl.value = '';
    quitarCodigoVenta();
    var efCheck = document.querySelector('input[name="pago"][value="Efectivo"]');
    if (efCheck) efCheck.checked = true;
    syncCart();
  }

  function showToast(msg, isError) {
    toastEl.hidden      = true;
    toastEl.textContent = msg;
    toastEl.className   = 'pos__toast' + (isError ? ' pos__toast--error' : '');
    toastEl.getBoundingClientRect();
    toastEl.hidden = false;
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(function () { toastEl.hidden = true; }, 4000);
  }

  /* ── Inventory section ── */

  invListEl.addEventListener('click', function (e) {
    var btn = e.target.closest('.js-inv-oil-adj');
    if (!btn) return;
    var id       = btn.dataset.id;
    var delta_ml = parseFloat(btn.dataset.delta) || 0;
    if (!inventory[id]) inventory[id] = { oil_ml: 0 };
    inventory[id].oil_ml = Math.max(0, (inventory[id].oil_ml || 0) + delta_ml);
    syncInvDisplay();
    syncFragBtns();
    batchUpdateStock([{ key: id, delta_ml: delta_ml }]);
  });

  invListEl.addEventListener('change', function (e) {
    var oilInput = e.target.closest('.js-inv-oil');
    if (!oilInput) return;
    var id     = oilInput.dataset.id;
    var newOil = Math.max(0, parseFloat(oilInput.value) || 0);
    if (!inventory[id]) inventory[id] = { oil_ml: 0 };
    inventory[id].oil_ml = newOil;
    oilInput.value = newOil;
    syncInvDisplay();
    syncFragBtns();
    batchUpdateStock([{ key: id, set_oil_ml: newOil }]);
  });

  function fmtOil(ml) {
    ml = Math.round(ml);
    if (ml >= 1000) return (ml / 1000 % 1 === 0 ? ml / 1000 : (ml / 1000).toFixed(1)) + 'k';
    return ml;
  }

  function buildInvRow(frag) {
    var el  = document.createElement('div');
    el.className = 'dblock dblock--inv-mode';
    if (frag.name === topFragranceName) el.classList.add('dblock--best-seller');
    var id    = frag.id;
    var searchName = frag.name.toLowerCase();
    var entry = inventory[searchName] || inventory[id] || { oil_ml: 0 };
    var oil   = entry.oil_ml || 0;

    var nameHtml = frag.brand
      ? '<span class="dblock__brand">' + escapeHtml_(frag.brand) + '</span><h3 class="dblock__name">' + escapeHtml_(frag.name) + '</h3>'
      : '<h3 class="dblock__name">' + escapeHtml_(frag.name) + '</h3>';

    var bestLabel = frag.name === topFragranceName
      ? '<span class="inv-best-badge"><svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 1L5 3L7 3.5L5.5 5.5L6 8L4 6.5L2 8L2.5 5.5L1 3.5L3 3Z"/></svg>M\xc1S VENDIDO</span>'
      : '';

    el.innerHTML =
      '<div class="dblock__top">' +
        bestLabel +
        '<div class="inv-stock-badge js-inv-total' + (oil > 0 && oil < LOW_OIL_ML ? ' inv-stock-badge--low' : '') + (oil <= 0 ? ' inv-stock-badge--empty' : '') + '" data-id="' + id + '">' + fmtOil(oil) + '</div>' +
        '<div class="inv-name-block">' + nameHtml + '</div>' +
      '</div>' +
      '<div class="inv-oil-zone">' +
        '<div class="inv-oil-value-row">' +
          '<input class="inv-oil-input js-inv-oil" data-id="' + id + '" type="number" value="' + oil + '" min="0" max="9999999" step="10" aria-label="Aceite en ml" inputmode="decimal">' +
          '<span class="inv-oil-unit">ml</span>' +
        '</div>' +
        '<div class="inv-oil-controls">' +
          '<button class="inv-adj inv-adj--minus js-inv-oil-adj" data-id="' + id + '" data-delta="-10" type="button" aria-label="Quitar 10 ml">−</button>' +
          '<button class="inv-adj inv-adj--plus js-inv-oil-adj" data-id="' + id + '" data-delta="10" type="button" aria-label="Agregar 10 ml">+</button>' +
        '</div>' +
      '</div>';

    return el;
  }

  function appendInvPage() {
    var start = invPage * PAGE_SIZE;
    var slice = invFilteredCatalog.slice(start, start + PAGE_SIZE);
    var frag  = document.createDocumentFragment();
    slice.forEach(function (f) { frag.appendChild(buildInvRow(f)); });
    invListEl.appendChild(frag);
    invPage++;
    if (invPage * PAGE_SIZE >= invFilteredCatalog.length && invObserver) {
      invObserver.disconnect();
      invObserver = null;
    }
  }

  function renderInvList(query) {
    var q = (query || '').trim().toLowerCase();
    invFilteredCatalog = catalog.filter(function (f) {
      if (!catMatch(f)) return false;
      if (!q) return true;
      var t = f.name.toLowerCase() + (f.brand ? ' ' + f.brand.toLowerCase() : '');
      return t.indexOf(q) !== -1;
    });

    invPage = 0;
    invListEl.innerHTML = '';

    if (!invFilteredCatalog.length) {
      var empty = document.createElement('p');
      empty.className = 'dblock-empty';
      empty.textContent = 'Sin resultados.';
      invListEl.appendChild(empty);
      return;
    }

    if (invObserver) { invObserver.disconnect(); invObserver = null; }
    appendInvPage();

    if (invFilteredCatalog.length > PAGE_SIZE) {
      invObserver = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) appendInvPage();
      }, { rootMargin: '120px' });
      invObserver.observe(invSentinel);
    }
  }

  var _invSyncTimer = null;
  function pushInventoryToKV() {
    clearTimeout(_invSyncTimer);
    _invSyncTimer = setTimeout(function () {
      fetch('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tok: token, updates: inventory })
      }).catch(function () {});
    }, 800);
  }

  function syncInvDisplay() {
    invListEl.querySelectorAll('.js-inv-total').forEach(function (el) {
      var oil = (inventory[el.dataset.id] || {}).oil_ml || 0;
      el.textContent = fmtOil(oil);
      el.classList.toggle('inv-stock-badge--low',  oil > 0 && oil < LOW_OIL_ML);
      el.classList.toggle('inv-stock-badge--empty', oil <= 0);
    });
    invListEl.querySelectorAll('.js-inv-oil').forEach(function (el) {
      el.value = (inventory[el.dataset.id] || {}).oil_ml || 0;
    });
    // Push inventory to KV so the public catalog's sold-out state updates for
    // every visitor, not just this browser (was localStorage-only before).
    pushInventoryToKV();
  }

  // Keyboard shortcut: "/" to focus search
  document.addEventListener('keydown', function(e) {
    if (e.key === '/' && searchInput && document.activeElement !== searchInput) {
      e.preventDefault();
      searchInput.focus();
    }
  });

  /* ── Catalog management (admin) ── */

  function escHtml(s) {
    return escapeHtml_(s);
  }

  var CAT_LABELS = {
    'disenador': 'Diseñador',
    'nicho': 'Nicho',
    'ultra-nicho': 'Ultra Nicho',
    'original-blend': 'Creación propia',
    'creacion-propia': 'Creación propia',
    'vency': 'Vency'
  };

  function buildSolCard(item) {
    // item fields: id, name, brand, image, cat, _isKV, _kvEntry (raw KV obj),
    //              isIcon — set for vency icon-series items
    var isKV       = !!item._isKV;
    var kvEntry    = item._kvEntry || null;
    var isArchived = isKV ? (kvEntry && kvEntry.status === 'archived') : _archivedBase.has(item.id);
    var avail      = getAvail(item.id);

    var card = document.createElement('div');
    card.className = 'sol-card'
      + (!avail ? ' sol-card--unavailable' : '')
      + (isArchived ? ' sol-card--archived' : '');
    card.dataset.id = item.id;

    // Image
    var imgEl;
    if (isKV && kvEntry && kvEntry.imageId) {
      imgEl = document.createElement('img');
      imgEl.className = 'sol-card__img';
      imgEl.src = '/api/catalog-image/' + kvEntry.imageId;
      imgEl.alt = (item.brand ? item.brand + ' ' : '') + item.name;
      imgEl.loading = 'lazy';
    } else if (item.image && item.image !== 'assets/images/_webp/default-bottle-400.webp') {
      imgEl = document.createElement('img');
      imgEl.className = 'sol-card__img';
      imgEl.src = item.image;
      imgEl.alt = (item.brand ? item.brand + ' ' : '') + item.name;
      imgEl.loading = 'lazy';
    } else {
      imgEl = document.createElement('div');
      imgEl.className = 'sol-card__img sol-card__img--placeholder';
    }
    card.appendChild(imgEl);

    // Body
    var body = document.createElement('div');
    body.className = 'sol-card__body';

    var head = document.createElement('div');
    head.className = 'sol-card__head';
    if (item.brand) {
      var brandEl = document.createElement('span');
      brandEl.className = 'sol-card__brand';
      brandEl.textContent = item.brand;
      head.appendChild(brandEl);
      var sep = document.createElement('span');
      sep.className = 'sol-card__sep';
      sep.textContent = '\xb7';
      sep.setAttribute('aria-hidden', 'true');
      head.appendChild(sep);
    }
    var nameEl = document.createElement('span');
    nameEl.className = 'sol-card__name';
    nameEl.textContent = item.name;
    head.appendChild(nameEl);

    var badge = document.createElement('span');
    badge.className = 'sol-badge-status sol-badge-status--' + (isArchived ? 'archived' : 'approved');
    badge.textContent = isArchived ? 'Archivada' : 'Activa';
    head.appendChild(badge);
    body.appendChild(head);

    var meta = document.createElement('div');
    meta.className = 'sol-card__meta';
    var catSpan = document.createElement('span');
    catSpan.textContent = CAT_LABELS[item.cat] || item.cat || '';
    meta.appendChild(catSpan);
    if (item.gender) {
      var genSpan = document.createElement('span');
      genSpan.textContent = item.gender;
      meta.appendChild(genSpan);
    } else if (isKV && kvEntry && kvEntry.gender) {
      var genSpan = document.createElement('span');
      genSpan.textContent = kvEntry.gender;
      meta.appendChild(genSpan);
    }
    if (item.isIcon) {
      var iconSpan = document.createElement('span');
      iconSpan.textContent = 'Icon Series';
      meta.appendChild(iconSpan);
    }
    body.appendChild(meta);

    var chips = buildNoteChips(item.notes || (isKV && kvEntry && kvEntry.notes) || '');
    if (chips) body.appendChild(chips);
    card.appendChild(body);

    // Actions
    var actions = document.createElement('div');
    actions.className = 'sol-card__actions';

    // Availability toggle
    var availBtn = document.createElement('button');
    availBtn.className = 'sol-avail-btn';
    availBtn.type = 'button';
    availBtn.setAttribute('aria-pressed', String(avail));
    availBtn.textContent = avail ? 'Disponible' : 'No disponible';
    availBtn.addEventListener('click', function () {
      var newVal = !getAvail(item.id);
      setAvail(item.id, newVal);
      availBtn.setAttribute('aria-pressed', String(newVal));
      availBtn.textContent = newVal ? 'Disponible' : 'No disponible';
      card.classList.toggle('sol-card--unavailable', !newVal);
      fetch('/api/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, available: newVal, tok: token })
      }).then(function (r) { if (!r.ok) throw r; }).catch(function (r) {
        setAvail(item.id, !newVal);
        availBtn.setAttribute('aria-pressed', String(!newVal));
        availBtn.textContent = !newVal ? 'Disponible' : 'No disponible';
        card.classList.toggle('sol-card--unavailable', newVal);
        showToast(adminErrorMsg(r), true);
      });
    });
    actions.appendChild(availBtn);

    // Edit (all items)
    var editBtn = document.createElement('button');
    editBtn.className = 'sol-btn sol-btn--edit';
    editBtn.type = 'button';
    editBtn.textContent = 'Editar';
    editBtn.addEventListener('click', function () { openEditModal(item); });
    actions.appendChild(editBtn);

    // Archive / Restore
    if (!isArchived) {
      var archBtn = document.createElement('button');
      archBtn.className = 'sol-btn sol-btn--archive';
      archBtn.type = 'button';
      archBtn.textContent = 'Archivar';
      archBtn.addEventListener('click', function () {
        archBtn.disabled = true;
        if (isKV) {
          fetch('/api/catalog-request', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: item.id, action: 'archive', tok: token })
          }).then(function () { _refreshAfterKvAction(); })
            .catch(function () { archBtn.disabled = false; showToast('Error. Intentá de nuevo.'); });
        } else {
          _archivedBase.add(item.id);
          fetch('/api/catalog-archive', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: item.id, archived: true, tok: token })
          }).then(function (r) { if (!r.ok) throw r; renderCatList(searchInput ? searchInput.value : ''); })
            .catch(function (r) { _archivedBase.delete(item.id); archBtn.disabled = false; showToast(adminErrorMsg(r), true); });
        }
      });
      actions.appendChild(archBtn);
    } else {
      var restBtn = document.createElement('button');
      restBtn.className = 'sol-btn sol-btn--restore';
      restBtn.type = 'button';
      restBtn.textContent = 'Restaurar';
      restBtn.addEventListener('click', function () {
        restBtn.disabled = true;
        if (isKV) {
          fetch('/api/catalog-request', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: item.id, action: 'restore', tok: token })
          }).then(function () { _refreshAfterKvAction(); })
            .catch(function () { restBtn.disabled = false; showToast('Error. Intentá de nuevo.'); });
        } else {
          _archivedBase.delete(item.id);
          fetch('/api/catalog-archive', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: item.id, archived: false, tok: token })
          }).then(function (r) { if (!r.ok) throw r; renderCatList(searchInput ? searchInput.value : ''); })
            .catch(function (r) { _archivedBase.add(item.id); restBtn.disabled = false; showToast(adminErrorMsg(r), true); });
        }
      });
      actions.appendChild(restBtn);
    }

    // Delete (KV entries: permanent removal; static entries: separate permanent tombstone)
    var delBtn = document.createElement('button');
    delBtn.className = 'sol-btn sol-btn--delete';
    delBtn.type = 'button';
    delBtn.textContent = 'Eliminar';
    delBtn.addEventListener('click', function () { openDeleteModal(item); });
    actions.appendChild(delBtn);

    card.appendChild(actions);
    card.appendChild(buildWebInfo(item)); /* ocupa todo el ancho, debajo de la fila de la tarjeta */
    return card;
  }

  /* 401/503 del servidor → mensaje claro; cualquier otro error → genérico. */
  function adminErrorMsg(r) {
    if (r && r.status === 401) return 'Contraseña no válida para el servidor. Cerrá sesión y volvé a entrar.';
    if (r && r.status === 503) return 'Falta configurar ADMIN_TOKEN en Cloudflare.';
    return 'Error. Intentá de nuevo.';
  }

  function _refreshAfterKvAction() {
    fetch('/api/catalog-request').then(function (r) { return r.json(); }).then(function (entries) {
      _kvCatalogEntries = Array.isArray(entries) ? entries : [];
      buildCatalog();
      renderFragList(searchInput ? searchInput.value : '');
      renderInvList(searchInput ? searchInput.value : '');
    }).catch(function () {}).then(function () { loadSolicitudes(); });
  }

  function appendSolPage() {
    var start = solPage * PAGE_SIZE;
    var slice = solFilteredList.slice(start, start + PAGE_SIZE);
    var frag  = document.createDocumentFragment();
    slice.forEach(function (item) { frag.appendChild(buildSolCard(item)); });
    solListEl.appendChild(frag);
    solPage++;
    if (solPage * PAGE_SIZE >= solFilteredList.length && solObserver) {
      solObserver.disconnect();
      solObserver = null;
    }
  }

  // Etiquetas que se muestran en el catálogo del sitio: "Nuevo" y temporada.
  // ── Ficha del sitio por perfume: etiquetas, "a qué huele" y reseñas ─────────────
  var SEASONS = [['', 'Sin temporada'], ['verano', 'Verano'], ['invierno', 'Invierno'], ['todo', 'Todo el año']];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function avgOf(list) { return list.length ? list.reduce(function (s, r) { return s + r.estrellas; }, 0) / list.length : 0; }
  function fmtAvg(n) { return n.toFixed(1).replace('.', ','); }
  function stars(n) { return '\u2605'.repeat(n) + '\u2606'.repeat(5 - n); }
  function todayISO() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  // Perfume que la tienda anuncia (uno solo). Cada ficha abierta registra aquí cómo repintarse.
  var _anuncio = null;
  var _anuncioPaint = {};
  function setAnuncio(id) {
    _anuncio = id;
    Object.keys(_anuncioPaint).forEach(function (k) { _anuncioPaint[k](); });
  }

  // Notas del perfume como etiquetas (si vienen como lista); si es una frase, como texto.
  function buildNoteChips(notes) {
    var parts = String(notes || '').split(/\s*[,\u00B7]\s*/).filter(Boolean);
    if (!parts.length) return null;
    var box = el('div', 'sol-notes');
    box.appendChild(el('span', 'sol-notes__label', 'Notas'));
    if (parts.length > 1 && parts.every(function (p) { return p.length <= 30; })) {
      parts.forEach(function (p) { p = p.replace(/-/g, ' '); box.appendChild(el('span', 'sol-chip sol-chip--note', p.charAt(0).toUpperCase() + p.slice(1))); });
    } else {
      box.appendChild(el('span', 'sol-notes__text', parts.join(', ')));
    }
    return box;
  }

  function postReview(payload, onOk) {
    payload.tok = token;
    fetch('/api/catalog-reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) { if (!r.ok) throw r; return reloadReviews(); })
      .then(function () { if (onOk) onOk(); })
      .catch(function (r) { showToast(adminErrorMsg(r), true); });
  }

  // Solo recarga los datos: cada ficha se redibuja sola (no se pierde la posición en la lista).
  function reloadReviews() {
    return fetch('/api/catalog-reviews', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { _reviews = d.reviews || {}; });
  }

  // Reseñas de clientes: el admin carga solo las que el cliente autorizó publicar.
  function buildReviewsSection(item, onChange) {
    var box = el('div', 'sol-rev');
    function render() {
      var list = _reviews[item.id] || [];
      box.innerHTML = '';
      box.appendChild(el('div', 'sol-rev__sum', list.length ? '\u2605 ' + fmtAvg(avgOf(list)) + ' \u00B7 ' + list.length + (list.length === 1 ? ' rese\u00F1a' : ' rese\u00F1as') : 'A\u00FAn sin rese\u00F1as'));
      list.forEach(function (r) {
        var row = el('div', 'sol-rev__item');
        var top = el('div', 'sol-rev__top');
        top.appendChild(el('span', 'sol-rev__stars', stars(r.estrellas)));
        top.appendChild(el('span', 'sol-rev__who', r.alias + ' \u00B7 ' + r.fecha));
        var del = el('button', 'sol-rev__del', 'Borrar');
        del.type = 'button';
        del.addEventListener('click', function () {
          if (!window.confirm('\u00BFBorrar esta rese\u00F1a de ' + r.alias + '? No se puede deshacer.')) return;
          postReview({ action: 'delete', id: item.id, rid: r.rid }, function () { render(); onChange(); });
        });
        top.appendChild(del);
        row.appendChild(top);
        row.appendChild(el('p', 'sol-rev__text', r.texto));
        box.appendChild(row);
      });

      var form = el('form', 'sol-rev__form');
      form.appendChild(el('div', 'sol-rev__formtitle', 'Agregar rese\u00F1a'));
      var starsRow = el('div', 'sol-starpick');
      starsRow.setAttribute('role', 'radiogroup');
      starsRow.setAttribute('aria-label', 'Estrellas');
      var val = 5, starBtns = [];
      function paint() { starBtns.forEach(function (b, i) { b.classList.toggle('is-on', i < val); b.setAttribute('aria-checked', String(i + 1 === val)); }); }
      for (var i = 1; i <= 5; i++) {
        (function (n) {
          var b = el('button', 'sol-starpick__btn', '\u2605');
          b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', n + (n === 1 ? ' estrella' : ' estrellas'));
          b.addEventListener('click', function () { val = n; paint(); });
          starBtns.push(b); starsRow.appendChild(b);
        })(i);
      }
      paint();
      form.appendChild(starsRow);
      var line = el('div', 'sol-rev__row');
      var alias = el('input'); alias.name = 'alias'; alias.maxLength = 40; alias.placeholder = 'Alias (ej. Mar\u00EDa G.)'; alias.required = true;
      var fecha = el('input'); fecha.name = 'fecha'; fecha.type = 'date'; fecha.required = true; fecha.value = todayISO();
      line.appendChild(alias); line.appendChild(fecha);
      form.appendChild(line);
      var texto = el('textarea'); texto.name = 'texto'; texto.maxLength = 500; texto.rows = 3; texto.placeholder = 'Lo que dijo el cliente'; texto.required = true;
      form.appendChild(texto);
      var cnt = el('div', 'sol-count', '0/500');
      texto.addEventListener('input', function () { cnt.textContent = texto.value.length + '/500'; });
      form.appendChild(cnt);
      var consent = el('label', 'sol-rev__consent');
      var cb = el('input'); cb.type = 'checkbox'; cb.name = 'consentimiento';
      consent.appendChild(cb);
      consent.appendChild(document.createTextNode(' El cliente autoriz\u00F3 publicar esta rese\u00F1a'));
      form.appendChild(consent);
      var submit = el('button', 'sol-btn sol-btn--edit', 'Agregar rese\u00F1a'); submit.type = 'submit';
      form.appendChild(submit);
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!cb.checked) { showToast('Falta el consentimiento del cliente', true); return; }
        postReview({ action: 'add', id: item.id, consentimiento: true, estrellas: val, alias: alias.value, fecha: fecha.value, texto: texto.value },
          function () { showToast('Rese\u00F1a agregada'); render(); onChange(); });
      });
      box.appendChild(form);
    }
    render();
    return box;
  }

  /* ── Campañas y códigos ── */
  function setupCampanas() {
    var caja = document.getElementById('js-campanas');
    if (!caja) return;
    var AMBITO = { todo: 'Toda la tienda', verano: 'Perfumes de verano', invierno: 'Perfumes de invierno' };
    var campanas = null, editando = null;
    var form = document.getElementById('js-camp-form'), lista = document.getElementById('js-camp-lista');
    var f = form.elements, titulo = document.getElementById('js-camp-titulo');
    var cancelar = document.getElementById('js-camp-cancelar'), error = document.getElementById('js-camp-error');

    function hoy(n) { return new Date(Date.now() - 6 * 3600000 + (n || 0) * 86400000).toISOString().slice(0, 10); }
    function mas(iso, n) { return new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10); }
    /* n-ésimo día de la semana del mes (0 = domingo). */
    function nEsimo(a, mes, dia, n) {
      var d = new Date(Date.UTC(a, mes - 1, 1));
      return new Date(Date.UTC(a, mes - 1, 1 + (dia - d.getUTCDay() + 7) % 7 + (n - 1) * 7)).toISOString().slice(0, 10);
    }
    /* Fechas comerciales de Costa Rica: [nombre, primer día, último día] de un año. */
    var FECHAS = [
      ['San Valent\u00EDn', function (a) { return [a + '-02-01', a + '-02-14']; }],
      ['D\u00EDa del Padre', function (a) { var d = nEsimo(a, 6, 0, 3); return [mas(d, -13), d]; }],
      ['D\u00EDa de la Madre', function (a) { return [a + '-08-02', a + '-08-15']; }],
      ['Black Friday', function (a) { var d = mas(nEsimo(a, 11, 4, 4), 1); return [d, mas(d, 3)]; }],
      ['Navidad', function (a) { return [a + '-12-01', a + '-12-24']; }]
    ];
    var chips = document.getElementById('js-camp-fechas');
    FECHAS.forEach(function (x) {
      var b = el('button', 'sol-btn sol-btn--edit', x[0]); b.type = 'button';
      b.addEventListener('click', function () {
        var a = +hoy().slice(0, 4), r = x[1](a);
        if (r[1] < hoy()) r = x[1](a + 1);
        f.nombre.value = x[0];
        f.desde.value = r[0] < hoy() ? hoy() : r[0];
        f.hasta.value = r[1];
      });
      chips.appendChild(b);
    });

    function estado(c) { return c.hasta < hoy() ? 'Terminada' : c.desde > hoy() ? 'Programada' : 'Activa'; }
    function corta(iso) { return new Date(iso + 'T12:00:00').toLocaleDateString('es-CR', { day: 'numeric', month: 'short', year: 'numeric' }); }

    function limpiar() {
      editando = null; form.reset(); error.textContent = '';
      f.desde.value = hoy(); f.hasta.value = hoy(14);
      titulo.textContent = 'Nueva campa\u00F1a'; cancelar.hidden = true;
    }
    cancelar.addEventListener('click', limpiar);

    function pintar() {
      lista.innerHTML = '';
      if (!campanas.length) { lista.appendChild(el('p', 'sol-sec__hint', 'Todav\u00EDa no hay campa\u00F1as.')); return; }
      var orden = { Activa: 0, Programada: 1, Terminada: 2 };
      campanas.slice().sort(function (a, b) { return orden[estado(a)] - orden[estado(b)] || (a.desde < b.desde ? -1 : 1); }).forEach(function (c) {
        var fila = el('div', 'sol-camp__item'), est = estado(c);
        var top = el('div', 'sol-camp__top');
        top.appendChild(el('strong', null, c.nombre + ' \u2212' + c.pct + '%'));
        top.appendChild(el('span', 'sol-chip sol-chip--' + (est === 'Activa' ? 'ok' : est === 'Programada' ? 'season' : 'empty'), est));
        fila.appendChild(top);
        fila.appendChild(el('span', 'sol-camp__datos', AMBITO[c.ambito] + ' \u00B7 ' + corta(c.desde) + ' al ' + corta(c.hasta)));
        fila.appendChild(el('span', 'sol-camp__datos', c.codigo ? 'Con el c\u00F3digo ' + c.codigo : 'Se aplica sola, sin c\u00F3digo'));
        var acc = el('div', 'sol-camp__acc');
        function boton(t, cls, fn) { var b = el('button', 'sol-btn ' + cls, t); b.type = 'button'; b.addEventListener('click', fn); acc.appendChild(b); }
        boton('Editar', 'sol-btn--edit', function () {
          limpiar(); editando = c.id;
          ['nombre', 'pct', 'desde', 'hasta', 'ambito', 'codigo'].forEach(function (k) { f[k].value = c[k]; });
          titulo.textContent = 'Editar ' + c.nombre; cancelar.hidden = false;
          form.scrollIntoView({ block: 'center' }); f.nombre.focus({ preventScroll: true });
        });
        if (c.codigo && est !== 'Terminada') boton('Copiar enlace', 'sol-btn--edit', function () {
          var url = location.origin + '/catalogo?codigo=' + c.codigo;
          navigator.clipboard.writeText(url).then(function () { showToast('Enlace copiado: el c\u00F3digo queda puesto al abrirlo'); })
            .catch(function () { window.prompt('Copie este enlace:', url); });
        });
        boton('Borrar', 'sol-btn--delete', function () {
          if (!window.confirm('\u00BFBorrar la campa\u00F1a ' + c.nombre + '? Los precios vuelven a lo normal de inmediato.')) return;
          enviar({ accion: 'borrar', id: c.id }, 'Campa\u00F1a borrada');
        });
        fila.appendChild(acc);
        lista.appendChild(fila);
      });
    }

    function enviar(datos, msg) {
      datos.tok = token;
      return fetch('/api/campanas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(datos)
      }).then(function (r) { if (!r.ok) throw r; return r.json(); })
        .then(function (d) {
          campanas = d.campanas; pintar();
          if (msg) { limpiar(); showToast(msg); P.refrescar(); }
        });
    }
    function fallo(r) { showToast(adminErrorMsg(r), true); }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      error.textContent = '';
      var c = { nombre: f.nombre.value.trim(), pct: +f.pct.value, desde: f.desde.value, hasta: f.hasta.value, ambito: f.ambito.value, codigo: f.codigo.value.trim().toUpperCase() };
      if (editando) c.id = editando;
      var dias = (Date.parse(c.hasta) - Date.parse(c.desde)) / 86400000;
      error.textContent = !c.nombre ? 'Falta el nombre.'
        : !(dias >= 0) ? 'El \u00FAltimo d\u00EDa debe ser igual o posterior al primero.'
        : dias > 90 ? 'Una campa\u00F1a dura 90 d\u00EDas como m\u00E1ximo.'
        : c.hasta < hoy() ? 'El \u00FAltimo d\u00EDa ya pas\u00F3.'
        : c.codigo && !/^[A-Z0-9]{4,20}$/.test(c.codigo) ? 'El c\u00F3digo lleva de 4 a 20 letras o n\u00FAmeros, sin espacios ni tildes.' : '';
      if (error.textContent) return;
      var btn = form.querySelector('[type=submit]'); btn.disabled = true;
      enviar({ accion: 'guardar', campana: c }, c.desde > hoy() ? 'Campa\u00F1a programada' : 'Campa\u00F1a activa')
        .catch(function (r) {
          if (r && r.status === 409) error.textContent = 'Ya hay otra campa\u00F1a con ese c\u00F3digo en esas fechas.';
          else fallo(r);
        }).then(function () { btn.disabled = false; });
    });

    limpiar();
    caja.addEventListener('toggle', function () { if (caja.open && !campanas) enviar({ accion: 'listar' }).catch(fallo); });
  }
  setupCampanas();

  // Liquidación: descuento hasta una fecha. Nada cambia en la tienda hasta tocar el botón.
  function buildLiquidacion(item, onChange) {
    var sec = el('section', 'sol-sec');
    var actual = P.liq(item.id);
    var pct = actual ? actual.pct : 20;

    var wrap = el('label', 'sol-switch sol-switch--row');
    var sw = el('input', 'sol-show-archived-toggle'); sw.type = 'checkbox'; sw.setAttribute('role', 'switch'); sw.checked = !!actual;
    wrap.appendChild(sw); wrap.appendChild(el('span', null, 'Poner en liquidaci\u00F3n'));
    sec.appendChild(el('h4', 'sol-sec__title', 'Liquidaci\u00F3n'));
    sec.appendChild(wrap);

    var box = el('div', 'sol-liq');
    var seg = el('div', 'sol-seg'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Descuento');
    var btns = [20, 30, 40, 50].map(function (n) {
      var b = el('button', 'sol-seg__btn', '\u2212' + n + '%'); b.type = 'button'; b.setAttribute('role', 'radio');
      b.addEventListener('click', function () { pct = n; paint(); });
      seg.appendChild(b); return b;
    });
    box.appendChild(seg);

    var fechaWrap = el('label', 'sol-liq__fecha', '\u00DAltimo d\u00EDa ');
    var fecha = el('input'); fecha.type = 'date'; fecha.required = true;
    function enDias(n) { return new Date(Date.now() - 6 * 3600000 + n * 86400000).toISOString().slice(0, 10); }
    fecha.min = enDias(0); fecha.max = enDias(90);
    fecha.value = actual ? actual.hasta : enDias(14);
    fecha.addEventListener('change', paint);
    fechaWrap.appendChild(fecha);
    box.appendChild(fechaWrap);

    var precios = el('div', 'sol-liq__precios');
    box.appendChild(precios);
    box.appendChild(el('div', 'sol-sec__hint', 'La tienda muestra el precio anterior tachado, el nuevo y la fecha. Al d\u00EDa siguiente vuelve solo al precio normal. Tenga producto suficiente para esas fechas.'));
    var ok = el('button', 'sol-btn sol-btn--edit'); ok.type = 'button';
    box.appendChild(ok);
    sec.appendChild(box);

    function paint() {
      actual = P.liq(item.id);
      box.hidden = !sw.checked;
      btns.forEach(function (b, i) { var on = [20, 30, 40, 50][i] === pct; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); });
      var tier = item._type === 'vency' ? 'vency' : item.cat;
      precios.innerHTML = '';
      [['decant', 'Decant'], ['30ml', '30 ml'], ['100ml', '100 ml']].forEach(function (f) {
        var antes = P.lista(f[0], tier), r = el('div');
        r.appendChild(el('span', null, f[1]));
        r.appendChild(el('s', null, colones(antes)));
        r.appendChild(el('strong', null, colones(P.rebajar(antes, { pct: pct }))));
        precios.appendChild(r);
      });
      var igual = actual && actual.pct === pct && actual.hasta === fecha.value;
      ok.textContent = igual ? 'Activa en la tienda' : actual ? 'Guardar cambios' : 'Activar liquidaci\u00F3n';
      ok.disabled = !!igual || !fecha.checkValidity();
    }

    function enviar(datos, msg) {
      sw.disabled = ok.disabled = true;
      datos.id = item.id; datos.tok = token;
      fetch('/api/catalog-liquidacion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(datos)
      }).then(function (r) { if (!r.ok) throw r; return r.json(); })
        .then(function (d) { P.usar({ liq: d.items }); showToast(msg); onChange(); })
        .catch(function (r) { sw.checked = !!P.liq(item.id); showToast(adminErrorMsg(r), true); })
        .then(function () { sw.disabled = false; paint(); });
    }
    sw.addEventListener('change', function () {
      if (!sw.checked && P.liq(item.id)) enviar({ activo: false }, item.name + ' volvi\u00F3 a su precio normal');
      else paint();
    });
    ok.addEventListener('click', function () {
      enviar({ activo: true, pct: pct, hasta: fecha.value }, item.name + ' est\u00E1 en liquidaci\u00F3n hasta el ' + P.fecha(fecha.value));
    });
    paint();
    return sec;
  }

  // Panel desplegable: la fila de estado se ve siempre; las secciones se abren para editar.
  function buildWebInfo(item) {
    var tg = _tags[item.id] || {};
    var state = { nuevo: !!tg.nuevo, temporada: tg.temporada || '', historia: tg.historia || '' };
    var det = el('details', 'sol-web');
    var sum = el('summary', 'sol-web__sum');
    det.appendChild(sum);

    function chip(text, kind) { return el('span', 'sol-chip sol-chip--' + kind, text); }
    function refresh() {
      sum.innerHTML = '';
      var chips = el('span', 'sol-web__chips');
      if (_anuncio === item.id) chips.appendChild(chip('Anunciado', 'nuevo'));
      var lq = P.liq(item.id);
      if (lq) chips.appendChild(chip('Liquidaci\u00F3n \u2212' + lq.pct + '%', 'liq'));
      if (state.nuevo) chips.appendChild(chip('Nuevo', 'nuevo'));
      if (state.temporada) chips.appendChild(chip(SEASONS.filter(function (s) { return s[0] === state.temporada; })[0][1], 'season'));
      var rv = _reviews[item.id] || [];
      if (rv.length) chips.appendChild(chip('\u2605 ' + fmtAvg(avgOf(rv)) + ' (' + rv.length + ')', 'rating'));
      if (state.historia) chips.appendChild(chip('Texto listo', 'ok'));
      else if ((window.VENCY_STORIES || {})[item.id]) chips.appendChild(chip('Texto borrador', 'draft'));
      else chips.appendChild(chip('Sin texto', 'empty'));
      sum.appendChild(chips);
      sum.appendChild(el('span', 'sol-web__edit', 'Editar ficha'));
    }

    var body = el('div', 'sol-web__body');

    // 1) Etiquetas
    var sec1 = el('section', 'sol-sec');
    sec1.appendChild(el('h4', 'sol-sec__title', 'Etiquetas'));
    var row1 = el('div', 'sol-sec__row');
    var swWrap = el('label', 'sol-switch');
    var cb = el('input', 'sol-show-archived-toggle'); cb.type = 'checkbox'; cb.setAttribute('role', 'switch'); cb.checked = state.nuevo;
    swWrap.appendChild(cb); swWrap.appendChild(el('span', null, 'Nuevo'));
    row1.appendChild(swWrap);
    var seg = el('div', 'sol-seg'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Temporada');
    var segBtns = SEASONS.map(function (s) {
      var b = el('button', 'sol-seg__btn', s[1]); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.val = s[0];
      b.addEventListener('click', function () { state.temporada = s[0]; paintSeg(); save(); });
      seg.appendChild(b); return b;
    });
    function paintSeg() { segBtns.forEach(function (b) { var on = b.dataset.val === state.temporada; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); }); }
    paintSeg();
    row1.appendChild(seg);
    sec1.appendChild(row1);
    // Anuncio en la tienda: se guarda aparte de las etiquetas porque solo hay uno a la vez.
    var anWrap = el('label', 'sol-switch sol-switch--row');
    var an = el('input', 'sol-show-archived-toggle'); an.type = 'checkbox'; an.setAttribute('role', 'switch');
    anWrap.appendChild(an); anWrap.appendChild(el('span', null, 'Anunciar en la tienda'));
    sec1.appendChild(anWrap);
    var anHint = el('div', 'sol-sec__hint', 'Aparece al centro de la tienda, una vez por visitante. Solo se anuncia un perfume a la vez. ');
    var anSee = el('a', null, 'Ver cómo queda');
    anSee.href = '/?anuncio=' + encodeURIComponent(item.id); anSee.target = '_blank'; anSee.rel = 'noopener';
    anHint.appendChild(anSee);
    sec1.appendChild(anHint);
    an.addEventListener('change', function () {
      var prevId = _anuncio, on = an.checked;
      setAnuncio(on ? item.id : null);
      fetch('/api/catalog-anuncio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, activo: on, tok: token })
      }).then(function (r) { if (!r.ok) throw r; return r.json(); })
        .then(function (d) { setAnuncio(d.id); showToast(on ? 'La tienda ya anuncia ' + item.name : 'Anuncio apagado'); })
        .catch(function (r) { setAnuncio(prevId); showToast(adminErrorMsg(r), true); });
    });
    _anuncioPaint[item.id] = function () { an.checked = _anuncio === item.id; refresh(); };
    an.checked = _anuncio === item.id;
    body.appendChild(sec1);
    body.appendChild(buildLiquidacion(item, refresh));

    // 2) A qué huele
    var sec2 = el('section', 'sol-sec');
    var t2 = el('h4', 'sol-sec__title', 'A qu\u00E9 huele');
    var saved = el('span', 'sol-sec__saved'); saved.setAttribute('role', 'status');
    t2.appendChild(saved);
    sec2.appendChild(t2);
    var hist = el('textarea', 'sol-card__hist');
    hist.rows = 4; hist.maxLength = 600;
    hist.placeholder = 'Dos o cuatro frases sobre c\u00F3mo huele. Se muestra en la pesta\u00F1a "Notas e historia" del sitio.';
    hist.value = storyOf(item);
    if (!state.historia && hist.value) hist.classList.add('is-draft');
    var cnt2 = el('div', 'sol-count', hist.value.length + '/600');
    var hint = el('div', 'sol-sec__hint');
    function paintHint() { hint.textContent = (!state.historia && hist.value && hist.classList.contains('is-draft')) ? 'Es un borrador. Si lo editas, se guarda como texto final.' : ''; }
    paintHint();
    hist.addEventListener('input', function () { hist.classList.remove('is-draft'); cnt2.textContent = hist.value.length + '/600'; paintHint(); });
    sec2.appendChild(hist); sec2.appendChild(cnt2); sec2.appendChild(hint);
    body.appendChild(sec2);

    // 3) Rese\u00F1as
    var sec3 = el('section', 'sol-sec');
    sec3.appendChild(el('h4', 'sol-sec__title', 'Rese\u00F1as'));
    sec3.appendChild(buildReviewsSection(item, refresh));
    body.appendChild(sec3);
    det.appendChild(body);

    function save() {
      var prev = _tags[item.id];
      state.nuevo = cb.checked; state.historia = hist.value.trim();
      _tags[item.id] = { nuevo: state.nuevo, temporada: state.temporada, historia: state.historia };
      refresh();
      fetch('/api/catalog-tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, nuevo: state.nuevo, temporada: state.temporada, historia: state.historia, tok: token })
      }).then(function (r) { if (!r.ok) throw r; saved.textContent = 'Guardado \u2713'; setTimeout(function () { saved.textContent = ''; }, 2500); paintHint(); })
        .catch(function (r) {
          _tags[item.id] = prev; state.nuevo = !!(prev && prev.nuevo); state.temporada = (prev && prev.temporada) || ''; state.historia = (prev && prev.historia) || '';
          cb.checked = state.nuevo; paintSeg(); hist.value = (prev && prev.historia) || storyOf(item); refresh();
          showToast(adminErrorMsg(r), true);
        });
    }
    cb.addEventListener('change', save);
    hist.addEventListener('change', save);
    refresh();
    return det;
  }

  function renderCatList(query) {
    var q = (query || '').trim().toLowerCase();
    solFilteredList = solAllItems.filter(function (item) {
      var isArchived = item._isKV
        ? (item._kvEntry && item._kvEntry.status === 'archived')
        : _archivedBase.has(item.id);
      if (activeFilter === 'archived') {
        if (!isArchived) return false;
      } else {
        if (isArchived && !showArchivedSol) return false;
      }
      if (!catMatch(item)) return false;
      if (!q) return true;
      var t = item.name.toLowerCase() + (item.brand ? ' ' + item.brand.toLowerCase() : '');
      return t.indexOf(q) !== -1;
    });

    solPage = 0;
    solListEl.innerHTML = '';
    solEmptyEl.hidden = true;

    if (!solFilteredList.length) {
      solEmptyEl.hidden = false;
      return;
    }

    if (solObserver) { solObserver.disconnect(); solObserver = null; }
    appendSolPage();

    if (solFilteredList.length > PAGE_SIZE) {
      solObserver = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) appendSolPage();
      }, { rootMargin: '120px' });
      solObserver.observe(solSentinel);
    }
  }

  function loadSolicitudes() {
    solHintEl.hidden = false;
    solHintEl.textContent = 'Cargando…';
    solListEl.innerHTML = '';
    solEmptyEl.hidden = true;

    fetch('/api/catalog-request?all=1', { headers: { 'X-Admin-Token': token }, cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (kvEntries) {
        solHintEl.hidden = true;
        kvEntries = Array.isArray(kvEntries) ? kvEntries : [];

        // KV entries override static entries by brand|name
        var seen = {};
        function markSeen(brand, name) {
          var k = (brand || '').toLowerCase() + '|' + name.toLowerCase();
          if (seen[k]) return true;
          seen[k] = true;
          return false;
        }

        // 1. Add all KV entries first (they take priority)
        var kvItems = kvEntries.filter(function (e) {
          return !markSeen(e.brand || '', e.name);
        }).map(function (e) {
          return {
            id:       e.id,
            name:     e.name,
            brand:    e.brand || '',
            image:    e.imageId ? '/api/catalog-image/' + e.imageId : '',
            cat:      e.cat || 'disenador',
            notes:    e.notes || '',
            gender:   e.gender || '',
            _type:    'decant',
            _isKV:    true,
            _kvEntry: e,
            isIcon:   false
          };
        });

        // 2. Add static entries that don't have a KV override
        var baseItems = catalog.filter(function (f) { return !f._isKV; }).filter(function (f) {
          return !markSeen(f.brand || '', f.name);
        }).map(function (f) {
            return {
              id:     f.id,
              name:   f.name,
              brand:  f.brand || '',
              image:  f.image,
              cat:    f.cat || (f._type === 'vency' ? 'vency' : 'disenador'),
              notes:  f.notes || '',
              gender: f.gender || '',
              _type:  f._type,
              _isKV:  false,
              isIcon: !!f.isIcon
            };
          });

        solAllItems = kvItems.concat(baseItems);
        renderCatList(searchInput ? searchInput.value : '');
      })
      .catch(function () {
        solHintEl.textContent = 'Error al cargar.';
        solHintEl.hidden = false;
      });
  }

  function setupAddFragForm() {
    var form      = document.getElementById('js-add-frag-form');
    var submitBtn = document.getElementById('js-add-frag-submit');
    var statusEl  = document.getElementById('js-add-frag-status');
    var fileInput = document.getElementById('add-image');
    var preview   = document.getElementById('js-upload-preview');

    if (!form) return;

    // Collapse toggle (persisted in localStorage)
    var addHead = document.getElementById('js-add-head');
    if (addHead) {
      var addCollapsed = localStorage.getItem('vency_add_collapsed') === '1';
      form.hidden = addCollapsed;
      addHead.setAttribute('aria-expanded', String(!addCollapsed));
      addHead.addEventListener('click', function () {
        var collapsed = !form.hidden;
        form.hidden = collapsed;
        addHead.setAttribute('aria-expanded', String(!collapsed));
        localStorage.setItem('vency_add_collapsed', collapsed ? '1' : '0');
      });
      addHead.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addHead.click(); }
      });
    }

    // Image preview
    fileInput.addEventListener('change', function () {
      var file = fileInput.files[0];
      if (!file) return;
      var url = URL.createObjectURL(file);
      preview.innerHTML = '<img src="' + url + '" alt="Vista previa" style="max-width:100%;max-height:160px;border-radius:6px;object-fit:contain;">';
    });

    function isInStaticCatalog(brand, name) {
      var b = brand.toLowerCase();
      var n = name.toLowerCase();
      return (window.VENCY_FULL_CATALOG || []).some(function (f) {
        return (f.brand || '').toLowerCase() === b && f.name.toLowerCase() === n;
      }) || (window.VENCY_CATALOG || []).some(function (f) {
        if (f.category === 'icon-series' && f.inspiration) {
          return (f.inspiration.brand || '').toLowerCase() === b && f.inspiration.name.toLowerCase() === n;
        }
        return f.name.toLowerCase() === n;
      }) || _kvCatalogEntries.some(function (e) {
        return (e.brand || '').toLowerCase() === b && e.name.toLowerCase() === n;
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();

      var brand  = form.brand.value.trim();
      var name   = form.name.value.trim();
      var cat    = form.cat.value;
      var oilMl  = parseFloat(form.oil_ml ? form.oil_ml.value : '') || 0;

      if (!brand || !name || !cat) {
        statusEl.textContent = 'Completá los campos obligatorios.';
        statusEl.style.color = 'var(--state-error)';
        statusEl.hidden = false;
        return;
      }

      if (isInStaticCatalog(brand, name)) {
        statusEl.textContent = 'Esa fragancia ya está en el catálogo.';
        statusEl.style.color = 'var(--state-pending)';
        statusEl.hidden = false;
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Guardando…';
      statusEl.hidden = true;

      var prevBrand = brand;
      var prevCat   = cat;
      var prevCatSelect = document.querySelector('#js-add-frag-form .vency-select[data-name="cat"]');

      toWebpFile(fileInput.files[0], function (webpFile) {
        var fd = new FormData(form);
        // Replace the original file with the webp version if converted
        if (webpFile && fileInput.files[0] !== webpFile) {
          fd.delete('image');
          fd.append('image', webpFile);
        }
        fd.set('tok', token);
        fetch('/api/catalog-request', { method: 'POST', body: fd })
        .then(function (r) { return r.json(); })
        .then(function (res) {
          if (res.dupe) {
            statusEl.textContent = 'Esa fragancia ya está en el catálogo.';
            statusEl.style.color = 'var(--state-pending)';
            statusEl.hidden = false;
          } else if (res.ok) {
            // Seed inventory in GAS
            var gasPayload = {
              token: token, action: 'addCatalogEntry',
              brand: brand, name: name, cat: cat, gender: form.gender.value,
            };
            if (oilMl > 0) gasPayload.oil_ml = oilMl;
            fetch(EXEC_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain' },
              body: JSON.stringify(gasPayload),
            }).catch(function () {});

            // Seed inventory in KV so the public catalog sees it immediately
            if (oilMl > 0 && res.id) {
              inventory[res.id] = { oil_ml: oilMl };
              pushInventoryToKV();
            }

            form.reset();
            // Restore brand and category to keep adding from the same brand
            form.brand.value = prevBrand;
            if (prevCatSelect && prevCatSelect._setValue) prevCatSelect._setValue(prevCat);
            preview.innerHTML = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span class="sol-add-upload__hint">Tocá para elegir una imagen</span>';
            statusEl.textContent = '\xa1Fragancia agregada! Ya aparece en el cat\xe1logo.';
            statusEl.style.color = 'var(--state-success)';
            statusEl.hidden = false;
            // Refresh KV entries so Vender/Inventario tabs include the new fragrance
            fetch('/api/catalog-request')
              .then(function (r) { return r.json(); })
              .then(function (entries) {
                _kvCatalogEntries = Array.isArray(entries) ? entries : [];
                buildCatalog();
                renderFragList(searchInput ? searchInput.value : '');
                renderInvList(searchInput ? searchInput.value : '');
                loadSolicitudes();
              })
              .catch(function () {});
          } else {
            statusEl.textContent = 'Error al guardar. Intentá de nuevo.';
            statusEl.style.color = 'var(--state-error)';
            statusEl.hidden = false;
          }
        })
        .catch(function () {
          statusEl.textContent = 'Sin conexión. Intentá de nuevo.';
          statusEl.style.color = 'var(--state-error)';
          statusEl.hidden = false;
        })
        .finally(function () {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Agregar al catálogo';
        });
    }); // end toWebpFile callback
  }); // end form submit listener
  }

  if (showArchivedToggle) {
    showArchivedToggle.addEventListener('change', function () {
      showArchivedSol = showArchivedToggle.checked;
      renderCatList(searchInput ? searchInput.value : '');
    });
  }

  /* ── Image → webp helper ── */
  function toWebpFile(file, cb) {
    if (!file || file.type === 'image/webp') return cb(file);
    var img = new Image();
    var url = URL.createObjectURL(file);
    img.onload = function () {
      var c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      var ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      c.toBlob(function (blob) {
        URL.revokeObjectURL(url);
        if (!blob) return cb(file);
        cb(new File([blob], file.name.replace(/\.[^.]+$/, '.webp'), { type: 'image/webp' }));
      }, 'image/webp', 0.85);
    };
    img.onerror = function () { cb(file); };
    img.src = url;
  }

  setupAddFragForm();

  /* ── Edit modal ── */
  function openEditModal(item) {
    var modal     = document.getElementById('js-sol-modal');
    var backdrop  = document.getElementById('js-sol-modal-backdrop');
    var closeBtn  = document.getElementById('js-sol-modal-close');
    var cancelBtn = document.getElementById('js-sol-edit-cancel');
    var form      = document.getElementById('js-sol-edit-form');
    var statusEl  = document.getElementById('js-sol-edit-status');

    var isKV = !!item._isKV;
    var kv   = item._kvEntry || {};

    document.getElementById('sol-edit-id').value    = item.id || '';
    document.getElementById('sol-edit-tok').value   = token || '';
    document.getElementById('sol-edit-brand').value = kv.brand || item.brand || '';
    document.getElementById('sol-edit-name').value  = kv.name || item.name || '';
    var catSelect = document.querySelector('#js-sol-edit-form .vency-select[data-name="cat"]');
    var genderSelect = document.querySelector('#js-sol-edit-form .vency-select[data-name="gender"]');
    var badgeSelect  = document.querySelector('#js-sol-edit-form .vency-select[data-name="badge"]');
    if (catSelect && catSelect._setValue) catSelect._setValue(kv.cat || item.cat || '');
    if (genderSelect && genderSelect._setValue) genderSelect._setValue(kv.gender || item.gender || '');
    if (badgeSelect && badgeSelect._setValue) {
      var resolvedCat = kv.cat || item.cat || '';
      var defaultBadge = resolvedCat === 'creacion-propia' ? 'creacion-propia' : 'inspiracion-elevada';
      badgeSelect._setValue(kv.badge || defaultBadge);
    }
    document.getElementById('sol-edit-notes').value = kv.notes || item.notes || '';

    var currentImg = isKV ? kv.imageId : item.image;
    var prevHtml;
    if (currentImg && currentImg !== 'assets/images/_webp/default-bottle-400.webp') {
      var src = isKV ? '/api/catalog-image/' + currentImg : currentImg;
      prevHtml = '<img src="' + src + '" alt="Imagen actual" style="max-width:100%;max-height:160px;border-radius:6px;object-fit:contain;">';
    } else {
      prevHtml = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span class="sol-add-upload__hint">Tocá para cambiar la imagen</span>';
    }
    document.getElementById('js-edit-upload-preview').innerHTML = prevHtml;
    statusEl.hidden = true;
    openModal(modal, closeBtn);

    function close() { closeModal(modal); }
    backdrop.onclick = close;
    closeBtn.onclick = close;
    cancelBtn.onclick = close;

    document.getElementById('sol-edit-image').onchange = function () {
      var file = this.files[0];
      if (!file) return;
      var url = URL.createObjectURL(file);
      document.getElementById('js-edit-upload-preview').innerHTML = '<img src="' + url + '" alt="Vista previa" style="max-width:100%;max-height:160px;border-radius:6px;object-fit:contain;">';
    };

    form.onsubmit = function (e) {
      e.preventDefault();
      var submitBtn = document.getElementById('js-sol-edit-submit');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Guardando…';
      statusEl.hidden = true;

      var editImageInput = document.getElementById('sol-edit-image');
      toWebpFile(editImageInput.files[0], function (webpFile) {
        var fd = new FormData(form);
        if (webpFile && editImageInput.files[0] !== webpFile) {
          fd.delete('image');
          fd.append('image', webpFile);
        }
        fd.set('tok', token);

        // If editing a KV entry → PATCH with action=update
        // If editing a static entry → POST to create an override KV entry
        if (isKV) {
          fd.set('action', 'update');
          if (!fd.get('cat'))    fd.delete('cat');
          if (!fd.get('gender')) fd.delete('gender');
          fetch('/api/catalog-request', { method: 'PATCH', body: fd })
            .then(function (r) { return r.json(); }).then(function (res) {
              if (res.ok) {
                statusEl.textContent = 'Cambios guardados.';
                statusEl.style.color = 'var(--state-success)';
                statusEl.hidden = false;
                _refreshAfterKvAction();
                setTimeout(close, 1200);
              } else {
                statusEl.textContent = 'Error al guardar.';
                statusEl.style.color = 'var(--state-error)';
                statusEl.hidden = false;
              }
            }).catch(function () {
              statusEl.textContent = 'Sin conexión. Intentá de nuevo.';
              statusEl.style.color = 'var(--state-error)';
              statusEl.hidden = false;
            }).finally(function () {
              submitBtn.disabled = false;
              submitBtn.textContent = 'Guardar cambios';
            });
        } else {
          // POST to create a new KV entry (override)
          if (!fd.get('cat'))    fd.set('cat', item.cat || 'disenador');
          if (!fd.get('gender')) fd.set('gender', 'unisex');
          fetch('/api/catalog-request', { method: 'POST', body: fd })
            .then(function (r) { return r.json(); }).then(function (res) {
              if (res.ok) {
                statusEl.textContent = 'Guardado como edición.';
                statusEl.style.color = 'var(--state-success)';
                statusEl.hidden = false;
                _refreshAfterKvAction();
                setTimeout(close, 1200);
              } else {
                statusEl.textContent = 'Error al guardar.';
                statusEl.style.color = 'var(--state-error)';
                statusEl.hidden = false;
              }
            }).catch(function () {
              statusEl.textContent = 'Sin conexión. Intentá de nuevo.';
              statusEl.style.color = 'var(--state-error)';
              statusEl.hidden = false;
            }).finally(function () {
              submitBtn.disabled = false;
              submitBtn.textContent = 'Guardar cambios';
            });
        }
      }); // end toWebpFile
    };
  }

  /* ── Delete confirmation modal ── */
  function openDeleteModal(item) {
    var modal     = document.getElementById('js-del-modal');
    var backdrop  = document.getElementById('js-del-modal-backdrop');
    var desc      = document.getElementById('js-del-desc');
    var cancelBtn = document.getElementById('js-del-cancel');
    var confirmBtn = document.getElementById('js-del-confirm');

    desc.innerHTML = 'Estás seguro de eliminar <strong>' + escapeHtml_(item.brand) + ' &mdash; ' + escapeHtml_(item.name) + '</strong>? Esta acción no se puede deshacer.';
    openModal(modal, cancelBtn);

    function close() { closeModal(modal); }
    backdrop.onclick = close;
    cancelBtn.onclick = close;

    confirmBtn.onclick = function () {
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Eliminando…';

      if (item._isKV) {
        fetch('/api/catalog-request', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: item.id, action: 'delete', tok: token })
        }).then(function (r) { return r.json(); }).then(function (res) {
          if (res.ok) { close(); _refreshAfterKvAction(); }
          else throw new Error();
        }).catch(function () {
          confirmBtn.disabled = false;
          confirmBtn.textContent = 'Eliminar';
          showToast('Error. Intentá de nuevo.');
        });
        return;
      }

      _deletedBase.add(item.id);
      fetch('/api/catalog-archive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, deleted: true, tok: token })
      }).then(function (r) { return r.json(); }).then(function (res) {
        if (!res.ok) throw new Error();
        close();
        buildCatalog();
        renderFragList(searchInput ? searchInput.value : '');
        renderInvList(searchInput ? searchInput.value : '');
        loadSolicitudes();
      }).catch(function () {
        _deletedBase.delete(item.id);
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Eliminar';
        showToast('Error. Intentá de nuevo.');
      });
    };
  }

  /* ── Custom select init ── */
  function initSelect(root) {
    var btn     = root.querySelector('.vency-select__btn');
    var list    = root.querySelector('.vency-select__list');
    var input   = root.querySelector('.vency-select__input');
    var label   = btn.querySelector('.vency-select__label');
    var options = list.querySelectorAll('.vency-select__option');

    function open() {
      btn.setAttribute('aria-expanded', 'true');
      list.classList.add('is-open');
      var sel = list.querySelector('[aria-selected="true"]') || options[0];
      if (sel) sel.focus();
    }
    function close() {
      btn.setAttribute('aria-expanded', 'false');
      list.classList.remove('is-open');
    }
    function pick(opt) {
      var val = opt.dataset.value;
      input.value = val;
      label.textContent = opt.textContent.replace(/·.*/, '').trim();
      label.classList.remove('vency-select__label--placeholder');
      options.forEach(function (o) { o.setAttribute('aria-selected', 'false'); });
      opt.setAttribute('aria-selected', 'true');
      close();
      btn.focus();
    }
    root._setValue = function (value) {
      var match = Array.prototype.slice.call(options).find(function (o) { return o.dataset.value === value; });
      if (match) pick(match);
    };

    btn.addEventListener('click', function () {
      list.classList.contains('is-open') ? close() : open();
    });
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); open();
      }
    });
    options.forEach(function (opt) {
      opt.addEventListener('click', function () { pick(opt); });
      opt.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(opt); }
        if (e.key === 'Escape') { close(); btn.focus(); }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          var next = opt.nextElementSibling;
          if (next) next.focus();
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          var prev = opt.previousElementSibling;
          if (prev) prev.focus(); else btn.focus();
        }
      });
    });
  }

  document.querySelectorAll('.vency-select').forEach(initSelect);
  document.addEventListener('click', function (e) {
    if (e.target.closest('.vency-select')) return;
    document.querySelectorAll('.vency-select').forEach(function (root) {
      var list = root.querySelector('.vency-select__list');
      if (list && list.classList.contains('is-open')) {
        root.querySelector('.vency-select__btn').setAttribute('aria-expanded', 'false');
        list.classList.remove('is-open');
      }
    });
  });

  /* ── Init ── */
  var _kvCatalogEntries = [];
  Promise.all([
    fetch('/api/catalog-request').then(function (r) { return r.json(); }).catch(function () { return []; }),
    fetch('/api/availability').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    fetch('/api/catalog-archive').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    fetch('/api/catalog-tags').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    fetch('/api/catalog-reviews').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    fetch('/api/catalog-anuncio').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    P.listo
  ]).then(function (results) {
    _kvCatalogEntries = Array.isArray(results[0]) ? results[0] : [];
    _tags = (results[3] && results[3].tags) || {};
    _reviews = (results[4] && results[4].reviews) || {};
    _anuncio = (results[5] && results[5].id) || null;

    // Merge server availability truth into localStorage (fixes cross-device drift)
    var serverUnavail = results[1].unavailable || [];
    var localMap = getAvailMap();
    serverUnavail.forEach(function (id) { localMap[id] = false; });
    // Remove from local any ids the server considers available
    Object.keys(localMap).forEach(function (id) {
      if (localMap[id] === false && serverUnavail.indexOf(id) === -1) delete localMap[id];
    });
    try { localStorage.setItem(AVAIL_KEY, JSON.stringify(localMap)); } catch (e) {}

    _archivedBase = new Set(results[2].archived || []);
    _deletedBase = new Set(results[2].deleted || []);

    buildCatalog();
    var saved = getToken();
    if (saved) showApp(saved);
    else       showGate();
  });

})();

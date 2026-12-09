/*  BK Ease - panel logic (the After Effects work happens in host/ease.jsx)  */
(function () {
    'use strict';

    var inCEP = !!window.__adobe_cep__;
    var $ = function (id) { return document.getElementById(id); };
    var each = function (sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); };
    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function uid() { return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
    function r3(v) { return Math.round(v * 1000) / 1000; }

    // ------------------------------------------------------------------ the starter library (General)
    var STARTERS = [
        ['Linear', [0, 0, 1, 1]], ['Easy Ease', [0.333, 0, 0.667, 1]], ['Ease Out Soft', [0.25, 0.1, 0.25, 1]],
        ['Sine In', [0.12, 0, 0.39, 0]], ['Sine Out', [0.61, 1, 0.88, 1]], ['Sine In Out', [0.37, 0, 0.63, 1]],
        ['Quad In', [0.11, 0, 0.5, 0]], ['Quad Out', [0.5, 1, 0.89, 1]], ['Quad In Out', [0.45, 0, 0.55, 1]],
        ['Cubic In', [0.32, 0, 0.67, 0]], ['Cubic Out', [0.33, 1, 0.68, 1]], ['Cubic In Out', [0.65, 0, 0.35, 1]],
        ['Quart In', [0.5, 0, 0.75, 0]], ['Quart Out', [0.25, 1, 0.5, 1]], ['Quart In Out', [0.76, 0, 0.24, 1]],
        ['Quint In', [0.64, 0, 0.78, 0]], ['Quint Out', [0.22, 1, 0.36, 1]], ['Quint In Out', [0.83, 0, 0.17, 1]],
        ['Expo In', [0.7, 0, 0.84, 0]], ['Expo Out', [0.16, 1, 0.3, 1]], ['Expo In Out', [0.87, 0, 0.13, 1]],
        ['Circ In', [0.55, 0, 1, 0.45]], ['Circ Out', [0, 0.55, 0.45, 1]], ['Circ In Out', [0.85, 0, 0.15, 1]],
        ['Back In', [0.36, 0, 0.66, -0.56]], ['Back Out', [0.34, 1.56, 0.64, 1]], ['Back In Out', [0.68, -0.6, 0.32, 1.6]]
    ];
    var FAV_START = { 'Easy Ease': 1, 'Expo Out': 1, 'Back Out': 1, 'Quint In Out': 1 };

    // ------------------------------------------------------------------ state (kept between sessions)
    var KEY = 'bkease';
    function fresh() {
        var eases = STARTERS.map(function (s, i) { return { id: 's' + i, name: s[0], bez: s[1].slice(), fav: !!FAV_START[s[0]], folders: ['general'] }; });
        return { v: 1, eases: eases, folders: [], tab: 'general', view: 'cards', showCurve: true, collapsed: {}, cur: { name: 'Easy Ease', bez: [0.333, 0, 0.667, 1], id: 's1' } };
    }
    var D = (function () {
        var d = null; try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { d = null; }
        if (!d || !d.eases) d = fresh();
        var f = fresh(); for (var k in f) if (!(k in d)) d[k] = f[k];
        return d;
    })();
    function save() { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { } }
    function easeById(id) { for (var i = 0; i < D.eases.length; i++) if (D.eases[i].id === id) return D.eases[i]; return null; }
    function folderById(id) { for (var i = 0; i < D.folders.length; i++) if (D.folders[i].id === id) return D.folders[i]; return null; }
    function placeName(id) { return id === 'general' ? 'General' : id === 'fav' ? 'Favorites' : (folderById(id) || { name: '?' }).name; }

    // ------------------------------------------------------------------ host bridge
    function jsx(code) {
        return new Promise(function (res) {
            if (!inCEP) return res(mock(code));
            window.__adobe_cep__.evalScript(code, res);
        });
    }
    function jsxJSON(code) { return jsx(code).then(function (r) { try { return JSON.parse(r); } catch (e) { return { ok: false, messages: ['After Effects said: ' + r] }; } }); }
    function arg(v) { return JSON.stringify(typeof v === 'string' ? v : JSON.stringify(v)); }
    function mock(code) {
        if (code.indexOf('BKEZ_info') === 0) return JSON.stringify({ ok: true, comp: 'Main', keys: 4, props: 2 });
        if (code.indexOf('BKEZ_read') === 0) return JSON.stringify({ ok: true, bez: [0.2, 0.9, 0.3, 1], from: 'Position' });
        if (code.indexOf('BKEZ_flowLibs') === 0) return JSON.stringify({ ok: true, libs: [{ lib: 'user', data: JSON.stringify([{ name: 'Snappy', curve: [0.45, 0, 0.06, 1] }, { name: 'Expo Out', curve: [0.16, 1, 0.3, 1] }]) }, { lib: 'user_Client X', data: JSON.stringify([{ name: 'Brand pop', curve: [0.3, 1.4, 0.5, 1] }]) }] });
        if (code.indexOf('BKEZ_apply') === 0) return JSON.stringify({ ok: true, segments: 2, props: 2, messages: [] });
        return JSON.stringify({ ok: false, messages: ['Preview mode: open the panel inside After Effects.'] });
    }
    // reload the host script each time the panel opens (AE otherwise keeps the old one for the whole session)
    if (inCEP) {
        try {
            var ext = decodeURIComponent(String(window.__adobe_cep__.getSystemPath('extension'))).replace(/^file:\/*/i, '');
            if (!/^[A-Za-z]:/.test(ext) && ext.charAt(0) !== '/') ext = '/' + ext;
            window.__adobe_cep__.evalScript('try{$.evalFile(new File(' + JSON.stringify(ext + '/host/ease.jsx') + '))}catch(e){}', function () { });
        } catch (eL) { }
    }

    // ------------------------------------------------------------------ toast
    var toastEl = $('toast');
    function toast(msg, ok) {
        toastEl.textContent = msg; toastEl.classList.toggle('ok', !!ok); toastEl.classList.add('show');
        clearTimeout(toast.t); toast.t = setTimeout(function () { toastEl.classList.remove('show'); }, ok ? 1500 : 4500);
    }

    // ------------------------------------------------------------------ sections
    each('.sec', function (sec) {
        var key = sec.getAttribute('data-sec');
        sec.classList.toggle('collapsed', !!D.collapsed[key]);
        sec.querySelector('.sec-head').addEventListener('click', function (e) {
            if (e.target.closest('.icon-btn')) return;
            sec.classList.toggle('collapsed'); D.collapsed[key] = sec.classList.contains('collapsed'); save();
        });
    });

    // ------------------------------------------------------------------ bezier helpers
    function bezAt(b, u) {                     // value (y) at time u (x), for a CSS cubic-bezier
        if (u <= 0) return 0; if (u >= 1) return 1;
        var cx = 3 * b[0], bx = 3 * (b[2] - b[0]) - cx, ax = 1 - cx - bx;
        var cy = 3 * b[1], by = 3 * (b[3] - b[1]) - cy, ay = 1 - cy - by;
        var t = u, i;
        for (i = 0; i < 8; i++) {               // Newton
            var x = ((ax * t + bx) * t + cx) * t - u, dx = (3 * ax * t + 2 * bx) * t + cx;
            if (Math.abs(x) < 1e-6) break; if (Math.abs(dx) < 1e-6) break; t -= x / dx;
        }
        if (t < 0 || t > 1 || Math.abs(((ax * t + bx) * t + cx) * t - u) > 1e-4) {   // bisection fallback
            var lo = 0, hi = 1; t = u;
            for (i = 0; i < 40; i++) { var xv = ((ax * t + bx) * t + cx) * t; if (xv < u) lo = t; else hi = t; t = (lo + hi) / 2; }
        }
        return ((ay * t + by) * t + cy) * t;
    }
    function range(b) { return [Math.min(0, b[1], b[3]), Math.max(1, b[1], b[3])]; }

    // ------------------------------------------------------------------ curve editor
    var graph = $('graph'), wrap = $('graphWrap'), VB = { x: -0.1, w: 1.2, y: -0.35, h: 1.7 };
    var cur = { name: D.cur.name, bez: D.cur.bez.slice(), id: D.cur.id, edited: false };
    function fitView() {                                     // room for overshoot
        var rg = range(cur.bez), lo = Math.min(-0.3, rg[0] - 0.12), hi = Math.max(1.3, rg[1] + 0.12);
        VB.y = 1 - hi; VB.h = hi - lo;
        graph.setAttribute('viewBox', VB.x + ' ' + VB.y + ' ' + VB.w + ' ' + VB.h);
        var g = '', i;
        for (i = 1; i < 4; i++) g += '<line x1="' + (i / 4) + '" y1="0" x2="' + (i / 4) + '" y2="1"/><line x1="0" y1="' + (i / 4) + '" x2="1" y2="' + (i / 4) + '"/>';
        $('gGrid').innerHTML = g;
    }
    function toPx(x, y) { var r = wrap.getBoundingClientRect(); return [(x - VB.x) / VB.w * r.width, ((1 - y) - VB.y) / VB.h * r.height]; }
    function fromPx(px, py) { var r = wrap.getBoundingClientRect(); return [VB.x + px / r.width * VB.w, 1 - (VB.y + py / r.height * VB.h)]; }
    function drawCurve() {
        var b = cur.bez;
        fitView();
        $('curve').setAttribute('d', 'M0 1 C' + b[0] + ' ' + (1 - b[1]) + ' ' + b[2] + ' ' + (1 - b[3]) + ' 1 0');
        var a1 = $('arm1'), a2 = $('arm2');
        a1.setAttribute('x1', 0); a1.setAttribute('y1', 1); a1.setAttribute('x2', b[0]); a1.setAttribute('y2', 1 - b[1]);
        a2.setAttribute('x1', 1); a2.setAttribute('y1', 0); a2.setAttribute('x2', b[2]); a2.setAttribute('y2', 1 - b[3]);
        var p1 = toPx(b[0], b[1]), p2 = toPx(b[2], b[3]);
        $('k1').style.left = p1[0] + 'px'; $('k1').style.top = p1[1] + 'px';
        $('k2').style.left = p2[0] + 'px'; $('k2').style.top = p2[1] + 'px';
        var e0 = toPx(0, 0), e1 = toPx(1, 1);
        $('e0').style.left = e0[0] + 'px'; $('e0').style.top = e0[1] + 'px'; $('e1').style.left = e1[0] + 'px'; $('e1').style.top = e1[1] + 'px';
        for (var i = 0; i < 4; i++) if (document.activeElement !== $('v' + i)) $('v' + i).value = r3(b[i]);
        $('curName').textContent = cur.name || 'Custom';
        $('curName').classList.toggle('edited', !!cur.edited);
    }
    function setCurrent(e, opts) {
        cur = { name: e.name, bez: e.bez.slice(), id: e.id || null, edited: false };
        D.cur = { name: cur.name, bez: cur.bez.slice(), id: cur.id }; save();
        drawCurve(); paintSelected();
        if (!opts || opts.play !== false) play();
    }
    function edited() {
        cur.edited = true;
        D.cur = { name: cur.name, bez: cur.bez.slice(), id: cur.id }; save();
        drawCurve(); paintSelected();
    }
    // dragging the handles (mouse events: pointer events are unreliable in AE panels)
    var dragK = -1;
    ['k1', 'k2'].forEach(function (id, n) {
        $(id).addEventListener('mousedown', function (e) { e.preventDefault(); dragK = n; $(id).classList.add('drag'); hideTip(); });
    });
    wrap.addEventListener('mousedown', function (e) {     // click in the graph: grab the nearest handle
        if (e.target.classList.contains('knob') || e.target.closest('.preview')) return;
        var r = wrap.getBoundingClientRect(), p = [e.clientX - r.left, e.clientY - r.top];
        var p1 = toPx(cur.bez[0], cur.bez[1]), p2 = toPx(cur.bez[2], cur.bez[3]);
        var d1 = Math.hypot(p[0] - p1[0], p[1] - p1[1]), d2 = Math.hypot(p[0] - p2[0], p[1] - p2[1]);
        dragK = d1 <= d2 ? 0 : 1; $(dragK ? 'k2' : 'k1').classList.add('drag'); moveK(e); e.preventDefault();
    });
    function moveK(e) {
        var r = wrap.getBoundingClientRect(), v = fromPx(e.clientX - r.left, e.clientY - r.top);
        var x = Math.max(0, Math.min(1, v[0])), y = Math.max(-1.5, Math.min(2.5, v[1]));
        if (e.shiftKey) y = Math.abs(y) < 0.5 ? 0 : 1;                     // Shift: flat (0 or 1)
        if (dragK === 0) { cur.bez[0] = r3(x); cur.bez[1] = r3(y); } else { cur.bez[2] = r3(x); cur.bez[3] = r3(y); }
        edited();
    }
    document.addEventListener('mousemove', function (e) { if (dragK >= 0) moveK(e); });
    document.addEventListener('mouseup', function () { if (dragK >= 0) { each('.knob', function (k) { k.classList.remove('drag'); }); dragK = -1; play(); } });
    for (var vi = 0; vi < 4; vi++) (function (i) {
        var f = $('v' + i);
        f.addEventListener('change', function () {
            var v = parseFloat(String(f.value).replace(',', '.')); if (isNaN(v)) v = cur.bez[i];
            if (i === 0 || i === 2) v = Math.max(0, Math.min(1, v));
            cur.bez[i] = r3(v); edited(); play();
        });
        f.addEventListener('keydown', function (e) { if (e.key === 'Enter') { f.blur(); } });
    })(vi);
    // paste a cubic-bezier(...) / 4 numbers into any value field
    $('vals').addEventListener('paste', function (e) {
        var t = (e.clipboardData || window.clipboardData).getData('text') || '', m = t.match(/-?\d*\.?\d+/g);
        if (m && m.length >= 4) { e.preventDefault(); cur.bez = [+m[0], +m[1], +m[2], +m[3]].map(r3); cur.bez[0] = Math.max(0, Math.min(1, cur.bez[0])); cur.bez[2] = Math.max(0, Math.min(1, cur.bez[2])); edited(); play(); }
    });
    // copy all four values: "0.45, 0.00, 0.06, 1.00"
    function copyText(t) {
        var ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0';
        document.body.appendChild(ta); ta.select(); var ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        ta.remove();
        if (!ok && navigator.clipboard) { navigator.clipboard.writeText(t); ok = true; }
        return ok;
    }
    $('copyBtn').addEventListener('click', function () {
        var t = cur.bez.map(function (v) { return (+v).toFixed(2); }).join(', ');
        toast(copyText(t) ? 'Copied ' + t : 'Could not copy', true);
        var b = $('copyBtn'); b.classList.add('done'); setTimeout(function () { b.classList.remove('done'); }, 900);
    });

    // graph size slider
    function paintSize() {
        var v = D.graphSize || 100, r = $('sizeRng');
        r.value = v; r.style.setProperty('--v', ((v - 50) / 100 * 100) + '%');
        wrap.style.aspectRatio = (1.25 * 100 / v).toFixed(3) + ' / 1';
        drawCurve();
    }
    $('sizeRng').addEventListener('input', function () { D.graphSize = +this.value; paintSize(); });
    $('sizeRng').addEventListener('change', save);

    // little preview: a dot travelling with the curve
    var playT = null;
    function play() {
        var dot = $('dot'), t0 = null, dur = 900;
        cancelAnimationFrame(playT);
        function step(ts) {
            if (t0 === null) t0 = ts;
            var u = Math.min(1, (ts - t0) / dur), v = bezAt(cur.bez, u);
            dot.style.left = (v * 100) + '%';
            if (u < 1) playT = requestAnimationFrame(step);
        }
        playT = requestAnimationFrame(step);
    }
    $('preview').addEventListener('mouseenter', play);
    $('preview').addEventListener('click', play);
    window.addEventListener('resize', drawCurve);

    // show / hide the curve
    function paintCurveToggle() {
        $('curveSec').classList.toggle('curve-hidden', !D.showCurve);
        $('toggleCurve').querySelector('use').setAttribute('href', D.showCurve ? '#i-eye' : '#i-eye-off');
        if (D.showCurve) drawCurve();
    }
    $('toggleCurve').addEventListener('click', function () { D.showCurve = !D.showCurve; save(); paintCurveToggle(); });

    // ------------------------------------------------------------------ apply / read
    var busy = false;
    function setBusy(b) { busy = b; document.body.classList.toggle('busy', b); if (anim) { if (b) { document.body.classList.add('anim-on'); anim.loop = true; anim.playSegments([FROM, TO], true); } else { anim.loop = false; anim.stop(); document.body.classList.remove('anim-on'); } } }
    function applyEase(e) {
        if (busy) return;
        e = e || cur;
        setBusy(true);
        jsxJSON('BKEZ_apply(' + arg({ bez: e.bez, name: e.name }) + ')').then(function (r) {
            setBusy(false);
            if (r && r.ok) toast((e.name || 'Curve') + ' → ' + r.segments + (r.segments === 1 ? ' span' : ' spans') + (r.props > 1 ? ' on ' + r.props + ' properties' : ''), true);
            else toast((r && r.messages && r.messages.join('\n')) || 'Could not apply.', false);
            refreshInfo(true);
        });
    }
    $('applyBtn').addEventListener('click', function () { applyEase(); });
    $('readBtn').addEventListener('click', function () {
        jsxJSON('BKEZ_read()').then(function (r) {
            if (r && r.ok) { setCurrent({ name: 'From ' + (r.from || 'keys'), bez: r.bez, id: null }); toast('Read from ' + (r.from || 'the selected keys'), true); }
            else toast((r && r.messages && r.messages.join('\n')) || 'Nothing to read.', false);
        });
    });

    // ------------------------------------------------------------------ header info (refreshes on hover only: polling makes AE's cursor jump)
    var lastInfo = 0;
    function refreshInfo(force) {
        var now = Date.now(); if (!force && now - lastInfo < 1000) return; lastInfo = now;
        jsxJSON('BKEZ_info()').then(function (r) {
            var sub = $('brandSub'), to = $('applyTo');
            if (!r || !r.comp) { sub.textContent = 'Open a composition'; to.textContent = 'to selected keys'; return; }
            if (!r.keys) { sub.textContent = 'Select keyframes · ' + r.comp; to.textContent = 'to selected keys'; return; }
            sub.innerHTML = '<b>' + r.keys + '</b> ' + (r.keys === 1 ? 'key' : 'keys') + (r.props > 1 ? ' on ' + r.props + ' properties' : '');
            to.textContent = 'to ' + r.keys + (r.keys === 1 ? ' key' : ' keys');
        });
    }
    document.documentElement.addEventListener('mouseenter', function () { refreshInfo(true); });
    document.addEventListener('mousemove', function () { refreshInfo(false); });
    window.addEventListener('focus', function () { refreshInfo(true); });

    // ------------------------------------------------------------------ library
    function inTab(e, tab) { return tab === 'fav' ? e.fav : e.folders.indexOf(tab) >= 0; }
    function count(tab) { var n = 0; D.eases.forEach(function (e) { if (inTab(e, tab)) n++; }); return n; }
    function paintTabs() {
        if (D.tab !== 'fav' && D.tab !== 'general' && !folderById(D.tab)) D.tab = 'general';
        var h = '<button class="tab fav' + (D.tab === 'fav' ? ' on' : '') + '" data-tab="fav" data-tip="tabFav"><svg><use href="#i-star"/></svg>Favorites <span class="n">' + count('fav') + '</span></button>';
        h += '<button class="tab' + (D.tab === 'general' ? ' on' : '') + '" data-tab="general" data-tip="tabGeneral">General <span class="n">' + count('general') + '</span></button>';
        D.folders.forEach(function (f) {
            h += '<button class="tab' + (D.tab === f.id ? ' on' : '') + '" data-tab="' + f.id + '" data-tip="tabFolder"><svg><use href="#i-folder"/></svg>' + esc(f.name) + ' <span class="n">' + count(f.id) + '</span></button>';
        });
        h += '<button class="tab add" id="newFolderTab" data-tip="newFolder" aria-label="New folder"><svg><use href="#i-plus"/></svg></button>';
        $('tabs').innerHTML = h;
    }
    function thumb(b) {
        var rg = range(b), pad = 0.14, lo = rg[0] - pad, hi = rg[1] + pad, W = 100, H = 77;
        var X = function (x) { return 12 + x * (W - 24); }, Y = function (y) { return H - (y - lo) / (hi - lo) * H; };
        return '<svg class="thumb" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
            '<path class="base" d="M' + X(0) + ' ' + Y(0) + 'H' + X(1) + 'M' + X(0) + ' ' + Y(1) + 'H' + X(1) + '"/>' +
            '<path d="M' + X(0) + ' ' + Y(0) + 'C' + X(b[0]) + ' ' + Y(b[1]) + ' ' + X(b[2]) + ' ' + Y(b[3]) + ' ' + X(1) + ' ' + Y(1) + '"/></svg>';
    }
    function paintCards() {
        var q = $('search').value.trim().toLowerCase(), list = D.eases.filter(function (e) { return inTab(e, D.tab) && (!q || e.name.toLowerCase().indexOf(q) >= 0); });
        var cards = $('cards');
        cards.classList.toggle('list', D.view === 'list');
        $('viewBtn').querySelector('use').setAttribute('href', D.view === 'list' ? '#i-grid' : '#i-list');
        cards.innerHTML = list.map(function (e) {
            return '<div class="card' + (cur.id === e.id ? ' on' : '') + '" data-id="' + e.id + '">' + thumb(e.bez) +
                '<span class="lab">' + esc(e.name) + '</span><span class="val">' + e.bez.map(r3).join(', ') + '</span>' +
                '<button class="more" data-tip="cardAdd" aria-label="Save to a folder"><svg><use href="#i-plus"/></svg></button>' +
                '<button class="star' + (e.fav ? ' on' : '') + '" data-tip="star" aria-label="Favorite"><svg><use href="#i-star"/></svg></button></div>';
        }).join('');
        var em = $('empty');
        if (list.length) em.textContent = '';
        else if (q) em.textContent = 'No ease called “' + $('search').value + '” here.';
        else if (D.tab === 'fav') em.textContent = 'Tap the ★ on any ease to keep it here.';
        else em.textContent = 'Empty folder. Save the curve above with +, or use + on any ease to add it here.';
    }
    function paintSelected() { each('.card', function (c) { c.classList.toggle('on', c.getAttribute('data-id') === cur.id); }); }
    function paintLib() { paintTabs(); paintCards(); }

    $('tabs').addEventListener('click', function (e) {
        var t = e.target.closest('.tab'); if (!t) return;
        if (t.id === 'newFolderTab') { askFolder(t, null); return; }
        D.tab = t.getAttribute('data-tab'); save(); paintLib();
    });
    $('search').addEventListener('input', paintCards);
    $('viewBtn').addEventListener('click', function () { D.view = D.view === 'list' ? 'cards' : 'list'; save(); paintCards(); });

    var clickT = null;
    $('cards').addEventListener('click', function (e) {
        var card = e.target.closest('.card'); if (!card || dragMoved) return;
        var en = easeById(card.getAttribute('data-id')); if (!en) return;
        if (e.target.closest('.star')) { en.fav = !en.fav; save(); paintLib(); return; }
        if (e.target.closest('.more')) { cardMenu(e.target.closest('.more'), en); return; }
        setCurrent(en);
    });
    $('cards').addEventListener('dblclick', function (e) {
        var card = e.target.closest('.card'); if (!card || e.target.closest('.star,.more')) return;
        var en = easeById(card.getAttribute('data-id')); if (en) applyEase(en);
    });

    // drag a card onto a tab: add it to that folder (or favorites)
    var drag = null, dragMoved = false, ghost = null;
    $('cards').addEventListener('mousedown', function (e) {
        var card = e.target.closest('.card'); if (!card || e.target.closest('button') || e.button !== 0) return;
        drag = { id: card.getAttribute('data-id'), x: e.clientX, y: e.clientY }; dragMoved = false;
    });
    document.addEventListener('mousemove', function (e) {
        if (!drag) return;
        if (!dragMoved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
        if (!dragMoved) {
            dragMoved = true; hideTip();
            ghost = document.createElement('div'); ghost.className = 'tab on'; ghost.style.cssText = 'position:fixed;z-index:70;pointer-events:none;opacity:.92';
            ghost.textContent = (easeById(drag.id) || {}).name || ''; document.body.appendChild(ghost);
        }
        ghost.style.left = (e.clientX + 10) + 'px'; ghost.style.top = (e.clientY + 6) + 'px';
        each('.tab', function (t) { t.classList.remove('drop'); });
        var over = document.elementFromPoint(e.clientX, e.clientY), tab = over && over.closest('.tab');
        if (tab && tab.getAttribute('data-tab')) tab.classList.add('drop');
    });
    document.addEventListener('mouseup', function (e) {
        if (!drag) return;
        var d = drag; drag = null;
        if (ghost) { ghost.remove(); ghost = null; }
        each('.tab', function (t) { t.classList.remove('drop'); });
        if (!dragMoved) return;
        var over = document.elementFromPoint(e.clientX, e.clientY), tab = over && over.closest('.tab'), en = easeById(d.id);
        if (tab && en && tab.getAttribute('data-tab')) {
            var to = tab.getAttribute('data-tab');
            if (to === 'fav') en.fav = true; else if (en.folders.indexOf(to) < 0) en.folders.push(to);
            save(); paintLib(); toast(en.name + ' → ' + placeName(to), true);
        }
        setTimeout(function () { dragMoved = false; }, 0);
    });

    // ------------------------------------------------------------------ popovers
    var pop = $('pop'), popFor = null;
    function openPop(anchor, html, wire) {
        pop.innerHTML = html; pop.classList.add('show'); popFor = anchor; hideTip();
        var r = anchor.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
        var x = Math.min(Math.max(6, r.left), vw - pw - 6), y = r.bottom + 4;
        if (y + ph > vh - 6) y = Math.max(6, r.top - ph - 4);
        pop.style.left = x + 'px'; pop.style.top = y + 'px';
        if (wire) wire(pop);
        var f = pop.querySelector('input'); if (f) { f.focus(); f.select(); }
    }
    function closePop() { pop.classList.remove('show'); pop.innerHTML = ''; popFor = null; }
    document.addEventListener('mousedown', function (e) { if (popFor && !pop.contains(e.target) && !popFor.contains(e.target)) closePop(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePop(); });
    function ico(id) { return '<svg><use href="#' + id + '"/></svg>'; }
    function placesHtml(sel) {   // chips: General + folders (+ new)
        var h = '<div class="pchips"><button class="pchip' + (sel.general ? ' on' : '') + '" data-place="general">General</button>';
        D.folders.forEach(function (f) { h += '<button class="pchip' + (sel[f.id] ? ' on' : '') + '" data-place="' + f.id + '">' + esc(f.name) + '</button>'; });
        return h + '<button class="pchip" data-place="new">+ New folder</button></div>';
    }
    function wirePlaces(p, sel) {
        p.querySelector('.pchips').addEventListener('click', function (e) {
            var c = e.target.closest('.pchip'); if (!c) return;
            var id = c.getAttribute('data-place');
            if (id === 'new') {
                var nm = window.__newFolderName || '';
                var input = document.createElement('input'); input.className = 'field'; input.placeholder = 'Folder name (e.g. the project)'; input.value = nm;
                c.replaceWith(input); input.focus();
                input.addEventListener('keydown', function (k) {
                    if (k.key === 'Enter') { k.preventDefault(); var n = input.value.trim(); if (!n) return; var f = { id: uid(), name: n }; D.folders.push(f); sel[f.id] = true; save(); paintTabs(); var cp = p.querySelector('.pchips'); var nh = placesHtml(sel); cp.outerHTML = nh; wirePlaces(p, sel); }
                    if (k.key === 'Escape') { k.stopPropagation(); }
                });
                return;
            }
            sel[id] = !sel[id]; c.classList.toggle('on', !!sel[id]);
        });
    }

    // save the curve in the editor
    $('saveBtn').addEventListener('click', function () {
        var existing = cur.id ? easeById(cur.id) : null;
        var sel = {}; sel[(D.tab === 'fav' ? 'general' : D.tab)] = true;
        var fav = D.tab === 'fav';
        var nm = existing && cur.edited ? existing.name + ' copy' : (existing ? existing.name + ' copy' : (cur.name && cur.name.indexOf('From ') !== 0 ? cur.name : 'My ease'));
        var h = '<h4>Save curve</h4><div class="pf"><input class="field" id="pName" value="' + esc(nm) + '" placeholder="Name"></div>' +
            '<h4>Save in</h4>' + placesHtml(sel) +
            '<button class="mi" id="pFav">' + ico('i-star') + 'Also add to Favorites<span class="ck">' + (fav ? ico('i-check') : '') + '</span></button>' +
            '<div class="prow">' + (existing && cur.edited ? '<button class="pbtn" id="pUpd">Update “' + esc(existing.name) + '”</button>' : '') + '<button class="pbtn go" id="pSave">Save</button></div>';
        openPop($('saveBtn'), h, function (p) {
            wirePlaces(p, sel);
            p.querySelector('#pFav').addEventListener('click', function () { fav = !fav; this.querySelector('.ck').innerHTML = fav ? ico('i-check') : ''; });
            function doSave() {
                var name = p.querySelector('#pName').value.trim() || 'My ease', folders = [];
                for (var k in sel) if (sel[k] && (k === 'general' || folderById(k))) folders.push(k);
                if (!folders.length && !fav) folders.push('general');
                var e = { id: uid(), name: name, bez: cur.bez.slice(), fav: fav, folders: folders };
                D.eases.unshift(e); cur.id = e.id; cur.name = name; cur.edited = false; D.cur = { name: name, bez: e.bez.slice(), id: e.id };
                if (folders.length && !inTab(e, D.tab)) D.tab = fav && !folders.length ? 'fav' : folders[0];
                save(); closePop(); paintLib(); drawCurve(); toast('Saved ' + name + ' in ' + (folders.map(placeName).join(', ') || 'Favorites'), true);
            }
            p.querySelector('#pSave').addEventListener('click', doSave);
            p.querySelector('#pName').addEventListener('keydown', function (k) { if (k.key === 'Enter') doSave(); });
            var up = p.querySelector('#pUpd');
            if (up) up.addEventListener('click', function () { existing.bez = cur.bez.slice(); cur.edited = false; cur.name = existing.name; save(); closePop(); paintLib(); drawCurve(); toast('Updated ' + existing.name, true); });
        });
    });

    // + on a card: save it in General / folders, plus rename, duplicate, delete
    function cardMenu(anchor, e) {
        var sel = {}; e.folders.forEach(function (f) { sel[f] = true; });
        var h = '<h4>Save “' + esc(e.name) + '” in</h4>';
        h += '<button class="mi" data-in="fav">' + ico('i-star') + 'Favorites<span class="ck">' + (e.fav ? ico('i-check') : '') + '</span></button>';
        h += '<button class="mi" data-in="general">' + ico('i-grid') + 'General<span class="ck">' + (sel.general ? ico('i-check') : '') + '</span></button>';
        D.folders.forEach(function (f) { h += '<button class="mi" data-in="' + f.id + '">' + ico('i-folder') + esc(f.name) + '<span class="ck">' + (sel[f.id] ? ico('i-check') : '') + '</span></button>'; });
        h += '<button class="mi" data-in="new">' + ico('i-plus') + 'New folder…</button><div class="sep"></div>';
        h += '<button class="mi" data-do="rename">' + ico('i-pen') + 'Rename</button>';
        h += '<button class="mi" data-do="dup">' + ico('i-plus') + 'Duplicate</button>';
        h += '<button class="mi danger" data-do="del">' + ico('i-trash') + 'Delete</button>';
        openPop(anchor, h, function (p) {
            p.addEventListener('click', function (ev) {
                var b = ev.target.closest('.mi'); if (!b) return;
                var where = b.getAttribute('data-in'), act = b.getAttribute('data-do');
                if (where === 'new') { askFolder(anchor, e); return; }
                if (where === 'fav') { e.fav = !e.fav; }
                else if (where) { var i = e.folders.indexOf(where); if (i >= 0) e.folders.splice(i, 1); else e.folders.push(where); }
                if (where) { b.querySelector('.ck').innerHTML = (where === 'fav' ? e.fav : e.folders.indexOf(where) >= 0) ? ico('i-check') : ''; save(); paintLib(); return; }
                if (act === 'rename') { askName(anchor, 'Rename ease', e.name, function (n) { e.name = n; if (cur.id === e.id) { cur.name = n; drawCurve(); } save(); paintLib(); }); return; }
                if (act === 'dup') { var c = { id: uid(), name: e.name + ' copy', bez: e.bez.slice(), fav: false, folders: e.folders.slice() }; D.eases.splice(D.eases.indexOf(e) + 1, 0, c); save(); closePop(); paintLib(); return; }
                if (act === 'del') { D.eases.splice(D.eases.indexOf(e), 1); if (cur.id === e.id) cur.id = null; save(); closePop(); paintLib(); toast('Deleted ' + e.name, true); }
            });
        });
    }
    function askName(anchor, title, value, done) {
        openPop(anchor, '<h4>' + esc(title) + '</h4><div class="pf"><input class="field" id="pN" value="' + esc(value || '') + '"></div><div class="prow"><button class="pbtn" id="pC">Cancel</button><button class="pbtn go" id="pOk">OK</button></div>', function (p) {
            function ok() { var n = p.querySelector('#pN').value.trim(); if (!n) return; closePop(); done(n); }
            p.querySelector('#pOk').addEventListener('click', ok);
            p.querySelector('#pC').addEventListener('click', closePop);
            p.querySelector('#pN').addEventListener('keydown', function (k) { if (k.key === 'Enter') ok(); });
        });
    }
    function askFolder(anchor, addEase) {
        askName(anchor, 'New folder', '', function (n) {
            var f = { id: uid(), name: n }; D.folders.push(f);
            if (addEase && addEase.folders.indexOf(f.id) < 0) addEase.folders.push(f.id);
            if (!addEase) D.tab = f.id;
            save(); paintLib(); toast(addEase ? addEase.name + ' → ' + n : 'Folder ' + n + ' created', true);
        });
    }
    // folder options (rename / delete the folder you're in)
    $('folderMenuBtn').addEventListener('click', function () {
        var f = folderById(D.tab), h = '';
        h += '<button class="mi" data-f="new">' + ico('i-folder') + 'New folder…</button>';
        if (f) {
            h += '<div class="sep"></div><h4>' + esc(f.name) + '</h4>';
            h += '<button class="mi" data-f="rename">' + ico('i-pen') + 'Rename folder</button>';
            h += '<button class="mi" data-f="left">' + ico('i-list') + 'Move folder left</button>';
            h += '<button class="mi danger" data-f="del">' + ico('i-trash') + 'Delete folder <span class="ck" style="color:#777">eases stay in General</span></button>';
        }
        h += '<div class="sep"></div><button class="mi" data-f="flow">' + ico('i-read') + 'Import from Flow</button>';
        h += '<button class="mi" data-f="reset">' + ico('i-grid') + 'Restore the starter eases</button>';
        var anchor = $('folderMenuBtn');
        openPop(anchor, h, function (p) {
            p.addEventListener('click', function (ev) {
                var b = ev.target.closest('.mi'); if (!b) return;
                var a = b.getAttribute('data-f');
                if (a === 'new') return askFolder(anchor, null);
                if (a === 'flow') { closePop(); importFromFlow(false); return; }
                if (a === 'rename') return askName(anchor, 'Rename folder', f.name, function (n) { f.name = n; save(); paintLib(); });
                if (a === 'left') { var i = D.folders.indexOf(f); if (i > 0) { D.folders.splice(i, 1); D.folders.splice(i - 1, 0, f); save(); paintLib(); } return; }
                if (a === 'del') {
                    D.eases.forEach(function (e) { var i = e.folders.indexOf(f.id); if (i >= 0) { e.folders.splice(i, 1); if (!e.folders.length && !e.fav) e.folders.push('general'); } });
                    D.folders.splice(D.folders.indexOf(f), 1); D.tab = 'general'; save(); closePop(); paintLib(); toast('Folder deleted', true); return;
                }
                if (a === 'reset') {
                    var have = {}; D.eases.forEach(function (e) { have[e.name] = 1; });
                    var n = 0; fresh().eases.forEach(function (e) { if (!have[e.name]) { e.id = uid(); e.fav = false; D.eases.push(e); n++; } });
                    save(); closePop(); paintLib(); toast(n ? n + ' starter eases added back' : 'All starter eases are already here', true);
                }
            });
        });
    });

    // ------------------------------------------------------------------ Flow libraries -> BK Ease
    // a .flow file is JSON: [{name, curve:[x1,y1,x2,y2]}] (old Flow: [[name, curve]])
    function flowList(txt) {
        var d; try { d = JSON.parse(txt); } catch (e) { return null; }
        if (d && !(d instanceof Array) && d.curves) d = d.curves;
        if (!(d instanceof Array)) return null;
        var out = [];
        d.forEach(function (c) {
            var name = c && (c.name || c[0]), b = c && (c.curve || c.bezier || c[1]);
            if (!b || b.length !== 4) return;
            b = b.map(Number); if (b.some(isNaN)) return;
            out.push({ name: String(name || 'Flow ease'), bez: b.map(r3) });
        });
        return out;
    }
    function mergeFlow(libs) {          // every Flow ease goes to General; several libraries also get a folder each
        var have = {}, nE = 0, nF = 0;
        D.eases.forEach(function (e) { have['n|' + e.name.toLowerCase() + '|' + e.bez.map(r3).join(',')] = e; });
        var lists = libs.map(function (l) { return { lib: l.lib, list: flowList(l.data) || [] }; }).filter(function (l) { return l.list.length; });
        var many = lists.length > 1;
        lists.forEach(function (l) {
            var fid = null;
            if (many) {
                var nm = l.lib.replace(/^user(?=$|[_ -])[_ -]*/i, '').replace(/[_-]+/g, ' ').trim() || 'Flow';
                var same = null; D.folders.forEach(function (f) { if (f.name === nm) same = f; });
                if (same) fid = same.id; else { var f = { id: uid(), name: nm }; D.folders.push(f); fid = f.id; nF++; }
            }
            l.list.forEach(function (c) {
                var k = 'n|' + c.name.toLowerCase() + '|' + c.bez.join(','), mine = have[k] || null;
                if (!mine) { mine = { id: uid(), name: c.name, bez: c.bez.slice(), fav: false, folders: ['general'] }; D.eases.push(mine); have[k] = mine; nE++; }
                else if (mine.folders.indexOf('general') < 0) mine.folders.push('general');
                if (fid && mine.folders.indexOf(fid) < 0) mine.folders.push(fid);
            });
        });
        save(); paintLib();
        return { eases: nE, folders: nF, libs: lists.length };
    }
    function importFromFlow(quiet) {
        return jsxJSON('BKEZ_flowLibs()').then(function (r) {
            D.flowChecked = true; save();
            if (!r || !r.ok) { if (!quiet) toast((r && r.messages && r.messages.join('\n')) || 'Could not look for Flow.', false); return; }
            if (!r.libs || !r.libs.length) { if (!quiet) toast('No Flow libraries found on this computer.\nIn Flow, export your library (.flow) and use Import here.', false); return; }
            var m = mergeFlow(r.libs);
            if (m.eases || !quiet) { D.tab = 'general'; save(); paintLib(); toast('From Flow: ' + m.eases + ' eases' + (m.folders ? ', ' + m.folders + ' folders' : '') + (m.eases ? '' : ' (all already here)'), true); }
        });
    }

    // ------------------------------------------------------------------ import / export
    $('exportBtn').addEventListener('click', function () {
        var data = JSON.stringify({ bkease: 1, eases: D.eases, folders: D.folders }, null, 1);
        jsxJSON('BKEZ_export(' + JSON.stringify(data) + ')').then(function (r) { if (r && r.ok) toast('Library saved', true); else if (!(r && r.cancelled)) toast((r && r.messages && r.messages.join('\n')) || 'Could not save.', false); });
    });
    $('importBtn').addEventListener('click', function () {
        jsxJSON('BKEZ_import()').then(function (r) {
            if (!r || !r.ok) { if (!(r && r.cancelled)) toast((r && r.messages && r.messages.join('\n')) || 'Could not open.', false); return; }
            if (/\.flow$/i.test(r.name || '') || (flowList(r.data) && !/"bkease"/.test(r.data))) {
                var fm = mergeFlow([{ lib: (r.name || 'Flow').replace(/\.flow$/i, ''), data: r.data }]);
                toast('From Flow: ' + fm.eases + ' eases' + (fm.eases ? '' : ' (all already here)'), true); return;
            }
            var d; try { d = JSON.parse(r.data); } catch (e) { toast('That file is not a BK Ease library.', false); return; }
            var map = {}, nF = 0, nE = 0;
            (d.folders || []).forEach(function (f) {
                var same = null; D.folders.forEach(function (g) { if (g.name === f.name) same = g; });
                if (same) map[f.id] = same.id; else { var nf = { id: uid(), name: f.name }; D.folders.push(nf); map[f.id] = nf.id; nF++; }
            });
            var have = {}; D.eases.forEach(function (e) { have[e.name + '|' + e.bez.join(',')] = e; });
            (d.eases || []).forEach(function (e) {
                if (!e || !e.bez || e.bez.length !== 4) return;
                var fl = (e.folders || ['general']).map(function (x) { return x === 'general' ? 'general' : map[x]; }).filter(Boolean);
                var k = e.name + '|' + e.bez.join(','), mine = have[k];
                if (mine) { fl.forEach(function (x) { if (mine.folders.indexOf(x) < 0) mine.folders.push(x); }); if (e.fav) mine.fav = true; return; }
                D.eases.push({ id: uid(), name: String(e.name || 'Ease'), bez: e.bez.map(Number), fav: !!e.fav, folders: fl.length ? fl : ['general'] }); nE++;
            });
            save(); paintLib(); toast('Imported ' + nE + ' eases' + (nF ? ', ' + nF + ' folders' : ''), true);
        });
    });

    // ------------------------------------------------------------------ logo animation (same as the other BK panels)
    var anim = null, FROM = 22, TO = 46;
    try {
        if (window.lottie && window.BK_LOGO_ANIM) {
            anim = window.lottie.loadAnimation({ container: $('logoAnim'), renderer: 'svg', loop: false, autoplay: false, animationData: window.BK_LOGO_ANIM, rendererSettings: { preserveAspectRatio: 'xMidYMid meet' } });
            document.body.classList.add('has-anim');
        }
    } catch (e) { anim = null; }
    $('brand').addEventListener('mouseenter', function () { if (anim && !busy) { document.body.classList.add('anim-on'); anim.loop = false; anim.playSegments([FROM, TO], true); } });
    $('brand').addEventListener('mouseleave', function () { if (anim && !busy) { document.body.classList.remove('anim-on'); anim.stop(); } });

    // ------------------------------------------------------------------ hover explanations (AE panels don't show native tooltips)
    var TIPS = {
        toggleCurve: ['Show / hide the curve', 'Hides the graph to save space. The values, Apply and the library stay.', ''],
        knob: ['Bezier handle', 'Drag to shape the curve. Up past the box = overshoot.', 'Shift: snap flat (0 or 1)'],
        preview: ['Preview', 'The dot travels with this ease. Hover or click to replay.', ''],
        apply: ['Apply', 'Puts this curve on the selected keyframes. One key selected: both sides of it.', 'Double-click any ease in the library to apply it directly'],
        read: ['Read from keys', 'Loads the ease of the selected keyframes into the editor, so you can tweak or save it.', ''],
        copy: ['Copy values', 'Copies the four numbers in one line, like 0.45, 0.00, 0.06, 1.00. Paste them into any value field here to load a curve.', ''],
        size: ['Curve size', 'Makes the graph taller or shorter.', ''],
        save: ['Save curve', 'Saves the curve in General or any project folder, and optionally Favorites.', ''],
        view: ['Cards / list', 'Switch between curve cards and a compact list of names.', ''],
        folderMenu: ['Folder options', 'New folder, rename or delete the folder you’re in, import your Flow libraries, restore the starter eases.', ''],
        tabFav: ['Favorites', 'Your quick-access eases. Star any ease to add it.', 'Drag a card here to favorite it'],
        tabGeneral: ['General', 'Eases for every project.', 'Drag a card here to add it'],
        tabFolder: ['Project folder', 'Eases saved for this project.', 'Drag a card here to add it'],
        newFolder: ['New folder', 'A folder for a project’s eases.', ''],
        cardAdd: ['Save to…', 'Add this ease to General, Favorites or a project folder. Also rename, duplicate or delete.', ''],
        star: ['Favorite', 'Star it to keep it in Favorites.', ''],
        'import': ['Import', 'Adds eases from a BK Ease .json or a Flow .flow file (nothing is replaced).', ''],
        'export': ['Export', 'Saves your whole library as a .json file, to back up or share.', '']
    };
    var tipEl = $('tip'), tipT = null, tipFor = null;
    function placeTip(b) {
        var r = b.getBoundingClientRect(), tw = tipEl.offsetWidth, th = tipEl.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
        var x = Math.min(Math.max(6, r.left + r.width / 2 - tw / 2), vw - tw - 6), y = r.bottom + 6;
        if (y + th > vh - 6) y = Math.max(6, r.top - th - 6);
        tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
    }
    function showTip(b) {
        var d = TIPS[b.getAttribute('data-tip')]; if (!d || popFor || dragK >= 0 || dragMoved) return;
        $('tipName').textContent = d[0]; $('tipDesc').textContent = d[1]; $('tipMods').textContent = d[2] || '';
        tipEl.classList.add('show'); placeTip(b);
    }
    function hideTip() { clearTimeout(tipT); tipFor = null; tipEl.classList.remove('show'); }
    document.addEventListener('mouseover', function (e) {
        var b = e.target.closest && e.target.closest('[data-tip]');
        if (b === tipFor) return;
        hideTip(); if (!b) return;
        tipFor = b; tipT = setTimeout(function () { if (tipFor === b) showTip(b); }, 450);
    });
    document.addEventListener('mousedown', hideTip);

    // ------------------------------------------------------------------ go
    paintCurveToggle(); paintSize(); paintLib(); refreshInfo(true);
    if (!D.flowChecked && inCEP) importFromFlow(true);   // first time: bring in what you have in Flow
    setTimeout(drawCurve, 50);
})();

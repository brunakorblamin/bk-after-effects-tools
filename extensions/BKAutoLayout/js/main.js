/*  BK Auto Layout - panel logic (UI only; the layout work happens in host/autolayout.jsx)  */
(function () {
    'use strict';

    var inCEP = !!window.__adobe_cep__;
    var $ = function (id) { return document.getElementById(id); };

    // ------------------------------------------------------------------ settings (kept between sessions)
    var DEFAULTS = {
        layout: 1, alignH: 1, alignV: 2, padH: 24, padV: 12, gap: 8, radius: 999,
        bgMode: 0, usePreset: true, visible: true, stable: true,
        margin: 12, direction: 1,
        collapsed: { row: true, more: true }
    };
    var KEY = 'bkautolayout';
    function load() {
        var s = {};
        try { s = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { s = {}; }
        var out = {};
        for (var k in DEFAULTS) out[k] = (k in s) ? s[k] : JSON.parse(JSON.stringify(DEFAULTS[k]));
        return out;
    }
    var S = load();
    function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } }

    // ------------------------------------------------------------------ host bridge
    function jsx(code) {
        return new Promise(function (resolve) {
            if (!inCEP) return resolve(mock(code));
            window.__adobe_cep__.evalScript(code, function (r) { resolve(r); });
        });
    }
    function jsxJSON(code) {
        return jsx(code).then(function (r) {
            try { return JSON.parse(r); } catch (e) { return { ok: false, messages: ['After Effects said: ' + r] }; }
        });
    }
    function arg(v) { return JSON.stringify(typeof v === 'string' ? v : JSON.stringify(v)); }
    function mock(code) { // browser preview, outside After Effects
        if (code.indexOf('BKAL_info') === 0) return JSON.stringify({ ok: true, comp: 'Chapter 04 - 01', layers: 3, loose: 3, groups: [] });
        return JSON.stringify({ ok: true, messages: ['Preview mode: open the panel inside After Effects to use it.'] });
    }

    // ------------------------------------------------------------------ toast
    var toastEl = $('toast');
    function toast(msg, ok, ms) {
        toastEl.textContent = msg;
        toastEl.classList.toggle('ok', !!ok);
        toastEl.classList.add('show');
        clearTimeout(toast.t);
        toast.t = setTimeout(function () { toastEl.classList.remove('show'); }, ms || (ok ? 1800 : 5000));
    }

    // ------------------------------------------------------------------ controls
    Array.prototype.forEach.call(document.querySelectorAll('.seg'), function (seg) {
        var key = seg.getAttribute('data-key');
        function paint() {
            Array.prototype.forEach.call(seg.children, function (b) { b.classList.toggle('on', String(S[key]) === b.getAttribute('data-v')); });
        }
        seg.addEventListener('click', function (e) {
            var b = e.target.closest('button'); if (!b) return;
            S[key] = parseInt(b.getAttribute('data-v'), 10); save(); paint();
        });
        paint();
    });

    var H_TXT = ['', 'Left', 'Center', 'Right'], V_TXT = ['', 'Top', 'Center', 'Bottom'];
    function paintAlign() {
        Array.prototype.forEach.call($('alignGrid').children, function (b) {
            b.classList.toggle('on', +b.getAttribute('data-h') === S.alignH && +b.getAttribute('data-v') === S.alignV);
            b.title = H_TXT[+b.getAttribute('data-h')] + ' \u00b7 ' + V_TXT[+b.getAttribute('data-v')];
        });
        $('alignTxt').textContent = H_TXT[S.alignH] + ' \u00b7 ' + V_TXT[S.alignV];
    }
    $('alignGrid').addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        S.alignH = +b.getAttribute('data-h'); S.alignV = +b.getAttribute('data-v'); save(); paintAlign();
    });
    paintAlign();

    ['padH', 'padV', 'gap', 'radius', 'margin'].forEach(function (k) {
        var el = $(k);
        el.value = S[k];
        el.addEventListener('input', function () { var v = parseFloat(String(el.value).replace(',', '.')); if (!isNaN(v)) { S[k] = v; save(); } });
    });

    Array.prototype.forEach.call(document.querySelectorAll('.node.toggle'), function (n) {
        var key = n.getAttribute('data-key');
        n.classList.toggle('on', !!S[key]);
        n.addEventListener('click', function () { S[key] = !S[key]; save(); n.classList.toggle('on', S[key]); });
    });

    Array.prototype.forEach.call(document.querySelectorAll('.sec'), function (sec) {
        var key = sec.getAttribute('data-sec');
        sec.classList.toggle('collapsed', !!(S.collapsed && S.collapsed[key]));
        sec.querySelector('.sec-head').addEventListener('click', function () {
            sec.classList.toggle('collapsed');
            S.collapsed = S.collapsed || {};
            S.collapsed[key] = sec.classList.contains('collapsed'); save();
        });
    });

    $('resetBtn').addEventListener('click', function () { try { localStorage.removeItem(KEY); } catch (e) { } location.reload(); });

    // the preset measured from your background shape shows up in the fields
    function showPreset(P) {
        ['padH', 'padV', 'gap', 'radius'].forEach(function (k) { if (P[k] !== undefined && P[k] !== null) { S[k] = P[k]; $(k).value = P[k]; } });
        save();
    }

    // ------------------------------------------------------------------ logo animation (same as BK Render)
    var anim = null, HOVER_FROM = 22, HOVER_TO = 46;
    try {
        if (window.lottie && window.BK_LOGO_ANIM) {
            anim = window.lottie.loadAnimation({ container: $('logoAnim'), renderer: 'svg', loop: false, autoplay: false,
                animationData: window.BK_LOGO_ANIM, rendererSettings: { preserveAspectRatio: 'xMidYMid meet' } });
            document.body.classList.add('has-anim');
        }
    } catch (e) { anim = null; }
    function spinOnce() {
        if (!anim) return;
        document.body.classList.add('anim-on');
        anim.loop = false;
        anim.playSegments([HOVER_FROM, HOVER_TO], true);
    }
    $('makeBtn').addEventListener('mouseenter', function () { if (!busy) spinOnce(); });
    $('makeBtn').addEventListener('mouseleave', function () { if (!busy) { document.body.classList.remove('anim-on'); if (anim) anim.stop(); } });

    // ------------------------------------------------------------------ status line
    var heroTitle = $('heroTitle'), heroSub = $('heroSub');
    function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
    function refreshInfo() {
        if (busy) return;
        jsxJSON('BKAL_info()').then(function (i) {
            if (busy || !i || !i.ok) return;
            if (!i.comp) { heroTitle.textContent = 'Make group'; heroSub.textContent = 'Open a composition'; return; }
            var g = i.groups || [], loose = i.loose || 0;
            if (!i.layers) { heroTitle.textContent = 'Make group'; heroSub.textContent = 'Select layers to group'; }
            else if (g.length && !loose) {
                heroTitle.textContent = g.length === 1 ? 'Update group' : 'Update groups';
                heroSub.textContent = g.length === 1 ? (g[0].master ? 'Master \u00b7 ' : '') + g[0].name + ' \u00b7 ' + plural(g[0].items, 'item') : plural(g.length, 'group') + ' selected';
            } else if (g.length === 1 && loose) {
                heroTitle.textContent = 'Add to group';
                heroSub.textContent = plural(loose, 'layer') + ' \u2192 ' + g[0].name;
            } else {
                heroTitle.textContent = 'Make group';
                heroSub.textContent = plural(i.layers, 'layer') + ' selected';
            }
        });
    }
    window.addEventListener('focus', refreshInfo);
    document.addEventListener('mouseenter', refreshInfo);
    setInterval(refreshInfo, 2000);

    // ------------------------------------------------------------------ run an action
    var busy = false;
    function setBusy(b) {
        busy = b;
        document.body.classList.toggle('busy', b);
        Array.prototype.forEach.call(document.querySelectorAll('button'), function (x) { if (x.id !== 'resetBtn') x.disabled = b; });
        if (b && anim) { document.body.classList.add('anim-on'); anim.loop = true; anim.playSegments([HOVER_FROM, HOVER_TO], true); }
        if (!b && anim) { anim.loop = false; anim.stop(); document.body.classList.remove('anim-on'); }
    }
    var DONE = {
        make: 'Done', apply: 'Settings applied', lock: 'Layout locked at this frame', snap: 'Snapped to layout',
        remove: 'Removed from group', nest: 'Master group made', chain: 'Chained', unchain: 'Unchained',
        addButton: 'Button added', release: 'Released'
    };
    function settings() {
        return {
            layout: S.layout, alignH: S.alignH, alignV: S.alignV,
            padH: S.padH, padV: S.padV, gap: S.gap, radius: S.radius,
            bgMode: S.bgMode, visible: !!S.visible, stable: !!S.stable, usePreset: !!S.usePreset,
            margin: S.margin, direction: S.direction
        };
    }
    function run(action) {
        if (busy) return;
        setBusy(true);
        // one frame for the purple state to paint before AE gets busy
        setTimeout(function () {
            jsxJSON('BKAL_run(' + arg(action) + ',' + arg(settings()) + ')').then(function (r) {
                if (r && r.preset) showPreset(r.preset);
                var msgs = (r && r.messages) || [];
                if (msgs.length) toast(msgs.join('\n\n'), false);
                else toast(DONE[action] || 'Done', true);
            }).catch(function (e) {
                toast(String(e && e.message || e), false);
            }).then(function () {
                setBusy(false);
                refreshInfo();
            });
        }, 40);
    }
    $('makeBtn').addEventListener('click', function () { run('make'); });
    $('nestBtn').addEventListener('click', function () { run('nest'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-action]'), function (b) {
        b.addEventListener('click', function () { run(b.getAttribute('data-action')); });
    });

    refreshInfo();
})();

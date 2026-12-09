/*  BK Motion Tools - panel logic (UI only; the tools live in host/motiontools.jsx)  */
(function () {
    'use strict';

    var inCEP = !!window.__adobe_cep__;
    var $ = function (id) { return document.getElementById(id); };
    var each = function (sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); };

    // ------------------------------------------------------------------ settings
    var DEFAULTS = { easeIn: 44, easeOut: 0, easeBoth: 50, amount: 1, step: 2, collapsed: {} };
    var KEY = 'bkmotiontools';
    var S = (function () {
        var s = {}; try { s = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { }
        var o = {}; for (var k in DEFAULTS) o[k] = (k in s) ? s[k] : JSON.parse(JSON.stringify(DEFAULTS[k])); return o;
    })();
    function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } }

    // ------------------------------------------------------------------ host bridge
    function jsx(code) {
        return new Promise(function (res) {
            if (!inCEP) return res(mock(code));
            window.__adobe_cep__.evalScript(code, res);
        });
    }
    function jsxJSON(code) {
        return jsx(code).then(function (r) { try { return JSON.parse(r); } catch (e) { return { ok: false, messages: ['After Effects said: ' + r] }; } });
    }
    function arg(v) { return JSON.stringify(typeof v === 'string' ? v : JSON.stringify(v)); }
    function mock(code) {
        if (code.indexOf('BKMT_info') === 0) return JSON.stringify({ ok: true, comp: 'Main', layers: 3, keys: 6, copied: 0 });
        if (code.indexOf('BKMT_custom') === 0) return JSON.stringify([{ label: 'TXT', name: 'textevo2', path: '' }, { label: 'SK', name: 'Swiss Knife', path: '' }]);
        return JSON.stringify({ ok: true, messages: ['Preview mode: open the panel inside After Effects to use it.'] });
    }

    // ------------------------------------------------------------------ toast
    var toastEl = $('toast');
    function toast(msg, ok) {
        toastEl.textContent = msg;
        toastEl.classList.toggle('ok', !!ok);
        toastEl.classList.add('show');
        clearTimeout(toast.t);
        toast.t = setTimeout(function () { toastEl.classList.remove('show'); }, ok ? 1600 : 5000);
    }

    // ------------------------------------------------------------------ sections
    each('.sec', function (sec) {
        var key = sec.getAttribute('data-sec');
        sec.classList.toggle('collapsed', !!S.collapsed[key]);
        sec.querySelector('.sec-head').addEventListener('click', function () {
            sec.classList.toggle('collapsed'); S.collapsed[key] = sec.classList.contains('collapsed'); save();
        });
    });

    // ------------------------------------------------------------------ fields
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    $('amount').value = S.amount; $('step').value = S.step;
    $('amount').addEventListener('change', function () { var v = parseFloat(this.value.replace(',', '.')); if (isNaN(v)) v = 1; this.value = S.amount = v; save(); });
    $('step').addEventListener('change', function () { var v = Math.max(1, Math.round(parseFloat(this.value) || 1)); this.value = S.step = v; save(); });

    // ------------------------------------------------------------------ ease sliders (live)
    var SL = { in: 'easeIn', out: 'easeOut', both: 'easeBoth' };
    function paintSlider(k) {
        var v = S[SL[k]], r = $('r_' + k);
        r.value = v; r.style.setProperty('--v', v + '%'); $('f_' + k).value = v;
    }
    var liveT = null, liveBusy = false, livePending = false;
    function liveEase() {
        if (busy) return;
        if (liveBusy) { livePending = true; return; }
        liveBusy = true;
        jsxJSON('BKMT_run("ease",' + arg(payload(true)) + ')').then(function () {
            liveBusy = false;
            if (livePending) { livePending = false; liveEase(); }
        });
    }
    function setEase(k, v) {
        v = clamp(Math.round(v), 0, 100);
        S[SL[k]] = v;
        if (k === 'both') { S.easeIn = S.easeOut = v; paintSlider('in'); paintSlider('out'); }
        paintSlider(k); save();
        clearTimeout(liveT); liveT = setTimeout(liveEase, 30);
    }
    Object.keys(SL).forEach(function (k) {
        paintSlider(k);
        $('r_' + k).addEventListener('input', function () { setEase(k, +this.value); });
        $('f_' + k).addEventListener('change', function () { var v = parseFloat(this.value); setEase(k, isNaN(v) ? S[SL[k]] : v); });
    });

    // ------------------------------------------------------------------ logo animation (same as the other BK panels)
    var anim = null, FROM = 22, TO = 46;
    try {
        if (window.lottie && window.BK_LOGO_ANIM) {
            anim = window.lottie.loadAnimation({ container: $('logoAnim'), renderer: 'svg', loop: false, autoplay: false,
                animationData: window.BK_LOGO_ANIM, rendererSettings: { preserveAspectRatio: 'xMidYMid meet' } });
            document.body.classList.add('has-anim');
        }
    } catch (e) { anim = null; }
    $('brand').addEventListener('mouseenter', function () { if (anim && !busy) { document.body.classList.add('anim-on'); anim.loop = false; anim.playSegments([FROM, TO], true); } });
    $('brand').addEventListener('mouseleave', function () { if (anim && !busy) { document.body.classList.remove('anim-on'); anim.stop(); } });

    // ------------------------------------------------------------------ status line + clipboard
    function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
    function showCopied(n) {
        $('clipTxt').textContent = n ? plural(n, 'key') + ' copied' : 'nothing copied';
        $('clipMark').classList.toggle('on', !!n);
    }
    function refreshInfo() {
        if (busy) return;
        jsxJSON('BKMT_info()').then(function (i) {
            if (busy || !i || !i.ok) return;
            showCopied(i.copied || 0);
            if (!i.comp) { $('brandSub').textContent = 'Open a composition'; return; }
            var parts = [];
            if (i.layers) parts.push(plural(i.layers, 'layer'));
            if (i.keys) parts.push(plural(i.keys, 'key') + ' selected');
            else if (i.layers) parts[0] += ' selected';
            $('brandSub').textContent = parts.length ? parts.join(' \u00b7 ') : i.comp + ' \u00b7 nothing selected';
        });
    }
    window.addEventListener('focus', refreshInfo);
    // refresh only while the mouse is over the panel: a timer would run scripts while you type
    // in the comp, and After Effects then moves the text cursor
    var lastHover = 0;
    document.addEventListener('mousemove', function () {
        var now = Date.now();
        if (now - lastHover > 1200) { lastHover = now; refreshInfo(); }
    });
    document.documentElement.addEventListener('mouseenter', refreshInfo);

    // ------------------------------------------------------------------ my tools
    function loadCustom() {
        jsxJSON('BKMT_custom()').then(function (arr) {
            if (!(arr instanceof Array)) return;
            var grid = $('customGrid'), add = $('addCustom');
            each('#customGrid .custom', function (b) { b.parentNode.removeChild(b); });
            arr.forEach(function (t, i) {
                var b = document.createElement('button');
                b.className = 'tile custom';
                b.setAttribute('data-act', 'custom'); b.setAttribute('data-arg', String(i));
                b.setAttribute('data-tip', t.name + '\n' + t.path);
                b.setAttribute('aria-label', t.name);
                b.textContent = t.label;
                grid.insertBefore(b, add);
            });
        });
    }

    // ------------------------------------------------------------------ run a tool
    var busy = false;
    function setBusy(b) {
        busy = b;
        document.body.classList.toggle('busy', b);
        each('button', function (x) { x.disabled = b; });
        if (anim) {
            if (b) { document.body.classList.add('anim-on'); anim.loop = true; anim.playSegments([FROM, TO], true); }
            else { anim.loop = false; anim.stop(); document.body.classList.remove('anim-on'); }
        }
    }
    function payload(silent, e, a) {
        return {
            mods: { shiftKey: !!(e && e.shiftKey), altKey: !!(e && e.altKey), ctrlKey: !!(e && e.ctrlKey), metaKey: !!(e && e.metaKey) },
            amount: S.amount, step: S.step, easeIn: S.easeIn, easeOut: S.easeOut,
            arg: a !== undefined ? a : silent
        };
    }
    function run(action, a, e) {
        if (busy) return;
        setBusy(true);
        setTimeout(function () {
            jsxJSON('BKMT_run(' + arg(action) + ',' + arg(payload(false, e, a)) + ')').then(function (r) {
                var msgs = (r && r.messages) || [];
                if (msgs.length) toast(msgs.join('\n\n'), false);
                else if (r && r.status) toast(r.status.replace(/\s*\u2713$/, '') + ' \u2713', true);
                if (r && r.copied !== undefined) showCopied(r.copied);
                if (r && r.customChanged) loadCustom();
            }).catch(function (err) { toast(String(err && err.message || err), false); })
              .then(function () { setBusy(false); refreshInfo(); });
        }, 30);
    }
    document.addEventListener('click', function (e) {
        var b = e.target.closest('[data-act]');
        if (!b || b.disabled) return;
        var act = b.getAttribute('data-act'), raw = b.getAttribute('data-arg'), a;
        if (raw !== null) { try { a = JSON.parse(raw); } catch (x) { a = raw; } }
        if (act === 'ease') a = false;
        run(act, a, e);
    });

    // ------------------------------------------------------------------ hover explanations
    // (AE panels don't reliably show native tooltips, so the panel draws its own card)
    var TIPS = window.BKMT_TIPS || {}, tipEl = $('tip'), tipT = null, tipFor = null;
    function tipData(b) {
        var act = b.getAttribute('data-act'), a = b.getAttribute('data-arg');
        if (act === 'custom') {
            var full = b.getAttribute('data-tip') || '';
            var lines = full.split('\n');
            return [lines[0], lines[1] || '', 'Alt/Option-click: remove from the panel'];
        }
        return TIPS[act + ':' + a] || TIPS[act] || null;
    }
    function placeTip(b) {
        var r = b.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight, m = 6;
        var tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
        var x = Math.max(m, Math.min(W - tw - m, r.left + r.width / 2 - tw / 2));
        var y = r.bottom + m;
        if (y + th > H - m) y = Math.max(m, r.top - th - m);
        tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
    }
    function showTip(b) {
        var d = tipData(b); if (!d) return;
        $('tipName').textContent = d[0]; $('tipDesc').textContent = d[1]; $('tipMods').textContent = d[2] || '';
        tipEl.classList.add('show'); placeTip(b);
    }
    function hideTip() { clearTimeout(tipT); tipFor = null; tipEl.classList.remove('show'); }
    // native titles would pop up on top of the card
    each('[data-act][title]', function (b) { b.removeAttribute('title'); });
    document.addEventListener('mouseover', function (e) {
        var b = e.target.closest && e.target.closest('[data-act]');
        if (b === tipFor) return;
        hideTip();
        if (!b) return;
        tipFor = b;
        tipT = setTimeout(function () { if (tipFor === b) showTip(b); }, 380);
    });
    document.addEventListener('mousedown', hideTip);
    window.addEventListener('scroll', hideTip, true);
    document.addEventListener('mouseleave', hideTip);

    loadCustom();
    refreshInfo();
})();

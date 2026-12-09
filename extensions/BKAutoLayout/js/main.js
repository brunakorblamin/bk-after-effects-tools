/*  BK Auto Layout - panel logic (UI only; the layout work happens in host/autolayout.jsx)  */
(function () {
    'use strict';

    var inCEP = !!window.__adobe_cep__;
    var $ = function (id) { return document.getElementById(id); };

    // ------------------------------------------------------------------ settings (kept between sessions)
    var DEFAULTS = {
        layout: 1, alignH: 1, alignV: 2, padH: 24, padV: 12, gap: 8, radius: 999, rowGap: 12, wrapW: 0, wrapMode: 1, wrapCount: 2,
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
    // AE keeps the host script from the first time the panel loaded in this session, even after the
    // panel is closed. Load the installed file again every time the panel opens, so updates apply at once.
    if (inCEP) {
        try {
            var ext = decodeURIComponent(String(window.__adobe_cep__.getSystemPath('extension')));
            ext = ext.replace(/^file:\/*/i, '');
            if (!/^[A-Za-z]:/.test(ext) && ext.charAt(0) !== '/') ext = '/' + ext;
            window.__adobe_cep__.evalScript('try{$.evalFile(new File(' + JSON.stringify(ext + '/host/autolayout.jsx') + '));"ok"}catch(e){e.toString()}', function () { });
        } catch (eL) { }
    }
    function jsxJSON(code) {
        return jsx(code).then(function (r) {
            try { return JSON.parse(r); } catch (e) { return { ok: false, messages: ['After Effects said: ' + r] }; }
        });
    }
    function arg(v) { return JSON.stringify(typeof v === 'string' ? v : JSON.stringify(v)); }
    function mock(code) { // browser preview, outside After Effects
        window.__calls = (window.__calls || []).concat([code]);
        if (code.indexOf('BKAL_plan') === 0) return JSON.stringify({ ok: true, groups: [
            { label: 'Wishlist BG', layers: [{ name: 'Next-gen visualization', keys: 3 }], bgKeys: true, bgName: 'Wishlist BG' },
            { label: 'Profile BG', layers: [{ name: 'Profile', keys: 4 }, { name: 'Icon', keys: 2 }], bgKeys: false, bgName: '' },
            { label: 'Settings BG', layers: [{ name: 'Settings', keys: 2 }], bgKeys: false, bgName: '' }] });
        if (code.indexOf('BKAL_info') === 0) {
            var mode = window.__mockSel || 'loose';
            if (mode === 'pill') return JSON.stringify({ ok: true, comp: 'Chapter 01 - 01', layers: 1, loose: 0, groups: [{ name: 'Wishlist BG', items: 1, master: false, nested: true }],
                edit: { id: '5:Wishlist BG', name: 'Wishlist BG', count: 1, master: false, nested: true, masterName: 'Auto Layout Master', items: 1,
                        values: { layout: 1, alignH: 2, alignV: 2, padH: 40.2, padV: 29.3, gap: 8, radius: 999 }, list: [{ id: 3, name: 'Key Features:', text: '' }, { id: 2, name: 'Ellipse 1', text: '' }] } });
            if (mode === 'super') return JSON.stringify({ ok: true, comp: 'Chapter 01 - 01', layers: 1, loose: 0, groups: [{ name: 'Outer Master', items: 2, master: true, nested: false }],
                edit: { id: '30:Outer Master', name: 'Outer Master', count: 1, master: true, nested: false, masterName: '', items: 2, subMasters: 2, inner: { gap: 23.4, rowGap: 25.2 },
                        values: { layout: 3, alignH: 1, alignV: 1, padH: 0, padV: 0, gap: 0, radius: 0, rowGap: 30, wrapMode: 1, wrapCount: 2 }, innerMulti: false, groupsSide: false,
                        list: [{ id: 29, name: 'Auto Layout Master', text: '' }, { id: 20, name: 'Auto Layout Master 2', text: '' }] } });
            if (mode === 'master') return JSON.stringify({ ok: true, comp: 'Chapter 01 - 01', layers: 1, loose: 0, groups: [{ name: 'Auto Layout Master', items: 9, master: true, nested: false }],
                edit: { id: '9:Auto Layout Master', name: 'Auto Layout Master', count: 1, master: true, nested: false, masterName: '', items: 9,
                        values: { layout: 3, alignH: 1, alignV: 1, padH: 0, padV: 0, gap: 12, radius: 0, rowGap: 10 }, list: [{ id: 20, name: 'Frame 2147222029 2', text: 'Key Features:' }, { id: 18, name: 'Frame 2147222030', text: 'Contextual Ads' }, { id: 16, name: 'Frame 2147222031', text: 'Proprietary data through RealAssist' }, { id: 14, name: 'Circle badge', text: '' }, { id: 12, name: 'Frame 2147222033', text: 'Next-gen visualization' }] } });
            return JSON.stringify({ ok: true, comp: 'Chapter 04 - 01', layers: 3, loose: 3, groups: [] });
        }
        if (code.indexOf('BKAL_moveItem') === 0) return JSON.stringify({ ok: true });
        if (code.indexOf('BKAL_selectMaster') === 0) { window.__mockSel = 'master'; return JSON.stringify({ ok: true, name: 'Auto Layout Master' }); }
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
    // EDIT = the selected group (fields show and change ITS values, live); no group selected = defaults for new groups
    var EDIT = null, LIVE_KEYS = { layout: 1, alignH: 1, alignV: 1, padH: 1, padV: 1, gap: 1, radius: 1, rowGap: 1, wrapW: 1, wrapMode: 1, wrapCount: 1, innerGap: 1, innerRowGap: 1 };
    function val(k) {
        if (k === 'innerGap' || k === 'innerRowGap') return (EDIT && EDIT.inner) ? EDIT.inner[k === 'innerGap' ? 'gap' : 'rowGap'] : undefined;
        return (EDIT && LIVE_KEYS[k] && EDIT.values[k] !== undefined) ? EDIT.values[k] : S[k];
    }
    var liveT = {};
    function change(k, v, now) {
        if (EDIT && LIVE_KEYS[k]) {
            if (k === 'innerGap' || k === 'innerRowGap') { if (EDIT.inner) EDIT.inner[k === 'innerGap' ? 'gap' : 'rowGap'] = v; } else EDIT.values[k] = v;
            clearTimeout(liveT[k]);
            liveT[k] = setTimeout(function () {
                if (busy) return;
                jsxJSON('BKAL_set(' + arg({ key: k, value: v }) + ')').then(function (r) {
                    if (r && r.messages && r.messages.length) toast(r.messages.join('\n'), false);
                });
            }, now ? 0 : 160);
        } else { S[k] = v; save(); }
    }
    var segPainters = [];
    Array.prototype.forEach.call(document.querySelectorAll('.seg'), function (seg) {
        var key = seg.getAttribute('data-key');
        function paint() {
            Array.prototype.forEach.call(seg.children, function (b) { b.classList.toggle('on', String(val(key)) === b.getAttribute('data-v')); });
        }
        seg.addEventListener('click', function (e) {
            var b = e.target.closest('button'); if (!b) return;
            change(key, parseInt(b.getAttribute('data-v'), 10), true); paint();
            if (key === 'layout' || key === 'wrapMode') paintFields(true);
        });
        segPainters.push(paint); paint();
    });

    var H_TXT = ['', 'Left', 'Center', 'Right'], V_TXT = ['', 'Top', 'Center', 'Bottom'];
    function paintAlign() {
        var h = Math.round(val('alignH')), v = Math.round(val('alignV'));
        Array.prototype.forEach.call($('alignGrid').children, function (b) {
            b.classList.toggle('on', +b.getAttribute('data-h') === h && +b.getAttribute('data-v') === v);
            b.title = H_TXT[+b.getAttribute('data-h')] + ' · ' + V_TXT[+b.getAttribute('data-v')];
        });
        $('alignTxt').textContent = (H_TXT[h] || '') + ' · ' + (V_TXT[v] || '');
    }
    $('alignGrid').addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        change('alignH', +b.getAttribute('data-h'), true); change('alignV', +b.getAttribute('data-v'), true); paintAlign();
    });
    paintAlign();

    var NUMS = ['padH', 'padV', 'gap', 'radius', 'rowGap', 'innerGap', 'innerRowGap', 'margin'];
    NUMS.forEach(function (k) {
        var el = $(k); if (!el) return;
        el.value = val(k);
        el.addEventListener('input', function () { var v = parseFloat(String(el.value).replace(',', '.')); if (!isNaN(v)) change(k, v); });
    });
    $('groupRowGap').addEventListener('input', function () {
        var v = parseFloat(String(this.value).replace(',', '.')); if (!isNaN(v)) change('rowGap', v);
    });
    $('wrapVal').addEventListener('input', function () {
        var v = parseFloat(String(this.value).replace(',', '.')); if (isNaN(v)) return;
        if (Math.round(val('wrapMode') || 1) === 4) change('wrapW', Math.max(0, v)); else change('wrapCount', Math.max(1, Math.round(v)));
    });
    // show the selected group (or the defaults) in every field
    function paintFields(force) {
        NUMS.forEach(function (k) { var el = $(k); if (el && (force || document.activeElement !== el) && val(k) !== undefined) el.value = val(k); });
        segPainters.forEach(function (f) { f(); });
        paintAlign();
        var m = !!(EDIT && EDIT.master), wrap = Math.round(val('layout')) === 3, wm = Math.round(val('wrapMode') || 1);
        $('wrapBox').hidden = !wrap;
        $('wrapValCell').hidden = wm === 1;
        $('wrapAutoNote').hidden = wm !== 1;
        $('wrapValLbl').innerHTML = wm === 2 ? 'Number of rows' : (wm === 3 ? 'Items per row' : 'Max width <em class="u">px</em>');
        var wv = $('wrapVal');
        if (force || document.activeElement !== wv) wv.value = wm === 4 ? (val('wrapW') || 0) : (val('wrapCount') || 2);
        var subs = !!(EDIT && EDIT.subMasters);
        $('gapLbl').textContent = subs ? 'Gap between groups' : (m ? 'Gap between pills' : 'Gap between items');
        $('rowGapLbl').firstChild.textContent = 'Row gap ';
        $('innerGapCell').hidden = $('innerRowGapCell').hidden = !subs;
        // a master of masters: only the spacings that show on screen
        $('gapCell').hidden = subs && !EDIT.groupsSide;
        $('groupRowGapCell').hidden = !(subs && EDIT.innerMulti);
        $('wrapRowGapCell').hidden = subs;                       // the pills row gap lives in Spacing
        $('layoutNote').hidden = !subs;
        var grg = $('groupRowGap');
        if (subs && (force || document.activeElement !== grg)) grg.value = EDIT.values.rowGap !== undefined ? EDIT.values.rowGap : '';
        paintOrder();
        var tag = $('editTag');
        if (EDIT) {
            tag.hidden = false;
            $('editName').textContent = (EDIT.master ? 'Master · ' : '') + EDIT.name + (EDIT.count > 1 ? ' + ' + (EDIT.count - 1) + ' more' : '');
            $('editMaster').hidden = !EDIT.nested;
        } else tag.hidden = true;
    }
    // the selected group's items in layout order, with up / down buttons
    var ORDER_KEY = '';
    function paintOrder() {
        var list = (EDIT && EDIT.list) || [], node = $('orderNode');
        node.hidden = list.length < 2;
        $('orderHint').textContent = (EDIT && EDIT.subMasters) ? 'groups, reading order' : ((EDIT && EDIT.master) ? 'pills, reading order' : 'first \u2192 last');
        var key = list.map(function (x) { return x.id + ':' + x.name + ':' + (x.text || ''); }).join('|');
        if (key === ORDER_KEY || DRAG) return;
        ORDER_KEY = key;
        var ol = $('orderList'); ol.innerHTML = '';
        list.forEach(function (it, i) {
            var li = document.createElement('li'); li.className = 'order-row';
            var grip = document.createElement('span'); grip.className = 'order-grip'; grip.setAttribute('aria-hidden', 'true');
            grip.innerHTML = '<svg viewBox="0 0 10 16"><circle cx="3" cy="3" r="1.3"/><circle cx="7" cy="3" r="1.3"/><circle cx="3" cy="8" r="1.3"/><circle cx="7" cy="8" r="1.3"/><circle cx="3" cy="13" r="1.3"/><circle cx="7" cy="13" r="1.3"/></svg>';
            li.appendChild(grip);
            li.title = 'Drag to change the order';
            li.addEventListener('mousedown', function (e) { startDrag(e, li, i); });
            var n = document.createElement('span'); n.className = 'order-n'; n.textContent = i + 1;
            var nm = document.createElement('span'); nm.className = 'order-name'; nm.textContent = it.name; nm.title = it.name + (it.text ? ' \u00b7 ' + it.text : '');
            if (it.text) { var sub = document.createElement('em'); sub.className = 'order-sub'; sub.textContent = it.text; nm.appendChild(sub); }
            li.appendChild(n); li.appendChild(nm);
            [[-1, 'Move earlier', 'M6 14l6-6 6 6'], [1, 'Move later', 'M6 10l6 6 6-6']].forEach(function (d) {
                var b = document.createElement('button'); b.type = 'button'; b.className = 'order-btn';
                b.setAttribute('aria-label', d[1] + ': ' + it.name); b.title = d[1];
                b.disabled = (d[0] < 0 && i === 0) || (d[0] > 0 && i === list.length - 1);
                b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d[2] + '"/></svg>';
                b.addEventListener('click', function () { moveItem(it.id, d[0]); });
                li.appendChild(b);
            });
            ol.appendChild(li);
        });
    }
    // drag & drop: the row follows the mouse, the others slide out of the way
    // (plain mouse events on the document: they work in every After Effects panel)
    var DRAG = null;
    function startDrag(e, li, from) {
        if (busy || !EDIT || e.button !== 0 || (e.target.closest && e.target.closest('button'))) return;
        var rows = Array.prototype.slice.call($('orderList').children);
        if (rows.length < 2) return;
        e.preventDefault();                                   // no text selection while dragging
        var r0 = rows[0].getBoundingClientRect(), r1 = rows[1].getBoundingClientRect();
        DRAG = { li: li, rows: rows, from: from, to: from, y0: e.clientY, pitch: (r1.top - r0.top) || r0.height, on: false, id: EDIT.list[from].id };
        document.addEventListener('mousemove', onDrag, true);
        document.addEventListener('mouseup', endDrag, true);
        window.addEventListener('blur', endDrag);
    }
    function onDrag(e) {
        var d = DRAG; if (!d) return;
        e.preventDefault();
        var dy = e.clientY - d.y0;
        if (!d.on) { if (Math.abs(dy) < 4) return; d.on = true; d.li.classList.add('dragging'); $('orderList').classList.add('sorting'); }
        var n = d.rows.length;
        dy = Math.max(-d.from * d.pitch, Math.min((n - 1 - d.from) * d.pitch, dy));
        d.li.style.transform = 'translateY(' + dy + 'px)';
        d.to = Math.max(0, Math.min(n - 1, Math.round(d.from + dy / d.pitch)));
        d.rows.forEach(function (row, i) {
            if (row === d.li) return;
            var shift = 0;
            if (d.to > d.from && i > d.from && i <= d.to) shift = -d.pitch;
            if (d.to < d.from && i < d.from && i >= d.to) shift = d.pitch;
            row.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
        });
    }
    function endDrag() {
        var d = DRAG; if (!d) return;
        DRAG = null;
        document.removeEventListener('mousemove', onDrag, true);
        document.removeEventListener('mouseup', endDrag, true);
        window.removeEventListener('blur', endDrag);
        d.rows.forEach(function (row) { row.style.transform = ''; });
        d.li.classList.remove('dragging'); $('orderList').classList.remove('sorting');
        if (!d.on || d.to === d.from || !EDIT) return;
        var list = EDIT.list, moved = list.splice(d.from, 1)[0];
        list.splice(d.to, 0, moved);
        ORDER_KEY = ''; paintOrder();                       // show the new order right away
        jsxJSON('BKAL_moveItem(' + arg({ id: d.id, to: d.to }) + ')').then(function (r) {
            if (r && r.messages && r.messages.length) toast(r.messages.join('\n'), false);
            refreshInfo();
        });
    }
    function moveItem(id, dir) {
        if (busy || !EDIT) return;
        var list = EDIT.list, k = -1;
        for (var i = 0; i < list.length; i++) if (list[i].id === id) k = i;
        var j = k + dir;
        if (k < 0 || j < 0 || j >= list.length) return;
        var t = list[k]; list[k] = list[j]; list[j] = t;      // show the new order right away
        ORDER_KEY = ''; paintOrder();
        jsxJSON('BKAL_moveItem(' + arg({ id: id, dir: dir }) + ')').then(function (r) {
            if (r && r.messages && r.messages.length) toast(r.messages.join('\n'), false);
            refreshInfo();
        });
    }
    $('saveDefault').addEventListener('click', function () {
        if (!EDIT) { toast('Select a group: its spacing and alignment become the default for new groups.', false); return; }
        ['padH', 'padV', 'gap', 'radius', 'alignH', 'alignV'].forEach(function (k) { if (EDIT.values[k] !== undefined) S[k] = EDIT.values[k]; });
        if (!EDIT.master && EDIT.values.layout) S.layout = EDIT.values.layout;
        ['rowGap', 'wrapW', 'wrapMode', 'wrapCount'].forEach(function (k) { if (EDIT.values[k] !== undefined) S[k] = EDIT.values[k]; });
        save();
        toast('Saved as default for new groups', true);
    });
    $('editMaster').addEventListener('click', function () {
        jsxJSON('BKAL_selectMaster()').then(function () { refreshInfo(); });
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
        ['padH', 'padV', 'gap', 'radius'].forEach(function (k) { if (P[k] !== undefined && P[k] !== null) { S[k] = P[k]; if (!EDIT) $(k).value = P[k]; } });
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
            var ne = (i.edit && !(i.loose || 0)) ? i.edit : null;
            var changed = (ne ? ne.id : '') !== (EDIT ? EDIT.id : '');
            if (changed || (ne && !anyLivePending())) { EDIT = ne; paintFields(changed); }
            if (!i.comp) { heroTitle.textContent = 'Make group'; heroSub.textContent = 'Open a composition'; return; }
            var g = i.groups || [], loose = i.loose || 0;
            if (!i.layers) { heroTitle.textContent = 'Make group'; heroSub.textContent = 'Select layers to group'; }
            else if (g.filter(function (x) { return x.master; }).length === 1 && (loose || g.filter(function (x) { return !x.master && !x.nested; }).length)) {
                var mm = g.filter(function (x) { return x.master; })[0], add = loose + g.filter(function (x) { return !x.master && !x.nested; }).length;
                heroTitle.textContent = 'Add to master';
                heroSub.textContent = plural(add, loose ? 'layer' : 'pill') + ' \u2192 ' + mm.name;
            }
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
    function anyLivePending() { for (var k in liveT) if (liveT[k]) return document.activeElement && NUMS.indexOf(document.activeElement.id) >= 0; return false; }
    window.addEventListener('focus', refreshInfo);
    // refresh only while the mouse is over the panel: a timer would run scripts while you type
    // in the comp, and After Effects then moves the text cursor
    var lastHover = 0;
    document.addEventListener('mousemove', function () {
        var now = Date.now();
        if (now - lastHover > 1200) { lastHover = now; refreshInfo(); }
    });
    document.documentElement.addEventListener('mouseenter', refreshInfo);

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
            padH: S.padH, padV: S.padV, gap: S.gap, radius: S.radius, rowGap: S.rowGap, wrapW: S.wrapW, wrapMode: S.wrapMode, wrapCount: S.wrapCount,
            bgMode: S.bgMode, visible: !!S.visible, stable: !!S.stable, usePreset: !!S.usePreset,
            margin: S.margin, direction: S.direction
        };
    }
    // ------------------------------------------------------------------ animation dialog (replaces the native window)
    // groups: [{label, layers:[{name, keys}], bgKeys, bgName}]  ->  resolves {answers:[...], all:{...}} or null (Cancel all)
    function askAnimation(groups) {
        return new Promise(function (resolve) {
            var wrap = $('animDlg'), i = 0, answers = [], choice = 'move', all = true;
            function paint() {
                var g = groups[i], left = groups.length - 1 - i;
                $('dlgSub').textContent = (groups.length > 1 ? 'Group ' + (i + 1) + ' of ' + groups.length + ' \u00b7 ' : '') + g.label;
                var chips = $('dlgChips'); chips.innerHTML = '';
                g.layers.forEach(function (L) {
                    var c = document.createElement('span'); c.className = 'dlg-chip';
                    var d = document.createElement('i'), n = document.createElement('span'), k = document.createElement('em');
                    n.textContent = L.name; k.textContent = L.keys + (L.keys === 1 ? ' key' : ' keys');
                    c.appendChild(d); c.appendChild(n); c.appendChild(k); chips.appendChild(c);
                });
                $('dlgBgNote').hidden = !g.bgKeys;
                var sel = $('dlgSrc'); sel.innerHTML = '';
                if (g.bgKeys) { var o = document.createElement('option'); o.textContent = 'Background (' + g.bgName + ')'; o.value = ''; sel.appendChild(o); sel.disabled = true; }
                else { g.layers.forEach(function (L) { var o = document.createElement('option'); o.textContent = L.name; o.value = L.name; sel.appendChild(o); }); sel.disabled = g.layers.length < 2; }
                $('optMove').classList.toggle('on', choice === 'move');
                $('optKeep').classList.toggle('on', choice === 'keep');
                $('dlgAll').hidden = left < 1;
                $('dlgAll').classList.toggle('on', all);
                $('dlgAllTxt').textContent = 'Apply to the other ' + left + ' group' + (left === 1 ? '' : 's');
                $('dlgOk').textContent = (left > 0 && !all) ? 'Next' : 'Continue';
            }
            function close(v) {
                wrap.hidden = true;
                $('optMove').onclick = $('optKeep').onclick = $('dlgAll').onclick = $('dlgOk').onclick = $('dlgCancel').onclick = null;
                document.removeEventListener('keydown', onKey, true);
                resolve(v);
            }
            function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); close(null); } else if (e.key === 'Enter' && e.target.tagName !== 'SELECT') { e.preventDefault(); $('dlgOk').click(); } }
            $('optMove').onclick = function (e) { if (e.target.closest('select')) return; choice = 'move'; paint(); };
            $('optKeep').onclick = function () { choice = 'keep'; paint(); };
            $('dlgAll').onclick = function () { all = !all; paint(); };
            $('dlgCancel').onclick = function () { close(null); };
            $('dlgOk').onclick = function () {
                var a = { move: choice === 'move', src: $('dlgSrc').value || '' };
                answers[i] = a;
                if (i < groups.length - 1 && !all) { i++; paint(); return; }
                close({ answers: answers, all: (i < groups.length - 1) ? { move: a.move } : null });
            };
            document.addEventListener('keydown', onKey, true);
            hideTipSafe();
            paint();
            wrap.hidden = false;
            $('dlgOk').focus();
        });
    }
    function hideTipSafe() { try { var t = document.getElementById('toast'); if (t) t.classList.remove('show'); } catch (e) { } }

    function run(action) {
        if (busy) return;
        var S = settings();
        var plan = (action === 'make' || action === 'nest')
            ? jsxJSON('BKAL_plan(' + arg(action) + ',' + arg(S) + ')').then(function (p) {
                if (!p || !p.ok || !p.groups || !p.groups.length) return {};
                return askAnimation(p.groups).then(function (a) { return a ? { anim: a } : null; });
            })
            : Promise.resolve({});
        plan.then(function (extra) {
            if (extra === null) return;             // Cancel all
            if (extra.anim) S.anim = extra.anim;
            go(action, S);
        });
    }
    function go(action, S) {
        setBusy(true);
        // one frame for the purple state to paint before AE gets busy
        setTimeout(function () {
            jsxJSON('BKAL_run(' + arg(action) + ',' + arg(S) + ')').then(function (r) {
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

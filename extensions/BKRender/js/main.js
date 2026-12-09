/*  BK Render - panel logic  */
(function () {
    'use strict';

    var inCEP = !!window.__adobe_cep__;
    var nreq = (typeof require === 'function') ? require : (window.cep_node && window.cep_node.require);
    var fs = nreq ? nreq('fs') : null;
    var path = nreq ? nreq('path') : null;
    var cp = nreq ? nreq('child_process') : null;
    var os = nreq ? nreq('os') : null;
    var isWin = os ? os.platform() === 'win32' : false;
    var E = window.BKEncode;

    // ------------------------------------------------------------------ settings
    var DEFAULTS = {
        name: '', rel: './Renders', template: '', formats: ['h264'], quality: 'high', sizeMB: 4,
        gifFps: 15, gifWidth: 0, alpha: false,
        tune: true, audio: true, del: true, open: true, ffmpeg: '', collapsed: { system: true }
    };
    var S = load();
    function load() {
        var s = {};
        try { s = JSON.parse(localStorage.getItem('bkrender') || '{}'); } catch (e) { s = {}; }
        var out = {};
        for (var k in DEFAULTS) out[k] = (k in s) ? s[k] : JSON.parse(JSON.stringify(DEFAULTS[k]));
        if (!('formats' in s) && s.codec) out.formats = [s.codec]; // v1.0 settings
        if (!(out.formats instanceof Array) || !out.formats.length) out.formats = ['h264'];
        if (out.name === '[comp]') out.name = ''; // empty = comp name
        return out;
    }
    function save() { try { localStorage.setItem('bkrender', JSON.stringify(S)); } catch (e) { } }

    // ------------------------------------------------------------------ host bridge
    function jsx(code) {
        return new Promise(function (resolve) {
            if (!inCEP) return resolve(mock(code));
            window.__adobe_cep__.evalScript(code, function (r) { resolve(r); });
        });
    }
    function jsxJSON(code) {
        return jsx(code).then(function (r) {
            try { return JSON.parse(r); } catch (e) { return { ok: false, error: 'After Effects said: ' + r }; }
        });
    }
    function arg(obj) { return JSON.stringify(JSON.stringify(obj)); }

    // browser preview (outside After Effects)
    function mock(code) {
        if (code.indexOf('BK_info') === 0) return JSON.stringify({ ok: true, saved: true, projectDir: '/Users/you/Projects/My Project/AE', comps: [{ id: 1, name: 'Main_16x9', duration: 15 }, { id: 2, name: 'Cutdown_15s', duration: 15 }] });
        if (code.indexOf('BK_templates') === 0) return JSON.stringify({ ok: true, templates: ['High Quality', 'High Quality with Alpha', 'Lossless', 'Lossless with Alpha', 'H.264 - Match Render Settings - 15 Mbps', 'Apple ProRes 422 HQ'] });
        return JSON.stringify({ ok: false, error: 'Preview mode: open the panel inside After Effects to render.' });
    }

    // ------------------------------------------------------------------ UI refs
    var $ = function (id) { return document.getElementById(id); };
    var el = {
        btn: $('renderBtn'), title: $('renderTitle'), sub: $('renderSub'),
        name: $('name'), rel: $('rel'), template: $('template'), sizeRow: $('sizeRow'), sizeMB: $('sizeMB'),
        ffmpeg: $('ffmpeg'), ffStatus: $('ffStatus'), queue: $('queue'), queueSec: $('queueSec'), toast: $('toast'),
        add: $('addBtn'), cancel: $('cancelBtn'), cancelTxt: $('cancelTxt'), qEmpty: $('qEmpty'), qTools: $('qTools'), qCount: $('qCount')
    };
    var busy = false;

    function toast(msg, ms) {
        el.toast.textContent = msg;
        el.toast.classList.add('show');
        clearTimeout(toast.t);
        toast.t = setTimeout(function () { el.toast.classList.remove('show'); }, ms || 4500);
    }

    // logo path lengths for the drawing animation
    Array.prototype.forEach.call(document.querySelectorAll('.logo path'), function (p) {
        var L = Math.ceil(p.getTotalLength());
        p.style.setProperty('--len', L);
        p.style.strokeDasharray = L;
    });

    // ------------------------------------------------------------------ bind controls
    function bindText(input, key) {
        input.value = S[key];
        input.addEventListener('input', function () { S[key] = input.value; save(); });
    }
    bindText(el.name, 'name');
    bindText(el.rel, 'rel');
    bindText(el.ffmpeg, 'ffmpeg');
    el.sizeMB.value = S.sizeMB;
    el.sizeMB.addEventListener('input', function () { var v = parseFloat(el.sizeMB.value); if (v > 0) { S.sizeMB = v; save(); } });

    function has(f) { return S.formats.indexOf(f) >= 0; }
    function paintFormatOptions() {
        $('gifRow').classList.toggle('show', has('gif'));
        $('alphaNode').classList.toggle('hide', !(has('gif') || has('webm') || has('prores')));
    }
    function bindNum(input, key, min) {
        input.value = S[key];
        input.addEventListener('input', function () { var v = parseFloat(input.value); if (!isNaN(v) && v >= min) { S[key] = v; save(); } });
    }
    bindNum($('gifFps'), 'gifFps', 1);
    bindNum($('gifWidth'), 'gifWidth', 0);

    Array.prototype.forEach.call(document.querySelectorAll('.seg'), function (seg) {
        var key = seg.getAttribute('data-key');
        var multi = seg.classList.contains('multi');
        function paint() {
            Array.prototype.forEach.call(seg.children, function (b) {
                var v = b.getAttribute('data-v');
                b.classList.toggle('on', multi ? S[key].indexOf(v) >= 0 : v === S[key]);
            });
            if (key === 'quality') el.sizeRow.classList.toggle('show', S.quality === 'size');
            if (key === 'formats') paintFormatOptions();
        }
        seg.addEventListener('click', function (e) {
            var b = e.target.closest('button'); if (!b) return;
            var v = b.getAttribute('data-v');
            if (multi) {
                var i = S[key].indexOf(v);
                if (i >= 0) { if (S[key].length > 1) S[key].splice(i, 1); else return toast('Keep at least one format.'); }
                else S[key].push(v);
            } else S[key] = v;
            save(); paint();
        });
        paint();
    });

    Array.prototype.forEach.call(document.querySelectorAll('.node.toggle'), function (n) {
        var key = n.getAttribute('data-key');
        n.classList.toggle('on', !!S[key]);
        n.addEventListener('click', function () { S[key] = !S[key]; save(); n.classList.toggle('on', S[key]); });
    });

    Array.prototype.forEach.call(document.querySelectorAll('.sec'), function (sec) {
        var key = sec.getAttribute('data-sec');
        if (S.collapsed && key in S.collapsed) sec.classList.toggle('collapsed', !!S.collapsed[key]);
        sec.querySelector('.sec-head').addEventListener('click', function () {
            sec.classList.toggle('collapsed');
            S.collapsed = S.collapsed || {};
            S.collapsed[key] = sec.classList.contains('collapsed'); save();
        });
    });

    el.template.addEventListener('change', function () { S.template = el.template.value; save(); });

    var autoName = '';
    el.name.addEventListener('focus', function () {
        if (el.name.value) return;
        var n = lastInfo ? lastInfo.comps.length : 0;
        autoName = n === 1 ? lastInfo.comps[0].name : (n > 1 ? '[comp]' : '');
        if (!autoName) return;
        el.name.value = autoName;
        setTimeout(function () { var L = el.name.value.length; el.name.setSelectionRange(L, L); }, 0);
    });
    el.name.addEventListener('blur', function () {
        if (autoName && el.name.value === autoName) { el.name.value = ''; S.name = ''; save(); }
        autoName = '';
    });
    $('clearName').addEventListener('mousedown', function (e) { e.preventDefault(); });
    $('clearName').addEventListener('click', function () { el.name.value = ''; S.name = ''; autoName = ''; save(); });
    $('clearRel').addEventListener('click', function () { el.rel.value = ''; S.rel = ''; save(); });
    $('browse').addEventListener('click', function () {
        Promise.all([jsxJSON('BK_info()'), jsxJSON('BK_pickFolder()')]).then(function (r) {
            var info = r[0], pick = r[1];
            if (!pick.ok || !pick.path) return;
            if (info.saved && path) {
                var rel = path.relative(info.projectDir, pick.path) || '.';
                if (rel.indexOf('..') !== 0 && rel !== '.') rel = './' + rel;
                el.rel.value = S.rel = rel.split('\\').join('/');
            } else {
                el.rel.value = S.rel = pick.path;
            }
            save();
        });
    });
    $('detect').addEventListener('click', function () { S.ffmpeg = ''; el.ffmpeg.value = ''; save(); checkFFmpeg(true); });
    $('resetBtn').addEventListener('click', function () { localStorage.removeItem('bkrender'); location.reload(); });
    el.btn.addEventListener('click', renderQueue);
    el.add.addEventListener('click', function () { addSelection().catch(function (e) { toast(String(e.message || e)); }); });
    $('qClearDone').addEventListener('click', function () { Q = Q.filter(function (q) { return q.state === 'pending' || q.state === 'running'; }); saveQ(); paintQueue(); });
    $('qClearAll').addEventListener('click', function () { if (busy) return; Q = []; saveQ(); paintQueue(); });

    // ------------------------------------------------------------------ comps / templates
    function refreshInfo() {
        if (busy) return;
        jsxJSON('BK_info()').then(function (info) {
            if (busy) return;
            if (!info.ok) { el.sub.textContent = 'Can\u2019t read the project'; return; }
            lastInfo = info;
            paintButton();
        });
    }
    function paintButton() {
        if (busy || !lastInfo) return;
        var info = lastInfo;
        var n = info.comps.length, pend = pendingHere().length;
        el.name.placeholder = n === 1 ? info.comps[0].name : (n > 1 ? 'Each comp\u2019s own name' : 'Comp name');
        el.add.disabled = !n;
        el.title.textContent = pend ? 'Render queue' : 'Render';
        el.sub.textContent = pend ? pend + (pend > 1 ? ' items' : ' item') + ' \u2192 ' + (pend > 1 ? 'all in one go' : 'go') :
            !n ? 'Select comps in the Project panel' : n === 1 ? info.comps[0].name : n + ' comps';
    }
    function loadTemplates() {
        jsxJSON('BK_templates()').then(function (r) {
            var list = (r && r.templates && r.templates.length) ? r.templates : ['Lossless', 'High Quality'];
            el.template.innerHTML = '';
            list.forEach(function (t) {
                var o = document.createElement('option'); o.value = o.textContent = t; el.template.appendChild(o);
            });
            var pick = S.template && list.indexOf(S.template) >= 0 ? S.template : null;
            if (!pick) {
                for (var i = 0; i < list.length; i++) if (/lossless/i.test(list[i]) && !/alpha/i.test(list[i])) { pick = list[i]; break; }
            }
            if (!pick) for (i = 0; i < list.length; i++) if (/high quality/i.test(list[i]) && !/alpha/i.test(list[i])) { pick = list[i]; break; }
            el.template.value = S.template = pick || list[0];
            save();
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

    // ------------------------------------------------------------------ ffmpeg
    function exists(p) { try { return !!p && fs.existsSync(p) && fs.statSync(p).isFile(); } catch (e) { return false; } }
    function findFFmpeg() {
        if (!fs) return '';
        if (exists(S.ffmpeg)) return S.ffmpeg;
        var c = isWin
            ? ['C:\\ffmpeg\\bin\\ffmpeg.exe', 'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe', path.join(os.homedir(), 'ffmpeg', 'bin', 'ffmpeg.exe')]
            : ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/opt/local/bin/ffmpeg', '/usr/bin/ffmpeg'];
        for (var i = 0; i < c.length; i++) if (exists(c[i])) return c[i];
        try {
            var out = isWin ? cp.execSync('where ffmpeg', { encoding: 'utf8' })
                            : cp.execSync('/bin/zsh -lc "command -v ffmpeg"', { encoding: 'utf8' });
            var first = String(out).split(/\r?\n/)[0].trim();
            if (exists(first)) return first;
        } catch (e) { }
        return '';
    }
    function checkFFmpeg(announce) {
        if (!inCEP) { el.ffStatus.textContent = 'Preview mode'; return ''; }
        var ff = findFFmpeg();
        if (!ff) {
            el.ffStatus.className = 'status err';
            el.ffStatus.textContent = isWin ? 'FFmpeg not found. Install it and paste the path to ffmpeg.exe above.'
                                            : 'FFmpeg not found. In Terminal: brew install ffmpeg';
            return '';
        }
        try {
            var v = cp.execFileSync(ff, ['-version'], { encoding: 'utf8' }).split('\n')[0];
            el.ffStatus.className = 'status ok';
            el.ffStatus.textContent = v.replace('Copyright', '').slice(0, 80) + '  \u00b7  ' + ff;
        } catch (e) {
            el.ffStatus.className = 'status err';
            el.ffStatus.textContent = 'Found ' + ff + ' but it doesn\u2019t run.';
            return '';
        }
        if (announce) toast('FFmpeg ready');
        return ff;
    }

    var live = [], cancelReq = false, CANCELLED = 'Cancelled';
    function runFF(bin, args, duration, onProg) {
        return new Promise(function (resolve, reject) {
            if (cancelReq) return reject(new Error(CANCELLED));
            var p = cp.spawn(bin, args), errTail = '', buf = '';
            live.push(p);
            p.stdout.on('data', function (d) {
                buf += d.toString();
                var lines = buf.split('\n'); buf = lines.pop();
                lines.forEach(function (l) {
                    var m = l.match(/^out_time_(?:us|ms)=(\d+)/);
                    if (m && duration > 0) onProg(Math.min(1, parseInt(m[1], 10) / 1e6 / duration));
                });
            });
            p.stderr.on('data', function (d) { errTail = (errTail + d.toString()).slice(-1500); });
            p.on('error', function (e) { live.splice(live.indexOf(p), 1); reject(e); });
            p.on('close', function (code) {
                live.splice(live.indexOf(p), 1);
                if (cancelReq) return reject(new Error(CANCELLED));
                code === 0 ? resolve() : reject(new Error(errTail.trim().split('\n').slice(-3).join('\n') || ('ffmpeg exit ' + code))); });
        });
    }

    // ------------------------------------------------------------------ helpers
    function mb(bytes) {
        if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(2) + ' GB';
        return bytes >= 1048576 ? (bytes / 1048576).toFixed(2) + ' MB' : Math.round(bytes / 1024) + ' KB';
    }
    function pct(out, src) {
        if (!src) return '';
        var v = (1 - out / src) * 100;
        return '−' + (v >= 99 ? v.toFixed(1) : Math.round(v)) + '%';
    }
    function safe(s) { return String(s).replace(/[\\\/:*?"<>|]+/g, '_').replace(/^\s+|\s+$/g, '') || 'render'; }
    function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
    function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

    // ------------------------------------------------------------------ queue (persistent)
    var lastInfo = null;
    var Q = loadQ();
    function loadQ() {
        try {
            var q = JSON.parse(localStorage.getItem('bkrender_queue') || '[]');
            return q.map(function (x) { if (x.state === 'running') { x.state = 'failed'; x.result = 'Interrupted'; } return x; });
        } catch (e) { return []; }
    }
    function saveQ() { try { localStorage.setItem('bkrender_queue', JSON.stringify(Q)); } catch (e) { } }
    function projectKey() { return lastInfo && lastInfo.saved ? lastInfo.projectDir + '/' + lastInfo.projectName : ''; }
    function pendingHere() { var k = projectKey(); return Q.filter(function (q) { return q.state === 'pending' && q.project === k; }); }
    function snapshot() {
        return {
            rel: S.rel, template: S.template, formats: S.formats.slice(), quality: S.quality, sizeMB: S.sizeMB,
            gifFps: S.gifFps, gifWidth: S.gifWidth, alpha: S.alpha, tune: S.tune, audio: S.audio, del: S.del
        };
    }
    function resolveName(pattern, comp, taken) {
        var p = (pattern || '').replace(/^\s+|\s+$/g, '') || '[comp]';
        var n = safe(p.replace(/\[comp\]/gi, comp.name).replace(/\[date\]/gi, today()));
        var base = n, k = 2;
        while (taken[n.toLowerCase()]) n = base + '_' + (k++);
        taken[n.toLowerCase()] = true;
        return n;
    }
    function takenNames(rel) {
        var t = {};
        Q.forEach(function (q) { if (q.state !== 'done' && q.s.rel === rel) t[q.name.toLowerCase()] = true; });
        return t;
    }
    function tags(q) {
        var t = q.s.formats.map(function (f) { return E.LABEL[f]; });
        t.push(q.s.quality === 'size' ? '≤ ' + q.s.sizeMB + ' MB' : q.s.quality.charAt(0).toUpperCase() + q.s.quality.slice(1));
        if (q.s.formats.indexOf('gif') >= 0) t.push('GIF ' + q.s.gifFps + 'fps' + (q.s.gifWidth > 0 ? ' ' + q.s.gifWidth + 'px' : ''));
        if (wantsAlpha(q.s)) t.push('alpha');
        t.push(q.s.rel || './');
        return t;
    }

    function addSelection() {
        return jsxJSON('BK_info()').then(function (info) {
            if (!info.ok) throw new Error(info.error);
            lastInfo = info;
            if (!info.saved) throw new Error('Save your project first (the output path is relative to it).');
            if (!info.comps.length) throw new Error('Select comps in the Project panel, or open a comp.');
            var taken = takenNames(S.rel), added = 0, typed = (S.name || '').replace(/^\s+|\s+$/g, '');
            info.comps.forEach(function (c) {
                Q.push({
                    uid: Date.now() + '_' + Math.random().toString(36).slice(2, 7),
                    project: projectKey(), compId: c.id, compName: c.name,
                    name: resolveName(S.name, c, taken), s: snapshot(), state: 'pending', result: ''
                });
                added++;
            });
            // a typed name was used: clear it so the next comp gets its own name
            if (typed && !/\[comp\]/i.test(typed)) { S.name = ''; el.name.value = ''; }
            save(); saveQ(); paintQueue(); paintButton();
            toast(added + (added > 1 ? ' comps' : ' comp') + ' added to the queue', 2000);
            return added;
        });
    }

    var ICON = {
        x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
        redo: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/></svg>',
        up: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>'
    };
    var nodes = {}; // uid -> card api while rendering

    function paintQueue() {
        el.queue.innerHTML = '';
        nodes = {};
        var key = projectKey();
        Q.forEach(function (q, i) {
            var d = document.createElement('div');
            var other = q.project && key && q.project !== key;
            d.className = 'job ' + q.state + (other ? ' other' : '');
            d.innerHTML =
                '<div class="job-top"><input class="job-name-in" spellcheck="false"><span class="job-pct"></span>' +
                '<span class="job-acts"></span></div>' +
                '<div class="job-tags"></div><div class="job-msg"></div><div class="bar"><i></i></div>';
            var inp = d.querySelector('.job-name-in');
            inp.value = q.name;
            inp.title = 'Click to rename';
            inp.disabled = q.state === 'running';
            inp.addEventListener('change', function () { q.name = safe(inp.value); inp.value = q.name; saveQ(); });
            inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') inp.blur(); });

            var tg = d.querySelector('.job-tags');
            var tagHtml = (q.compName !== q.name ? '<span class="comp">' + esc(q.compName) + '</span>' : '') +
                tags(q).map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('');
            if (other) tagHtml += '<span>other project</span>';
            tg.innerHTML = tagHtml;

            var acts = d.querySelector('.job-acts');
            function act(icon, title, fn) {
                var b = document.createElement('button'); b.innerHTML = ICON[icon]; b.title = title;
                b.addEventListener('click', function (e) { e.stopPropagation(); if (!busy) fn(); });
                acts.appendChild(b);
            }
            if (q.state === 'pending' && i > 0) act('up', 'Move up', function () { Q.splice(i - 1, 0, Q.splice(i, 1)[0]); saveQ(); paintQueue(); });
            if (q.state === 'done' || q.state === 'failed') act('redo', 'Render again', function () { q.state = 'pending'; q.result = ''; saveQ(); paintQueue(); refreshInfo(); });
            if (q.state !== 'running') act('x', 'Remove', function () { Q.splice(Q.indexOf(q), 1); saveQ(); paintQueue(); refreshInfo(); });

            var msg = d.querySelector('.job-msg');
            if (q.state === 'done') { msg.innerHTML = q.result; d.querySelector('.bar i').style.width = '100%'; }
            else if (q.state === 'failed') msg.textContent = q.result || 'Failed';
            else if (q.state === 'pending' && q.result) msg.textContent = q.result;
            el.queue.appendChild(d);

            nodes[q.uid] = {
                msg: function (t) { q.live = t; msg.textContent = t; },
                prog: function (p) { q.liveProg = p; d.classList.remove('wait'); d.querySelector('.bar i').style.width = (p * 100).toFixed(1) + '%'; d.querySelector('.job-pct').textContent = Math.round(p * 100) + '%'; },
                wait: function (t) { q.live = t; q.liveProg = null; d.className = 'job running wait'; inp.disabled = true; acts.innerHTML = ''; msg.textContent = t; }
            };
            if (q.state === 'running') {
                var lp = q.liveProg;
                nodes[q.uid].wait(q.live || 'Queued');
                if (lp != null) nodes[q.uid].prog(lp);
            }
        });
        var pend = pendingHere().length;
        el.qCount.textContent = Q.length ? (pend ? pend + ' to render' : Q.length + '') : '';
        el.qEmpty.style.display = Q.length ? 'none' : '';
        el.qTools.style.display = Q.length ? '' : 'none';
    }

    // ------------------------------------------------------------------ logo animation (Lottie)
    var anim = null;
    (function initAnim() {
        try {
            var L = window.lottie || window.bodymovin;
            if (!L && nreq) { // mixed-context CEP: the UMD build may export through Node's module system
                var dir = decodeURI(location.pathname).replace(/\/[^\/]*$/, '');
                if (isWin) dir = dir.replace(/^\/([A-Za-z]:)/, '$1');
                L = nreq(dir + '/js/lib/lottie_svg.min.js');
            }
            if (!L || !window.BK_LOGO_ANIM) return;
            anim = L.loadAnimation({
                container: document.getElementById('logoAnim'),
                renderer: 'svg', loop: true, autoplay: false,
                animationData: window.BK_LOGO_ANIM,
                rendererSettings: { preserveAspectRatio: 'xMidYMid meet' }
            });
            document.body.classList.add('has-anim');
        } catch (e) { anim = null; }
    })();

    // hover: play only the spin (logo lands -> flips -> settles), once
    var HOVER_FROM = 22, HOVER_TO = 46;
    el.btn.addEventListener('mouseenter', function () {
        if (!anim || busy) return;
        document.body.classList.add('hovering');
        anim.loop = false;
        anim.playSegments([HOVER_FROM, HOVER_TO], true);
    });
    el.btn.addEventListener('mouseleave', function () {
        if (busy) return;
        document.body.classList.remove('hovering');
        if (anim) anim.stop();
    });

    function setBusy(b, label) {
        busy = b;
        if (anim) {
            if (b && !document.body.classList.contains('busy')) {
                document.body.classList.remove('hovering');
                anim.loop = true;
                anim.resetSegments(true);
                anim.goToAndPlay(0, true);
            } else if (!b) { anim.loop = false; anim.stop(); }
        }
        document.body.classList.toggle('busy', b);
        el.btn.disabled = b;
        el.cancel.hidden = !b;
        if (b) { el.cancel.disabled = false; el.cancelTxt.textContent = 'Cancel render'; }
        if (label) el.sub.textContent = label;
        el.title.textContent = b ? 'Rendering\u2026' : 'Render';
    }

    // ------------------------------------------------------------------ cancel
    var aeRendering = false;
    el.cancel.addEventListener('click', function () {
        if (!busy || cancelReq) return;
        cancelReq = true;
        live.slice().forEach(function (p) { try { p.kill('SIGKILL'); } catch (e) { } });
        el.cancel.disabled = true;
        el.cancelTxt.textContent = aeRendering ? 'Stopping after this comp…' : 'Cancelling…';
        if (aeRendering) toast('After Effects finishes the comp it is rendering, then everything stops. To stop it right now, click Stop in AE’s Render Queue.', 7000);
    });
    function rm(f) { try { if (f && fs.existsSync(f)) fs.unlinkSync(f); } catch (e) { } }
    function backToQueue(q, file) {
        rm(file);
        q.state = 'pending'; q.result = 'Cancelled · still in the queue'; q.live = null; q.liveProg = null;
    }
    function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function cardOf(q) { // looks the card up at call time (cards are rebuilt on repaint)
        return {
            msg: function (t) { var n = nodes[q.uid]; if (n) n.msg(t); else q.live = t; },
            prog: function (p) { var n = nodes[q.uid]; if (n) n.prog(p); else q.liveProg = p; }
        };
    }

    // ------------------------------------------------------------------ main
    // AE renders one item at a time (so a cancel can land between comps) while FFmpeg
    // compresses the previous item in the background.
    function renderQueue() {
        if (busy) return;
        if (!inCEP) { toast('Preview mode: open the panel inside After Effects to render.'); return; }
        var ff = checkFFmpeg(false);
        if (!ff) { toast('FFmpeg not found. Open SYSTEM below.'); document.querySelector('[data-sec=system]').classList.remove('collapsed'); return; }
        cancelReq = false;

        jsxJSON('BK_info()').then(function (info) {
            if (!info.ok) throw new Error(info.error);
            lastInfo = info;
            if (!info.saved) throw new Error('Save your project first (the output path is relative to it).');
            return (pendingHere().length ? Promise.resolve() : addSelection()).then(function () {
                var jobs = pendingHere();
                if (!jobs.length) throw new Error('Nothing to render.');
                jobs.forEach(function (q) {
                    q.outDir = path.resolve(info.projectDir, q.s.rel || '.');
                    mkdirp(q.outDir);
                    q.state = 'running'; q.result = ''; q.live = 'Queued'; q.liveProg = null;
                });
                saveQ(); paintQueue();
                el.queueSec.classList.remove('collapsed');
                setBusy(true, 'Starting…');

                var ok = 0, cancelled = 0, folders = {}, rendered = 0;
                var encChain = Promise.resolve(), renderChain = Promise.resolve();

                jobs.forEach(function (q) {
                    renderChain = renderChain.then(function () {
                        if (cancelReq) { backToQueue(q); cancelled++; saveQ(); paintQueue(); return; }
                        var n = nodes[q.uid]; if (n) n.wait('After Effects is rendering…');
                        el.sub.textContent = 'After Effects ' + (++rendered) + '/' + jobs.length + ' · ' + q.name;
                        aeRendering = true;
                        return delay(60).then(function () {
                            return jsxJSON('BK_render(' + arg({ items: [{ id: q.compId, name: q.name + '__' + q.uid.slice(-5), outDir: q.outDir, template: q.s.template, alpha: wantsAlpha(q.s) }] }) + ')');
                        }).then(function (res) {
                            aeRendering = false;
                            var it = res.ok ? res.items[0] : { status: 'failed', error: res.error };
                            if (it.status === 'stopped' && !cancelReq) { // Stop pressed in AE's Render Queue
                                cancelReq = true;
                                live.slice().forEach(function (p) { try { p.kill('SIGKILL'); } catch (e) { } });
                                el.cancel.disabled = true; el.cancelTxt.textContent = 'Cancelling…';
                            }
                            if (cancelReq) { backToQueue(q, it.file); cancelled++; saveQ(); paintQueue(); return; }
                            if (it.status !== 'done') { q.state = 'failed'; q.result = it.error || 'After Effects render failed.'; saveQ(); paintQueue(); return; }

                            var n2 = nodes[q.uid]; if (n2) n2.wait('Rendered · waiting to compress…');
                            encChain = encChain.then(function () {
                                if (cancelReq) { backToQueue(q, it.file); cancelled++; return; }
                                if (!aeRendering) el.sub.textContent = 'Compressing · ' + q.name;
                                return encodeJob(ff, q, it, cardOf(q)).then(function (html) {
                                    q.state = 'done'; q.result = html; q.live = null; ok++; folders[q.outDir] = true;
                                }, function (e) {
                                    if (cancelReq) { backToQueue(q, it.file); cancelled++; }
                                    else { q.state = 'failed'; q.result = String(e.message || e); }
                                });
                            }).then(function () { saveQ(); paintQueue(); });
                        });
                    });
                });

                return renderChain.then(function () { return encChain; }).then(function () {
                    if (S.open && ok) Object.keys(folders).forEach(openFolder);
                    if (cancelReq) toast('Render cancelled. ' + ok + ' finished, ' + cancelled + ' back in the queue.', 4500);
                    else toast(ok + ' of ' + jobs.length + ' rendered', 3500);
                });
            });
        }).catch(function (e) {
            toast(String(e.message || e), 6000);
        }).then(function () {
            aeRendering = false;
            Q.forEach(function (q) { if (q.state === 'running') { q.state = 'failed'; q.result = q.result || 'Interrupted'; } });
            saveQ(); paintQueue();
            setBusy(false);
            cancelReq = false;
            refreshInfo();
        });
    }

    function wantsAlpha(s) { return !!s.alpha && s.formats.some(function (f) { return E.ALPHA_FORMATS.indexOf(f) >= 0; }); }
    // does the lossless render really carry an alpha channel? (reads FFmpeg's stream info)
    function hasAlpha(ff, file) {
        try {
            var r = cp.spawnSync(ff, ['-hide_banner', '-i', file], { encoding: 'utf8' });
            var m = String(r.stderr || '').match(/Video: [^\n]*?,\s*([a-z0-9_]+)\s*[\(,]/i);
            return m ? /^(argb|rgba|bgra|abgr|ya8|ya16\w*|yuva\w*|gbrap\w*|rgba64\w*|bgra64\w*|ayuv\w*)$/i.test(m[1]) : null;
        } catch (e) { return null; }
    }
    function qLabel(s) { return s.quality === 'size' ? 'max ' + s.sizeMB + ' MB' : s.quality; }

    // compress one rendered queue item into all of its formats; resolves with the result HTML
    function encodeJob(ff, q, it, c) {
        if (!it || it.status !== 'done' || !exists(it.file)) return Promise.reject(new Error((it && it.error) || 'After Effects render failed.'));
        var s = q.s, srcSize = fs.statSync(it.file).size, fmts = s.formats.slice(), n = fmts.length, lines = [], chain = Promise.resolve();
        var alphaNote = '';
        if (wantsAlpha(s)) {
            var ha = hasAlpha(ff, it.file);
            if (ha === false) alphaNote = '\n<span class="warn">\u26a0 The AE render had no alpha channel, so the background is solid. Pick an output module \u201cwith Alpha\u201d.</span>';
            else if (ha && s.formats.indexOf('webm') >= 0) alphaNote = '\n<span class="src">Transparent \u2713 \u00b7 check WebM in Chrome (QuickTime / VLC don\u2019t show WebM transparency)</span>';
        }
        c.prog(0);
        fmts.forEach(function (f, i) {
            chain = chain.then(function () {
                var suffix = (f === 'h265' && fmts.indexOf('h264') >= 0) ? '_hevc' : '';
                var out = path.join(q.outDir, q.name + suffix + '.' + E.EXT[f]);
                c.msg((n > 1 ? (i + 1) + '/' + n + '  ·  ' : '') + 'Compressing ' + E.LABEL[f] + ' (' + qLabel(s) + ')');
                return encodeFormat(ff, f, s, it, out, function (p) { c.prog((i + p) / n); }).catch(function (e) { rm(out); throw e; }).then(function () {
                    var sz = fs.statSync(out).size;
                    var over = s.quality === 'size' && f !== 'prores' && sz > s.sizeMB * 1048576 ? '  ⚠ over limit' : '';
                    lines.push(esc(E.LABEL[f]) + '  ' + mb(sz) + '  ·  ' + pct(sz, srcSize) + over);
                });
            });
        });
        return chain.then(function () {
            if (s.del) { try { fs.unlinkSync(it.file); } catch (e) { } }
            return lines.join('\n') + '\n<span class="src">from a ' + mb(srcSize) + ' render</span>' + alphaNote;
        }, function (e) { throw e; });
    }

    function encodeFormat(ff, f, s, it, out, prog) {
        var dur = it.duration;
        var o = {
            format: f, quality: s.quality, tune: s.tune, alpha: s.alpha && E.ALPHA_FORMATS.indexOf(f) >= 0,
            audio: s.audio && it.audio && f !== 'gif',
            gifFps: s.gifFps, gifWidth: s.gifWidth
        };
        if (f === 'gif') {
            if (s.quality !== 'size') return runFF(ff, E.buildArgs(o, it.file, out), dur, prog);
            // GIF has no bitrate: encode at high quality, then shrink width / fps until it fits
            var limit = s.sizeMB * 1048576, w = s.gifWidth > 0 ? s.gifWidth : (it.w || 1080), fps = s.gifFps, tries = 0;
            o.quality = 'high';
            var attempt = function () {
                o.gifWidth = w; o.gifFps = fps;
                return runFF(ff, E.buildArgs(o, it.file, out), dur, prog).then(function () {
                    var sz = fs.statSync(out).size;
                    if (sz <= limit || tries >= 6) return;
                    tries++;
                    w = Math.max(64, Math.round(w * Math.max(0.5, Math.sqrt(limit / sz) * 0.95)));
                    if (tries >= 3 && fps > 10) fps = Math.max(8, Math.round(fps * 0.75));
                    if (tries >= 4) o.quality = 'med';
                    return attempt();
                });
            };
            return attempt();
        }
        if (s.quality !== 'size' || f === 'prores') return runFF(ff, E.buildArgs(o, it.file, out), dur, prog);

        o.kbps = E.targetKbps(s.sizeMB, dur, o.audio, f);
        o.passlog = path.join(os.tmpdir(), 'bkrender_' + f + '_' + Date.now());
        o.nul = isWin ? 'NUL' : '/dev/null';
        return runFF(ff, E.buildArgs(Object.assign({}, o, { pass: 1 }), it.file, out), dur, function (p) { prog(p * 0.5); })
            .then(function () { return runFF(ff, E.buildArgs(Object.assign({}, o, { pass: 2 }), it.file, out), dur, function (p) { prog(0.5 + p * 0.5); }); })
            .then(function () { cleanPasslog(o.passlog); }, function (e) { cleanPasslog(o.passlog); throw e; });
    }
    function mkdirp(dir) {
        if (fs.existsSync(dir)) return;
        mkdirp(path.dirname(dir));
        fs.mkdirSync(dir);
    }
    function cleanPasslog(prefix) {
        try {
            var dir = path.dirname(prefix), base = path.basename(prefix);
            fs.readdirSync(dir).forEach(function (f) { if (f.indexOf(base) === 0) { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { } } });
        } catch (e) { }
    }
    function openFolder(dir) {
        try { cp.spawn(isWin ? 'explorer' : 'open', [dir], { detached: true, stdio: 'ignore' }).unref(); } catch (e) { }
    }

    // ------------------------------------------------------------------ responsive scale
    // full size from 320px wide; below that everything (text included) shrinks with the
    // panel, locked at 70% so it never gets more than 30% smaller.
    var FULL_W = 320, MIN_SCALE = 0.7;
    function fit() {
        var w = document.documentElement.clientWidth || window.innerWidth;
        var z = Math.max(MIN_SCALE, Math.min(1, w / FULL_W));
        document.body.style.zoom = z.toFixed(3);
    }
    window.addEventListener('resize', fit);
    fit();

    window.BKRenderDebug = { setBusy: setBusy, cancelState: function () { return cancelReq; }, queue: function () { return Q; }, paint: paintQueue, setInfo: function (i) { lastInfo = i; } };

    // ------------------------------------------------------------------ start
    loadTemplates();
    paintQueue();
    refreshInfo();
    checkFFmpeg(false);
})();

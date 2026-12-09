/*
    BK Toolkit  v2.0  (host for the BK Toolkit panel; formerly BK Motion Tools)
    A custom, fully editable motion toolkit panel for After Effects.

    INSTALL
      Mac:  /Applications/Adobe After Effects <version>/Scripts/ScriptUI Panels/
      Win:  C:\Program Files\Adobe\Adobe After Effects <version>\Support Files\Scripts\ScriptUI Panels\
      Restart AE, then open it from the Window > Extensions > BK Toolkit
      For GIF export also enable: Settings > Scripting & Expressions >
      "Allow Scripts to Write Files and Access Network" (and install ffmpeg).

    CUSTOMIZE
      - THEME colors: the C object below.
      - Main tool grid: the TOOLS array (reorder, delete, or add entries).
      - Icons: the ICONS object (drawn in a 40x40 box with simple vector calls).
      - "+" tile: add your own .jsx / .jsxbin scripts or .ffx presets as buttons
        (Alt/Option-click a custom tile to remove it).

    MODIFIER KEYS (shown in each tooltip)
*/

(function BKMotionToolsHost() {

    var SCRIPT_NAME = "BK Toolkit";
    var SETTINGS = "BKMotionTools";
    var TILE = 52;          // main tile size (px)

    // ------------------------------------------------------------------ THEME
    var C = {
        bg:       [0.055, 0.075, 0.082, 1],
        tile:     [0.075, 0.098, 0.106, 1],
        hover:    [0.12, 0.15, 0.16, 1],
        press:    [0.18, 0.22, 0.23, 1],
        border:   [0.16, 0.19, 0.20, 1],
        accent:   [0.93, 0.52, 0.51, 1],
        purple:   [0.62, 0.55, 0.98, 1],
        purpleLt: [0.86, 0.83, 1.0, 1],
        white:    [0.95, 0.95, 0.95, 1],
        grey:     [0.62, 0.62, 0.62, 1],
        dark:     [0.30, 0.30, 0.30, 1]
    };

    // ================================================================ HELPERS
    function getS(k, def) { return app.settings.haveSetting(SETTINGS, k) ? app.settings.getSetting(SETTINGS, k) : def; }
    function setS(k, v) { app.settings.saveSetting(SETTINGS, k, String(v)); }
    function kb() { return ScriptUI.environment.keyboardState; }
    function isWin() { return $.os.indexOf("Windows") !== -1; }

    function getComp() {
        var c = app.project.activeItem;
        if (!(c && c instanceof CompItem)) { alert("Open a composition first."); return null; }
        return c;
    }
    function selLayers(c, min) {
        var l = c.selectedLayers;
        min = min || 1;
        if (l.length < min) { alert("Select at least " + min + " layer" + (min > 1 ? "s" : "") + "."); return null; }
        return l;
    }
    // wraps a tool in an undo group + error reporting
    var statusText = null, statusSet = false;
    function status(msg) { statusSet = true; try { if (statusText) statusText.text = msg; } catch (e) {} writeLn(msg); }
    function tool(name, fn) {
        return function () {
            statusSet = false;
            app.beginUndoGroup(name);
            pendingSel = [];
            try { fn(); flushSelection(); if (!statusSet) status(name + " \u2713"); }
            catch (e) { status(name + ": error"); alert(name + " error:\n" + e.toString() + (e.line ? "  (line " + e.line + ")" : "")); }
            app.endUndoGroup();
        };
    }
    function esc(s) { return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"'); }
    function addArr(v, d) {
        if (!(v instanceof Array)) return v + d[0];
        var r = [];
        for (var i = 0; i < v.length; i++) r.push(v[i] + (d[i] || 0));
        return r;
    }
    function zeros(n) { var r = []; for (var i = 0; i < n; i++) r.push(0); return r; }
    function topMost(layers) {
        var t = layers[0];
        for (var i = 1; i < layers.length; i++) if (layers[i].index < t.index) t = layers[i];
        return t;
    }
    function num(et, def) { var v = parseFloat(et.text); return isNaN(v) ? def : v; }

    // ---- property paths (AE invalidates refs when effects/props are added)
    function layerOf(p) { return p.propertyGroup(p.propertyDepth); }
    function idxPath(p) { var a = [], q = p; while (q.propertyDepth > 0) { a.unshift(q.propertyIndex); q = q.parentProperty; } return a; }
    function resolveIdx(L, a) { var q = L; for (var i = 0; i < a.length; i++) { q = q.property(a[i]); if (!q) return null; } return q; }
    function mnPath(p) { var a = [], q = p; while (q.propertyDepth > 0) { a.unshift({ mn: q.matchName, name: q.name }); q = q.parentProperty; } return a; }
    function resolveMN(L, a) {
        var q = L;
        for (var i = 0; i < a.length; i++) {
            var r = null;
            try { r = q.property(a[i].name); } catch (e) { r = null; }
            if (!r || r.matchName !== a[i].mn) { try { r = q.property(a[i].mn); } catch (e2) { r = null; } }
            if (!r) return null;
            q = r;
        }
        return q;
    }

    // ---- keyframes
    function selectedKeyProps(c) {
        var out = [], sp = c.selectedProperties;
        for (var i = 0; i < sp.length; i++) {
            var p = sp[i];
            if (p.propertyType === PropertyType.PROPERTY && p.numKeys > 0 && p.selectedKeys.length > 0) out.push(p);
        }
        return out;
    }
    // Only Position-type properties have motion-path tangents. A shape's Path also reports
    // isSpatial = true, but asking it for spatial tangents throws an error.
    function hasTangents(p) {
        try {
            return p.propertyValueType === PropertyValueType.TwoD_SPATIAL ||
                   p.propertyValueType === PropertyValueType.ThreeD_SPATIAL;
        } catch (e) { return false; }
    }
    function keyData(p, k) {
        var d = { t: p.keyTime(k), v: p.keyValue(k), ii: p.keyInInterpolationType(k), oi: p.keyOutInterpolationType(k) };
        if (p.isInterpolationTypeValid(KeyframeInterpolationType.BEZIER)) {
            d.ie = p.keyInTemporalEase(k); d.oe = p.keyOutTemporalEase(k);
            d.tc = p.keyTemporalContinuous(k); d.ta = p.keyTemporalAutoBezier(k);
        }
        if (hasTangents(p)) {
            d.sit = p.keyInSpatialTangent(k); d.sot = p.keyOutSpatialTangent(k);
            d.sc = p.keySpatialContinuous(k); d.sa = p.keySpatialAutoBezier(k); d.rv = p.keyRoving(k);
        }
        try { d.lbl = p.keyLabel(k); } catch (e) {}
        return d;
    }
    function putKey(p, d, t) {
        var k = p.addKey(t);
        p.setValueAtKey(k, d.v);
        if (d.ie) {
            try { p.setTemporalEaseAtKey(k, d.ie, d.oe); } catch (e) {}
            try { p.setTemporalContinuousAtKey(k, d.tc); p.setTemporalAutoBezierAtKey(k, d.ta); } catch (e) {}
        }
        try { p.setInterpolationTypeAtKey(k, d.ii, d.oi); } catch (e) {}
        if (d.sit && hasTangents(p)) {
            try { p.setSpatialTangentsAtKey(k, d.sit, d.sot); p.setSpatialContinuousAtKey(k, d.sc); p.setSpatialAutoBezierAtKey(k, d.sa); } catch (e) {}
            if (d.rv) { try { p.setRovingAtKey(k, true); } catch (e) {} }
        }
        if (d.lbl !== undefined) { try { p.setLabelAtKey(k, d.lbl); } catch (e) {} }
        return k;
    }
    // moves the given key indices of p by dt seconds
    // keys to re-select once a tool has finished (AE drops key selections while keys are edited)
    var pendingSel = [];
    function flushSelection() {
        for (var i = 0; i < pendingSel.length; i++) {
            var e = pendingSel[i];
            try {
                for (var j = 0; j < e.times.length; j++) {
                    if (e.p.numKeys < 1) break;
                    var k = e.p.nearestKeyIndex(e.times[j]);
                    if (Math.abs(e.p.keyTime(k) - e.times[j]) < 1e-4) e.p.setSelectedAtKey(k, true);
                }
            } catch (x) {}
        }
        pendingSel = [];
    }
    function moveKeys(p, idxs, dt) {
        var data = [], i, times = [];
        if (Math.abs(dt) < 1e-6) {
            for (i = 0; i < idxs.length; i++) times.push(p.keyTime(idxs[i]));
            pendingSel.push({ p: p, times: times });
            return;
        }
        var sorted = idxs.slice(0).sort(function (a, b) { return b - a; });
        for (i = 0; i < sorted.length; i++) data.push(keyData(p, sorted[i]));
        for (i = 0; i < sorted.length; i++) p.removeKey(sorted[i]);
        for (i = 1; i <= p.numKeys; i++) p.setSelectedAtKey(i, false);
        for (i = 0; i < data.length; i++) { var k = putKey(p, data[i], data[i].t + dt); p.setSelectedAtKey(k, true); times.push(data[i].t + dt); }
        pendingSel.push({ p: p, times: times });
    }
    // groups selected keyed properties by layer
    function keyPropsByLayer(c) {
        var props = selectedKeyProps(c), map = {}, list = [];
        for (var i = 0; i < props.length; i++) {
            var L = layerOf(props[i]), id = "L" + L.index;
            if (!map[id]) { map[id] = { layer: L, props: [], keys: [] }; list.push(map[id]); }
            map[id].props.push(props[i]);
            map[id].keys.push(props[i].selectedKeys.slice(0));   // snapshot: editing keys changes the selection
        }
        return list;
    }

    // ---- transforms
    function offsetProp(p, d) {
        if (p.numKeys > 0) { for (var k = 1; k <= p.numKeys; k++) p.setValueAtKey(k, addArr(p.keyValue(k), d)); }
        else p.setValue(addArr(p.valueAtTime(0, true), d));
    }
    function shiftPosition(L, d) {
        var tr = L.transform;
        if (tr.position.dimensionsSeparated) {
            offsetProp(tr.property("ADBE Position_0"), [d[0]]);
            offsetProp(tr.property("ADBE Position_1"), [d[1]]);
        } else offsetProp(tr.position, d);
    }

    // comp-space bounds of layers (handles parenting / rotation / scale)
    // visible rect of a layer in its own space: mask area if it has masks, else the content bounds
    function maskRect(L, t) {
        var mp = L.property("ADBE Mask Parade");
        if (!mp || mp.numProperties === 0) return null;
        var b = { l: 1e9, t: 1e9, r: -1e9, b: -1e9 }, found = false;
        for (var i = 1; i <= mp.numProperties; i++) {
            var m = mp.property(i);
            if (m.maskMode === MaskMode.NONE || m.maskMode === MaskMode.SUBTRACT || m.inverted) continue;
            var sh = m.property("ADBE Mask Shape").valueAtTime(t, false);
            var v = sh.vertices, ins = sh.inTangents, outs = sh.outTangents, n = v.length;
            var segs = sh.closed ? n : n - 1;
            for (var j = 0; j < segs; j++) {               // sample each bezier segment
                var p0 = v[j], p3 = v[(j + 1) % n];
                var p1 = [p0[0] + outs[j][0], p0[1] + outs[j][1]], p2 = [p3[0] + ins[(j + 1) % n][0], p3[1] + ins[(j + 1) % n][1]];
                for (var s = 0; s <= 16; s++) {
                    var u = s / 16, a = (1 - u) * (1 - u) * (1 - u), bb = 3 * u * (1 - u) * (1 - u), cc = 3 * u * u * (1 - u), d = u * u * u;
                    var x = a * p0[0] + bb * p1[0] + cc * p2[0] + d * p3[0], y = a * p0[1] + bb * p1[1] + cc * p2[1] + d * p3[1];
                    b.l = Math.min(b.l, x); b.r = Math.max(b.r, x); b.t = Math.min(b.t, y); b.b = Math.max(b.b, y);
                }
            }
            if (n === 1) { b.l = Math.min(b.l, v[0][0]); b.r = Math.max(b.r, v[0][0]); b.t = Math.min(b.t, v[0][1]); b.b = Math.max(b.b, v[0][1]); }
            found = true;
        }
        return found ? { left: b.l, top: b.t, width: b.r - b.l, height: b.b - b.t } : null;
    }
    function layerRect(L, t, ext) {
        var r = L.sourceRectAtTime(t, !!ext), m = maskRect(L, t);
        if (!m) return r;
        // keep only the part of the mask that overlaps the content
        var l = Math.max(r.left, m.left), tp = Math.max(r.top, m.top);
        var rr = Math.min(r.left + r.width, m.left + m.width), bt = Math.min(r.top + r.height, m.top + m.height);
        if (rr <= l || bt <= tp) return m;
        return { left: l, top: tp, width: rr - l, height: bt - tp };
    }
    function hasRect(L) { return !(L instanceof CameraLayer) && !(L instanceof LightLayer) && typeof L.sourceRectAtTime === "function"; }
    function layerPos(L, t) {
        var tr = L.transform;
        if (tr.position.dimensionsSeparated)
            return [tr.property("ADBE Position_0").valueAtTime(t, false), tr.property("ADBE Position_1").valueAtTime(t, false)];
        return tr.position.valueAtTime(t, false);
    }
    // layer-space point -> comp space, walking up the parent chain (2D math)
    function layerToComp(L, pt, t) {
        var x = pt[0], y = pt[1], cur = L, guard = 0;
        while (cur && guard++ < 64) {
            var tr = cur.transform, p = layerPos(cur, t);
            if (tr.anchorPoint && tr.scale) {
                var a = tr.anchorPoint.valueAtTime(t, false), sc = tr.scale.valueAtTime(t, false);
                var rp = tr.property("ADBE Rotate Z"), r = rp ? rp.valueAtTime(t, false) * Math.PI / 180 : 0;
                var dx = (x - a[0]) * sc[0] / 100, dy = (y - a[1]) * sc[1] / 100;
                x = p[0] + dx * Math.cos(r) - dy * Math.sin(r);
                y = p[1] + dx * Math.sin(r) + dy * Math.cos(r);
            } else { x += p[0]; y += p[1]; }
            cur = cur.parent;
        }
        return [x, y];
    }
    function boundsList(c, layers, ext) {
        var t = c.time, out = [];
        for (var i = 0; i < layers.length; i++) {
            var L = layers[i];
            if (!hasRect(L)) { out.push(null); continue; }
            var r = layerRect(L, t, ext);
            var cs = [[r.left, r.top], [r.left + r.width, r.top], [r.left + r.width, r.top + r.height], [r.left, r.top + r.height]];
            var b = { left: 1e9, top: 1e9, right: -1e9, bottom: -1e9 };
            for (var j = 0; j < 4; j++) {
                var v = layerToComp(L, cs[j], t);
                b.left = Math.min(b.left, v[0]); b.right = Math.max(b.right, v[0]);
                b.top = Math.min(b.top, v[1]); b.bottom = Math.max(b.bottom, v[1]);
            }
            out.push(b);
        }
        return out;
    }
    function compBounds(c, layers, ext) {
        var l = boundsList(c, layers, ext), u = { left: 1e9, top: 1e9, right: -1e9, bottom: -1e9 };
        for (var i = 0; i < l.length; i++) {
            if (!l[i]) continue;
            u.left = Math.min(u.left, l[i].left); u.top = Math.min(u.top, l[i].top);
            u.right = Math.max(u.right, l[i].right); u.bottom = Math.max(u.bottom, l[i].bottom);
        }
        return u.left > u.right ? null : u;
    }

    // ---- shape layer builder
    function newShapeLayer(c, name) {
        var sh = c.layers.addShape();
        sh.name = name;
        sh.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
        sh.property("ADBE Root Vectors Group").property(1).name = name;
        return sh;
    }
    function vg(sh) { return sh.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group"); }

    function ensureSlider(L, name, val) {
        var fx = L.property("ADBE Effect Parade");
        for (var i = 1; i <= fx.numProperties; i++) if (fx.property(i).name === name) return;
        var e = fx.addProperty("ADBE Slider Control");
        e.name = name;
        e.property(1).setValue(val);
    }

    // ================================================================= TOOLS

    // ---- Anchor point grid
    function setAnchor(fx, fy) {
        return tool("Set Anchor Point", function () {
            var c = getComp(); if (!c) return;
            var layers = selLayers(c); if (!layers) return;
            var keepPos = kb().shiftKey;
            for (var i = 0; i < layers.length; i++) {
                var L = layers[i];
                if (!hasRect(L) || L.locked) continue;
                var r = layerRect(L, c.time);
                var ap = L.transform.anchorPoint;
                var cur = ap.valueAtTime(c.time, true);
                var dx = r.left + r.width * fx - cur[0], dy = r.top + r.height * fy - cur[1];
                offsetProp(ap, [dx, dy, 0]);
                if (keepPos) continue;
                var sc = L.transform.scale.valueAtTime(c.time, false);
                var rot = L.transform.property("ADBE Rotate Z").valueAtTime(c.time, false) * Math.PI / 180;
                var ddx = dx * sc[0] / 100, ddy = dy * sc[1] / 100;
                shiftPosition(L, [ddx * Math.cos(rot) - ddy * Math.sin(rot), ddx * Math.sin(rot) + ddy * Math.cos(rot), 0]);
            }
            status("Anchor moved on " + layers.length + " layer(s)");
        });
    }

    // ---- Sequence layers (Amount = frames, Step = every N layers)
    // returns a "step rank" for each item (after sorting by index)
    function seqRanks(arr, mode, idxOf, step) {
        arr.sort(function (a, b) { return idxOf(a) - idxOf(b); });
        var n = arr.length, r = [], i;
        for (i = 0; i < n; i++) {
            var k;
            if (mode === 0) k = 0;                                  // align all to the playhead
            else if (mode === 1) k = i;                             // top -> bottom
            else if (mode === 2) k = n - 1 - i;                     // bottom -> top
            else if (mode === 3) k = Math.floor(Math.abs(i - (n - 1) / 2));  // from the center out
            else k = Math.floor(Math.random() * n);                 // random
            r.push(Math.floor(k / step));
        }
        return r;
    }
    function sequenceLayers(baseMode) {
        return tool("Sequence", function () {
            var mode = baseMode === 3 ? 4 : baseMode;
            var c = getComp(); if (!c) return;
            var amount = num(amountField, 1), step = Math.max(1, Math.round(num(stepField, 1))), fd = c.frameDuration, i, p;
            // A) keyframes selected -> offset the keys
            var groups = keyPropsByLayer(c);
            if (groups.length) {
                var units = [];
                if (groups.length >= 2) {
                    for (i = 0; i < groups.length; i++) units.push({ props: groups[i].props, keys: groups[i].keys, order: groups[i].layer.index });
                } else {
                    for (i = 0; i < groups[0].props.length; i++) units.push({ props: [groups[0].props[i]], keys: [groups[0].keys[i]], order: i });
                }
                var rk = seqRanks(units, mode, function (u) { return u.order; }, step);
                var firsts = [], base = c.time;
                for (i = 0; i < units.length; i++) {
                    var f = 1e9;
                    for (p = 0; p < units[i].props.length; p++) f = Math.min(f, units[i].props[p].keyTime(units[i].keys[p][0]));
                    firsts.push(f);
                }
                for (i = 0; i < units.length; i++) {
                    var dt = mode === 0 ? base - firsts[i] : rk[i] * amount * fd;   // offsets add up on every click
                    for (p = 0; p < units[i].props.length; p++) moveKeys(units[i].props[p], units[i].keys[p], dt);
                }
                status("Keys sequenced on " + units.length + (groups.length >= 2 ? " layers" : " properties"));
                return;
            }
            // B) layers in the timeline
            var sel = c.selectedLayers;
            if (sel.length < 1) { alert("Select layers, or keyframes."); return; }
            var arr = [];
            for (i = 0; i < sel.length; i++) arr.push(sel[i]);
            var lr = seqRanks(arr, mode, function (L) { return L.index; }, step);
            for (i = 0; i < arr.length; i++) {
                if (arr[i].locked) continue;
                arr[i].startTime += mode === 0 ? c.time - arr[i].inPoint : lr[i] * amount * fd;
            }
            status("Layers sequenced: " + arr.length);
        });
    }

    // ---- Null at selection center (+ parent)
    var nullAtCenter = tool("Null", function () {
        var c = getComp(); if (!c) return;
        var layers = c.selectedLayers, sel = [], i, alt = kb().altKey;
        for (i = 0; i < layers.length; i++) sel.push(layers[i]);
        var pos = [c.width / 2, c.height / 2];
        if (sel.length) {
            var b = compBounds(c, sel);
            if (b) pos = [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
        }
        var n = makeNull(c, uniqName(c, sel.length === 1 ? sel[0].name + " Null" : "Null"), pos, sel);
        if (sel.length) {
            n.moveBefore(topMost(sel));
            if (!alt) {
                // layers whose parent is also selected keep their hierarchy; the others move under the new null
                var movers = [], inSel = function (L) { for (var q = 0; q < sel.length; q++) if (sel[q] === L) return true; return false; };
                for (i = 0; i < sel.length; i++) if (!sel[i].parent || !inSel(sel[i].parent)) movers.push(sel[i]);
                // if they all shared a parent (e.g. an existing null), slot the new null in between
                var shared = movers.length ? movers[0].parent : null;
                for (i = 1; i < movers.length; i++) if (movers[i].parent !== shared) { shared = null; break; }
                if (shared) n.parent = shared;
                for (i = 0; i < movers.length; i++) {
                    var lk = movers[i].locked;
                    movers[i].locked = false;
                    movers[i].parent = n;
                    movers[i].locked = lk;
                }
            }
        }
        for (i = 0; i < sel.length; i++) sel[i].selected = false;
        n.selected = true;
        status(sel.length ? (alt ? "Null created at selection center" : "Null created, " + sel.length + " layer(s) parented") : "Null created at comp center");
    });

    // ---- Nulls on path points
    // expression reference string for a property (indexed groups by index, others by matchName)
    function exprRef(p) {
        var parts = [], q = p;
        while (q.propertyDepth > 0) {
            var par = q.parentProperty;
            if (q.propertyDepth > 1 && par.propertyType === PropertyType.INDEXED_GROUP) parts.unshift("(" + q.propertyIndex + ")");
            else parts.unshift('("' + q.matchName + '")');
            q = par;
        }
        return 'thisComp.layer("' + esc(q.name) + '")' + parts.join("");
    }
    function toCompPts(c, L, pts) {
        var out = [];
        for (var i = 0; i < pts.length; i++) out.push(layerToComp(L, pts[i], c.time));
        return out;
    }
    // null with its anchor point in its own center
    function makeNull(c, name, pos, avoid) {
        var n = c.layers.addNull();
        n.name = name;
        var used = {}, picks = [9, 8, 3, 10, 11, 2, 7, 5], li;   // green, blue, aqua, purple, orange, yellow...
        if (avoid) for (li = 0; li < avoid.length; li++) used["l" + avoid[li].label] = true;
        used.l1 = true;                                            // never red
        for (li = 0; li < picks.length; li++) if (!used["l" + picks[li]]) { n.label = picks[li]; break; }
        var w = n.source.width, h = n.source.height;
        n.transform.anchorPoint.setValue([w / 2, h / 2]);
        n.transform.position.setValue([pos[0], pos[1]]);
        return n;
    }
    function uniqName(c, base) {
        var n = base, i = 2;
        while (c.layer(n)) n = base + " " + (i++);
        return n;
    }
    function selectedPath(c) {
        var sp = c.selectedProperties;
        for (var i = 0; i < sp.length; i++) {
            var p = sp[i];
            if (p.matchName === "ADBE Vector Shape" || p.matchName === "ADBE Mask Shape") return p;
            if (p.matchName === "ADBE Vector Shape - Group") return p.property("ADBE Vector Shape");
            if (p.matchName === "ADBE Mask Atom") return p.property("ADBE Mask Shape");
        }
        return null;
    }
    // shape groups enclosing a path, innermost first
    function pathGroups(pp) {
        var out = [], q = pp.parentProperty;
        while (q && q.propertyDepth > 0) { if (q.matchName === "ADBE Vector Group") out.push(q); q = q.parentProperty; }
        return out;
    }
    function groupXf(g, pt, t) {
        var T = g.property("ADBE Vector Transform Group");
        var a = T.property("ADBE Vector Anchor").valueAtTime(t, false), o = T.property("ADBE Vector Position").valueAtTime(t, false);
        var sc = T.property("ADBE Vector Scale").valueAtTime(t, false), r = T.property("ADBE Vector Rotation").valueAtTime(t, false) * Math.PI / 180;
        var x = (pt[0] - a[0]) * sc[0] / 100, y = (pt[1] - a[1]) * sc[1] / 100;
        return [o[0] + x * Math.cos(r) - y * Math.sin(r), o[1] + x * Math.sin(r) + y * Math.cos(r)];
    }
    var XF_FN = 'function xf(p, T){ var a = T("ADBE Vector Anchor").value, o = T("ADBE Vector Position").value, s = T("ADBE Vector Scale").value, r = degreesToRadians(T("ADBE Vector Rotation").value);\n' +
                '  var x = (p[0]-a[0])*s[0]/100, y = (p[1]-a[1])*s[1]/100; return [o[0] + x*Math.cos(r) - y*Math.sin(r), o[1] + x*Math.sin(r) + y*Math.cos(r)]; }\n';
    var IXF_FN = 'function ixf(p, T){ var a = T("ADBE Vector Anchor").value, o = T("ADBE Vector Position").value, s = T("ADBE Vector Scale").value, r = -degreesToRadians(T("ADBE Vector Rotation").value);\n' +
                 '  var x = p[0]-o[0], y = p[1]-o[1]; var rx = x*Math.cos(r) - y*Math.sin(r), ry = x*Math.sin(r) + y*Math.cos(r);\n' +
                 '  return [rx*100/(s[0]||0.001) + a[0], ry*100/(s[1]||0.001) + a[1]]; }\n';
    var pathNulls = tool("Nulls on Path Points", function () {
        var c = getComp(); if (!c) return;
        var pp = selectedPath(c);
        if (!pp) { alert("Select a path: a shape's Path or a Mask Path."); return; }
        var L = layerOf(pp), path = idxPath(pp), ref = exprRef(pp), alt = kb().altKey, i, g;
        var groups = pathGroups(pp), gRefs = [];
        for (g = 0; g < groups.length; g++) gRefs.push(exprRef(groups[g]) + '("ADBE Vector Transform Group")');
        var verts = pp.valueAtTime(c.time, false).vertices, names = [];
        for (i = 0; i < verts.length; i++) {
            var v = verts[i];
            for (g = 0; g < groups.length; g++) v = groupXf(groups[g], v, c.time);
            var cp = layerToComp(L, v, c.time);
            var n = makeNull(c, uniqName(c, L.name + " Pt " + (i + 1)), cp, [L]);
            names.push(n.name);
            if (!alt) {
                var e = XF_FN + 'var L = thisComp.layer("' + esc(L.name) + '");\nvar p = ' + ref + '.points()[' + i + '];\n';
                for (g = 0; g < gRefs.length; g++) e += 'p = xf(p, ' + gRefs[g] + ');\n';
                e += 'var q = L.toComp(p);\n[q[0], q[1]]';
                n.transform.position.expression = e;
            }
        }
        if (alt) {
            var ex = IXF_FN + "var P = [], n, q;\n";
            for (i = 0; i < names.length; i++) {
                ex += 'n = thisComp.layer("' + esc(names[i]) + '"); q = fromComp(n.toComp(n.anchorPoint)); q = [q[0], q[1]];\n';
                for (g = gRefs.length - 1; g >= 0; g--) ex += 'q = ixf(q, ' + gRefs[g] + ');\n';
                ex += 'P.push(q);\n';
            }
            ex += "createPath(P, thisProperty.inTangents(), thisProperty.outTangents(), thisProperty.isClosed());";
            var tp = resolveIdx(L, path);
            tp.expression = ex;
            if (tp.expressionError) { alert(tp.expressionError); return; }
        }
        status(names.length + " nulls on path points" + (alt ? " (points follow nulls)" : " (nulls follow points)"));
    });

    // ---- Wiggle / Bounce expressions
    function exprTargets(c) {
        var out = [], sp = c.selectedProperties, i;
        for (i = 0; i < sp.length; i++) {
            var p = sp[i];
            if (p.propertyType === PropertyType.PROPERTY && p.canSetExpression) out.push({ layer: layerOf(p), path: idxPath(p), name: p.name });
        }
        if (!out.length) {
            var layers = c.selectedLayers;
            for (i = 0; i < layers.length; i++) {
                var tr = layers[i].transform;
                if (tr.position.dimensionsSeparated) {
                    out.push({ layer: layers[i], path: idxPath(tr.property("ADBE Position_0")), name: "X Position" });
                    out.push({ layer: layers[i], path: idxPath(tr.property("ADBE Position_1")), name: "Y Position" });
                } else out.push({ layer: layers[i], path: idxPath(tr.position), name: "Position" });
            }
        }
        return out;
    }

    var addWiggle = tool("Add Wiggle", function () {
        var c = getComp(); if (!c) return;
        var ts = exprTargets(c);
        if (!ts.length) { alert("Select layers or properties."); return; }
        for (var i = 0; i < ts.length; i++) {
            var t = ts[i], f = t.name + " Wiggle Freq", a = t.name + " Wiggle Amp";
            ensureSlider(t.layer, f, 2);
            ensureSlider(t.layer, a, 30);
            var wp = resolveIdx(t.layer, t.path);
            wp.expression = 'wiggle(effect("' + esc(f) + '")(1), effect("' + esc(a) + '")(1))';
            if (wp.expressionError) { alert("Wiggle on " + t.name + ":\n" + wp.expressionError); return; }
        }
        status("Wiggle added to " + ts.length + " propert" + (ts.length > 1 ? "ies" : "y") + " (sliders in Effect Controls)");
    });

    var addBounce = tool("Add Bounce", function () {
        var c = getComp(); if (!c) return;
        var ts = exprTargets(c), hard = kb().shiftKey, noKeys = [];
        if (!ts.length) { alert("Select layers or keyed properties."); return; }
        for (var i = 0; i < ts.length; i++) {
            var t = ts[i], n = t.name, ex;
            if (!hard) {
                ensureSlider(t.layer, n + " Bounce Amp", 5);
                ensureSlider(t.layer, n + " Bounce Freq", 3);
                ensureSlider(t.layer, n + " Bounce Decay", 6);
                ex = 'var amp = effect("' + esc(n + " Bounce Amp") + '")(1)/100;\n' +
                     'var freq = effect("' + esc(n + " Bounce Freq") + '")(1);\n' +
                     'var decay = effect("' + esc(n + " Bounce Decay") + '")(1);\n' +
                     'var n = 0;\nif (numKeys > 0){ n = nearestKey(time).index; if (key(n).time > time) n--; }\n' +
                     'function dist(a, b){ return (a instanceof Array) ? length(a, b) : Math.abs(a - b); }\n' +
                     'var stop = n > 1 && (n == numKeys || dist(key(n+1).value, key(n).value) < 0.001);\n' +
                     'if (stop){\n' +
                     '  var t = time - key(n).time;\n' +
                     '  var v = (key(n).value - key(n-1).value) / (key(n).time - key(n-1).time);\n' +
                     '  value + v*amp*Math.sin(freq*t*2*Math.PI)/Math.exp(decay*t);\n' +
                     '} else { value; }';
            } else {
                ensureSlider(t.layer, n + " Bounce Elasticity", 70);
                ensureSlider(t.layer, n + " Bounce Gravity", 5000);
                ex = 'var e = effect("' + esc(n + " Bounce Elasticity") + '")(1)/100;\n' +
                     'var g = effect("' + esc(n + " Bounce Gravity") + '")(1);\n' +
                     'var nMax = 9, n = 0;\nif (numKeys > 0){ n = nearestKey(time).index; if (key(n).time > time) n--; }\n' +
                     'if (n > 1){\n  var t = time - key(n).time;\n  var v = -(key(n).value - key(n-1).value) / (key(n).time - key(n-1).time) * e;\n  var vl = (v instanceof Array) ? length(v) : Math.abs(v);\n' +
                     '  var vu = (value instanceof Array) ? ((vl > 0) ? normalize(v) : v*0) : ((v < 0) ? -1 : 1);\n' +
                     '  var tCur = 0, segDur = 2*vl/g, tNext = segDur, nb = 1;\n' +
                     '  while (tNext < t && nb <= nMax){ vl *= e; segDur *= e; tCur = tNext; tNext += segDur; nb++; }\n' +
                     '  if (nb <= nMax){ var dl = t - tCur; value + vu*dl*(vl - g*dl/2); } else { value; }\n' +
                     '} else { value; }';
            }
            var bp = resolveIdx(t.layer, t.path);
            bp.expression = ex;
            if (bp.expressionError) { alert("Bounce on " + t.name + ":\n" + bp.expressionError); return; }
            if (bp.numKeys < 2) noKeys.push(t.layer.name + " > " + t.name);
        }
        if (noKeys.length) alert("Bounce was added, but it only shows after a move between 2+ keyframes.\nNo keyframes on:\n" + noKeys.join("\n"));
        status("Bounce added to " + ts.length + " propert" + (ts.length > 1 ? "ies" : "y"));
    });

    // ---- Keyframe timing
    var randomizeKeys = tool("Randomize Keys", function () {
        var c = getComp(); if (!c) return;
        var groups = keyPropsByLayer(c);
        if (!groups.length) { alert("Select keyframes on one or more layers."); return; }
        var maxF = Math.max(1, num(amountField, 5));
        for (var g = 0; g < groups.length; g++) {
            var dt = Math.round(Math.random() * maxF) * c.frameDuration;
            for (var p = 0; p < groups[g].props.length; p++) moveKeys(groups[g].props[p], groups[g].keys[p], dt);
        }
    });

    // ---- Fix keys time (snap to whole frames)
    function walkKeyed(group, fn) {
        for (var i = 1; i <= group.numProperties; i++) {
            var p;
            try { p = group.property(i); } catch (e) { continue; }
            if (!p) continue;
            if (p.propertyType === PropertyType.PROPERTY) { if (p.numKeys > 0) fn(p); }
            else walkKeyed(p, fn);
        }
    }
    function snapProp(p, fd, onlyIdx) {
        var fixed = 0;
        for (var k = p.numKeys; k >= 1; k--) {
            if (onlyIdx && !onlyIdx["k" + k]) continue;
            var t = p.keyTime(k), r = Math.round(t / fd) * fd;
            if (Math.abs(r - t) > 1e-5) { moveKeys(p, [k], r - t); fixed++; }
        }
        return fixed;
    }
    var fixKeys = tool("Fix Keys Time", function () {
        var fixed = 0, i, c = app.project.activeItem;
        function fixComp(cc) { for (var l = 1; l <= cc.numLayers; l++) walkKeyed(cc.layer(l), function (p) { fixed += snapProp(p, cc.frameDuration); }); }
        if (c instanceof CompItem) {
            var props = selectedKeyProps(c);
            if (props.length) {                                         // 1) selected keys
                for (i = 0; i < props.length; i++) {
                    var map = {}, ks = props[i].selectedKeys;
                    for (var j = 0; j < ks.length; j++) map["k" + ks[j]] = true;
                    fixed += snapProp(props[i], c.frameDuration, map);
                }
            } else if (c.selectedLayers.length) {                       // 2) selected layers
                for (i = 0; i < c.selectedLayers.length; i++) walkKeyed(c.selectedLayers[i], function (p) { fixed += snapProp(p, c.frameDuration); });
            } else fixComp(c);                                          // 3) whole comp
        } else {
            var sel = app.project.selection, comps = [];
            for (i = 0; i < sel.length; i++) if (sel[i] instanceof CompItem) comps.push(sel[i]);   // 4) selected comps
            if (!comps.length && !sel.length)                                                    // 5) whole project
                for (i = 1; i <= app.project.numItems; i++) if (app.project.item(i) instanceof CompItem) comps.push(app.project.item(i));
            for (i = 0; i < comps.length; i++) fixComp(comps[i]);
        }
        writeLn(fixed + " key(s) snapped to frames");
        if (!fixed) alert("All keys are already on whole frames.");
    });

    // ---- Clone selected keys at the playhead
    var cloneKeys = tool("Clone Keys", function () {
        var c = getComp(); if (!c) return;
        var props = selectedKeyProps(c);
        if (!props.length) { alert("Select keyframes to clone."); return; }
        var k = kb(), reverse = k.shiftKey, select = k.altKey;
        var first = 1e9, last = -1e9, i, j, all = [];
        for (i = 0; i < props.length; i++) {
            var ks = props[i].selectedKeys, list = [];
            for (j = 0; j < ks.length; j++) {
                var d = keyData(props[i], ks[j]);
                first = Math.min(first, d.t); last = Math.max(last, d.t);
                list.push(d);
            }
            all.push(list);
        }
        for (i = 0; i < props.length; i++) {
            var p = props[i], newKeys = [];
            for (j = 0; j < all[i].length; j++) {
                var dd = all[i][j], t;
                if (reverse) {
                    t = c.time + (last - dd.t);
                    dd = { v: dd.v, ii: dd.oi, oi: dd.ii, ie: dd.oe, oe: dd.ie, tc: dd.tc, ta: dd.ta,
                           sit: dd.sot, sot: dd.sit, sc: dd.sc, sa: dd.sa, rv: dd.rv, lbl: dd.lbl };
                } else t = c.time + (dd.t - first);
                newKeys.push(t);
                putKey(p, dd, t);
            }
            if (select) {
                for (j = 1; j <= p.numKeys; j++) p.setSelectedAtKey(j, false);
                for (j = 0; j < newKeys.length; j++) { var ki = p.nearestKeyIndex(newKeys[j]); p.setSelectedAtKey(ki, true); }
            }
        }
    });
    // ---- Shapes
    // ---- Shape groups helpers
    function inArr(a, v) { for (var i = 0; i < a.length; i++) if (a[i] === v) return true; return false; }
    // top-level shape groups selected in the timeline, grouped per layer
    function selectedTopGroups(c) {
        var sp = c.selectedProperties, map = {}, list = [];
        for (var i = 0; i < sp.length; i++) {
            var p = sp[i];
            if (p.matchName !== "ADBE Vector Group" || p.propertyDepth !== 2) continue;
            var L = layerOf(p), id = "L" + L.index;
            if (!map[id]) { map[id] = { layer: L, idx: [] }; list.push(map[id]); }
            map[id].idx.push(p.propertyIndex);
        }
        for (i = 0; i < list.length; i++) list[i].idx.sort(function (a, b) { return a - b; });
        return list;
    }
    function keepOnlyGroups(L, idxs) {
        var r = L.property("ADBE Root Vectors Group");
        for (var j = r.numProperties; j >= 1; j--) if (!inArr(idxs, j)) r.property(j).remove();
    }

    // ---- Explode
    var explodeShapes = tool("Explode Shapes", function () {
        var c = getComp(); if (!c) return;
        var alt = kb().altKey, gsel = selectedTopGroups(c), i, g, L, d;
        if (gsel.length) {
            for (i = 0; i < gsel.length; i++) {
                L = gsel[i].layer;
                var idxs = gsel[i].idx, root = L.property("ADBE Root Vectors Group");
                if (!alt) {                                    // each selected shape to its own layer
                    for (g = 0; g < idxs.length; g++) {
                        var gname = root.property(idxs[g]).name;
                        d = L.duplicate(); keepOnlyGroups(d, [idxs[g]]); d.name = L.name + " - " + gname;
                        root = L.property("ADBE Root Vectors Group");
                    }
                } else {                                       // extract selected shapes together
                    d = L.duplicate(); keepOnlyGroups(d, idxs); d.name = L.name + " - Extracted";
                }
                root = L.property("ADBE Root Vectors Group");
                for (g = idxs.length - 1; g >= 0; g--) root.property(idxs[g]).remove();
                if (L.property("ADBE Root Vectors Group").numProperties === 0) L.remove();
            }
            return;
        }
        var layers = selLayers(c); if (!layers) return;
        for (i = 0; i < layers.length; i++) {
            L = layers[i];
            if (!(L instanceof ShapeLayer)) continue;
            var cont = L.property("ADBE Root Vectors Group"), n = cont.numProperties;
            if (n < 2) continue;
            for (g = 1; g <= n; g++) {
                d = L.duplicate(); keepOnlyGroups(d, [g]);
                d.name = L.name + " - " + L.property("ADBE Root Vectors Group").property(g).name;
            }
            if (alt) L.enabled = false; else L.remove();
        }
    });

    // copies the children of srcLayer>srcPath into dstLayer>dstPath (paths re-resolved: AE invalidates refs)
    function copyGroup(srcLayer, srcPath, dstLayer, dstPath) {
        var src = resolveIdx(srcLayer, srcPath); if (!src) return;
        var n = src.numProperties;
        for (var i = 1; i <= n; i++) {
            src = resolveIdx(srcLayer, srcPath);
            var dst = resolveIdx(dstLayer, dstPath);
            if (!src || !dst) return;
            var sp = src.property(i);
            if (!sp) continue;
            if (sp.propertyType === PropertyType.PROPERTY) {
                var dp = dst.property(sp.matchName);
                if (!dp) continue;
                try {
                    if (sp.numKeys > 0) { for (var k = 1; k <= sp.numKeys; k++) putKey(dp, keyData(sp, k), sp.keyTime(k)); }
                    else if (!sp.dimensionsSeparated) dp.setValue(sp.valueAtTime(0, true));
                } catch (e) {}
                try { if (sp.expression) dp.expression = sp.expression; } catch (e) {}
            } else {
                var child = null, mn = sp.matchName, nm = sp.name;
                if (dst.propertyType === PropertyType.INDEXED_GROUP) {
                    if (dst.canAddProperty(mn)) { child = dst.addProperty(mn); try { child.name = nm; } catch (e) {} }
                } else child = dst.property(mn);
                if (child) copyGroup(srcLayer, srcPath.concat([i]), dstLayer, dstPath.concat([child.propertyIndex]));
            }
        }
    }
    function contentsPath(L, groupPath) {
        return groupPath.concat([resolveIdx(L, groupPath).property("ADBE Vectors Group").propertyIndex]);
    }

    // ---- Merge
    var mergeShapes = tool("Merge Shapes", function () {
        var c = getComp(); if (!c) return;
        var alt = kb().altKey, i, gsel = selectedTopGroups(c);
        // shapes (groups) inside one layer -> one group
        if (gsel.length === 1 && gsel[0].idx.length >= 2) {
            var L = gsel[0].layer, idxs = gsel[0].idx;
            var rootPath = idxPath(L.property("ADBE Root Vectors Group"));
            var mg = L.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
            mg.name = "Merged Group";
            var mPath = idxPath(mg), mC = contentsPath(L, mPath);
            for (i = 0; i < idxs.length; i++) {
                var srcName = resolveIdx(L, rootPath.concat([idxs[i]])).name;
                var sub = resolveIdx(L, mC).addProperty("ADBE Vector Group");
                sub.name = srcName;
                copyGroup(L, rootPath.concat([idxs[i]]), L, mC.concat([sub.propertyIndex]));
            }
            var r = L.property("ADBE Root Vectors Group");
            for (i = idxs.length - 1; i >= 0; i--) { if (alt) r.property(idxs[i]).remove(); else r.property(idxs[i]).enabled = false; }
            r = L.property("ADBE Root Vectors Group");
            r.property(r.numProperties).moveTo(idxs[0]);
            return;
        }
        // shape layers -> one layer
        var sel = selLayers(c, 2); if (!sel) return;
        var src = [];
        for (i = 0; i < sel.length; i++) if (sel[i] instanceof ShapeLayer) src.push(sel[i]);
        if (src.length < 2) { alert("Select 2+ shape layers, or 2+ shape groups inside one layer."); return; }
        src.sort(function (a, b) { return a.index - b.index; });
        var m = c.layers.addShape();
        m.name = uniqName(c, "Merged Shapes");
        m.transform.position.setValue([0, 0]);
        m.transform.anchorPoint.setValue([0, 0]);
        m.moveBefore(src[0]);
        for (i = src.length - 1; i >= 0; i--) {        // reverse keeps the stacking order
            var S = src[i];
            var wrap = m.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
            wrap.name = S.name;
            var wPath = idxPath(wrap);
            copyGroup(S, idxPath(S.property("ADBE Root Vectors Group")), m, contentsPath(m, wPath));
            // place the copy exactly where the source is on screen (parents + expressions included)
            var wt = resolveIdx(m, wPath).property("ADBE Vector Transform Group"), st = S.transform, t = c.time;
            var a = st.anchorPoint.valueAtTime(t, false), o = layerToComp(S, [a[0], a[1]], t);
            var ux = layerToComp(S, [a[0] + 100, a[1]], t), vy = layerToComp(S, [a[0], a[1] + 100], t);
            var u = [ux[0] - o[0], ux[1] - o[1]], v = [vy[0] - o[0], vy[1] - o[1]];
            var sx = Math.sqrt(u[0] * u[0] + u[1] * u[1]), sy = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
            if (u[0] * v[1] - u[1] * v[0] < 0) sy = -sy;            // mirrored layer
            wt.property("ADBE Vector Anchor").setValue([a[0], a[1]]);
            wt.property("ADBE Vector Position").setValue(o);
            wt.property("ADBE Vector Scale").setValue([sx, sy]);
            wt.property("ADBE Vector Rotation").setValue(Math.atan2(u[1], u[0]) * 180 / Math.PI);
            wt.property("ADBE Vector Group Opacity").setValue(st.opacity.valueAtTime(t, false));
        }
        // anchor point in the centre of the merged shapes, without moving them
        try {
            var b = m.sourceRectAtTime(c.time, false);
            var cx = b.left + b.width / 2, cy = b.top + b.height / 2;
            m.transform.anchorPoint.setValue([cx, cy]);
            m.transform.position.setValue([cx, cy]);
        } catch (e) {}
        // keep the originals, hidden (Alt: delete them)
        for (i = 0; i < src.length; i++) { if (alt) src[i].remove(); else src[i].enabled = false; }
        status("Merged " + src.length + " layers" + (alt ? "" : " \u00b7 originals hidden"));
    });
    // ---- Center in parent: the first selected layer is the reference, the rest get centred on it
    // Auto Layout awareness: a pill's text/icon items follow their box, so the box is what moves
    function alFx(L, name) { try { return L.property("ADBE Effect Parade").property(name); } catch (e) { return null; } }
    function alIsBg(L) { return !!alFx(L, "AL Padding H"); }
    function alIsItem(L) { return !!(alFx(L, "AL Item") || alFx(L, "AL Role")); }
    function alUnit(L) { if (alIsBg(L)) return L; return (alIsItem(L) && L.parent && alIsBg(L.parent)) ? L.parent : L; }
    function centreOf(c, L) { var b = boundsList(c, [L])[0]; return b ? [(b.left + b.right) / 2, (b.top + b.bottom) / 2] : null; }
    // move L so its centre lands on want (comp space); checks the result and corrects; false if it can't move
    function moveCentreTo(c, L, want, useX, useY) {
        var T = c.time, nudge = (alIsItem(L) && L.parent && alIsBg(L.parent)) ? alFx(L, "AL Nudge") : null;
        var gain = [1, 1];
        for (var pass = 0; pass < 4; pass++) {
            var cur = centreOf(c, L); if (!cur) return false;
            var d = [useX ? want[0] - cur[0] : 0, useY ? want[1] - cur[1] : 0];
            if (Math.abs(d[0]) < 0.3 && Math.abs(d[1]) < 0.3) return true;
            var pd = compToParentDelta(L, d, T);
            if (nudge) {                                   // nested pill: the master places it, AL Nudge offsets it
                var p = nudge.property(1), v = p.value;
                p.setValue([v[0] + pd[0] * gain[0], v[1] + pd[1] * gain[1]]);
                var now = centreOf(c, L);
                for (var ax = 0; ax < 2; ax++) {
                    var moved = now[ax] - cur[ax];
                    if (Math.abs(d[ax]) > 0.3 && Math.abs(moved) > 0.01) gain[ax] = gain[ax] * d[ax] / moved;
                }
            } else {
                var before = cur;
                shiftPosition(L, pd);
                var after = centreOf(c, L);
                if (Math.abs(after[0] - before[0]) < 0.01 && Math.abs(after[1] - before[1]) < 0.01) return false;   // an expression ignores the value
            }
        }
        var fin = centreOf(c, L);
        return fin && Math.abs((useX ? want[0] - fin[0] : 0)) < 1 && Math.abs((useY ? want[1] - fin[1] : 0)) < 1;
    }

    // ---- Center in parent: the first selected layer is the reference, the rest get centred on it
    function compToParentDelta(L, d, t) {
        var P = L.parent;
        if (!P) return d;
        var o = layerToComp(P, [0, 0], t), ex = layerToComp(P, [100, 0], t), ey = layerToComp(P, [0, 100], t);
        var a = (ex[0] - o[0]) / 100, b = (ex[1] - o[1]) / 100, cc = (ey[0] - o[0]) / 100, dd = (ey[1] - o[1]) / 100;
        var det = a * dd - b * cc;
        if (Math.abs(det) < 1e-9) return d;
        return [(dd * d[0] - cc * d[1]) / det, (-b * d[0] + a * d[1]) / det];
    }
    var centerInParent = tool("Center in Parent", function () {
        var c = getComp(); if (!c) return;
        var sel = c.selectedLayers, k = kb(), ref, targets = [], i, j;
        if (sel.length === 1 && sel[0].parent) { ref = sel[0].parent; targets = [sel[0]]; }   // one layer: its own parent
        else {
            if (sel.length < 2) { alert("Select the reference layer first, then the layers to centre on it.\n(Or select one layer that has a parent.)"); return; }
            ref = alUnit(sel[0]);
            for (i = 1; i < sel.length; i++) {
                var u = alUnit(sel[i]), dup = (u === ref);
                for (j = 0; j < targets.length && !dup; j++) if (targets[j] === u) dup = true;
                if (!dup) targets.push(u);
            }
            if (!targets.length) { alert("The layers you selected belong to the same group as the reference.\nSelect another layer or pill to centre on it."); return; }
        }
        var rc = centreOf(c, ref);
        if (!rc) { alert("Can't measure '" + ref.name + "' (cameras and lights have no size)."); return; }
        var onlyX = k.shiftKey && !k.altKey, onlyY = k.altKey && !k.shiftKey, link = k.metaKey || k.ctrlKey, n = 0, stuck = [];
        for (i = 0; i < targets.length; i++) {
            var L = targets[i];
            if (moveCentreTo(c, L, rc, !onlyY, !onlyX)) n++;
            else stuck.push(L.name);
            if (link && L.parent !== ref) { try { L.parent = ref; } catch (e) {} }
        }
        if (stuck.length) alert("Couldn't move: " + stuck.join(", ") + "\nIts position is controlled by an expression (for example a chained Auto Layout group: use Unchain first).");
        if (n) status("Centred " + n + " layer" + (n === 1 ? "" : "s") + " on " + ref.name);
    });
    var arrangeGrid = tool("Arrange in Grid", function () {
        var c = getComp(); if (!c) return;
        var layers = selLayers(c, 2); if (!layers) return;
        var inp = prompt("Columns, Gap (px)", Math.ceil(Math.sqrt(layers.length)) + ", 20");
        if (inp === null) return;
        var parts = inp.split(","), cols = Math.max(1, parseInt(parts[0], 10) || 1), gap = parseFloat(parts[1]) || 0;
        var bl = boundsList(c, layers), mw = 0, mh = 0, i;
        for (i = 0; i < bl.length; i++) if (bl[i]) { mw = Math.max(mw, bl[i].right - bl[i].left); mh = Math.max(mh, bl[i].bottom - bl[i].top); }
        var rows = Math.ceil(layers.length / cols);
        var sx = (c.width - (cols * mw + (cols - 1) * gap)) / 2 + mw / 2;
        var sy = (c.height - (rows * mh + (rows - 1) * gap)) / 2 + mh / 2;
        for (i = 0; i < layers.length; i++) {
            if (!bl[i] || layers[i].locked) continue;
            var tx = sx + (i % cols) * (mw + gap), ty = sy + Math.floor(i / cols) * (mh + gap);
            shiftPosition(layers[i], [tx - (bl[i].left + bl[i].right) / 2, ty - (bl[i].top + bl[i].bottom) / 2, 0]);
        }
        status("Grid: " + layers.length + " layers in " + cols + " columns");
    });

    // ---- Duplicate precomp (deep) + update expressions
    function walkExpr(group, fn) {
        for (var i = 1; i <= group.numProperties; i++) {
            var p;
            try { p = group.property(i); } catch (e) { continue; }
            if (!p) continue;
            if (p.propertyType === PropertyType.PROPERTY) { try { if (p.canSetExpression && p.expression !== "") fn(p); } catch (e) {} }
            else walkExpr(p, fn);
        }
    }
    function reEsc(s) { return s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&"); }
    function uniqItemName(base) {
        var names = {}, i;
        for (i = 1; i <= app.project.numItems; i++) names[app.project.item(i).name] = true;
        var n = base, k = 2;
        while (names[n]) n = base.replace(/\s\d+$/, "") + " " + (k++);
        return n;
    }
    var dupPrecomp = tool("Duplicate Precomp", function () {
        var k = kb(), deep = !k.shiftKey, swap = !k.altKey, roots = [], layers = [], i, j;
        var c = app.project.activeItem;
        if (c instanceof CompItem && c.selectedLayers.length) {
            for (i = 0; i < c.selectedLayers.length; i++) {
                var L = c.selectedLayers[i];
                if (L.source instanceof CompItem) { roots.push(L.source); layers.push(L); }
            }
        }
        if (!roots.length) {
            var sel = app.project.selection;
            for (i = 0; i < sel.length; i++) if (sel[i] instanceof CompItem) roots.push(sel[i]);
            swap = false;
        }
        if (!roots.length) { alert("Select a precomp layer in the timeline (or a comp in the Project panel)."); return; }
        var map = {}, created = [], renames = [];
        function dup(comp) {
            if (map["id" + comp.id]) return map["id" + comp.id];
            var d = comp.duplicate();
            d.name = uniqItemName(comp.name + " 2");
            d.parentFolder = comp.parentFolder;
            map["id" + comp.id] = d;
            created.push(d);
            renames.push([comp.name, d.name]);
            if (deep) {
                for (var l = 1; l <= d.numLayers; l++) {
                    var ly = d.layer(l);
                    if (ly.source instanceof CompItem) ly.replaceSource(dup(ly.source), false);
                }
            }
            return d;
        }
        for (i = 0; i < roots.length; i++) dup(roots[i]);
        // rewrite comp("Old") -> comp("New") in every expression inside the copies
        var fixed = 0;
        for (i = 0; i < created.length; i++) {
            for (var l = 1; l <= created[i].numLayers; l++) {
                walkExpr(created[i].layer(l), function (p) {
                    var ex = p.expression, orig = ex;
                    for (j = 0; j < renames.length; j++) {
                        var re = new RegExp('comp\\(\\s*(["\'])' + reEsc(renames[j][0]) + '\\1\\s*\\)', "g");
                        ex = ex.replace(re, 'comp("' + renames[j][1].replace(/"/g, '\\"') + '")');
                    }
                    if (ex !== orig) { p.expression = ex; fixed++; }
                });
            }
        }
        if (swap) for (i = 0; i < layers.length; i++) layers[i].replaceSource(map["id" + layers[i].source.id], false);
        status(created.length + " comp(s) duplicated, " + fixed + " expression(s) updated");
    });

    var cleanHidden = tool("Delete Hidden Layers", function () {
        var c = getComp(); if (!c) return;
        var del = [], i, j;
        for (i = c.numLayers; i >= 1; i--) {
            var L = c.layer(i), keep = false;
            if (L.enabled) continue;
            if (L.hasAudio && L.audioEnabled) continue;
            if (L.isTrackMatte) continue;
            for (j = 1; j <= c.numLayers; j++) {
                var o = c.layer(j);
                if (o.parent === L) { keep = true; break; }
                try { if (o.trackMatteLayer === L) { keep = true; break; } } catch (e) {}
            }
            if (!keep) del.push(L);
        }
        if (!del.length) { alert("No hidden layers to delete (mattes and parents are kept)."); return; }
        if (!confirm("Delete " + del.length + " hidden layer(s)?")) return;
        for (i = 0; i < del.length; i++) { del[i].locked = false; del[i].remove(); }
    });

    var precomposeEach = tool("Precompose Each", function () {
        var c = getComp(); if (!c) return;
        var layers = selLayers(c); if (!layers) return;
        var idx = [], i;
        for (i = 0; i < layers.length; i++) idx.push(layers[i].index);
        for (i = 0; i < idx.length; i++) {
            var nm = c.layer(idx[i]).name;
            c.layers.precompose([idx[i]], nm + " Comp", true);
        }
    });

    // ---- Precompose to cropped comp
    function shiftCompContents(comp, dx, dy) {
        var n = comp.layers.addNull(), kids = [], locked = [], i;
        n.transform.position.setValue([0, 0]);
        for (i = 1; i <= comp.numLayers; i++) {
            var L = comp.layer(i);
            if (L === n || L.parent) continue;
            if (L.locked) { L.locked = false; locked.push(L); }
            L.parent = n; kids.push(L);
        }
        n.transform.position.setValue([dx, dy]);
        for (i = 0; i < kids.length; i++) kids[i].parent = null;
        for (i = 0; i < locked.length; i++) locked[i].locked = true;
        n.remove();
    }
    // name for the cropped comp: the first selected text layer's words, else the first layer's name
    function cropName(layers) {
        var i, txt = "";
        for (i = 0; i < layers.length && !txt; i++) {
            if (!(layers[i] instanceof TextLayer)) continue;
            try { txt = String(layers[i].property("ADBE Text Properties").property("ADBE Text Document").value.text); } catch (e) { txt = ""; }
            txt = txt.replace(/[\r\n\u0003\t]+/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
            if (!txt) txt = layers[i].name;
        }
        var nm = txt || layers[0].name;
        if (nm.length > 40) {
            nm = nm.slice(0, 40); var sp = nm.lastIndexOf(" "); if (sp > 20) nm = nm.slice(0, sp);
            nm = nm.replace(/(\s+(and|or|of|the|a|an|to|for|with|through|in|on|at|by|&|-))+$/i, "");
        }
        return nm;
    }
    var cropPrecomp = tool("Precompose to Cropped Comp", function () {
        var c = getComp(); if (!c) return;
        var layers = selLayers(c); if (!layers) return;
        var PAD = 2, T = c.time, i, k;
        var nm = cropName(layers);
        var inSel = {};
        for (i = 0; i < layers.length; i++) inSel[layers[i].index] = true;
        // where everything is now (strokes included), in sorted layer order = order inside the new comp
        var sorted = layers.slice(0).sort(function (x, y) { return x.index - y.index; });
        var before = boundsList(c, sorted, true);
        var b = compBounds(c, sorted, true);
        if (!b) { alert("Couldn't measure the selected layers (cameras/lights have no bounds)."); return; }
        // a parent that stays behind would be dropped by the precompose and the layer would jump:
        // unparent those first (anything that still moves is put back below)
        for (i = 0; i < layers.length; i++) {
            var P = layers[i].parent;
            if (P && !inSel[P.index]) { try { layers[i].parent = null; } catch (e) {} }
        }
        var l = Math.floor(b.left - PAD), t = Math.floor(b.top - PAD);
        var w = Math.max(4, Math.ceil(b.right + PAD) - l), h = Math.max(4, Math.ceil(b.bottom + PAD) - t);
        var idx = [];
        for (i = 0; i < sorted.length; i++) idx.push(sorted[i].index);
        var nc = c.layers.precompose(idx, uniqItemName(nm + " Comp"), true);
        nc.width = w; nc.height = h;
        shiftCompContents(nc, -l, -t);
        // put every layer back exactly where it was (fixes expressions that pointed at layers left outside)
        function depth(L) { var d = 0, q = L.parent; while (q && d < 64) { d++; q = q.parent; } return d; }
        var order = [];
        for (k = 1; k <= nc.numLayers && k <= before.length; k++) order.push(k);
        order.sort(function (x, y) { return depth(nc.layer(x)) - depth(nc.layer(y)); });
        function offBy(L, want) {
            var now = boundsList(nc, [L], true)[0];
            if (!now || !want) return null;
            return [(want.left + want.right) / 2 - l - (now.left + now.right) / 2, (want.top + want.bottom) / 2 - t - (now.top + now.bottom) / 2];
        }
        for (i = 0; i < order.length; i++) {
            var L = nc.layer(order[i]), want = before[order[i] - 1];
            for (var pass = 0; pass < 2; pass++) {
                var d = offBy(L, want);
                if (!d || (Math.abs(d[0]) < 0.25 && Math.abs(d[1]) < 0.25)) break;
                var pos = L.transform.position;
                if (pass === 1) {                                  // the value is ignored by an expression: freeze it
                    try {
                        if (pos.dimensionsSeparated) { L.transform.property("ADBE Position_0").expressionEnabled = false; L.transform.property("ADBE Position_1").expressionEnabled = false; }
                        else if (pos.expressionEnabled) pos.expressionEnabled = false;
                    } catch (e) {}
                    d = offBy(L, want);
                    if (!d) break;
                }
                shiftPosition(L, compToParentDelta(L, d, T));
            }
        }
        var pl = c.layer(idx[0]);
        pl.transform.anchorPoint.setValue([w / 2, h / 2]);
        pl.transform.position.setValue([l + w / 2, t + h / 2]);
        status("Precomposed into " + w + "x" + h + " comp");
    });

    // ---- Loop expressions
    var addLoop = tool("Add Loop", function () {
        var c = getComp(); if (!c) return;
        var k = kb(), type = (k.ctrlKey || k.metaKey) ? "continue" : k.shiftKey ? "offset" : k.altKey ? "pingpong" : "cycle";
        var sp = c.selectedProperties, done = 0;
        for (var i = 0; i < sp.length; i++) {
            var p = sp[i];
            if (p.propertyType !== PropertyType.PROPERTY || !p.canSetExpression) continue;
            p.expression = 'loopOut("' + type + '")';
            done++;
        }
        if (!done) alert("Select the keyed properties to loop.");
    });

    // ---- Vector / text to shapes
    function convertToShapes(menuName, fallbackId, k) {
        var c = getComp(); if (!c) return;
        var src = selLayers(c); if (!src) return;
        var srcArr = [], i, j;
        for (i = 0; i < src.length; i++) srcArr.push(src[i]);
        var before = c.numLayers;
        var id = app.findMenuCommandId(menuName);
        app.executeCommand(id > 0 ? id : fallbackId);
        if (c.numLayers === before) return;
        var created = [];
        for (i = 0; i < c.selectedLayers.length; i++) if (!inArr(srcArr, c.selectedLayers[i])) created.push(c.selectedLayers[i]);
        if (k.shiftKey) {                       // remove artboard groups
            for (i = 0; i < created.length; i++) {
                if (!(created[i] instanceof ShapeLayer)) continue;
                var r = created[i].property("ADBE Root Vectors Group");
                for (j = r.numProperties; j >= 1; j--) if (/artboard/i.test(r.property(j).name)) r.property(j).remove();
            }
        }
        if (k.altKey) for (i = 0; i < srcArr.length; i++) { srcArr[i].locked = false; srcArr[i].remove(); }
    }
    var vectorToShape = tool("Vector to Shapes", function () { convertToShapes("Create Shapes from Vector Layer", 3973, kb()); });
    var textToShape = tool("Text to Shapes", function () { convertToShapes("Create Shapes from Text", 3781, kb()); });
    // ---- GIF export (render PNG sequence -> ffmpeg)
    function trim(s) { return String(s || "").replace(/^\s+|\s+$/g, ""); }
    function scriptingAllowed() {
        var secs = ["Main Pref Section v2", "Main Pref Section"];
        for (var i = 0; i < secs.length; i++) {
            try { return app.preferences.getPrefAsLong(secs[i], "Pref_SCRIPTING_FILE_NETWORK_SECURITY") === 1; } catch (e) {}
        }
        return true;
    }
    function localFfmpeg() {
        return isWin() ? new File(Folder.userData.fsName + "/BKMotionTools/ffmpeg.exe")
                       : new File(Folder.userData.fsName + "/BKMotionTools/ffmpeg");
    }
    function findFfmpeg() {
        var p = getS("ffmpeg", "");
        if (p && File(p).exists) return File(p).fsName;
        var lf = localFfmpeg();
        if (lf.exists) return lf.fsName;
        var cands = isWin() ? ["C:/ffmpeg/bin/ffmpeg.exe", "C:/Program Files/ffmpeg/bin/ffmpeg.exe"]
                            : ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg", "/opt/local/bin/ffmpeg"];
        for (var i = 0; i < cands.length; i++) if (File(cands[i]).exists) return File(cands[i]).fsName;
        try {
            var r = isWin() ? system.callSystem("where ffmpeg") : system.callSystem("/bin/zsh -lc 'command -v ffmpeg'");
            r = trim(String(r).split(/[\r\n]+/)[0]);
            if (r && File(r).exists) return File(r).fsName;
        } catch (e) {}
        return null;
    }
    function installFfmpeg() {
        if (isWin()) {
            alert("Install ffmpeg on Windows:\n1) Open PowerShell and run:  winget install Gyan.FFmpeg\n2) Restart After Effects\nOr download it from gyan.dev and point to ffmpeg.exe in GIF settings (gear).");
            return null;
        }
        if (!confirm("ffmpeg wasn't found on this Mac.\n\nDownload it now (about 30-80 MB) into the BK Toolkit folder?\nAfter Effects will freeze for a moment while it downloads.")) return null;
        var dir = new Folder(Folder.userData.fsName + "/BKMotionTools"); dir.create();
        var arch = trim(system.callSystem("uname -m"));
        var url = arch === "arm64" ? "https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/release/ffmpeg.zip"
                                   : "https://evermeet.cx/ffmpeg/getrelease/zip";
        var zip = dir.fsName + "/ffmpeg.zip", bin = dir.fsName + "/ffmpeg";
        var log = system.callSystem('/bin/sh -c \'curl -L -f -s -o "' + zip + '" "' + url + '" && /usr/bin/ditto -x -k "' + zip + '" "' + dir.fsName +
            '" && chmod +x "' + bin + '"; xattr -dr com.apple.quarantine "' + bin + '" 2>/dev/null; rm -f "' + zip + '"\' 2>&1');
        if (File(bin).exists) { setS("ffmpeg", bin); alert("ffmpeg installed \u2713"); return bin; }
        alert("Download failed. Install it with Homebrew instead:\n  brew install ffmpeg\n\n" + String(log).slice(-400));
        return null;
    }
    var GIF_Q = { Low: { fps: 12, colors: 64, dither: "bayer" }, Medium: { fps: 15, colors: 128, dither: "sierra2_4a" }, High: { fps: 24, colors: 256, dither: "sierra2_4a" } };
    function runShell(cmd, tmp) {
        if (isWin()) {
            var bat = new File(tmp.fsName + "\\run.bat");
            bat.open("w"); bat.write("@echo off\r\n" + cmd.replace(/%/g, "%%") + " 2>&1\r\n"); bat.close();
            var r = system.callSystem('cmd /c "' + bat.fsName + '"');
            bat.remove();
            return r;
        }
        return system.callSystem(cmd + " 2>&1");
    }
    function exportGif() {
        var c = getComp(); if (!c) return;
        if (!scriptingAllowed()) {
            alert("Turn on: After Effects > Settings > Scripting & Expressions >\n\"Allow Scripts to Write Files and Access Network\", then try again.");
            return;
        }
        var ff = findFfmpeg() || installFfmpeg();
        if (!ff) return;
        var q = GIF_Q[getS("gifQuality", "Medium")] || GIF_Q.Medium;
        var fps = parseFloat(getS("gifFps", "")) || q.fps, colors = parseInt(getS("gifColors", ""), 10) || q.colors;
        var width = parseInt(getS("gifWidth", "0"), 10), loop = getS("gifLoop", "0"), dither = getS("gifDither", "") || q.dither;
        var wantMp4 = getS("gifMp4", "0") === "1", keepPng = getS("gifKeep", "0") === "1", openDir = getS("gifOpen", "1") === "1";
        fps = Math.min(fps, c.frameRate);
        var outDir = getS("gifOut", "");
        var outFolder = outDir ? new Folder(outDir) : (app.project.file ? app.project.file.parent : Folder.desktop);
        if (!outFolder.exists) outFolder.create();
        var base = c.name.replace(/[\\\/:*?"<>|]/g, "_");
        var tmp = new Folder((keepPng ? outFolder.fsName + "/" + base + "_frames" : Folder.temp.fsName + "/bkmt_gif_" + new Date().getTime()));
        tmp.create();
        status("GIF: rendering frames...");

        var items = app.project.renderQueue.items, paused = [], i;
        for (i = 1; i <= items.length; i++) if (items[i].status === RQItemStatus.QUEUED) { items[i].render = false; paused.push(items[i]); }
        var rq = items.add(c);
        rq.timeSpanStart = c.workAreaStart;
        rq.timeSpanDuration = c.workAreaDuration;
        var om = rq.outputModule(1);
        try { om.applyTemplate("PNG Sequence"); }
        catch (e) {
            rq.remove();
            for (i = 0; i < paused.length; i++) paused[i].render = true;
            alert("Output module template 'PNG Sequence' not found.\nCreate one with that exact name (Edit > Templates > Output Module).");
            return;
        }
        om.file = new File(tmp.fsName + "/f_[#####].png");
        app.project.renderQueue.render();
        for (i = 0; i < paused.length; i++) paused[i].render = true;
        try { rq.remove(); } catch (e) {}

        var files = tmp.getFiles("*.png");
        if (!files.length) { alert("Render produced no frames."); return; }
        files.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
        var sn = parseInt(files[0].name.replace(/\D/g, ""), 10);
        var inPat = tmp.fsName + (isWin() ? "\\" : "/") + "f_%05d.png";
        var scale = width > 0 ? width + ":-1" : "iw:-1";
        var input = '"' + ff + '" -y -framerate ' + c.frameRate + ' -start_number ' + sn + ' -i "' + inPat + '"';
        status("GIF: encoding...");
        var out = new File(outFolder.fsName + "/" + base + ".gif");
        var vf = "fps=" + fps + ",scale=" + scale + ":flags=lanczos,split[a][b];[a]palettegen=max_colors=" + colors +
                 ":stats_mode=diff[p];[b][p]paletteuse=dither=" + dither;
        var log = runShell(input + ' -vf "' + vf + '" -loop ' + loop + ' "' + out.fsName + '"', tmp);
        if (wantMp4) {
            var mp4 = new File(outFolder.fsName + "/" + base + ".mp4");
            runShell(input + ' -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -pix_fmt yuv420p -crf 18 "' + mp4.fsName + '"', tmp);
        }
        if (!keepPng) { files = tmp.getFiles(); for (i = 0; i < files.length; i++) files[i].remove(); tmp.remove(); }
        if (out.exists) {
            status("GIF saved: " + out.displayName);
            if (openDir && !kb().altKey) out.parent.execute();
        } else { status("GIF failed"); alert("GIF export failed:\n" + String(log).slice(-800)); }
    }
    var exportGifTool = function () {
        statusSet = false;
        try { exportGif(); } catch (e) { alert("GIF export error:\n" + e.toString() + (e.line ? " (line " + e.line + ")" : "")); }
    };

    function gifSettings() {
        var d = new Window("dialog", "GIF Settings");
        d.alignChildren = ["fill", "top"];
        function lbl(g, t) { g.add("statictext", undefined, t).preferredSize.width = 110; }
        function row(label, val, w, tip) {
            var g = d.add("group"); lbl(g, label);
            var e = g.add("edittext", undefined, val); e.preferredSize.width = w || 80;
            if (tip) g.add("statictext", undefined, tip);
            return e;
        }
        var qg = d.add("group"); lbl(qg, "Quality");
        var qd = qg.add("dropdownlist", undefined, ["Low", "Medium", "High"]);
        var curQ = getS("gifQuality", "Medium");
        for (var i = 0; i < qd.items.length; i++) if (qd.items[i].text === curQ) qd.selection = i;
        if (!qd.selection) qd.selection = 1;
        var fps = row("FPS", getS("gifFps", ""), 60, "empty = from quality");
        var col = row("Colors", getS("gifColors", ""), 60, "empty = from quality (max 256)");
        var wid = row("Width", getS("gifWidth", "0"), 60, "0 = comp size");
        var lp = row("Loop", getS("gifLoop", "0"), 60, "0 = forever, -1 = play once");
        var dg = d.add("group"); lbl(dg, "Dither");
        var dd = dg.add("dropdownlist", undefined, ["(from quality)", "sierra2_4a", "bayer", "floyd_steinberg", "none"]);
        var curD = getS("gifDither", "");
        dd.selection = 0;
        for (i = 1; i < dd.items.length; i++) if (dd.items[i].text === curD) dd.selection = i;
        var cb = d.add("group"); cb.orientation = "column"; cb.alignChildren = ["left", "top"];
        var mp4 = cb.add("checkbox", undefined, "Also export MP4"); mp4.value = getS("gifMp4", "0") === "1";
        var keep = cb.add("checkbox", undefined, "Keep the PNG frames"); keep.value = getS("gifKeep", "0") === "1";
        var opn = cb.add("checkbox", undefined, "Open the folder when done"); opn.value = getS("gifOpen", "1") === "1";
        var ffG = d.add("group"); lbl(ffG, "ffmpeg");
        var ffE = ffG.add("edittext", undefined, getS("ffmpeg", "") || findFfmpeg() || ""); ffE.preferredSize.width = 220;
        ffG.add("button", undefined, "...").onClick = function () { var f = File.openDialog("Locate ffmpeg"); if (f) ffE.text = f.fsName; };
        ffG.add("button", undefined, "Install").onClick = function () { var r = installFfmpeg(); if (r) ffE.text = r; };
        var oG = d.add("group"); lbl(oG, "Output folder");
        var oE = oG.add("edittext", undefined, getS("gifOut", "")); oE.preferredSize.width = 220;
        oG.add("button", undefined, "...").onClick = function () { var f = Folder.selectDialog("Output folder"); if (f) oE.text = f.fsName; };
        d.add("statictext", undefined, "Exports the comp's work area. Empty output = project folder (or Desktop).");
        var bg = d.add("group"); bg.alignment = "right";
        bg.add("button", undefined, "Cancel", { name: "cancel" });
        bg.add("button", undefined, "Save", { name: "ok" });
        if (d.show() === 1) {
            setS("gifQuality", qd.selection.text); setS("gifFps", fps.text); setS("gifColors", col.text);
            setS("gifWidth", wid.text); setS("gifLoop", lp.text);
            setS("gifDither", dd.selection.index === 0 ? "" : dd.selection.text);
            setS("gifMp4", mp4.value ? "1" : "0"); setS("gifKeep", keep.value ? "1" : "0"); setS("gifOpen", opn.value ? "1" : "0");
            setS("ffmpeg", ffE.text); setS("gifOut", oE.text);
        }
    }

    // ---- Easing
    function applyEaseFromUI(silent) {
        return tool("Apply Ease", function () {
            var c = app.project.activeItem;
            if (!(c instanceof CompItem)) { if (!silent) alert("Open a composition first."); return; }
            var props = selectedKeyProps(c);
            if (!props.length) { if (!silent) alert("Select keyframes first."); else status("Ease: select keyframes"); return; }
            var inI = num(easeIn.field, 33), outI = num(easeOut.field, 33), vel = 0;
            function inf(v) { return Math.min(100, Math.max(0.1, v)); }
            for (var i = 0; i < props.length; i++) {
                var p = props[i], ks = p.selectedKeys;
                if (!p.isInterpolationTypeValid(KeyframeInterpolationType.BEZIER)) continue;
                for (var j = 0; j < ks.length; j++) {
                    var k = ks[j], n = p.keyInTemporalEase(k).length, ie = [], oe = [];
                    for (var d = 0; d < n; d++) { ie.push(new KeyframeEase(vel, inf(inI))); oe.push(new KeyframeEase(vel, inf(outI))); }
                    p.setTemporalEaseAtKey(k, ie, oe);
                    p.setInterpolationTypeAtKey(k,
                        inI <= 0 ? KeyframeInterpolationType.LINEAR : KeyframeInterpolationType.BEZIER,
                        outI <= 0 ? KeyframeInterpolationType.LINEAR : KeyframeInterpolationType.BEZIER);
                }
            }
            status("Ease " + Math.round(inI) + " / " + Math.round(outI) + " on " + props.length + " propert" + (props.length > 1 ? "ies" : "y"));
        })();
    }
    function setKeyType(type) {
        return tool("Keyframe Interpolation", function () {
            var c = getComp(); if (!c) return;
            var props = selectedKeyProps(c);
            if (!props.length) { alert("Select keyframes first."); return; }
            var hold = kb().shiftKey;
            if (type === "linear") {                                // toggle hold
                var allHold = true, i2, j2;
                for (i2 = 0; i2 < props.length; i2++) for (j2 = 0; j2 < props[i2].selectedKeys.length; j2++)
                    if (props[i2].keyOutInterpolationType(props[i2].selectedKeys[j2]) !== KeyframeInterpolationType.HOLD) allHold = false;
                for (i2 = 0; i2 < props.length; i2++) {
                    var pp = props[i2], kk = pp.selectedKeys.slice(0);
                    for (j2 = 0; j2 < kk.length; j2++) {
                        try {
                            var inT = pp.keyInInterpolationType(kk[j2]);
                            if (allHold) pp.setInterpolationTypeAtKey(kk[j2], inT, inT === KeyframeInterpolationType.HOLD ? KeyframeInterpolationType.LINEAR : inT);
                            else pp.setInterpolationTypeAtKey(kk[j2], inT, KeyframeInterpolationType.HOLD);
                        } catch (e) {}
                    }
                }
                status(allHold ? "Hold off" : "Hold on");
                return;
            }
            for (var i = 0; i < props.length; i++) {
                var p = props[i], ks = p.selectedKeys;
                for (var j = 0; j < ks.length; j++) {
                    try {
                        if (hold) p.setInterpolationTypeAtKey(ks[j], KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD);
                        else if (type === "linear") p.setInterpolationTypeAtKey(ks[j], KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
                        else {
                            p.setInterpolationTypeAtKey(ks[j], KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
                            p.setTemporalContinuousAtKey(ks[j], true);
                            p.setTemporalAutoBezierAtKey(ks[j], true);
                        }
                    } catch (e) {}
                }
            }
        });
    }

    // ---- Copy / paste keyframes (memory buffer)
    var keyBuffer = [];
    var copyKeys = function () {
        var c = getComp(); if (!c) return;
        var props = selectedKeyProps(c);
        if (!props.length) { alert("Select keyframes to copy."); return; }
        var first = 1e9, i, j, count = 0;
        for (i = 0; i < props.length; i++) first = Math.min(first, props[i].keyTime(props[i].selectedKeys[0]));
        keyBuffer = [];
        for (i = 0; i < props.length; i++) {
            var rec = { path: mnPath(props[i]), keys: [] }, ks = props[i].selectedKeys;
            for (j = 0; j < ks.length; j++) { var d = keyData(props[i], ks[j]); d.rel = d.t - first; rec.keys.push(d); count++; }
            keyBuffer.push(rec);
        }
        copyLabel.text = count + " keys\ncopied";
    };
    function bufferFor(p) {
        for (var r = 0; r < keyBuffer.length; r++) { var pa = keyBuffer[r].path; if (pa[pa.length - 1].mn === p.matchName) return keyBuffer[r]; }
        return keyBuffer[0];
    }
    function pasteEaseOnly(c) {
        var props = selectedKeyProps(c), n = 0;
        if (!props.length) { alert("Select the keyframes that should receive the copied ease."); return; }
        for (var i = 0; i < props.length; i++) {
            var p = props[i], rec = bufferFor(p), ks = p.selectedKeys.slice(0);
            if (!p.isInterpolationTypeValid(KeyframeInterpolationType.BEZIER)) continue;
            var sameProp = rec.path[rec.path.length - 1].mn === p.matchName;
            for (var j = 0; j < ks.length; j++) {
                var d = rec.keys[j % rec.keys.length], k = ks[j];
                var dims = p.keyInTemporalEase(k).length, ie = [], oe = [];
                for (var x = 0; x < dims; x++) {
                    var si = d.ie ? d.ie[Math.min(x, d.ie.length - 1)] : null, so = d.oe ? d.oe[Math.min(x, d.oe.length - 1)] : null;
                    ie.push(new KeyframeEase(si && sameProp ? si.speed : 0, si ? Math.max(0.1, si.influence) : 33.33));
                    oe.push(new KeyframeEase(so && sameProp ? so.speed : 0, so ? Math.max(0.1, so.influence) : 33.33));
                }
                try { p.setTemporalEaseAtKey(k, ie, oe); p.setInterpolationTypeAtKey(k, d.ii, d.oi); n++; } catch (e) {}
            }
        }
        status("Ease pasted on " + n + " key(s)");
    }
    function pasteKeysMode(mode) {
        return tool(mode === "ease" ? "Paste Ease" : mode === "value" ? "Paste Values" : "Paste Keys", function () {
            var c = getComp(); if (!c) return;
            if (!keyBuffer.length) { alert("Copy some keyframes first."); return; }
            if (mode === "ease") { pasteEaseOnly(c); return; }
            var layers = selLayers(c); if (!layers) return;
            var stagger = kb().shiftKey, amount = num(amountField, 1), step = Math.max(1, Math.round(num(stepField, 1))), n = 0;
            for (var l = 0; l < layers.length; l++) {
                var off = stagger ? Math.floor(l / step) * amount * c.frameDuration : 0;
                for (var r = 0; r < keyBuffer.length; r++) {
                    var p = resolveMN(layers[l], keyBuffer[r].path);
                    if (!p || !p.canVaryOverTime) continue;
                    for (var k = 0; k < keyBuffer[r].keys.length; k++) {
                        var d = keyBuffer[r].keys[k], t = c.time + d.rel + off;
                        try {
                            if (mode === "value") p.setValueAtTime(t, d.v);
                            else putKey(p, d, t);
                            n++;
                        } catch (e) {}
                    }
                }
            }
            status((mode === "value" ? "Values" : "Keys") + " pasted: " + n);
        });
    }
    var pasteKeys = pasteKeysMode("both");

    // ---- Boxes and spatial interpolation
    var addFillEffect = tool("Add Fill Effect", function () {
        var c = getComp(); if (!c) return;
        var layers = selLayers(c); if (!layers) return;
        for (var i = 0; i < layers.length; i++) {
            if (!layers[i].property("ADBE Effect Parade")) continue;
            layers[i].property("ADBE Effect Parade").addProperty("ADBE Fill");
        }
    });
    function addShapeStyle(stroke) {
        return tool(stroke ? "Add Stroke" : "Add Fill", function () {
            var c = getComp(); if (!c) return;
            var layers = selLayers(c); if (!layers) return;
            var targets = [], hasGroup = {}, sp = c.selectedProperties, i, other = 0;
            for (i = 0; i < sp.length; i++) {               // selected shape groups -> add inside them
                if (sp[i].matchName !== "ADBE Vector Group") continue;
                var L = layerOf(sp[i]);
                targets.push({ layer: L, path: idxPath(sp[i].property("ADBE Vectors Group")) });
                hasGroup["L" + L.index] = true;
            }
            for (i = 0; i < layers.length; i++) {
                var ly = layers[i];
                if (ly instanceof ShapeLayer) { if (!hasGroup["L" + ly.index]) targets.push({ layer: ly, path: idxPath(ly.property("ADBE Root Vectors Group")) }); }
                else if (!stroke) { ly.property("ADBE Effect Parade").addProperty("ADBE Fill"); other++; }
            }
            for (i = 0; i < targets.length; i++) {
                var grp = resolveIdx(targets[i].layer, targets[i].path);
                if (!grp) continue;
                var op = grp.addProperty(stroke ? "ADBE Vector Graphic - Stroke" : "ADBE Vector Graphic - Fill");
                if (stroke) { op.property("ADBE Vector Stroke Color").setValue([1, 1, 1, 1]); op.property("ADBE Vector Stroke Width").setValue(4); }
                else op.property("ADBE Vector Fill Color").setValue([1, 1, 1, 1]);
            }
            if (!targets.length && !other) { alert(stroke ? "Select shape layers (or shape groups)." : "Select layers."); return; }
            status((stroke ? "Stroke" : "Fill") + " added to " + targets.length + " shape target(s)" + (other ? ", Fill effect on " + other + " layer(s)" : ""));
        });
    }
    function vsub(a, b) { var r = []; for (var d = 0; d < a.length; d++) r.push(a[d] - b[d]); return r; }
    function vmul(a, f) { var r = []; for (var d = 0; d < a.length; d++) r.push(a[d] * f); return r; }
    function vadd(a, b) { var r = []; for (var d = 0; d < a.length; d++) r.push(a[d] + b[d]); return r; }
    function smoothShape(sh, straight) {
        var v = sh.vertices, n = v.length, ins = [], outs = [], i;
        for (i = 0; i < n; i++) {
            var t = [0, 0];
            if (!straight && n > 2) {
                var prev = v[sh.closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
                var next = v[sh.closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
                var f = (!sh.closed && (i === 0 || i === n - 1)) ? 1 / 3 : 1 / 6;
                t = [(next[0] - prev[0]) * f, (next[1] - prev[1]) * f];
            }
            outs.push((!sh.closed && i === n - 1) ? [0, 0] : t);
            ins.push((!sh.closed && i === 0) ? [0, 0] : [-t[0], -t[1]]);
        }
        var r = new Shape();
        r.vertices = v; r.inTangents = ins; r.outTangents = outs; r.closed = sh.closed;
        return r;
    }
    function smoothSpatial(p, onlyKeys, k) {
        var n = p.numKeys, P = [], j, done = 0;
        if (n < 2) return 0;
        for (j = 1; j <= n; j++) P.push(p.keyValue(j));
        var dim = P[0].length;
        for (j = 1; j <= n; j++) {
            if (onlyKeys && !onlyKeys["k" + j]) continue;
            var inT = zeros(dim), outT = zeros(dim);
            if (!k.shiftKey) {
                if (n === 2) {
                    var d0 = vsub(P[1], P[0]), perp = zeros(dim), sgn = k.altKey ? -1 : 1;
                    perp[0] = -d0[1] * 0.35 * sgn; perp[1] = d0[0] * 0.35 * sgn;
                    if (j === 1) outT = vadd(vmul(d0, 1 / 3), perp); else inT = vadd(vmul(d0, -1 / 3), perp);
                } else {
                    var prev = P[Math.max(0, j - 2)], next = P[Math.min(n - 1, j)];
                    var tng = vmul(vsub(next, prev), (j === 1 || j === n) ? 1 / 3 : 1 / 6);
                    outT = j < n ? tng : zeros(dim);
                    inT = j > 1 ? vmul(tng, -1) : zeros(dim);
                }
            }
            p.setSpatialAutoBezierAtKey(j, false);
            p.setSpatialContinuousAtKey(j, !k.shiftKey);
            p.setSpatialTangentsAtKey(j, inT, outT);
            done++;
        }
        return done;
    }
    var spatialInterp = tool("Smooth", function () {
        var c = getComp(); if (!c) return;
        var k = kb(), i, j, paths = 0, keys = 0, sp = c.selectedProperties, layersToDo = [], seen = {};
        // a) shape / mask paths -> smooth the curve itself
        for (i = 0; i < sp.length; i++) {
            var pp = sp[i], pth = null;
            if (pp.matchName === "ADBE Vector Shape" || pp.matchName === "ADBE Mask Shape") pth = pp;
            else if (pp.matchName === "ADBE Vector Shape - Group") pth = pp.property("ADBE Vector Shape");
            else if (pp.matchName === "ADBE Mask Atom") pth = pp.property("ADBE Mask Shape");
            if (!pth || seen["p" + idxPath(pth).join("_") + "L" + layerOf(pth).index]) continue;
            seen["p" + idxPath(pth).join("_") + "L" + layerOf(pth).index] = true;
            if (pth.numKeys > 0) { for (j = 1; j <= pth.numKeys; j++) pth.setValueAtKey(j, smoothShape(pth.keyValue(j), k.shiftKey)); }
            else pth.setValue(smoothShape(pth.valueAtTime(c.time, true), k.shiftKey));
            paths++;
        }
        // b) position keys (also X/Y separated -> merged back so the path can curve)
        var props = selectedKeyProps(c);
        for (i = 0; i < props.length; i++) {
            var p = props[i], L = layerOf(p);
            if (hasTangents(p)) {
                var map = {}, ks = p.selectedKeys.slice(0);
                for (j = 0; j < ks.length; j++) map["k" + ks[j]] = true;
                keys += smoothSpatial(p, map, k);
            } else if ((p.matchName === "ADBE Position_0" || p.matchName === "ADBE Position_1" || p.matchName === "ADBE Position_2") && !seen["L" + L.index]) {
                seen["L" + L.index] = true; layersToDo.push(L);
            }
        }
        // c) nothing keyed selected -> selected layers' Position
        if (!paths && !keys && !layersToDo.length) for (i = 0; i < c.selectedLayers.length; i++) layersToDo.push(c.selectedLayers[i]);
        for (i = 0; i < layersToDo.length; i++) {
            var pos = layersToDo[i].transform.position;
            if (pos.dimensionsSeparated) pos.dimensionsSeparated = false;
            keys += smoothSpatial(layersToDo[i].transform.position, null, k);
        }
        if (!paths && !keys) { status("Smooth: select a Path, Position keys or a layer with Position keys"); return; }
        status((k.shiftKey ? "Straightened: " : "Smoothed: ") + (paths ? paths + " path(s) " : "") + (keys ? keys + " position key(s)" : ""));
    });

    // ---- Custom user tools
    function loadCustom() {
        var s = getS("custom", ""), out = [];
        if (!s) return out;
        var items = s.split("|;|");
        for (var i = 0; i < items.length; i++) {
            var f = items[i].split("|,|");
            if (f.length === 3) out.push({ label: f[0], name: f[1], path: f[2] });
        }
        return out;
    }
    function saveCustom(arr) {
        var s = [];
        for (var i = 0; i < arr.length; i++) s.push(arr[i].label + "|,|" + arr[i].name + "|,|" + arr[i].path);
        setS("custom", s.join("|;|"));
    }
    function addCustomDialog() {
        var f = File.openDialog("Choose a script (.jsx / .jsxbin) or an animation preset (.ffx)");
        if (!f) return;
        var d = new Window("dialog", "Add custom tool");
        d.alignChildren = ["fill", "top"];
        var g1 = d.add("group"); g1.add("statictext", undefined, "Name (tooltip)");
        var nm = g1.add("edittext", undefined, decodeURI(f.name).replace(/\.(jsxbin|jsx|ffx)$/i, "")); nm.preferredSize.width = 180;
        var g2 = d.add("group"); g2.add("statictext", undefined, "Tile label (1-4 chars)");
        var lb = g2.add("edittext", undefined, nm.text.slice(0, 3).toUpperCase()); lb.preferredSize.width = 60;
        var bg = d.add("group"); bg.alignment = "right";
        bg.add("button", undefined, "Cancel", { name: "cancel" });
        bg.add("button", undefined, "Add", { name: "ok" });
        if (d.show() !== 1) return;
        var arr = loadCustom();
        arr.push({ label: lb.text.slice(0, 4) || "?", name: nm.text || "Custom", path: f.fsName });
        saveCustom(arr);
        rebuildCustom();
    }
    function runCustom(t, index) {
        return function () {
            if (kb().altKey) {
                if (confirm("Remove '" + t.name + "' from the panel?")) { var arr = loadCustom(); arr.splice(index, 1); saveCustom(arr); rebuildCustom(); }
                return;
            }
            var f = new File(t.path);
            if (!f.exists) { alert("File not found:\n" + t.path); return; }
            if (/\.ffx$/i.test(f.name)) {
                tool(t.name, function () {
                    var c = getComp(); if (!c) return;
                    var layers = selLayers(c); if (!layers) return;
                    for (var i = 0; i < layers.length; i++) layers[i].applyPreset(f);
                })();
            } else {
                try { $.evalFile(f); } catch (e) { alert(t.name + " error:\n" + e.toString()); }
            }
        };
    }


    // ================================================================= PANEL BRIDGE (v2.0)
    // The HTML panel sends its field values + modifier keys with every click.
    var MSG = [], LAST = null, CUSTOM_CHANGED = false;
    var MODS = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
    var amountField = { text: "1" }, stepField = { text: "2" };
    var easeIn = { field: { text: "44" } }, easeOut = { field: { text: "0" } };
    var copyLabel = { text: "" };
    function alert(m) { MSG.push(String(m)); }
    function rebuildCustom() { CUSTOM_CHANGED = true; }
    kb = function () { return MODS; };
    status = function (msg) { statusSet = true; LAST = String(msg); };

    function str(v) {
        if (v === null || v === undefined) return "null";
        var t = typeof v;
        if (t === "number" || t === "boolean") return String(v);
        if (t === "string") return '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + '"';
        if (v instanceof Array) { var a = []; for (var i = 0; i < v.length; i++) a.push(str(v[i])); return "[" + a.join(",") + "]"; }
        var o = []; for (var k in v) if (v.hasOwnProperty(k)) o.push(str(k) + ":" + str(v[k])); return "{" + o.join(",") + "}";
    }
    function copiedCount() { var n = 0; for (var i = 0; i < keyBuffer.length; i++) n += keyBuffer[i].keys.length; return n; }

    function actionFor(a, arg) {
        switch (a) {
            case "ease": return function () { applyEaseFromUI(!!arg); };
            case "hold": return setKeyType("linear");
            case "auto": return setKeyType("auto");
            case "copy": return copyKeys;
            case "paste": return pasteKeysMode("both");
            case "pasteEase": return pasteKeysMode("ease");
            case "pasteValue": return pasteKeysMode("value");
            case "anchor": return setAnchor(arg[0], arg[1]);
            case "seq": return sequenceLayers(arg);
            case "null": return nullAtCenter;
            case "pathNulls": return pathNulls;
            case "fill": return addFillEffect;
            case "wiggle": return addWiggle;
            case "bounce": return addBounce;
            case "clone": return cloneKeys;
            case "fixKeys": return fixKeys;
            case "explode": return explodeShapes;
            case "merge": return mergeShapes;
            case "grid": return arrangeGrid;
            case "center": return centerInParent;
            case "dupComp": return dupPrecomp;
            case "hidden": return cleanHidden;
            case "precomp": return precomposeEach;
            case "crop": return cropPrecomp;
            case "loop": return addLoop;
            case "vector": return vectorToShape;
            case "text": return textToShape;
            case "gif": return exportGifTool;
            case "gifSettings": return gifSettings;
            case "random": return randomizeKeys;
            case "stroke": return addShapeStyle(true);
            case "smooth": return spatialInterp;
            case "addCustom": return addCustomDialog;
            case "custom": var arr = loadCustom(); return arr[arg] ? runCustom(arr[arg], arg) : null;
        }
        return null;
    }

    $.global.BKMT_run = function (action, json) {
        MSG = []; LAST = null; CUSTOM_CHANGED = false;
        try {
            var S = eval("(" + json + ")");
            MODS = S.mods || MODS;
            if (S.amount !== undefined) amountField.text = String(S.amount);
            if (S.step !== undefined) stepField.text = String(S.step);
            if (S.easeIn !== undefined) easeIn.field.text = String(S.easeIn);
            if (S.easeOut !== undefined) easeOut.field.text = String(S.easeOut);
            var fn = actionFor(action, S.arg);
            if (!fn) return str({ ok: false, messages: ["Unknown tool: " + action] });
            fn();
        } catch (e) {
            MSG.push(action + " error:\n" + e.toString() + (e.line ? "  (line " + e.line + ")" : ""));
        }
        return str({ ok: true, messages: MSG, status: LAST, copied: copiedCount(), customChanged: CUSTOM_CHANGED });
    };
    $.global.BKMT_info = function () {
        try {
            var c = app.project ? app.project.activeItem : null;
            if (!(c && c instanceof CompItem)) return str({ ok: true, comp: null, copied: copiedCount() });
            var keys = 0, sp = c.selectedProperties;
            for (var i = 0; i < sp.length; i++) {
                try { if (sp[i].propertyType === PropertyType.PROPERTY && sp[i].numKeys > 0) keys += sp[i].selectedKeys.length; } catch (e) {}
            }
            return str({ ok: true, comp: c.name, layers: c.selectedLayers.length, keys: keys, copied: copiedCount() });
        } catch (e2) { return str({ ok: false }); }
    };
    $.global.BKMT_custom = function () { return str(loadCustom()); };
})();

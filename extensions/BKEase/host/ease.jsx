/*
    BK Ease  -  After Effects side of the BK Ease panel
    ----------------------------------------------------
    An ease is a CSS-style cubic bezier  [x1, y1, x2, y2]  (like Flow / cubic-bezier.com).
    BKEZ_apply(json)  puts it on the selected keyframes (as AE temporal ease: speed + influence).
    BKEZ_read()       turns the selected keyframes' ease back into a cubic bezier.
    BKEZ_info()       what's selected (for the panel's header).
    BKEZ_export(json) / BKEZ_import()  save / load the library as a .json file.

    How a curve becomes AE ease, for the segment between key A and key B:
      average speed  v = |valueB - valueA| / (timeB - timeA)       (per dimension, or along the path for Position)
      A outgoing:  influence = x1 * 100,        speed = v * y1 / x1
      B incoming:  influence = (1 - x2) * 100,  speed = v * (1 - y2) / (1 - x2)
    Reading does the same backwards.

    © 2026 Bruna Korb Lamin - MIT license
*/
(function () {
    "use strict";

    // ---------------------------------------------------------------- tiny JSON (ExtendScript has none)
    function str(v) {
        if (v === null || v === undefined) return "null";
        var t = typeof v;
        if (t === "number") return isFinite(v) ? String(v) : "null";
        if (t === "boolean") return v ? "true" : "false";
        if (t === "string") return '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + '"';
        if (v instanceof Array) { var a = []; for (var i = 0; i < v.length; i++) a.push(str(v[i])); return "[" + a.join(",") + "]"; }
        var o = []; for (var k in v) if (v.hasOwnProperty(k)) o.push(str(k) + ":" + str(v[k])); return "{" + o.join(",") + "}";
    }
    function parse(s) { return eval("(" + s + ")"); }

    function activeComp() { var c = app.project.activeItem; return (c && c instanceof CompItem) ? c : null; }
    var MIN_INF = 0.1, MAX_INF = 100;
    function clampInf(v) { return Math.max(MIN_INF, Math.min(MAX_INF, v)); }

    // ---------------------------------------------------------------- what a property looks like
    function isSpatial(p) {
        try { return p.propertyValueType === PropertyValueType.TwoD_SPATIAL || p.propertyValueType === PropertyValueType.ThreeD_SPATIAL; } catch (e) { return false; }
    }
    function easeDims(p) {           // how many KeyframeEase objects AE wants for this property
        if (isSpatial(p)) return 1;
        var t = p.propertyValueType;
        if (t === PropertyValueType.TwoD) return 2;
        if (t === PropertyValueType.ThreeD) return 3;
        if (t === PropertyValueType.COLOR) return 1;   // colour: one ease
        return 1;
    }
    function easeable(p) {
        try {
            if (!p || p.propertyType !== PropertyType.PROPERTY || !p.canVaryOverTime || p.numKeys < 2) return false;
            var t = p.propertyValueType;
            return t !== PropertyValueType.NO_VALUE && t !== PropertyValueType.CUSTOM_VALUE && t !== PropertyValueType.MARKER &&
                   t !== PropertyValueType.LAYER_INDEX && t !== PropertyValueType.MASK_INDEX && t !== PropertyValueType.SHAPE && t !== PropertyValueType.TEXT_DOCUMENT;
        } catch (e) { return false; }
    }
    // the value change per dimension (or along the path) between two keys, divided by the time between them
    function avgSpeeds(p, a, b) {
        var va = p.keyValue(a), vb = p.keyValue(b), dt = p.keyTime(b) - p.keyTime(a), out = [], i;
        if (dt <= 0) dt = 1e-6;
        if (typeof va === "number") return [Math.abs(vb - va) / dt];
        if (isSpatial(p) || p.propertyValueType === PropertyValueType.COLOR) {
            var d = 0; for (i = 0; i < va.length; i++) d += (vb[i] - va[i]) * (vb[i] - va[i]);
            if (isSpatial(p)) {   // a curved motion path is longer than the straight line: follow the tangents
                try {
                    var to = p.keyOutSpatialTangent(a), ti = p.keyInSpatialTangent(b), P0 = va, P1 = [], P2 = [], P3 = vb, len = 0, prev = P0;
                    for (i = 0; i < va.length; i++) { P1.push(va[i] + to[i]); P2.push(vb[i] + ti[i]); }
                    for (var s = 1; s <= 24; s++) {
                        var u = s / 24, m = 1 - u, pt = [];
                        for (i = 0; i < va.length; i++) pt.push(m * m * m * P0[i] + 3 * m * m * u * P1[i] + 3 * m * u * u * P2[i] + u * u * u * P3[i]);
                        var dd = 0; for (i = 0; i < va.length; i++) dd += (pt[i] - prev[i]) * (pt[i] - prev[i]);
                        len += Math.sqrt(dd); prev = pt;
                    }
                    return [len / dt];
                } catch (eT) { }
            }
            return [Math.sqrt(d) / dt];
        }
        for (i = 0; i < easeDims(p); i++) out.push(Math.abs(vb[i] - va[i]) / dt);
        return out;
    }

    // ---------------------------------------------------------------- apply
    function outEase(v, b) {   // segment start: x1, y1
        var x = Math.max(b[0], 0.001);
        return new KeyframeEase(v * b[1] / x, clampInf(b[0] * 100));
    }
    function inEase(v, b) {    // segment end: x2, y2
        var x = Math.max(1 - b[2], 0.001);
        return new KeyframeEase(v * (1 - b[3]) / x, clampInf((1 - b[2]) * 100));
    }
    function setSide(p, k, side, eases) {   // side: "in" / "out"; keeps the other side as it was
        var keepIn = p.keyInTemporalEase(k), keepOut = p.keyOutTemporalEase(k);
        if (side === "in") p.setTemporalEaseAtKey(k, eases, keepOut);
        else p.setTemporalEaseAtKey(k, keepIn, eases);
        var tin = p.keyInInterpolationType(k), tout = p.keyOutInterpolationType(k);
        if (side === "in") tin = KeyframeInterpolationType.BEZIER; else tout = KeyframeInterpolationType.BEZIER;
        p.setInterpolationTypeAtKey(k, tin, tout);
        try { if (p.keyTemporalAutoBezier(k)) p.setTemporalAutoBezierAtKey(k, false); if (p.keyTemporalContinuous(k)) p.setTemporalContinuousAtKey(k, false); } catch (e) { }
    }
    function easeSegment(p, a, b, bez, doOut, doIn) {
        var sp = avgSpeeds(p, a, b), outs = [], ins = [], i;
        for (i = 0; i < sp.length; i++) { outs.push(outEase(sp[i], bez)); ins.push(inEase(sp[i], bez)); }
        if (doOut) setSide(p, a, "out", outs);
        if (doIn) setSide(p, b, "in", ins);
    }
    function selectedProps(comp) {
        var out = [], L = comp.selectedLayers, i, j;
        for (i = 0; i < L.length; i++) {
            var ps = L[i].selectedProperties;
            for (j = 0; j < ps.length; j++) if (easeable(ps[j]) && ps[j].selectedKeys.length) out.push(ps[j]);
        }
        return out;
    }
    function applyTo(p, bez) {
        var sel = p.selectedKeys.slice(0).sort(function (a, b) { return a - b; }), isSel = {}, n = 0, i;
        for (i = 0; i < sel.length; i++) isSel[sel[i]] = true;
        if (sel.length === 1) {                      // one key: both sides of it
            var k = sel[0];
            if (k < p.numKeys) { easeSegment(p, k, k + 1, bez, true, false); n++; }
            if (k > 1) { easeSegment(p, k - 1, k, bez, false, true); n++; }
            return n;
        }
        for (i = 0; i < sel.length; i++) {           // several: every span between selected neighbours
            var a = sel[i];
            if (a < p.numKeys && isSel[a + 1]) { easeSegment(p, a, a + 1, bez, true, true); n++; }
        }
        return n;
    }

    $.global.BKEZ_apply = function (json) {
        try {
            var a = parse(json), bez = a.bez, comp = activeComp();
            if (!comp) return str({ ok: false, messages: ["Open a composition first."] });
            if (!bez || bez.length !== 4) return str({ ok: false, messages: ["No curve."] });
            bez = [Math.max(0, Math.min(1, +bez[0])), +bez[1], Math.max(0, Math.min(1, +bez[2])), +bez[3]];
            var props = selectedProps(comp);
            if (!props.length) return str({ ok: false, messages: ["Select keyframes in the timeline (two or more on a property, or one key to ease both sides)."] });
            app.beginUndoGroup("BK Ease: " + (a.name || "apply ease"));
            var segs = 0, errs = [];
            try {
                for (var i = 0; i < props.length; i++) {
                    try { segs += applyTo(props[i], bez); } catch (e) { errs.push(props[i].name + ": " + e.toString()); }
                }
            } finally { app.endUndoGroup(); }
            if (!segs && !errs.length) return str({ ok: false, messages: ["Select at least two neighbouring keyframes (or one key)."] });
            return str({ ok: !errs.length, segments: segs, props: props.length, messages: errs });
        } catch (e) { return str({ ok: false, messages: [e.toString()] }); }
    };

    // ---------------------------------------------------------------- read
    function readSegment(p, a, b) {
        var sp = avgSpeeds(p, a, b), eo = p.keyOutTemporalEase(a), ei = p.keyInTemporalEase(b), d = 0, i;
        for (i = 1; i < sp.length; i++) if (sp[i] > sp[d]) d = i;          // the dimension that moves the most
        var v = sp[d], o = eo[Math.min(d, eo.length - 1)], n = ei[Math.min(d, ei.length - 1)];
        var linOut = p.keyOutInterpolationType(a) === KeyframeInterpolationType.LINEAR, linIn = p.keyInInterpolationType(b) === KeyframeInterpolationType.LINEAR;
        var x1 = o.influence / 100, x2 = 1 - n.influence / 100;
        var y1 = v > 1e-9 ? o.speed * x1 / v : 0, y2 = v > 1e-9 ? 1 - n.speed * (1 - x2) / v : 1;
        if (linOut) { x1 = 0; y1 = 0; }
        if (linIn) { x2 = 1; y2 = 1; }
        var r = function (x) { return Math.round(x * 1000) / 1000; };
        return [r(x1), r(y1), r(x2), r(y2)];
    }
    $.global.BKEZ_read = function () {
        try {
            var comp = activeComp(); if (!comp) return str({ ok: false, messages: ["Open a composition first."] });
            var props = selectedProps(comp);
            if (!props.length) return str({ ok: false, messages: ["Select the keyframes to read the ease from."] });
            var p = props[0], sel = p.selectedKeys.slice(0).sort(function (a, b) { return a - b; }), a = sel[0];
            if (a >= p.numKeys) a = p.numKeys - 1;                        // last key selected: read the span before it
            return str({ ok: true, bez: readSegment(p, a, a + 1), from: p.name });
        } catch (e) { return str({ ok: false, messages: [e.toString()] }); }
    };

    // ---------------------------------------------------------------- info for the header
    $.global.BKEZ_info = function () {
        try {
            var comp = activeComp(); if (!comp) return str({ ok: true, comp: null });
            var L = comp.selectedLayers, keys = 0, props = 0, i, j;
            for (i = 0; i < L.length; i++) {
                var ps = L[i].selectedProperties;
                for (j = 0; j < ps.length; j++) if (easeable(ps[j]) && ps[j].selectedKeys.length) { props++; keys += ps[j].selectedKeys.length; }
            }
            return str({ ok: true, comp: comp.name, keys: keys, props: props });
        } catch (e) { return str({ ok: false }); }
    };

    // ---------------------------------------------------------------- library file
    $.global.BKEZ_export = function (json) {
        try {
            var f = File.saveDialog("Save your BK Ease library", "JSON:*.json");
            if (!f) return str({ ok: false, cancelled: true });
            if (!/\.json$/i.test(f.name)) f = new File(f.fsName + ".json");
            f.encoding = "UTF-8"; f.open("w"); f.write(json); f.close();
            return str({ ok: true, path: f.fsName });
        } catch (e) { return str({ ok: false, messages: [e.toString()] }); }
    };

    // ---------------------------------------------------------------- Flow libraries (.flow files = JSON [{name, curve:[x1,y1,x2,y2]}])
    // Flow keeps them under the user's Application Support / AppData folder, in Aescripts/...
    $.global.BKEZ_flowLibs = function () {
        try {
            var roots = [Folder.userData.fsName + "/Aescripts", Folder.userData.fsName + "/aescripts", Folder.myDocuments.fsName + "/Flow"], out = [], seen = {};
            function walk(f, depth) {
                if (depth > 5 || !f.exists) return;
                var items = f.getFiles(), i;
                for (i = 0; i < items.length; i++) {
                    var it = items[i];
                    if (it instanceof Folder) walk(it, depth + 1);
                    else if (/\.flow$/i.test(it.name) && !seen[it.fsName]) {
                        seen[it.fsName] = true;
                        it.encoding = "UTF-8"; it.open("r"); var txt = it.read(); it.close();
                        out.push({ lib: decodeURI(it.name).replace(/\.flow$/i, ""), file: it.fsName, data: txt });
                    }
                }
            }
            for (var r = 0; r < roots.length; r++) walk(new Folder(roots[r]), 0);
            return str({ ok: true, libs: out, looked: roots });
        } catch (e) { return str({ ok: false, messages: [e.toString()] }); }
    };
    $.global.BKEZ_import = function () {
        try {
            var f = File.openDialog("Open a BK Ease library (.json) or a Flow library (.flow)", function (x) { return x instanceof Folder || /\.(json|flow)$/i.test(x.name); });
            if (!f) return str({ ok: false, cancelled: true });
            f.encoding = "UTF-8"; f.open("r"); var s = f.read(); f.close();
            return str({ ok: true, data: s, name: decodeURI(f.name) });
        } catch (e) { return str({ ok: false, messages: [e.toString()] }); }
    };

    if ($.global.AL_TEST) $.global.BKEZ_TEST = { outEase: outEase, inEase: inEase, readSegment: readSegment, applyTo: applyTo, avgSpeeds: avgSpeeds };
})();

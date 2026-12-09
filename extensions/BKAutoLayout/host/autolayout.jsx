/*
    AutoLayout.jsx  v2  -  Figma-style Auto Layout for After Effects
    ----------------------------------------------------------------
    This is the After Effects side of the BK Auto Layout panel (BKAutoLayout extension).
    The panel (index.html) calls BKAL_run(action, settings) and BKAL_info().

    MAKE GROUP
      Select ANY layers: text only, shapes only, images, precomps, a mix, 1 or 20 of them.
      Optionally include a background shape layer (a shape that surrounds the others);
      it's detected automatically and its Rectangle is reused (your fill/stroke stay).
      With "Use background shape as preset" on, its design is kept: padding, gap and corner
      radius are measured from the layers as they are now (the panel shows the values).
      Otherwise a background box is created (untick "Visible box" for an invisible frame).
      Click "Make Group". The background is the group handle: move / scale / rotate it and
      everything follows. Items are stacked with Gap, the box hugs them with Padding.

      Items keep the order they had on screen (left->right or top->bottom).
      To reorder later, change the "AL Item" number on an item (1, 2, 3...).
      Turning an item's eye off removes it from the layout.

    ADD / REMOVE ITEMS
      Select a group (any of its layers) + new layers > "Make / Add" adds them at the end.
      Select items > "Remove from Group" takes them out (they stay where they are).

    LIVE SETTINGS  (background layer > Effect Controls, "AL ..." effects)
      Layout           Horizontal / Vertical
      Align H / V      9-point alignment. In Hug mode it's also the side that stays put when
                       the content grows (Left = grows to the right, Center = both ways...).
      Padding H / V, Gap, Radius
      Width / Height Mode  Hug (fit content) / Fixed (+ Fixed Width / Height)
      Reverse          flips the item order (e.g. icon left <-> right)
      Stable Height    text items are measured by font size, not by their letters, so
                       "Home" and "Gyp" are the same height (single-line text).
      Previous, Margin, Direction   for chaining groups into a row / column
      Scale on the background resizes the BOX like a Figma frame: items keep their size and
                       re-align (Align H / V), stroke weight stays the same.
      AL Nudge (on items)  offset that keeps an item exactly where it was when the group was
                       made from an existing design. "Snap to Layout" sets them to 0.
      Lock Layout / Lock Frame   (on by default) items are measured on ONE frame only, so
                       animating an item (scale pop, path morph, typewriter...) never makes
                       the gaps or the box move. Animate items freely: their own Position
                       keys play as an offset. Turn it off if the text changes over time.

    ROW OF GROUPS
      Select 2+ groups > "Chain Selected" (in on-screen order). "Add Button" duplicates a
      group and chains the copy right after it.

    "Apply Settings" pushes the panel values to the selected groups.
    "Release" bakes everything to plain values and removes expressions + AL effects.
    Groups made with v1 of this script are upgraded when you select them and click
    "Make / Add".
*/

(function AutoLayoutHost() {

    var TAG = "// AutoLayout (auto)";
    var SETTINGS = "AutoLayoutPanel2";

    // ======================================================================== helpers
    function isShape(L) { return L instanceof ShapeLayer; }
    function fxParade(L) { return L.property("ADBE Effect Parade"); }
    function getFx(L, name) { try { return fxParade(L).property(name); } catch (e) { return null; } }
    function isBg(L) { return getFx(L, "AL Padding H") !== null; }
    function isNested(bg) { return isBg(bg) && bg.parent && isBg(bg.parent) && getFx(bg, "AL Item") !== null; }
    function isItem(L) { return getFx(L, "AL Item") !== null || getFx(L, "AL Role") !== null; }
    function groupOf(L) {
        if (isBg(L)) return L;
        if (L.parent && isBg(L.parent) && isItem(L)) return L.parent;
        return null;
    }
    function childrenOf(comp, bg) {
        var out = [];
        for (var i = 1; i <= comp.numLayers; i++) {
            var L = comp.layer(i);
            if (L.parent && L.parent.index === bg.index && isItem(L)) out.push(L);
        }
        return out;
    }
    function uniqueGroups(sel) {
        var out = [], seen = {};
        for (var i = 0; i < sel.length; i++) {
            var g = groupOf(sel[i]);
            if (g && !seen[g.index]) { seen[g.index] = true; out.push(g); }
        }
        return out;
    }

    function ensureFx(L, type, name, items) {
        var parade = fxParade(L);
        var e = parade.property(name);
        if (e) return e;
        var idx = parade.addProperty(type).propertyIndex;
        if (type === "ADBE Dropdown Control") {
            try {
                parade.property(idx).property(1).setPropertyParameters(items);
            } catch (err) { // AE older than 2020: slider (1, 2, 3)
                parade.property(idx).remove();
                return ensureFx(L, "ADBE Slider Control", name);
            }
        }
        parade.property(idx).name = name;
        return parade.property(idx);
    }
    function setFx(L, name, v) { var e = getFx(L, name); if (e) e.property(1).setValue(v); }
    function fxVal(L, name) { var e = getFx(L, name); return e ? e.property(1).value : null; }
    function removeFx(L, name) { var e = getFx(L, name); if (e) e.remove(); }

    function setExpr(prop, code) {
        prop.expression = code;
        try { if (prop.expressionError) return prop.expressionError; } catch (e) { }
        return "";
    }
    function unseparate(L) {
        try { if (L.transform.position.dimensionsSeparated) L.transform.position.dimensionsSeparated = false; } catch (e) { }
    }

    // layer-space point -> comp space, following parents (position / anchor / scale; rotation ignored)
    function toCompPt(L, pt, t) {
        var p = L.transform.position.valueAtTime(t, false);
        var a = L.transform.anchorPoint.valueAtTime(t, false);
        var s = L.transform.scale.valueAtTime(t, false);
        var q = [p[0] + (pt[0] - a[0]) * s[0] / 100, p[1] + (pt[1] - a[1]) * s[1] / 100];
        return L.parent ? toCompPt(L.parent, q, t) : q;
    }
    function compScale(L, t) { // total scale factor from this layer's space to the comp
        var s = L.transform.scale.valueAtTime(t, false), f = [s[0] / 100, s[1] / 100];
        if (L.parent) { var pf = compScale(L.parent, t); f = [f[0] * pf[0], f[1] * pf[1]]; }
        return f;
    }
    function compBounds(L, t) {
        var r = L.sourceRectAtTime(t, false);
        var c1 = toCompPt(L, [r.left, r.top], t), c2 = toCompPt(L, [r.left + r.width, r.top + r.height], t);
        return { l: Math.min(c1[0], c2[0]), r: Math.max(c1[0], c2[0]), t: Math.min(c1[1], c2[1]), b: Math.max(c1[1], c2[1]) };
    }
    function union(list, t) {
        var u = null;
        for (var i = 0; i < list.length; i++) {
            var b = compBounds(list[i], t);
            u = u ? { l: Math.min(u.l, b.l), r: Math.max(u.r, b.r), t: Math.min(u.t, b.t), b: Math.max(u.b, b.b) } : b;
        }
        return u;
    }
    function sortByAxis(layers, vertical, t) {
        var arr = layers.slice(0);
        arr.sort(function (a, b) {
            var A = compBounds(a, t), B = compBounds(b, t);
            return vertical ? (A.t + A.b) - (B.t + B.b) : (A.l + A.r) - (B.l + B.r);
        });
        return arr;
    }

    function findByMatch(group, match) {
        for (var i = 1; i <= group.numProperties; i++) {
            var p = group.property(i);
            if (p.matchName === match && p.enabled) return p;
            if (p.matchName === "ADBE Vector Group" && p.enabled) {
                var r = findByMatch(p.property("ADBE Vectors Group"), match);
                if (r) return r;
            }
        }
        return null;
    }
    function findRect(bg) { return findByMatch(bg.property("ADBE Root Vectors Group"), "ADBE Vector Shape - Rect"); }
    function resetGroupTransforms(rect) {
        var vals = [["ADBE Vector Anchor", [0, 0]], ["ADBE Vector Position", [0, 0]],
                    ["ADBE Vector Scale", [100, 100]], ["ADBE Vector Rotation", 0], ["ADBE Vector Skew", 0]];
        var g = rect.parentProperty;
        while (g && g.matchName !== "ADBE Root Vectors Group") {
            if (g.matchName === "ADBE Vector Group") {
                var tr = g.property("ADBE Vector Transform Group");
                for (var i = 0; i < vals.length; i++) {
                    var p = tr.property(vals[i][0]);
                    if (p && p.numKeys === 0 && !p.expressionEnabled) p.setValue(vals[i][1]);
                }
            }
            g = g.parentProperty;
        }
    }
    function addBox(L, color, visible) {
        var root = L.property("ADBE Root Vectors Group");
        var gi = root.addProperty("ADBE Vector Group").propertyIndex;
        root.property(gi).name = "AL Box";
        root.property(gi).property("ADBE Vectors Group").addProperty("ADBE Vector Shape - Rect");
        root.property(gi).property("ADBE Vectors Group").addProperty("ADBE Vector Graphic - Fill");
        var vg = root.property(gi).property("ADBE Vectors Group");
        vg.property(2).property("ADBE Vector Fill Color").setValue(color);
        if (!visible) vg.property(2).enabled = false;
    }

    // ======================================================================== expressions
    function core(bgRef) {
        return [
            TAG + " - settings: AL effects on the background layer",
            "var B = " + bgRef + ";",
            "function F(n, d) { try { return B.effect(n)(1); } catch (e) { return d; } }",
            "function ord(L) { try { return L.effect('AL Item')(1); } catch (e) { return null; } }",
            "var items = [];",
            "for (var i = 1; i <= thisComp.numLayers; i++) {",
            "  var L = thisComp.layer(i);",
            "  if (L.hasParent && L.parent.index == B.index) {",
            "    var o = ord(L);",
            "    if (o !== null) { var on = true; try { on = L.enabled; } catch (e) { } if (on) items.push({ L: L, o: o, i: L.index }); }",
            "  }",
            "}",
            "items.sort(function (a, b) { return (a.o - b.o) || (a.i - b.i); });",
            "if (F('AL Reverse', 0) == 1) items.reverse();",
            "var stable = F('AL Stable Height', 1) == 1, capK = F('AL Cap Height %', 70) / 100;",
            "var mt = (F('AL Lock Layout', 0) == 1) ? framesToTime(F('AL Lock Frame', 0)) : time;",
            "// the background's Scale resizes the BOX (like a Figma frame); items keep their own size",
            "// animated Scale (e.g. a pop-in) is a normal AE scale: everything scales together",
            "var scKeyed = B.transform.scale.numKeys > 0;",
            "var SBn = scKeyed ? [100, 100] : B.transform.scale, SBm = scKeyed ? [100, 100] : B.transform.scale.valueAtTime(mt);",
            "var fx = Math.max(Math.abs(SBn[0]), 0.01) / 100, fy = Math.max(Math.abs(SBn[1]), 0.01) / 100;",
            "function bx(L) {",
            "  var r = L.sourceRectAtTime(mt, false), a = L.transform.anchorPoint.valueAtTime(mt), s0 = L.transform.scale.valueAtTime(mt);",
            "  var own = [s0[0] * SBm[0] / 100, s0[1] * SBm[1] / 100]; // item's own scale (its Scale is compensated for the bg's)",
            "  // invisible on the lock frame (scaled to 0, empty, not started yet)? measure its resting size instead",
            "  if (Math.abs(own[0]) < 1 || Math.abs(own[1]) < 1) { var sc = L.transform.scale; own = sc.numKeys ? sc.key(sc.numKeys).value : [sc.value[0] * SBn[0] / 100, sc.value[1] * SBn[1] / 100]; if (Math.abs(own[0]) < 1 || Math.abs(own[1]) < 1) own = [100, 100]; }",
            "  var s = [own[0] / fx, own[1] / fy]; // size in the background's layer units",
            "  // a group inside (a pill) whose box animates its size: measure it at rest, not mid-animation",
            "  var isG = false; try { L.effect('AL Layout')(1); isG = true; } catch (eG) { isG = false; }",
            "  if (isG) { var rEnd = L.sourceRectAtTime(L.outPoint - thisComp.frameDuration, false); if (rEnd.width * rEnd.height > r.width * r.height + 0.5) r = rEnd; }",
            "  if (r.width < 0.5 || r.height < 0.5) {",
            "    var ts = [L.outPoint - thisComp.frameDuration, (L.inPoint + L.outPoint) / 2, L.inPoint + thisComp.frameDuration, time];",
            "    for (var q2 = 0; q2 < ts.length; q2++) { var r2 = L.sourceRectAtTime(ts[q2], false); if (r2.width >= 0.5 && r2.height >= 0.5) { r = r2; break; } }",
            "  }",
            "  var x1 = (r.left - a[0]) * s[0] / 100, x2 = (r.left + r.width - a[0]) * s[0] / 100;",
            "  var y1 = (r.top - a[1]) * s[1] / 100, y2 = (r.top + r.height - a[1]) * s[1] / 100;",
            "  if (stable) {",
            "    var capT = null, capH = 0; try { capT = L.effect('AL Cap Top')(1); capH = L.effect('AL Cap H')(1); } catch (eC) { capH = 0; }",
            "    if (capH > 0) { var syc = s[1] / 100; return { l: Math.min(x1, x2), t: (capT - a[1]) * syc, w: Math.abs(x2 - x1), h: Math.abs(capH * syc) }; } // measured: works for any text",
            "    var fs = -1; try { fs = L.text.sourceText.getStyleAt(0, mt).fontSize; } catch (e0) { try { fs = L.text.sourceText.style.fontSize; } catch (e) { fs = -1; } }",
            "    if (fs > 0) { var sy = s[1] / 100, cap = fs * capK; return { l: Math.min(x1, x2), t: (-a[1] - cap) * sy, w: Math.abs(x2 - x1), h: Math.abs(cap * sy) }; } }",
            "  return { l: Math.min(x1, x2), t: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };",
            "}",
            "var hz = Math.round(F('AL Layout', 1)) != 2;",
            "var gapV = F('AL Gap', 8), pxV = F('AL Padding H', 0), pyV = F('AL Padding V', 0); // in screen pixels",
            "var gap = gapV / (hz ? fx : fy), px = pxV / fx, py = pyV / fy; // in layer units",
            "var bs = [], main = 0, cross = 0, cnt = 0;",
            "for (var k = 0; k < items.length; k++) {",
            "  var b = bx(items[k].L); bs.push(b);",
            "  var m = hz ? b.w : b.h;",
            "  if (m > 0.01) { main += m + (cnt ? gap : 0); cnt++; }",
            "  cross = Math.max(cross, hz ? b.h : b.w);",
            "}",
            "var cw = hz ? main : cross, ch = hz ? cross : main;",
            "// Lines: Horizontal / Wrap flow into ROWS, Vertical flows into COLUMNS.",
            "// A new line starts after 'AL Per Line' items (0 = no limit); in Wrap also at an item with 'AL Break' on",
            "// or (AL Wrap Width > 0, in px) when the next item doesn't fit, like Figma's Wrap",
            "// Wrap by: 1 Auto (the rows you have: 'AL Break' marks), 2 Rows (N rows), 3 Columns (N per row), 4 Pixels (max width)",
            "var lay = Math.round(F('AL Layout', 1)), wrap = lay == 3, rows = [], wm = Math.round(F('AL Wrap Mode', 1)), wc = Math.max(1, Math.round(F('AL Wrap Count', 2)));",
            "var perN = 0, wwV = 0;",
            "if (wrap) { if (wm == 2) perN = Math.ceil(items.length / wc); else if (wm == 3) perN = wc; else if (wm == 4) wwV = F('AL Wrap Width', 0); }",
            "var flow = wrap, colMode = false;",
            "if (flow) {",
            "  var rg = F('AL Row Gap', gapV) / (colMode ? fx : fy), inner = (wrap && wwV > 0) ? Math.max(1, wwV - 2 * px) : 1e9, cur = null, mxw = 0;",
            "  for (var k2 = 0; k2 < items.length; k2++) {",
            "    var b2 = bs[k2], brk = 0, ms = colMode ? b2.h : b2.w, cs = colMode ? b2.w : b2.h;",
            "    if (wrap && wm == 1) { try { brk = items[k2].L.effect('AL Break')(1); } catch (eB) { brk = 0; } }",
            "    if (!cur || (cur.n > 0 && (brk == 1 || (perN > 0 && cur.n >= perN) || cur.w + gap + ms > inner + 0.01))) { cur = { w: 0, h: 0, n: 0, top: 0 }; rows.push(cur); }",
            "    b2.xo = cur.n ? cur.w + gap : 0; b2.row = rows.length - 1; cur.w = b2.xo + ms; cur.h = Math.max(cur.h, cs); cur.n++;",
            "    mxw = Math.max(mxw, cur.w);",
            "  }",
            "  var yy = 0; for (var r2 = 0; r2 < rows.length; r2++) { rows[r2].top = yy; yy += rows[r2].h + (r2 < rows.length - 1 ? rg : 0); }",
            "  if (colMode) { cw = yy; ch = mxw; } else { cw = (wrap && wwV > 0) ? inner : mxw; ch = yy; }",
            "}",
            "var aH = Math.round(F('AL Align H', 1)), aV = Math.round(F('AL Align V', 2));",
            "var W = (wrap && wwV > 0) ? wwV : ((Math.round(F('AL Width Mode', 1)) == 2) ? Math.max(F('AL Fixed Width', 200), 0) : cw * fx + 2 * pxV);",
            "var H = (Math.round(F('AL Height Mode', 1)) == 2) ? Math.max(F('AL Fixed Height', 60), 0) : ch * fy + 2 * pyV;",
            "W = Math.max(W, cw + 2 * px); H = Math.max(H, ch + 2 * py); // never smaller than the content (hug minimum)",
            "var O0 = B.transform.anchorPoint, Og = F('AL Origin', [0, 0]); // AL Origin: where the box sits, without moving the layer",
            "var O = [O0[0] + Og[0], O0[1] + Og[1]];",
            "var oX = (aH == 1) ? W / 2 : (aH == 3 ? -W / 2 : 0), oY = (aV == 1) ? H / 2 : (aV == 3 ? -H / 2 : 0);",
            "var cX = O[0] + oX, cY = O[1] + oY;",
            "var iL = cX - W / 2 + px, iR = cX + W / 2 - px, iT = cY - H / 2 + py, iB = cY + H / 2 - py;",
            "var x0 = (aH == 1) ? iL : (aH == 3 ? iR - cw : (iL + iR) / 2 - cw / 2);",
            "var y0 = (aV == 1) ? iT : (aV == 3 ? iB - ch : (iT + iB) / 2 - ch / 2);",
            "function place(k) {",
            "  if (flow && !colMode) { var bw = bs[k], rw = rows[bw.row], sx0 = (aH == 1) ? iL : (aH == 3 ? iR - rw.w : (iL + iR) / 2 - rw.w / 2);",
            "    return [sx0 + bw.xo, y0 + rw.top + ((aV == 1) ? 0 : (aV == 3 ? rw.h - bw.h : (rw.h - bw.h) / 2))]; }",
            "  if (colMode) { var bc = bs[k], rc = rows[bc.row], sy0 = (aV == 1) ? iT : (aV == 3 ? iB - rc.w : (iT + iB) / 2 - rc.w / 2);",
            "    return [x0 + rc.top + ((aH == 1) ? 0 : (aH == 3 ? rc.h - bc.w : (rc.h - bc.w) / 2)), sy0 + bc.xo]; }",
            "  var c = 0;",
            "  for (var j = 0; j < k; j++) { var mj = hz ? bs[j].w : bs[j].h; if (mj > 0.01) c += mj + gap; }",
            "  var b = bs[k];",
            "  if (hz) return [x0 + c, (aV == 1) ? y0 : (aV == 3 ? y0 + ch - b.h : y0 + ch / 2 - b.h / 2)];",
            "  return [(aH == 1) ? x0 : (aH == 3 ? x0 + cw - b.w : x0 + cw / 2 - b.w / 2), y0 + c];",
            "}",
            ""
        ].join("\n");
    }
    var EXPR = {
        // If the rectangle's Size is keyframed, those keys keep their timing / easing:
        // the FIRST key stays your start shape, the LAST key becomes the auto layout size.
        rectSize: function () {
            return core("thisLayer") + [
                "var Wt = W, Ht = H, sp = thisProperty;",
                "if (sp.numKeys > 1) {",
                "  var v0 = sp.key(1).value, v1 = sp.key(sp.numKeys).value;",
                "  var p0 = Math.abs(v1[0] - v0[0]) > 0.5 ? (value[0] - v0[0]) / (v1[0] - v0[0]) : 1;",
                "  var p1 = Math.abs(v1[1] - v0[1]) > 0.5 ? (value[1] - v0[1]) / (v1[1] - v0[1]) : 1;",
                "  Wt = v0[0] + (W - v0[0]) * p0; Ht = v0[1] + (H - v0[1]) * p1;",
                "}",
                "[Wt, Ht];"].join("\n");
        },
        rectPos: function () {
            return core("thisLayer") + [
                "var Wt = W, Ht = H;",
                "try { var asz = thisProperty.propertyGroup(1).size; Wt = asz[0]; Ht = asz[1]; } catch (e) { }",
                "var oXt = (aH == 1) ? Wt / 2 : (aH == 3 ? -Wt / 2 : 0), oYt = (aV == 1) ? Ht / 2 : (aV == 3 ? -Ht / 2 : 0);",
                "[O[0] + oXt, O[1] + oYt];"].join("\n");
        },
        roundness: function () {
            return core("thisLayer") + [
                "var Wt = W, Ht = H;",
                "try { var asz = thisProperty.propertyGroup(1).size; Wt = asz[0]; Ht = asz[1]; } catch (e) { }",
                "Math.max(0, Math.min(F('AL Radius', 0) / Math.min(fx, fy), Ht / 2, Wt / 2));"].join("\n");
        },
        itemScale: function () {
            return [TAG + " - keeps this item's size when the background is scaled",
                "var S = thisLayer.parent.transform.scale;",
                "if (thisLayer.parent.transform.scale.numKeys > 0) S = [100, 100]; // animated bg scale: scale along with it",
                "var r = [value[0] * 100 / (Math.abs(S[0]) < 0.01 ? 0.01 : S[0]), value[1] * 100 / (Math.abs(S[1]) < 0.01 ? 0.01 : S[1])];",
                "value.length > 2 ? [r[0], r[1], value[2]] : r;"].join("\n");
        },
        strokeWidth: function () {
            return [TAG + " - keeps the stroke weight when the background is scaled",
                "var S = thisLayer.transform.scale; if (thisLayer.transform.scale.numKeys > 0) S = [100, 100];",
                "var f = (Math.abs(S[0]) + Math.abs(S[1])) / 200;",
                "value / Math.max(f, 0.01);"].join("\n");
        },
        item: function () {
            return core("thisLayer.parent") + [
                "var me = -1;",
                "for (var q = 0; q < items.length; q++) if (items[q].L.index == index) me = q;",
                "if (me < 0) { value; } else {",
                "  var p = place(me), r = [p[0] - bs[me].l, p[1] - bs[me].t];",
                "  var nd = [0, 0]; try { nd = effect('AL Nudge')(1); } catch (e) { }",
                "  r = [r[0] + nd[0] / fx, r[1] + nd[1] / fy];",
                "  // your own Position keyframes on this item play as an offset from the lock frame",
                "  var v0 = thisProperty.valueAtTime(mt);",
                "  r = [r[0] + value[0] - v0[0], r[1] + value[1] - v0[1]];",
                "  value.length > 2 ? [r[0], r[1], value[2]] : r;",
                "}"
            ].join("\n");
        },
        chain: function () {
            return [
                TAG + " - chain: follows the layer set in 'AL Previous' (set it to None to move freely)",
                "var P = null; try { P = effect('AL Previous')(1); } catch (e) { P = null; }",
                "if (P == null || !P.index || P.index == index) { value; } else {",
                "  var pr = P.sourceRectAtTime(time, false), mr = sourceRectAtTime(time, false);",
                "  var m = 12, dir = 1, al = 2;",
                "  try { m = effect('AL Margin')(1); dir = Math.round(effect('AL Direction')(1)); al = Math.round(effect('AL Align H')(1)); } catch (e) { }",
                "  var a = transform.anchorPoint, s = transform.scale, e, me;",
                "  if (dir == 2) {",
                "    var k = (al == 1) ? 0 : (al == 3 ? 1 : 0.5);",
                "    e = P.toComp([pr.left + pr.width * k, pr.top + pr.height]); e = [e[0], e[1] + m];",
                "    me = [mr.left + mr.width * k, mr.top];",
                "  } else {",
                "    e = P.toComp([pr.left + pr.width, pr.top + pr.height / 2]); e = [e[0] + m, e[1]];",
                "    me = [mr.left, mr.top + mr.height / 2];",
                "  }",
                "  var tg = [e[0] - (me[0] - a[0]) * s[0] / 100, e[1] - (me[1] - a[1]) * s[1] / 100];",
                "  if (hasParent) tg = parent.fromComp(tg);",
                "  value.length > 2 ? [tg[0], tg[1], value[2]] : tg;",
                "}"
            ].join("\n");
        }
    };

    // ======================================================================== group setup
    function activeComp() {
        var c = app.project.activeItem;
        if (!(c && c instanceof CompItem)) { alert("Open a composition first."); return null; }
        return c;
    }

    function ensureBgEffects(bg) {
        var fresh = getFx(bg, "AL Layout") === null;
        ensureFx(bg, "ADBE Dropdown Control", "AL Layout", ["Horizontal", "Vertical", "Rows"]);
        ensureFx(bg, "ADBE Dropdown Control", "AL Align H", ["Left", "Center", "Right"]);
        ensureFx(bg, "ADBE Dropdown Control", "AL Align V", ["Top", "Center", "Bottom"]);
        ensureFx(bg, "ADBE Slider Control", "AL Padding H");
        ensureFx(bg, "ADBE Slider Control", "AL Padding V");
        ensureFx(bg, "ADBE Slider Control", "AL Gap");
        ensureFx(bg, "ADBE Slider Control", "AL Radius");
        ensureFx(bg, "ADBE Dropdown Control", "AL Width Mode", ["Hug", "Fixed"]);
        ensureFx(bg, "ADBE Slider Control", "AL Fixed Width");
        ensureFx(bg, "ADBE Dropdown Control", "AL Height Mode", ["Hug", "Fixed"]);
        ensureFx(bg, "ADBE Slider Control", "AL Fixed Height");
        ensureFx(bg, "ADBE Checkbox Control", "AL Reverse");
        ensureFx(bg, "ADBE Checkbox Control", "AL Stable Height");
        ensureFx(bg, "ADBE Slider Control", "AL Cap Height %");
        ensureFx(bg, "ADBE Layer Control", "AL Previous");
        ensureFx(bg, "ADBE Slider Control", "AL Margin");
        ensureFx(bg, "ADBE Dropdown Control", "AL Direction", ["Horizontal", "Vertical"]);
        if (getFx(bg, "AL Origin") === null) { ensureFx(bg, "ADBE Point Control", "AL Origin"); setFx(bg, "AL Origin", [0, 0]); }
        if (getFx(bg, "AL Row Gap") === null) { ensureFx(bg, "ADBE Slider Control", "AL Row Gap"); setFx(bg, "AL Row Gap", 12); }
        if (getFx(bg, "AL Wrap Width") === null) { ensureFx(bg, "ADBE Slider Control", "AL Wrap Width"); setFx(bg, "AL Wrap Width", 0); }
        if (getFx(bg, "AL Wrap Mode") === null) { ensureFx(bg, "ADBE Dropdown Control", "AL Wrap Mode", ["Auto", "Rows", "Columns", "Pixels"]); setFx(bg, "AL Wrap Mode", 1); }
        if (getFx(bg, "AL Wrap Count") === null) { ensureFx(bg, "ADBE Slider Control", "AL Wrap Count"); setFx(bg, "AL Wrap Count", 2); }
        if (getFx(bg, "AL Lock Layout") === null) {
            ensureFx(bg, "ADBE Checkbox Control", "AL Lock Layout");
            ensureFx(bg, "ADBE Slider Control", "AL Lock Frame");
            setFx(bg, "AL Lock Layout", 1);
            setFx(bg, "AL Lock Frame", currentFrame());
        }
        return fresh;
    }
    function currentFrame() {
        var c = app.project.activeItem;
        return (c && c instanceof CompItem) ? Math.round(c.time / c.frameDuration) : 0;
    }
    function lockAtCurrentFrame() {
        var comp = activeComp(); if (!comp) return;
        var gs = uniqueGroups(comp.selectedLayers);
        if (!gs.length) { alert("Select one or more auto layout groups."); return; }
        app.beginUndoGroup("Auto Layout: lock frame");
        for (var i = 0; i < gs.length; i++) {
            upgradeV1(comp, gs[i]);
            ensureBgEffects(gs[i]);
            setFx(gs[i], "AL Lock Layout", 1);
            setFx(gs[i], "AL Lock Frame", currentFrame());
            writeExpressions(comp, gs[i]);
        }
        app.endUndoGroup();
    }
    function setDefaults(bg) {
        setFx(bg, "AL Width Mode", 1);
        setFx(bg, "AL Fixed Width", 240);
        setFx(bg, "AL Height Mode", 1);
        setFx(bg, "AL Fixed Height", 64);
        setFx(bg, "AL Reverse", 0);
        setFx(bg, "AL Cap Height %", 70);
        setFx(bg, "AL Margin", 12);
        setFx(bg, "AL Direction", 1);
    }
    function applySettingsTo(bg, S) {
        if (Math.round(fxVal(bg, "AL Layout") || 1) !== 3) {   // a master stays in Rows
            if (S.layout === 3) {
                setLayoutWrap(bg);
                if (S.rowGap !== undefined) setFx(bg, "AL Row Gap", S.rowGap);
                if (S.wrapW !== undefined) setFx(bg, "AL Wrap Width", S.wrapW);
            } else setFx(bg, "AL Layout", S.layout);
            if (S.layout === 3) {
                ensureWrapControls(bg);
                if (S.wrapMode) setFx(bg, "AL Wrap Mode", S.wrapMode);
                if (S.wrapCount) setFx(bg, "AL Wrap Count", S.wrapCount);
            }
            if (S.rowGap !== undefined && getFx(bg, "AL Row Gap")) setFx(bg, "AL Row Gap", S.rowGap);
        }
        setFx(bg, "AL Align H", S.alignH);
        setFx(bg, "AL Align V", S.alignV);
        setFx(bg, "AL Padding H", S.padH);
        setFx(bg, "AL Padding V", S.padV);
        setFx(bg, "AL Gap", S.gap);
        setFx(bg, "AL Radius", S.radius);
        setFx(bg, "AL Stable Height", S.stable ? 1 : 0);
    }

    // v1 groups (text + icon roles) -> v2 (numbered items)
    function upgradeV1(comp, bg) {
        if (getFx(bg, "AL Layout") !== null) return;
        var oldAlign = fxVal(bg, "AL Align"), iconSide = fxVal(bg, "AL Icon Side");
        var kids = childrenOf(comp, bg);
        for (var i = 0; i < kids.length; i++) {
            var role = fxVal(kids[i], "AL Role");
            if (role !== null && getFx(kids[i], "AL Item") === null) {
                ensureFx(kids[i], "ADBE Slider Control", "AL Item");
                var iconFirst = iconSide !== 2;
                setFx(kids[i], "AL Item", role === 2 ? (iconFirst ? 1 : 2) : (iconFirst ? 2 : 1));
                removeFx(kids[i], "AL Role");
            }
        }
        ensureBgEffects(bg);
        setFx(bg, "AL Fixed Width", fxVal(bg, "AL Fixed Width") || 240);
        setFx(bg, "AL Fixed Height", 64);
        setFx(bg, "AL Cap Height %", fxVal(bg, "AL Cap Height %") || 70);
        setFx(bg, "AL Layout", 1);
        setFx(bg, "AL Align H", oldAlign || 1);
        setFx(bg, "AL Align V", 2);
        removeFx(bg, "AL Align"); removeFx(bg, "AL Icon Side"); removeFx(bg, "AL Min Height");
    }

    // Text items grow from the same side as the box: Left -> left-justified, Center -> centred,
    // Right -> right-justified. Otherwise a centre-justified text grows from its middle and its
    // Position keeps changing while you type.
    // Cap height + baseline of a text layer, measured with a capital "H" in its own font, size
    // and box (works for point AND paragraph text, any expression engine). Stored on the item
    // as "AL Cap Top" / "AL Cap H" so letters with descenders / ascenders never move the layout.
    function measureCap(L, t) {
        var st = L.property("ADBE Text Properties").property("ADBE Text Document");
        if (!st || st.numKeys > 0) return false;          // keyframed text: keep the font-size estimate
        var hadExpr = false;
        try { hadExpr = st.expressionEnabled && st.expression !== ""; } catch (e0) { }
        var orig = st.value;
        try {
            if (hadExpr) st.expressionEnabled = false;
            var d = st.value;
            d.text = "H";
            st.setValue(d);
            var r = L.sourceRectAtTime(t, false);
            st.setValue(orig);
            if (hadExpr) st.expressionEnabled = true;
            if (!(r.height > 0)) return false;
            ensureFx(L, "ADBE Slider Control", "AL Cap Top"); setFx(L, "AL Cap Top", r.top);
            ensureFx(L, "ADBE Slider Control", "AL Cap H"); setFx(L, "AL Cap H", r.height);
            return true;
        } catch (e) {
            try { st.setValue(orig); } catch (e1) { }
            try { if (hadExpr) st.expressionEnabled = true; } catch (e2) { }
            return false;
        }
    }

    function syncTextJustification(comp, bg) {
        var aH = Math.round(fxVal(bg, "AL Align H") || 1);
        var J = aH === 3 ? ParagraphJustification.RIGHT_JUSTIFY : (aH === 2 ? ParagraphJustification.CENTER_JUSTIFY : ParagraphJustification.LEFT_JUSTIFY);
        var kids = childrenOf(comp, bg);
        for (var i = 0; i < kids.length; i++) {
            if (!(kids[i] instanceof TextLayer)) continue;
            var st = kids[i].property("ADBE Text Properties").property("ADBE Text Document");
            try {
                if (st.numKeys === 0) {
                    var d = st.value;
                    if (d.justification !== J) { d.justification = J; st.setValue(d); }
                } else {
                    for (var k = 1; k <= st.numKeys; k++) {
                        var dk = st.keyValue(k);
                        if (dk.justification !== J) { dk.justification = J; st.setValueAtKey(k, dk); }
                    }
                }
            } catch (e) { }
            var tCap = (fxVal(bg, "AL Lock Layout") === 1) ? (fxVal(bg, "AL Lock Frame") || 0) * comp.frameDuration : comp.time;
            measureCap(kids[i], tCap);
        }
    }

    function writeExpressions(comp, bg) {
        syncTextJustification(comp, bg);
        var errs = [], i;
        var rect = findRect(bg);
        if (rect) {
            errs.push(setExpr(rect.property("ADBE Vector Rect Size"), EXPR.rectSize()));
            errs.push(setExpr(findRect(bg).property("ADBE Vector Rect Position"), EXPR.rectPos()));
            errs.push(setExpr(findRect(bg).property("ADBE Vector Rect Roundness"), EXPR.roundness()));
        }
        var kids = childrenOf(comp, bg);
        for (i = 0; i < kids.length; i++) {
            unseparate(kids[i]);
            errs.push(setExpr(kids[i].transform.position, EXPR.item()));
            errs.push(setExpr(kids[i].transform.scale, EXPR.itemScale()));
        }
        var strokes = [];
        (function walk(g) {
            for (var q = 1; q <= g.numProperties; q++) {
                var p = g.property(q);
                if (p.matchName === "ADBE Vector Graphic - Stroke") strokes.push(p);
                else if (p.matchName === "ADBE Vector Group") walk(p.property("ADBE Vectors Group"));
            }
        })(bg.property("ADBE Root Vectors Group"));
        for (i = 0; i < strokes.length; i++) {
            var sw = strokes[i].property("ADBE Vector Stroke Width");
            if (sw && sw.canSetExpression && (!sw.expression || sw.expression.indexOf(TAG) === 0)) errs.push(setExpr(sw, EXPR.strokeWidth()));
        }
        unseparate(bg);
        if (!isNested(bg)) errs.push(setExpr(bg.transform.position, EXPR.chain())); // nested: the master places it
        for (i = 0; i < errs.length; i++) if (errs[i]) return errs[i];
        return "";
    }

    function maxItem(comp, bg) {
        var kids = childrenOf(comp, bg), m = 0;
        for (var i = 0; i < kids.length; i++) m = Math.max(m, fxVal(kids[i], "AL Item") || 0);
        return m;
    }
    function attachItems(comp, bg, layers, startAt) {
        for (var i = 0; i < layers.length; i++) {
            var L = layers[i];
            snapshot(L, false);
            ensureFx(L, "ADBE Slider Control", "AL Item");
            setFx(L, "AL Item", startAt + i);
            ensureFx(L, "ADBE Point Control", "AL Nudge");
            setFx(L, "AL Nudge", [0, 0]);
            if (!L.parent || L.parent.index !== bg.index) {
                // keep the item's size on screen: parenting rescales it, and the item Scale expression
                // then divides by the box's Scale again, so set Scale for the final result instead
                var sp = L.transform.scale, keep = null, t0 = comp.time;
                try { if (sp.numKeys === 0) keep = compScale(L, t0); } catch (eK) { keep = null; }
                L.parent = bg;
                if (keep) {
                    try {
                        var up = bg.parent ? compScale(bg.parent, t0) : [1, 1];
                        var v = sp.value, nv = [keep[0] * 100 / (up[0] || 1), keep[1] * 100 / (up[1] || 1)];
                        if (v.length > 2) nv.push(v[2]);
                        sp.setValue(nv);
                    } catch (eS) { }
                }
            }
            if (L.index > bg.index) L.moveBefore(bg); // items above the background
        }
    }

    // layers that touch or overlap belong together (a pill = its shape + the text/icon on it)
    function clusters(layers, t) {
        var n = layers.length, par = [], b = [], i, j, TOL = 2;
        for (i = 0; i < n; i++) { par.push(i); b.push(compBounds(layers[i], t)); }
        function find(x) { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; }
        for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
            var A = b[i], B = b[j];
            if (A.l <= B.r + TOL && B.l <= A.r + TOL && A.t <= B.b + TOL && B.t <= A.b + TOL) par[find(i)] = find(j);
        }
        var map = {}, out = [];
        for (i = 0; i < n; i++) { var r = find(i); if (!map[r]) { map[r] = []; out.push(map[r]); } map[r].push(layers[i]); }
        return out;
    }
    // how many visible shapes (rect / ellipse / star / path) a shape layer draws
    function countDrawables(group) {
        var n = 0;
        for (var i = 1; i <= group.numProperties; i++) {
            var p = group.property(i);
            if (!p.enabled) continue;
            var m = p.matchName;
            if (m === "ADBE Vector Shape - Rect" || m === "ADBE Vector Shape - Ellipse" || m === "ADBE Vector Shape - Star" || m === "ADBE Vector Shape - Group") n++;
            else if (m === "ADBE Vector Group") n += countDrawables(p.property("ADBE Vectors Group"));
        }
        return n;
    }

    // The background is the shape layer that sits BEHIND the others: clearly bigger than any
    // single item and covering most of them. A name like "BG", "background", "box", "button",
    // "frame", "base" or "fundo" wins straight away (as long as it's under the items).
    function pickBackground(layers, t) {
        if (layers.length < 2) return null;
        var NAMED = /(^|[\s_\-.])(bg|background|box|button|btn|frame|base|fundo|container|pill)([\s_\-.\d]|$)/i;
        function ar(b) { return Math.max(0, b.r - b.l) * Math.max(0, b.b - b.t); }
        var i, named = null, namedA = -1, best = null, bestA = -1;
        for (i = 0; i < layers.length; i++) {
            if (!isShape(layers[i])) continue;
            var a = ar(compBounds(layers[i], t));
            if (NAMED.test(layers[i].name) && a > namedA) { namedA = a; named = layers[i]; }
            if (a > bestA) { bestA = a; best = layers[i]; }
        }
        var cand = named || best;
        if (!cand) return null;
        var others = [], maxOther = 0;
        for (i = 0; i < layers.length; i++) {
            if (layers[i] === cand) continue;
            others.push(layers[i]);
            if (!(layers[i] instanceof TextLayer)) maxOther = Math.max(maxOther, ar(compBounds(layers[i], t)));
        }
        var u = union(others, t), bb = compBounds(cand, t);
        var inter = { l: Math.max(u.l, bb.l), r: Math.min(u.r, bb.r), t: Math.max(u.t, bb.t), b: Math.min(u.b, bb.b) };
        var cover = ar(u) > 0 ? ar(inter) / ar(u) : ((u.l >= bb.l && u.r <= bb.r && u.t >= bb.t && u.b <= bb.b) ? 1 : 0);
        if (named) return cover >= 0.3 ? cand : null;
        return (cover >= 0.3 && ar(bb) >= maxOther * 1.2) ? cand : null;   // text may stick out over the pill's edge
    }

    // ======================================================================== actions
    function makeOrAdd(S) {
        var comp = activeComp(); if (!comp) return;
        var sel = comp.selectedLayers, t = comp.time, i;
        if (!sel.length) { alert("Select the layers to lay out (text, shapes, images... any mix)."); return; }

        var groups = [], loose = [], gSeen = {};
        for (i = 0; i < sel.length; i++) {
            var gi = groupOf(sel[i]);
            if (!gi || masterItemOf(sel[i])) { loose.push(sel[i]); continue; }   // a master's plain item can become a group
            if (!gSeen[gi.index]) { gSeen[gi.index] = true; groups.push(gi); }
        }
        rememberSlots(comp, loose);

        // a master + other groups and/or layers: everything goes into that master
        var mList = [], others = [];
        for (i = 0; i < groups.length; i++) {
            if (Math.round(fxVal(groups[i], "AL Layout") || 1) === 3 && !isNested(groups[i])) mList.push(groups[i]); else others.push(groups[i]);
        }
        if (mList.length === 1 && (others.length || loose.length)) {
            var nestedInIt = true;
            for (i = 0; i < others.length; i++) if (!(others[i].parent === mList[0])) nestedInIt = false;
            if (!(nestedInIt && !loose.length)) {   // (only its own pills selected = just update it, below)
                app.beginUndoGroup("Auto Layout: add to master");
                var e2 = "";
                try { e2 = addToMaster(comp, mList[0], others.concat(buildUnits(comp, loose.length > 1 ? clusters(loose, t) : (loose.length ? [loose] : []), S, t)), t); }
                finally { app.endUndoGroup(); }
                if (e2) alert("Done, but an expression reported:\n" + e2);
                return;
            }
        }
        if (groups.length > 1 && loose.length) { alert("To add layers, select only ONE existing group plus the new layers.\nTo add to a master, select the master plus the new layers or pills."); return; }

        app.beginUndoGroup("Auto Layout");
        var err = "";
        try {
            if (!loose.length) { // repair / upgrade selected groups, keep their settings
                for (i = 0; i < groups.length; i++) {
                    var before = canMove(groups[i]) ? boxCenter(groups[i], t) : null;
                    upgradeV1(comp, groups[i]);
                    if (ensureBgEffects(groups[i])) { setDefaults(groups[i]); applySettingsTo(groups[i], S); }
                    err = writeExpressions(comp, groups[i]) || err;
                    keepPlace(groups[i], t, before);
                }
            } else if (groups.length === 1) { // add to group
                var g = groups[0];
                upgradeV1(comp, g);
                ensureBgEffects(g);
                var lay = Math.round(fxVal(g, "AL Layout") || 1), vert = lay === 2;
                if (lay === 3) addToMaster(comp, g, buildUnits(comp, clusters(loose, t), S, t), t);   // master: loose layers become pills, at the end
                else {
                    var all = sortByAxis(itemsInOrder(comp, g).concat(loose), vert, t);   // order = where everything sits on screen
                    attachItems(comp, g, loose, maxItem(comp, g) + 1);
                    for (i = 0; i < all.length; i++) setFx(all[i], "AL Item", i + 1);
                }
                err = writeExpressions(comp, g);
            } else {
                lastPreset = null;
                var cl = loose.length > 1 ? clusters(loose, t) : [loose], multi = false;
                for (i = 0; i < cl.length; i++) if (cl[i].length > 1) multi = true;
                if (cl.length <= 1 || !multi) {               // one group (separate layers that don't touch: one group, as before)
                    LAST_BG = null;
                    err = createGroup(comp, loose, S, t);
                    err = reslot(comp, LAST_BG) || err;
                    if (LAST_BG) { for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false; LAST_BG.selected = true; }
                } else { // separate pills: a group for each (Nest groups in a master puts them in a master)
                    var units = buildUnits(comp, cl, S, t);
                    for (i = 0; i < units.length; i++) err = reslot(comp, units[i]) || err;
                    for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
                    for (i = 0; i < units.length; i++) units[i].selected = true;
                }
                if (lastPreset) showPreset(lastPreset);
            }
        } finally {
            app.endUndoGroup();
        }
        if (err) alert("Done, but an expression reported:\n" + err);
    }

    var PANEL_ANIM = null, CG_SEQ = 0;   // answers from the panel's animation dialog, in the order groups are made
    var LAST_BG = null, ANIM_ALL = null, BATCH_LEFT = 0, BATCH_CANCEL = false;   // batch: one animation answer for every group
    function createGroup(comp, layers, S, t) {
        var bg = S.bgMode === 0 ? pickBackground(layers, t) : null;
        var items = [], i;
        for (i = 0; i < layers.length; i++) if (layers[i] !== bg) items.push(layers[i]);
        if (!items.length) { alert("Select at least one layer to lay out inside the box."); return ""; }
        items = sortByAxis(items, S.layout === 2, t);

        // existing Position animation on the items?
        var anims = [];
        for (i = 0; i < items.length; i++) {
            var cap = capturePos(items[i], t);
            if (cap) anims.push({ L: items[i], keys: cap });
        }
        var bgKeys = bg ? capturePos(bg, t) : null;
        var animChoice = null; // { src: keys } -> move to group
        if (anims.length) {
            var seq = CG_SEQ++, pa = PANEL_ANIM, pick = null;
            if (pa && pa.answers && pa.answers[seq]) pick = pa.answers[seq];
            else if (pa && pa.all) pick = pa.all;
            if (pick) {
                var srcA = anims[0];
                for (var ai = 0; ai < anims.length; ai++) if (pick.src && anims[ai].L.name === pick.src) srcA = anims[ai];
                animChoice = pick.move ? { move: true, src: srcA.keys } : { move: false };
            } else if (ANIM_ALL) animChoice = ANIM_ALL.move ? { move: true, src: anims[0].keys } : { move: false };
            else {
                var ans = askAnimation(anims, bgKeys, BATCH_LEFT);
                if (ans === null) { BATCH_CANCEL = true; return ""; } // cancelled
                animChoice = ans;
                if (ans.all) ANIM_ALL = { move: ans.move };
            }
        }

        var u = bg ? compBounds(bg, t) : union(items, t);
        var desired = [(u.l + u.r) / 2, (u.t + u.b) / 2];

        // the background's rectangle animates its Size (e.g. circle -> pill)?
        var boxAnim = bg ? readBoxAnimation(bg) : null;
        var tM = boxAnim ? boxAnim.tEnd : t; // measure the design where the box animation ends

        // "Use background as preset": read the design that's already there (size, gap, radius)
        var preset = (bg && S.usePreset) ? measurePreset(bg, items, S.layout === 2, tM) : null;
        var before = [];
        if (preset) for (i = 0; i < items.length; i++) { var b0 = compBounds(items[i], t); before.push([(b0.l + b0.r) / 2, (b0.t + b0.b) / 2]); }

        if (bg) snapshot(bg, false);
        for (i = 0; i < items.length; i++) snapshot(items[i], false);
        var herBox = null, madeBg = false;
        if (!bg) {
            madeBg = true;
            bg = comp.layers.addShape();
            bg.name = (items.length === 1 ? items[0].name : "Auto Layout") + " BG";
            snapshot(bg, true);
            addBox(bg, [0.18, 0.42, 1, 1], S.visible);
        } else {
            var root0 = bg.property("ADBE Root Vectors Group"), alBox = root0.property("AL Box");
            if (alBox) { // made by Auto Layout before: keep that box, hide anything else
                for (i = 1; i <= root0.numProperties; i++) if (root0.property(i).name !== "AL Box") root0.property(i).enabled = false;
                alBox.enabled = true;
            }
            var rect = findRect(bg);
            if (rect && !alBox && countDrawables(root0) !== 1) rect = null;   // several shapes in one layer: one clean box instead
            herBox = rect ? rectInLayer(rect, tM) : layerBoxInLayer(bg, tM);
            if (rect) resetGroupTransforms(rect);
            else { // e.g. a path from Figma, or several shapes: hide them, add one rectangle with the same fill colour
                var root = bg.property("ADBE Root Vectors Group");
                var fill = findByMatch(root, "ADBE Vector Graphic - Fill");
                var col = fill ? fill.property("ADBE Vector Fill Color").value : [0.18, 0.42, 1, 1];
                for (i = 1; i <= root.numProperties; i++) root.property(i).enabled = false;
                addBox(bg, col, true);
            }
            if (preset && herBox) { preset.w = herBox.w; preset.h = herBox.h; } // the rectangle itself, not the whole layer
        }
        // background goes right below the lowest item
        var lowest = items[0];
        for (i = 1; i < items.length; i++) if (items[i].index > lowest.index) lowest = items[i];
        if (bg.index < lowest.index) bg.moveAfter(lowest);

        ensureBgEffects(bg);
        setDefaults(bg);
        applySettingsTo(bg, S);
        attachItems(comp, bg, items, 1);
        var err = writeExpressions(comp, bg);
        if (boxAnim) { // grow from the same side as the original animation, measure at its end
            setFx(bg, "AL Align H", boxAnim.alignH);
            setFx(bg, "AL Align V", boxAnim.alignV);
            setFx(bg, "AL Lock Layout", 1);
            setFx(bg, "AL Lock Frame", Math.round(boxAnim.tEnd / comp.frameDuration));
            syncTextJustification(comp, bg);
        }
        if (preset) applyPreset(bg, preset, S, tM);

        // your own background: put the box exactly where your rectangle is, via AL Origin
        if (herBox) {
            var szE = findRect(bg).property("ADBE Vector Rect Size").valueAtTime(tM, false);
            var aHv = Math.round(fxVal(bg, "AL Align H") || 2), aVv = Math.round(fxVal(bg, "AL Align V") || 2);
            var oXv = aHv === 1 ? szE[0] / 2 : (aHv === 3 ? -szE[0] / 2 : 0);
            var oYv = aVv === 1 ? szE[1] / 2 : (aVv === 3 ? -szE[1] / 2 : 0);
            var anc = bg.transform.anchorPoint.valueAtTime(tM, false);
            setFx(bg, "AL Origin", [herBox.c[0] - oXv - anc[0], herBox.c[1] - oYv - anc[1]]);
        }
        // a box we created: move that new layer to where the items were
        if (madeBg && !bg.parent && bg.transform.position.numKeys === 0) {
            var r = findRect(bg);
            var rp = r.property("ADBE Vector Rect Position").valueAtTime(t, false);
            var bp = bg.transform.position.valueAtTime(t, false);
            var an = bg.transform.anchorPoint.valueAtTime(t, false);
            var sc = bg.transform.scale.valueAtTime(t, false);
            var cur = [bp[0] + (rp[0] - an[0]) * sc[0] / 100, bp[1] + (rp[1] - an[1]) * sc[1] / 100];
            var v = bg.transform.position.value.slice(0);
            v[0] += desired[0] - cur[0]; v[1] += desired[1] - cur[1];
            bg.transform.position.setValue(v);
        }

        // keep everything exactly where it was: store the difference as each item's "AL Nudge"
        if (preset) {
            var f = compScale(bg, t);
            for (i = 0; i < items.length; i++) {
                var b1 = compBounds(items[i], t);
                var d = [before[i][0] - (b1.l + b1.r) / 2, before[i][1] - (b1.t + b1.b) / 2];
                var own = bg.transform.scale.valueAtTime(t, false); // nudge is in screen px of the bg (its parents divided out)
                if (Math.abs(d[0]) > 0.05 || Math.abs(d[1]) > 0.05)
                    setFx(items[i], "AL Nudge", [d[0] * (own[0] / 100) / f[0], d[1] * (own[1] / 100) / f[1]]);
            }
        }

        // move the animation to the group handle
        if (animChoice && animChoice.move) {
            var src = animChoice.src;
            if (!bgKeys) writePosKeys(bg.transform.position, src, bg.transform.position.value);
            var ref = bgKeys || src;
            for (i = 0; i < anims.length; i++) {
                if (sameMotion(anims[i].keys, ref)) {
                    var pp = anims[i].L.transform.position, keep = pp.valueAtTime(t, true);
                    for (var kk = pp.numKeys; kk >= 1; kk--) pp.removeKey(kk);
                    pp.setValue(keep);
                }
            }
        }
        for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        bg.selected = true;
        LAST_BG = bg;
        return err;
    }

    // ---------------------------------------------------------------- position animation helpers
    function capturePos(L, t) {
        var p = L.transform.position;
        try {
            if (p.dimensionsSeparated && (L.transform.xPosition.numKeys || L.transform.yPosition.numKeys)) p.dimensionsSeparated = false;
        } catch (e) { }
        if (p.dimensionsSeparated || p.numKeys === 0) return null;
        var ref = p.valueAtTime(t, true), out = [];
        for (var k = 1; k <= p.numKeys; k++) {
            var v = p.keyValue(k), d = [];
            for (var c = 0; c < v.length; c++) d.push(v[c] - (ref[c] || 0));
            var key = {
                t: p.keyTime(k), d: d,
                inT: p.keyInInterpolationType(k), outT: p.keyOutInterpolationType(k),
                inE: p.keyInTemporalEase(k), outE: p.keyOutTemporalEase(k),
                tc: p.keyTemporalContinuous(k), tab: p.keyTemporalAutoBezier(k)
            };
            try {
                key.inS = p.keyInSpatialTangent(k); key.outS = p.keyOutSpatialTangent(k);
                key.sc = p.keySpatialContinuous(k); key.sab = p.keySpatialAutoBezier(k); key.rov = p.keyRoving(k);
            } catch (e2) { }
            out.push(key);
        }
        return out;
    }
    function sameMotion(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        for (var k = 0; k < a.length; k++) {
            if (Math.abs(a[k].t - b[k].t) > 0.0005) return false;
            for (var c = 0; c < 2; c++) if (Math.abs((a[k].d[c] || 0) - (b[k].d[c] || 0)) > 0.5) return false;
        }
        return true;
    }
    function writePosKeys(p, keys, base) {
        for (var r = p.numKeys; r >= 1; r--) p.removeKey(r);
        var k, ix;
        for (k = 0; k < keys.length; k++) {
            var K = keys[k], v = base.slice(0);
            for (var c = 0; c < v.length; c++) v[c] += (K.d[c] || 0);
            ix = p.addKey(K.t);
            p.setValueAtKey(ix, v);
            try { p.setInterpolationTypeAtKey(ix, K.inT, K.outT); } catch (e1) { }
            try {
                p.setTemporalContinuousAtKey(ix, K.tc);
                p.setTemporalAutoBezierAtKey(ix, K.tab);
                if (!K.tab && (K.inT === KeyframeInterpolationType.BEZIER || K.outT === KeyframeInterpolationType.BEZIER)) p.setTemporalEaseAtKey(ix, K.inE, K.outE);
            } catch (e2) { }
            try {
                if (K.inS) {
                    p.setSpatialContinuousAtKey(ix, K.sc);
                    p.setSpatialAutoBezierAtKey(ix, K.sab);
                    p.setSpatialTangentsAtKey(ix, fit(K.inS, v.length), fit(K.outS, v.length));
                }
            } catch (e3) { }
        }
        for (k = 0; k < keys.length; k++) {
            try { if (keys[k].rov) p.setRovingAtKey(p.nearestKeyIndex(keys[k].t), true); } catch (e4) { }
        }
    }
    function fit(arr, n) { var o = []; for (var i = 0; i < n; i++) o.push(arr[i] || 0); return o; }

    // returns null (cancel), { move: false } or { move: true, src: keys }
    function askAnimation(anims, bgKeys, others) {
        var allSame = true, i;
        for (i = 1; i < anims.length; i++) if (!sameMotion(anims[i].keys, anims[0].keys)) { allSame = false; break; }
        var d = new Window("dialog", "Auto Layout - existing animation");
        d.alignChildren = ["fill", "top"];
        var list = "";
        for (i = 0; i < anims.length; i++) list += (i ? ", " : "") + anims[i].L.name + " (" + anims[i].keys.length + " keys)";
        d.add("statictext", undefined, "These layers already have Position animation:", { multiline: true });
        var st = d.add("statictext", undefined, list, { multiline: true });
        st.preferredSize.width = 380;
        if (bgKeys) d.add("statictext", undefined, "The background already has Position animation too.", { multiline: true });
        else if (!allSame) d.add("statictext", undefined, "Their animations are different from each other.", { multiline: true });

        var rbMove = d.add("radiobutton", undefined, "Move it to the group: the whole group moves together");
        var g = d.add("group");
        g.margins = [20, 0, 0, 0];
        g.add("statictext", undefined, "Use the animation of:");
        var names = [];
        for (i = 0; i < anims.length; i++) names.push(anims[i].L.name);
        var dd = g.add("dropdownlist", undefined, names);
        dd.selection = 0;
        if (bgKeys) { g.enabled = false; rbMove.text = "Use the background's animation for the whole group"; }
        var note = d.add("statictext", undefined, "Layers with exactly the same motion lose their own keys (the group carries them). Layers with a different motion keep theirs on top.", { multiline: true });
        note.preferredSize.width = 380;
        var rbKeep = d.add("radiobutton", undefined, "Keep it on each layer (plays as an offset inside the layout)");
        rbMove.value = true;
        rbMove.onClick = function () { g.enabled = !bgKeys; };
        rbKeep.onClick = function () { g.enabled = false; };
        var cbAll = null;
        if (others > 0) {
            cbAll = d.add("checkbox", undefined, "Apply this choice to the other " + others + " group" + (others === 1 ? "" : "s") + " (don't ask again)");
            cbAll.value = true;
        }
        var gb = d.add("group");
        gb.alignment = "right";
        gb.add("button", undefined, others > 0 ? "Cancel all" : "Cancel", { name: "cancel" });
        gb.add("button", undefined, "OK", { name: "ok" });
        if (d.show() !== 1) return null;
        var all = !!(cbAll && cbAll.value);
        if (rbKeep.value) return { move: false, all: all };
        return { move: true, src: anims[dd.selection ? dd.selection.index : 0].keys, all: all };
    }

    // keep a group's box where it is on screen while its settings / expressions change
    // the point that stays put while a group's size changes: the side its alignment points to
    // (Left/Top master: its top-left corner; centred pill: its centre)
    function boxRefAt(bg, t, h, v) {
        var b = compBounds(bg, t);
        return [h === 1 ? b.l : (h === 3 ? b.r : (b.l + b.r) / 2), v === 1 ? b.t : (v === 3 ? b.b : (b.t + b.b) / 2), h, v];
    }
    function boxCenter(bg, t) {
        return boxRefAt(bg, t, Math.round(fxVal(bg, "AL Align H") || 2), Math.round(fxVal(bg, "AL Align V") || 2));
    }
    function canMove(bg) {
        var prev = fxVal(bg, "AL Previous");
        return !bg.parent && bg.transform.position.numKeys === 0 && !prev;
    }
    function keepPlace(bg, t, before) {
        if (!before || !canMove(bg)) return;
        var after = before.length > 2 ? boxRefAt(bg, t, before[2], before[3]) : boxCenter(bg, t), dx = before[0] - after[0], dy = before[1] - after[1];
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
        var v = bg.transform.position.value.slice(0);
        v[0] += dx; v[1] += dy;
        bg.transform.position.setValue(v);
    }

    // measure the existing background + items before anything moves (values in the bg's own units)
    // the rectangle's centre and size in the layer's own space (through its group transforms)
    function rectInLayer(rect, t) {
        var p = rect.property("ADBE Vector Rect Position").valueAtTime(t, true);
        var sz = rect.property("ADBE Vector Rect Size").valueAtTime(t, true);
        var pt = [p[0], p[1]], k = [1, 1], g = rect.parentProperty;
        while (g && g.matchName !== "ADBE Root Vectors Group") {
            if (g.matchName === "ADBE Vector Group") {
                var tr = g.property("ADBE Vector Transform Group");
                var gp = tr.property("ADBE Vector Position").valueAtTime(t, false);
                var ga = tr.property("ADBE Vector Anchor").valueAtTime(t, false);
                var gs = tr.property("ADBE Vector Scale").valueAtTime(t, false);
                pt = [gp[0] + (pt[0] - ga[0]) * gs[0] / 100, gp[1] + (pt[1] - ga[1]) * gs[1] / 100];
                k = [k[0] * gs[0] / 100, k[1] * gs[1] / 100];
            }
            g = g.parentProperty;
        }
        return { c: pt, w: Math.abs(sz[0] * k[0]), h: Math.abs(sz[1] * k[1]) };
    }
    function layerBoxInLayer(L, t) {
        var r = L.sourceRectAtTime(t, false);
        return { c: [r.left + r.width / 2, r.top + r.height / 2], w: r.width, h: r.height };
    }

    // Size keyframes on the background's rectangle: when does the animation end, and which
    // edge stays put (that's the side the box grows from)?
    function readBoxAnimation(bg) {
        var rect = findRect(bg);
        if (!rect) return null;
        var sz = rect.property("ADBE Vector Rect Size"), ps = rect.property("ADBE Vector Rect Position");
        if (!sz || sz.numKeys < 2) return null;
        var t0 = sz.keyTime(1), t1 = sz.keyTime(sz.numKeys);
        var s0 = sz.valueAtTime(t0, true), s1 = sz.valueAtTime(t1, true);
        var p0 = ps.valueAtTime(t0, true), p1 = ps.valueAtTime(t1, true);
        function side(c0, w0, c1, w1) {
            var lo = Math.abs((c0 - w0 / 2) - (c1 - w1 / 2)), hi = Math.abs((c0 + w0 / 2) - (c1 + w1 / 2));
            if (Math.abs(w1 - w0) < 0.5) return 2;   // this direction doesn't animate
            if (lo < hi * 0.5) return 1;             // left / top edge fixed
            if (hi < lo * 0.5) return 3;             // right / bottom edge fixed
            return 2;                                // grows from the centre
        }
        return {
            tStart: t0, tEnd: t1,
            alignH: side(p0[0], s0[0], p1[0], s1[0]),
            alignV: side(p0[1], s0[1], p1[1], s1[1])
        };
    }

    function measurePreset(bg, items, vertical, t) {
        var bb = compBounds(bg, t), sc = bg.transform.scale.valueAtTime(t, false);
        var sx = Math.abs(sc[0]) / 100 || 1, sy = Math.abs(sc[1]) / 100 || 1;
        var gaps = [], i;
        for (i = 0; i < items.length - 1; i++) {
            var a = compBounds(items[i], t), b = compBounds(items[i + 1], t);
            gaps.push(vertical ? (b.t - a.b) / sy : (b.l - a.r) / sx);
        }
        var gap = null;
        if (gaps.length) {
            var sum = 0;
            for (i = 0; i < gaps.length; i++) sum += gaps[i];
            gap = sum / gaps.length;
            if (gap < 0.5) gap = null; // overlapping items: use the panel's Gap instead
        }
        var radius = null, rect = findRect(bg);
        if (rect) {
            try { radius = rect.property("ADBE Vector Rect Roundness").valueAtTime(t, false); } catch (e) { radius = null; }
        }
        return { w: (bb.r - bb.l) / sx, h: (bb.b - bb.t) / sy, gap: gap, radius: radius };
    }
    // set Gap / Radius / Padding so the group reproduces the measured background exactly
    var lastPreset = null;
    function applyPreset(bg, P, S, t) {
        var gap = P.gap !== null ? Math.round(P.gap * 10) / 10 : S.gap;
        setFx(bg, "AL Gap", gap);
        var rect = findRect(bg);
        var sz = rect.property("ADBE Vector Rect Size").valueAtTime(t, false);
        var px = fxVal(bg, "AL Padding H"), py = fxVal(bg, "AL Padding V");
        var cw = sz[0] - 2 * px, ch = sz[1] - 2 * py;
        var padH = Math.max(0, Math.round((P.w - cw) / 2 * 10) / 10);
        var padV = Math.max(0, Math.round((P.h - ch) / 2 * 10) / 10);
        setFx(bg, "AL Padding H", padH);
        setFx(bg, "AL Padding V", padV);
        var radius = S.radius;
        if (P.radius !== null) radius = (P.radius >= Math.min(P.w, P.h) / 2 - 0.5) ? 999 : Math.round(P.radius * 10) / 10; // pill stays a pill
        setFx(bg, "AL Radius", radius);
        lastPreset = { padH: padH, padV: padV, gap: gap, radius: radius };
    }

    function applySettings(S) {
        var comp = activeComp(); if (!comp) return;
        var gs = uniqueGroups(comp.selectedLayers);
        if (!gs.length) { alert("Select one or more auto layout groups."); return; }
        app.beginUndoGroup("Auto Layout: apply settings");
        for (var i = 0; i < gs.length; i++) {
            var before = canMove(gs[i]) ? boxCenter(gs[i], comp.time) : null;
            upgradeV1(comp, gs[i]);
            if (ensureBgEffects(gs[i])) setDefaults(gs[i]);
            applySettingsTo(gs[i], S);
            syncTextJustification(comp, gs[i]);
            keepPlace(gs[i], comp.time, before);
        }
        app.endUndoGroup();
    }

    function snapToLayout() {
        var comp = activeComp(); if (!comp) return;
        var gs = uniqueGroups(comp.selectedLayers), n = 0;
        if (!gs.length) { alert("Select one or more auto layout groups."); return; }
        app.beginUndoGroup("Auto Layout: snap to layout");
        for (var i = 0; i < gs.length; i++) {
            var kids = childrenOf(comp, gs[i]);
            for (var k = 0; k < kids.length; k++) if (getFx(kids[k], "AL Nudge")) { setFx(kids[k], "AL Nudge", [0, 0]); n++; }
        }
        app.endUndoGroup();
    }

    // take a nested group out of its master: bake only what the master drove (position / scale)
    function releaseNestedItem(L, t) {
        var props = [L.transform.position, L.transform.scale];
        for (var i = 0; i < props.length; i++) {
            var p = props[i];
            try {
                if (p.expression && p.expression.indexOf(TAG) === 0) {
                    var v = p.valueAtTime(t, false);
                    p.expression = "";
                    if (p.numKeys === 0) p.setValue(v);
                }
            } catch (e) { }
        }
        removeFx(L, "AL Item"); removeFx(L, "AL Nudge"); removeFx(L, "AL Break");
        try { setExpr(L.transform.position, EXPR.chain()); } catch (e2) { }
    }


    // ---------------------------------------------------------------- original design (for Release)
    // The first time Auto Layout touches a layer it notes how the layer looked in its Comment field,
    // so Release can put it back exactly. Layers the panel created are marked 'made' (Release deletes them).
    var SNAP = "BKAL:";
    function readSnap(L) {
        try { var c = L.comment; if (c && c.indexOf(SNAP) === 0) return eval("(" + c.substr(SNAP.length) + ")"); } catch (e) { }
        return null;
    }
    function plainVal(p) {   // a property's own value, if Auto Layout doesn't drive it yet
        try { if (p.numKeys === 0 && !(p.expressionEnabled && p.expression && p.expression.indexOf(TAG) === 0)) return p.value; } catch (e) { }
        return null;
    }
    function snapshot(L, made) {
        return;   // not used: Release keeps the design as it is
        try { if (readSnap(L)) return; if (L.comment && L.comment !== "") return; } catch (e0) { return; }   // keep a comment of yours
        var o = { v: 1, made: !!made }, tr = L.transform, i;
        try { if (L.parent) o.par = L.parent.name; } catch (eP) { }
        o.idx = L.index;
        try { if (!tr.position.dimensionsSeparated) o.pos = plainVal(tr.position); } catch (e1) { }
        o.scale = plainVal(tr.scale); o.anchor = plainVal(tr.anchorPoint);
        if (L instanceof TextLayer) { try { o.just = L.property("ADBE Text Properties").property("ADBE Text Document").value.justification; } catch (e2) { } }
        if (L instanceof ShapeLayer && !made) {
            var root = L.property("ADBE Root Vectors Group"); o.groups = [];
            for (i = 1; i <= root.numProperties; i++) {
                var g = root.property(i), gt = null;
                if (g.matchName === "ADBE Vector Group") {
                    var T = g.property("ADBE Vector Transform Group");
                    gt = { p: plainVal(T.property("ADBE Vector Position")), a: plainVal(T.property("ADBE Vector Anchor")), s: plainVal(T.property("ADBE Vector Scale")), r: plainVal(T.property("ADBE Vector Rotation")) };
                }
                o.groups.push({ n: g.name, on: g.enabled, t: gt });
            }
            var R = findRect(L);
            if (R) o.rect = { size: plainVal(R.property("ADBE Vector Rect Size")), pos: plainVal(R.property("ADBE Vector Rect Position")), round: plainVal(R.property("ADBE Vector Rect Roundness")) };
        }
        try { L.comment = SNAP + str(o); } catch (e3) { }
    }

    // ---------------------------------------------------------------- nest groups in a master
    // Select 2+ groups (e.g. pills) - or the pills' shapes + texts. A master group is made around
    // them in Rows layout, keeping the current rows, gap and row spacing exactly. Changing a
    // pill's text pushes only the pills after it in its row.
    // ---------------------------------------------------------------- a plain item of a master can become a group in its slot
    function isMasterBg(g) { return !!g && Math.round(fxVal(g, "AL Layout") || 1) === 3; }
    // a pure layout container: a master, or a group whose Auto Layout box is invisible (no visible design of its own)
    function isContainer(g) {
        if (!g) return false;
        if (isMasterBg(g)) return true;
        try {
            var box = g.property("ADBE Root Vectors Group").property("AL Box");
            if (!box) return false;
            var fill = findByMatch(box.property("ADBE Vectors Group"), "ADBE Vector Graphic - Fill");
            return !fill;   // findByMatch skips disabled fills: no enabled fill = invisible box
        } catch (e) { return false; }
    }
    // an item of a container (not a pill's text) can become a group in its slot
    function masterItemOf(L) { var g = groupOf(L); return (g && g !== L && isContainer(g)) ? g : null; }
    var SLOTS = [];   // [{L, m, order:[layers], rows:[bool]}] remembered before grouping
    function rememberSlots(comp, layers) {
        SLOTS = [];
        for (var i = 0; i < layers.length; i++) {
            var m = masterItemOf(layers[i]); if (!m) continue;
            var ord = itemsInOrder(comp, m), rows = [];
            for (var k = 0; k < ord.length; k++) rows.push(!!(getFx(ord[k], "AL Break") && fxVal(ord[k], "AL Break")));
            SLOTS.push({ L: layers[i], m: m, order: ord, rows: rows });
        }
    }
    // a new group made from a master's item goes back into the master, where that item was
    function reslot(comp, bg) {
        if (!bg) return "";
        for (var s = 0; s < SLOTS.length; s++) {
            var sl = SLOTS[s];
            if (!(sl.L === bg || (sl.L.parent && sl.L.parent === bg))) continue;
            var m = sl.m, ord = sl.order.slice(0), i, j;
            for (i = 0; i < ord.length; i++) if (ord[i] === sl.L) ord[i] = bg;
            var seen = [], clean = [];                       // drop items that moved inside the new group
            for (i = 0; i < ord.length; i++) {
                var keep = ord[i] === bg || (ord[i].parent === m);
                for (j = 0; j < seen.length; j++) if (seen[j] === ord[i]) keep = false;
                if (keep) { clean.push({ L: ord[i], row: sl.rows[i] }); seen.push(ord[i]); }
            }
            if (bg.parent !== m) { setFx(bg, "AL Previous", 0); attachItems(comp, m, [bg], 1); }
            if (sl.L !== bg && getFx(sl.L, "AL Break")) removeFx(sl.L, "AL Break");   // the old item is a normal item of its group now
            for (i = 0; i < clean.length; i++) {
                setFx(clean[i].L, "AL Item", i + 1);
                if (clean[i].row) { ensureFx(clean[i].L, "ADBE Checkbox Control", "AL Break"); setFx(clean[i].L, "AL Break", 1); }
                else if (getFx(clean[i].L, "AL Break")) setFx(clean[i].L, "AL Break", 0);
            }
            var lowest = m;                                  // the master stays under every pill
            var kids = childrenOf(comp, m);
            for (i = 0; i < kids.length; i++) {
                if (kids[i].index > lowest.index) lowest = kids[i];
                var kk = childrenOf(comp, kids[i]);
                for (j = 0; j < kk.length; j++) if (kk[j].index > lowest.index) lowest = kk[j];
            }
            if (lowest !== m) m.moveAfter(lowest);
            SLOTS.splice(s, 1);
            return writeExpressions(comp, m);
        }
        return "";
    }
    // put groups (or single layers) into an existing master, after its last pill
    function addToMaster(comp, m, units, t) {
        var add = [], i;
        for (i = 0; i < units.length; i++) if (units[i] && units[i] !== m && !(units[i].parent && units[i].parent === m && isItem(units[i]))) add.push(units[i]);
        if (!add.length) return "";
        for (i = 0; i < add.length; i++) setFx(add[i], "AL Previous", 0);   // they no longer chain on their own
        attachItems(comp, m, add, maxItem(comp, m) + 1);
        var lowest = m;                                                       // the master stays under every pill
        for (i = 0; i < add.length; i++) {
            if (add[i].index > lowest.index) lowest = add[i];
            var kk = childrenOf(comp, add[i]);
            for (var j = 0; j < kk.length; j++) if (kk[j].index > lowest.index) lowest = kk[j];
        }
        if (lowest !== m) m.moveAfter(lowest);
        var err = writeExpressions(comp, m);
        for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        m.selected = true;
        return err;
    }
    // one group per cluster of 2+ layers; a lone layer stays as it is
    function buildUnits(comp, cl, S, t) {
        var units = [], i, left = 0;
        for (i = 0; i < cl.length; i++) if (cl[i].length > 1) left++;
        ANIM_ALL = null; BATCH_CANCEL = false;
        try {
            for (i = 0; i < cl.length; i++) {
                if (cl[i].length === 1) { units.push(cl[i][0]); continue; }
                left--; BATCH_LEFT = left;
                LAST_BG = null;
                createGroup(comp, cl[i], S, t);
                if (BATCH_CANCEL) break;
                if (LAST_BG) units.push(LAST_BG);
            }
        } finally { ANIM_ALL = null; BATCH_LEFT = 0; }
        return units;
    }
    function nestGroups(S) {
        var comp = activeComp(); if (!comp) return;
        var t = comp.time, i;
        var sel = comp.selectedLayers, loose = [], units = [];
        for (i = 0; i < sel.length; i++) if (!groupOf(sel[i])) loose.push(sel[i]);
        var gs = uniqueGroups(sel);
        app.beginUndoGroup("Auto Layout: nest groups");
        var err = "";
        try {
            for (i = 0; i < gs.length; i++) units.push(gs[i]);
            if (loose.length) { // pills that aren't groups yet: layers that overlap become one group
                var made = buildUnits(comp, clusters(loose, t), S, t);
                for (i = 0; i < made.length; i++) units.push(made[i]);
                if (BATCH_CANCEL) return;
            }
            var masters = [];
            for (i = 0; i < gs.length; i++) if (Math.round(fxVal(gs[i], "AL Layout") || 1) === 3 && !isNested(gs[i])) masters.push(gs[i]);
            // 2+ masters (or a master that holds masters): merge them into ONE master with all their pills
            var flat = [], outers = [], j;
            for (i = 0; i < masters.length; i++) {
                var subsM = [], km = itemsInOrder(comp, masters[i]);
                for (j = 0; j < km.length; j++) if (isBg(km[j]) && isMasterBg(km[j])) subsM.push(km[j]);
                if (subsM.length) { outers.push(masters[i]); for (j = 0; j < subsM.length; j++) flat.push(subsM[j]); }
                else flat.push(masters[i]);
            }
            if (flat.length >= 2) {
                err = mergeMasters(comp, flat, outers, units, masters, S, t);
                return;
            }
            if (masters.length === 1) { // an existing master is selected: the rest goes into it
                err = addToMaster(comp, masters[0], units, t);
                return;
            }
            if (units.length < 2) {
                alert("Select 2 or more pills (their shapes + texts) or auto layout groups to nest them in a master group.\nTo add to an existing master, select the master plus the new pills.");
                return;
            }
            err = nestUnits(comp, units, S, t);
        } finally { app.endUndoGroup(); }
        if (err) alert("Master group made, but an expression reported:\n" + err);
    }
    // merge masters into one: their pills come out (staying where they are), the old masters go,
    // and one new master is made around everything, keeping the rows and spacing you see
    function mergeMasters(comp, flat, outers, units, selMasters, S, t) {
        var pills = [], i, j;
        for (i = 0; i < flat.length; i++) {
            var ord = itemsInOrder(comp, flat[i]);
            for (j = 0; j < ord.length; j++) pills.push(ord[j]);
        }
        for (i = 0; i < pills.length; i++) {                 // out of their masters, exactly where they are
            releaseNestedItem(pills[i], t);
            try { pills[i].parent = null; } catch (e) { }
        }
        var gone = flat.concat(outers);
        // anything else that was selected comes along - worked out BEFORE deleting (a deleted layer can't even be compared)
        var goneIdx = {}, rest = [];
        for (i = 0; i < gone.length; i++) goneIdx[gone[i].index] = true;
        for (i = 0; i < selMasters.length; i++) goneIdx[selMasters[i].index] = true;
        for (i = 0; i < units.length; i++) if (!goneIdx[units[i].index]) rest.push(units[i]);
        for (i = 0; i < gone.length; i++) { try { gone[i].parent = null; } catch (e1) { } }
        for (i = gone.length - 1; i >= 0; i--) { try { gone[i].remove(); } catch (e2) { } }
        return nestUnits(comp, pills.concat(rest), S, t);
    }
    // put groups (or single layers) into one invisible master in Rows layout, keeping their arrangement
    function nestUnits(comp, gs, S, t) {
        var i, j;
        // rows from the current arrangement
        var info = [];
        for (i = 0; i < gs.length; i++) info.push({ L: gs[i], b: compBounds(gs[i], t) });
        info.sort(function (a, b) { return a.b.t - b.b.t; });
        var rows = [];
        for (i = 0; i < info.length; i++) {
            var it = info[i], cy = (it.b.t + it.b.b) / 2, h = it.b.b - it.b.t, row = null;
            for (j = 0; j < rows.length; j++) if (Math.abs(rows[j].cy - cy) < Math.min(rows[j].h, h) / 2) { row = rows[j]; break; }
            if (!row) { row = { cy: cy, h: h, items: [], t: it.b.t, b: it.b.b }; rows.push(row); }
            row.items.push(it); row.t = Math.min(row.t, it.b.t); row.b = Math.max(row.b, it.b.b);
        }
        rows.sort(function (a, b) { return a.cy - b.cy; });
        var ordered = [], breaks = [], gaps = [], rgaps = [];
        for (j = 0; j < rows.length; j++) {
            rows[j].items.sort(function (a, b) { return a.b.l - b.b.l; });
            for (i = 0; i < rows[j].items.length; i++) {
                if (i > 0) gaps.push(rows[j].items[i].b.l - rows[j].items[i - 1].b.r);
                if (i === 0 && j > 0) breaks.push(rows[j].items[i].L);
                ordered.push(rows[j].items[i].L);
            }
            if (j > 0) rgaps.push(rows[j].t - rows[j - 1].b);
        }
        function avg(a, d) { if (!a.length) return d; var s2 = 0; for (var q = 0; q < a.length; q++) s2 += a[q]; return Math.round(s2 / a.length * 10) / 10; }
        var gap = Math.max(0, avg(gaps, S.gap)), rowGap = Math.max(0, avg(rgaps, 12));
        var u = union(ordered, t);

        // master box (invisible), below every pill and everything inside them
        var lowest = ordered[0];
        for (i = 0; i < ordered.length; i++) {
            if (ordered[i].index > lowest.index) lowest = ordered[i];
            var kk = childrenOf(comp, ordered[i]);
            for (j = 0; j < kk.length; j++) if (kk[j].index > lowest.index) lowest = kk[j];
        }
        var before = [];
        for (i = 0; i < ordered.length; i++) { var b0 = compBounds(ordered[i], t); before.push([(b0.l + b0.r) / 2, (b0.t + b0.b) / 2]); }

        var m = comp.layers.addShape();
        m.name = "Auto Layout Master";
        snapshot(m, true);
        addBox(m, [0.5, 0.5, 0.5, 1], false);
        m.moveAfter(lowest);
        m.transform.position.setValue([u.l, u.t]);   // top-left of the current arrangement
        ensureBgEffects(m);
        setDefaults(m);
        setFx(m, "AL Layout", 3);
        setFx(m, "AL Align H", 1);
        setFx(m, "AL Align V", 1);
        setFx(m, "AL Padding H", 0);
        setFx(m, "AL Padding V", 0);
        setFx(m, "AL Gap", gap);
        setFx(m, "AL Row Gap", rowGap);
        setFx(m, "AL Wrap Width", 0);
        setFx(m, "AL Radius", 0);
        setFx(m, "AL Stable Height", 0);
        for (i = 0; i < ordered.length; i++) setFx(ordered[i], "AL Previous", 0); // pills no longer chain on their own

        attachItems(comp, m, ordered, 1);
        for (i = 0; i < breaks.length; i++) { ensureFx(breaks[i], "ADBE Checkbox Control", "AL Break"); setFx(breaks[i], "AL Break", 1); }
        var err = writeExpressions(comp, m);

        // keep every pill exactly where it was, if they were lined up; a scattered selection snaps into clean rows
        var nud = [], worst = 0;
        for (i = 0; i < ordered.length; i++) {
            var b1 = compBounds(ordered[i], t);
            var d = [before[i][0] - (b1.l + b1.r) / 2, before[i][1] - (b1.t + b1.b) / 2];
            nud.push(d); worst = Math.max(worst, Math.abs(d[0]), Math.abs(d[1]));
        }
        if (worst > 6) {                                     // scattered: the panel's Gap, no offsets
            setFx(m, "AL Gap", S.gap); setFx(m, "AL Row Gap", S.gap);
        } else {
            for (i = 0; i < ordered.length; i++) if (Math.abs(nud[i][0]) > 0.05 || Math.abs(nud[i][1]) > 0.05) setFx(ordered[i], "AL Nudge", nud[i]);
        }
        for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        m.selected = true;
        return err;
    }

    function removeFromGroup() {
        var comp = activeComp(); if (!comp) return;
        var sel = comp.selectedLayers, t = comp.time, n = 0;
        app.beginUndoGroup("Auto Layout: remove from group");
        for (var i = 0; i < sel.length; i++) {
            var L = sel[i];
            if (isNested(L)) { releaseNestedItem(L, t); L.parent = null; n++; continue; } // a pill out of its master
            if (isBg(L) || !groupOf(L)) continue;
            bakeLayer(L, t);
            removeFx(L, "AL Item"); removeFx(L, "AL Role"); removeFx(L, "AL Nudge"); removeFx(L, "AL Cap Top"); removeFx(L, "AL Cap H");
            L.parent = null;
            n++;
        }
        app.endUndoGroup();
        if (!n) alert("Select item layers inside a group (not the background).");
    }

    function chainSelected(S) {
        var comp = activeComp(); if (!comp) return;
        var gs = uniqueGroups(comp.selectedLayers), t = comp.time, i;
        if (gs.length < 2) { alert("Select at least 2 auto layout groups (any of their layers)."); return; }
        var key = S.direction === 2 ? "t" : "l";
        gs.sort(function (a, b) { return compBounds(a, t)[key] - compBounds(b, t)[key]; });
        app.beginUndoGroup("Auto Layout: chain");
        for (i = 0; i < gs.length; i++) { upgradeV1(comp, gs[i]); ensureBgEffects(gs[i]); }
        unchainOne(gs[0], t);
        for (i = 1; i < gs.length; i++) {
            setFx(gs[i], "AL Margin", S.margin);
            setFx(gs[i], "AL Direction", S.direction);
            setFx(gs[i], "AL Previous", gs[i - 1].index);
        }
        app.endUndoGroup();
    }
    function unchainOne(bg, t) {
        var pos = bg.transform.position, v = pos.valueAtTime(t, false);
        setFx(bg, "AL Previous", 0);
        if (pos.numKeys === 0) pos.setValue(v);
    }
    function unchainSelected() {
        var comp = activeComp(); if (!comp) return;
        var gs = uniqueGroups(comp.selectedLayers);
        if (!gs.length) { alert("Select an auto layout group."); return; }
        app.beginUndoGroup("Auto Layout: unchain");
        for (var i = 0; i < gs.length; i++) unchainOne(gs[i], comp.time);
        app.endUndoGroup();
    }

    function addButton(S) {
        var comp = activeComp(); if (!comp) return;
        var gs = uniqueGroups(comp.selectedLayers), i;
        if (gs.length !== 1) { alert("Select ONE auto layout group to duplicate."); return; }
        var bg = gs[0];
        app.beginUndoGroup("Auto Layout: add button");
        upgradeV1(comp, bg);
        ensureBgEffects(bg);
        var kids = childrenOf(comp, bg), nexts = [];
        for (i = 1; i <= comp.numLayers; i++) {
            var L = comp.layer(i);
            if (L !== bg && isBg(L) && fxVal(L, "AL Previous") === bg.index) nexts.push(L);
        }
        var nb = bg.duplicate(), firstText = null;
        for (i = 0; i < kids.length; i++) {
            var d = kids[i].duplicate();
            d.parent = nb;
            d.moveBefore(nb);
            if (!firstText && d instanceof TextLayer) firstText = d;
        }
        if (!fxVal(bg, "AL Previous")) { setFx(nb, "AL Margin", S.margin); setFx(nb, "AL Direction", S.direction); }
        setFx(nb, "AL Previous", bg.index);
        for (i = 0; i < nexts.length; i++) setFx(nexts[i], "AL Previous", nb.index);
        app.endUndoGroup();
        for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        (firstText || nb).selected = true;
    }

    function bakeLayer(L, t) {
        function walk(g) {
            for (var i = 1; i <= g.numProperties; i++) {
                var p;
                try { p = g.property(i); } catch (e) { continue; }
                if (!p) continue;
                if (p.propertyType === PropertyType.PROPERTY) {
                    try {
                        if (p.canSetExpression && p.expression.indexOf(TAG) === 0) {
                            var v = p.valueAtTime(t, false);
                            p.expression = "";
                            if (p.numKeys === 0) p.setValue(v);
                        }
                    } catch (e2) { }
                } else if (p.matchName !== "ADBE Effect Parade") walk(p);
            }
        }
        walk(L);
    }
    function removeALEffects(L) {
        var parade = fxParade(L);
        for (var i = parade.numProperties; i >= 1; i--) if (parade.property(i).name.indexOf("AL ") === 0) parade.property(i).remove();
    }
    // Release: keep the design exactly as it looks now, just take Auto Layout out of it.
    // Select anything inside a structure: the whole structure (master, groups, items) is released.
    // 1) read every value Auto Layout drives, for every layer, 2) only then remove the expressions,
    // 3) only then remove the AL effects (the expressions read those effects, so removing them early moves things).
    function topGroupOf(L) {
        var g = groupOf(L); if (!g) return null;
        var guard = 0;
        while (g.parent && isBg(g.parent) && guard++ < 32) g = g.parent;
        return g;
    }
    function collectTree(comp, bg, out) {
        out.push(bg);
        var kids = childrenOf(comp, bg);
        for (var i = 0; i < kids.length; i++) {
            if (isBg(kids[i])) collectTree(comp, kids[i], out);
            else out.push(kids[i]);
        }
    }
    function drivenProps(L, out) {
        function walk(g) {
            for (var i = 1; i <= g.numProperties; i++) {
                var p;
                try { p = g.property(i); } catch (e) { continue; }
                if (!p) continue;
                if (p.propertyType === PropertyType.PROPERTY) {
                    try {
                        if (p.canSetExpression && p.expression && p.expression.indexOf(TAG) === 0) {
                            var dup2 = false;
                            for (var m = 0; m < out.length; m++) if (out[m] === p) dup2 = true;
                            if (!dup2) out.push(p);
                        }
                    } catch (e2) { }
                } else if (p.matchName !== "ADBE Effect Parade") walk(p);
            }
        }
        var tr = L.transform, direct = [tr.position, tr.scale, tr.anchorPoint, tr.rotation, tr.opacity];
        try { if (tr.position.dimensionsSeparated) { direct.push(tr.xPosition); direct.push(tr.yPosition); } } catch (eD) { }
        for (var d = 0; d < direct.length; d++) {
            var q = direct[d], dup = false;
            if (!q) continue;
            for (var j = 0; j < out.length; j++) if (out[j] === q) dup = true;
            try { if (!dup && q.expression && q.expression.indexOf(TAG) === 0) out.push(q); } catch (eQ) { }
        }
        try { walk(L); } catch (eW) { }
    }

    // move a layer by (dx, dy) comp pixels, through its parents' scale; keyframes all shift together
    function nudgeLayerComp(L, d, t) {
        var f = L.parent ? compScale(L.parent, t) : [1, 1];
        var px = d[0] / (Math.abs(f[0]) > 1e-6 ? f[0] : 1), py = d[1] / (Math.abs(f[1]) > 1e-6 ? f[1] : 1);
        var tr = L.transform;
        function sh(prop, dl) {
            if (prop.numKeys > 0) { for (var k = 1; k <= prop.numKeys; k++) { var kv = prop.keyValue(k); prop.setValueAtKey(k, addTo(kv, dl)); } }
            else prop.setValue(addTo(prop.value, dl));
        }
        function addTo(v, dl) { if (typeof v === "number") return v + dl[0]; var o = v.slice(0); o[0] += dl[0]; o[1] += dl[1]; return o; }
        try {
            if (tr.position.dimensionsSeparated) { sh(tr.xPosition, [px]); sh(tr.yPosition, [py]); }
            else sh(tr.position, [px, py]);
        } catch (e) { }
    }
    function release() {
        var comp = activeComp(); if (!comp) return;
        var sel = comp.selectedLayers, t = comp.time, tops = [], seen = {}, i, k;
        for (i = 0; i < sel.length; i++) {
            var top = topGroupOf(sel[i]);
            if (top && !seen[top.index]) { seen[top.index] = true; tops.push(top); }
        }
        if (!tops.length) { alert("Select an auto layout group (or anything inside it)."); return; }
        app.beginUndoGroup("Auto Layout: release");
        try {
            var layers = [], inTree = {};
            for (i = 0; i < tops.length; i++) collectTree(comp, tops[i], layers);
            for (i = 0; i < layers.length; i++) inTree[layers[i].index] = true;
            var props = [];
            for (i = 0; i < layers.length; i++) drivenProps(layers[i], props);
            for (k = 1; k <= comp.numLayers; k++) {              // groups elsewhere chained after one of these: freeze their place
                var C = comp.layer(k);
                if (!inTree[k] && isBg(C) && inTree[fxVal(C, "AL Previous")]) {
                    var cp = C.transform.position;
                    try { if (cp.expression && cp.expression.indexOf(TAG) === 0) props.push(cp); } catch (eC) { }
                }
            }
            // layers that are only Auto Layout scaffolding (a master, or an invisible box with nothing else in it): deleted at the end
            var scaffold = [];
            for (i = 0; i < layers.length; i++) {
                var Lq = layers[i], onlyBox = false;
                try { var rq = Lq.property("ADBE Root Vectors Group"); onlyBox = rq.numProperties === 1 && rq.property(1).name === "AL Box"; } catch (eQ) { onlyBox = false; }
                if (onlyBox && isContainer(Lq)) scaffold.push(Lq);   // a master, or a box with no visible fill
            }
            var seenB = [];                                                                                                           // 0) where it all is on screen
            for (i = 0; i < layers.length; i++) { try { var b0 = compBounds(layers[i], t); seenB.push([(b0.l + b0.r) / 2, (b0.t + b0.b) / 2]); } catch (eB) { seenB.push(null); } }
            var vals = [];
            for (i = 0; i < props.length; i++) { try { vals.push(props[i].valueAtTime(t, false)); } catch (eV) { vals.push(null); } }   // 1) read all
            for (i = 0; i < props.length; i++) {                                                                                      // 2) bake
                try {
                    var pr = props[i], raw = null;
                    if (pr.numKeys > 0 && vals[i] !== null) { try { raw = pr.valueAtTime(t, true); } catch (eR) { raw = null; } }
                    pr.expression = "";
                    if (vals[i] === null) continue;
                    if (pr.numKeys === 0) pr.setValue(vals[i]);
                    else if (raw !== null && typeof raw !== "object" || (raw && raw.length)) {   // keep the animation, offset to where it was
                        for (var kk = 1; kk <= pr.numKeys; kk++) {
                            var kv = pr.keyValue(kk);
                            if (typeof kv === "number") pr.setValueAtKey(kk, kv + (vals[i] - raw));
                            else { var nv = kv.slice(0); for (var dd = 0; dd < nv.length && dd < vals[i].length; dd++) nv[dd] += vals[i][dd] - raw[dd]; pr.setValueAtKey(kk, nv); }
                        }
                    }
                } catch (eS) { }
            }
            for (i = 0; i < layers.length; i++) {                                                                                     // 3) clean up
                removeALEffects(layers[i]);
                try { if (layers[i].comment && layers[i].comment.indexOf("BKAL:") === 0) layers[i].comment = ""; } catch (eM) { }
            }
            for (k = 1; k <= comp.numLayers; k++) { var D = comp.layer(k); if (!inTree[k] && isBg(D) && inTree[fxVal(D, "AL Previous")]) setFx(D, "AL Previous", 0); }
            for (i = 0; i < layers.length; i++) {                                                                                     // 4) nothing may have moved: correct any drift
                if (!seenB[i]) continue;                                                                                              //    (parents come first, so children follow them)
                try {
                    var b1 = compBounds(layers[i], t), now = [(b1.l + b1.r) / 2, (b1.t + b1.b) / 2];
                    var dx = seenB[i][0] - now[0], dy = seenB[i][1] - now[1];
                    if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) nudgeLayerComp(layers[i], [dx, dy], t);
                } catch (eF) { }
            }
            for (i = scaffold.length - 1; i >= 0; i--) {                                                                              // 5) delete the scaffolding
                for (k = comp.numLayers; k >= 1; k--) { var ch = comp.layer(k); if (ch.parent === scaffold[i]) {   // children keep their place on screen
                    try {
                        var bA = compBounds(ch, t); ch.parent = null; var bB = compBounds(ch, t);
                        var ddx = (bA.l + bA.r - bB.l - bB.r) / 2, ddy = (bA.t + bA.b - bB.t - bB.b) / 2;
                        if (Math.abs(ddx) > 0.05 || Math.abs(ddy) > 0.05) nudgeLayerComp(ch, [ddx, ddy], t);
                    } catch (eU) { }
                } }
                try { scaffold[i].remove(); } catch (eX) { }
            }
        } finally { app.endUndoGroup(); }
    }


    // ---------------------------------------------------------------- plan (read-only): which new groups have animation?
    function keyCount(L) {
        var p = L.transform.position;
        try { if (p.dimensionsSeparated) return Math.max(L.transform.xPosition.numKeys, L.transform.yPosition.numKeys); } catch (e) { }
        return p.numKeys;
    }
    function planGroup(layers, S, t) {
        var bg = S.bgMode === 0 ? pickBackground(layers, t) : null, out = [], i;
        for (i = 0; i < layers.length; i++) {
            if (layers[i] === bg) continue;
            var n = keyCount(layers[i]);
            if (n >= 1) out.push({ name: layers[i].name, keys: n });
        }
        if (!out.length) return null;
        var bgN = bg ? keyCount(bg) : 0;
        return { label: bg ? bg.name : layers[0].name, layers: out, bgKeys: bgN >= 1, bgName: bg ? bg.name : "" };
    }
    function planFor(action, S) {
        var comp = activeComp(); if (!comp) return [];
        var sel = comp.selectedLayers, t = comp.time, loose = [], i, out = [], sel2 = [];
        for (i = 0; i < sel.length; i++) {
            if (!groupOf(sel[i]) || (action === "make" && masterItemOf(sel[i]))) loose.push(sel[i]);
            else sel2.push(sel[i]);
        }
        if (!loose.length) return out;
        if (action === "make") sel = sel2;
        var cl;
        if (action === "make") {
            var gsel = uniqueGroups(sel);
            if (gsel.length) {
                if (gsel.length !== 1 || Math.round(fxVal(gsel[0], "AL Layout") || 1) !== 3) return out;   // adding to a group / repairing: no question
                cl = clusters(loose, t);                                                                    // adding pills to a master
                for (i = 0; i < cl.length; i++) { if (cl[i].length < 2) continue; var gm = planGroup(cl[i], S, t); if (gm) out.push(gm); }
                return out;
            }
            cl = loose.length > 1 ? clusters(loose, t) : [loose];
            var multiP = false;
            for (i = 0; i < cl.length; i++) if (cl[i].length > 1) multiP = true;
            if (cl.length === 1 || !multiP) { var one = planGroup(loose, S, t); return one ? [one] : out; }
        } else cl = clusters(loose, t);
        for (i = 0; i < cl.length; i++) {
            if (cl[i].length < 2) continue;
            var g = planGroup(cl[i], S, t);
            if (g) out.push(g);
        }
        return out;
    }

    // ======================================================================== panel API
    // Called by the BK Auto Layout HTML panel through evalScript. Messages that the actions
    // would show with alert() are collected and returned to the panel (shown as a toast).
    var MSG = [], PRESET = null;
    function alert(m) { MSG.push(String(m)); }
    function showPreset(P) { PRESET = P; }

    function str(v) {
        if (v === null || v === undefined) return "null";
        var t = typeof v;
        if (t === "number") return isFinite(v) ? String(v) : "null";
        if (t === "boolean") return v ? "true" : "false";
        if (t === "string") return '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + '"';
        if (v instanceof Array) { var a = []; for (var i = 0; i < v.length; i++) a.push(str(v[i])); return "[" + a.join(",") + "]"; }
        var o = []; for (var k in v) if (v.hasOwnProperty(k)) o.push(str(k) + ":" + str(v[k]));
        return "{" + o.join(",") + "}";
    }

    var ACTIONS = {
        make: makeOrAdd, apply: applySettings, lock: lockAtCurrentFrame, snap: snapToLayout,
        remove: removeFromGroup, nest: nestGroups, chain: chainSelected, unchain: unchainSelected,
        addButton: addButton, release: release
    };

    $.global.BKAL_plan = function (action, json) {
        try {
            var S = eval("(" + json + ")");
            return str({ ok: true, groups: planFor(action, S) });
        } catch (e) { return str({ ok: false, groups: [], error: e.toString() }); }
    };
    $.global.BKAL_run = function (action, json) {
        MSG = []; PRESET = null;
        try {
            var S = eval("(" + json + ")");
            if (!ACTIONS[action]) throw new Error("Unknown action: " + action);
            PANEL_ANIM = S.anim || null; CG_SEQ = 0;
            ACTIONS[action](S);
        } catch (e) {
            MSG.push("Auto Layout error: " + e.toString() + (e.line ? " (line " + e.line + ")" : ""));
        }
        PANEL_ANIM = null;
        return str({ ok: true, messages: MSG, preset: PRESET });
    };


    // ---------------------------------------------------------------- live editing from the panel
    var LIVE = { layout: "AL Layout", alignH: "AL Align H", alignV: "AL Align V", padH: "AL Padding H", padV: "AL Padding V",
                 gap: "AL Gap", radius: "AL Radius", rowGap: "AL Row Gap", wrapW: "AL Wrap Width", wrapMode: "AL Wrap Mode", wrapCount: "AL Wrap Count" };
    function groupValues(bg) {
        var v = {};
        for (var k in LIVE) if (LIVE.hasOwnProperty(k)) { var x = fxVal(bg, LIVE[k]); if (x !== null) v[k] = Math.round(x * 100) / 100; }
        return v;
    }
    // Wrap by Auto: the rows are where the items sit right now (an item lower than the row so far starts a new row)
    function detectRows(comp, g, t) {
        var kids = itemsInOrder(comp, g), rowBottom = null, i;
        for (i = 0; i < kids.length; i++) {
            var b = compBounds(kids[i], t), mid = (b.t + b.b) / 2, start = (i > 0 && rowBottom !== null && mid > rowBottom);
            if (i === 0 || start) rowBottom = b.b; else rowBottom = Math.max(rowBottom, b.b);
            if (start) { ensureFx(kids[i], "ADBE Checkbox Control", "AL Break"); setFx(kids[i], "AL Break", 1); }
            else if (getFx(kids[i], "AL Break")) setFx(kids[i], "AL Break", 0);
        }
    }
    function ensureWrapControls(g) {
        if (getFx(g, "AL Row Gap") === null) { ensureFx(g, "ADBE Slider Control", "AL Row Gap"); setFx(g, "AL Row Gap", 12); }
        if (getFx(g, "AL Wrap Width") === null) { ensureFx(g, "ADBE Slider Control", "AL Wrap Width"); setFx(g, "AL Wrap Width", 0); }
        if (getFx(g, "AL Wrap Mode") === null) { ensureFx(g, "ADBE Dropdown Control", "AL Wrap Mode", ["Auto", "Rows", "Columns", "Pixels"]); setFx(g, "AL Wrap Mode", 1); }
        if (getFx(g, "AL Wrap Count") === null) { ensureFx(g, "ADBE Slider Control", "AL Wrap Count"); setFx(g, "AL Wrap Count", 2); }
    }
    // the Layout menu of groups made before 'Rows' existed has 2 entries: give it the third one, then pick it
    function setLayoutWrap(g) {
        ensureWrapControls(g);
        try { setFx(g, "AL Layout", 3); } catch (e) { }
        if (Math.round(fxVal(g, "AL Layout") || 1) === 3) return;
        try { getFx(g, "AL Layout").property(1).setPropertyParameters(["Horizontal", "Vertical", "Rows"]); } catch (e2) { }
        try { setFx(g, "AL Layout", 3); } catch (e3) { }
    }
    $.global.BKAL_set = function (json) {
        MSG = [];
        try {
            var c = activeComp(); if (!c) return str({ ok: false, messages: MSG });
            var a = eval("(" + json + ")"), gs = uniqueGroups(c.selectedLayers), t = c.time;
            var PILL_KEYS = { layout: 1, wrapMode: 1, wrapCount: 1, wrapW: 1 };
            if (gs.length && PILL_KEYS[a.key]) {                     // a master of masters: the pills' layout is inside its groups
                var subsOf = function (g) { var kk = childrenOf(c, g), out = []; for (var q = 0; q < kk.length; q++) if (isBg(kk[q]) && Math.round(fxVal(kk[q], "AL Layout") || 1) === 3) out.push(kk[q]); return out; };
                var any = false, gx;
                for (gx = 0; gx < gs.length; gx++) if (subsOf(gs[gx]).length) any = true;
                if (any) {
                    app.beginUndoGroup("Auto Layout: pills layout");
                    try {
                        for (gx = 0; gx < gs.length; gx++) {
                            var sb = subsOf(gs[gx]);
                            for (var sq = 0; sq < sb.length; sq++) {
                                var G = sb[sq];
                                ensureWrapControls(G);
                                if (a.key === "layout") {
                                    if (a.value === 3) { var had = Math.round(fxVal(G, "AL Layout") || 1) === 3; setLayoutWrap(G); if (!had && Math.round(fxVal(G, "AL Wrap Mode") || 1) === 1) detectRows(c, G, t); }
                                    else setFx(G, "AL Layout", a.value);
                                } else if (a.key === "wrapMode" && a.value === 1) { detectRows(c, G, t); setFx(G, "AL Wrap Mode", 1); }
                                else setFx(G, LIVE[a.key], a.value);
                            }
                        }
                    } finally { app.endUndoGroup(); }
                    return str({ ok: true, messages: MSG });
                }
            }
            if (gs.length && (a.key === "innerGap" || a.key === "innerRowGap")) {   // spacing inside the masters of a master
                app.beginUndoGroup("Auto Layout: spacing inside groups");
                try {
                    for (var gi2 = 0; gi2 < gs.length; gi2++) {
                        var kids2 = childrenOf(c, gs[gi2]);
                        for (var ki = 0; ki < kids2.length; ki++) {
                            if (!isBg(kids2[ki]) || Math.round(fxVal(kids2[ki], "AL Layout") || 1) !== 3) continue;
                            if (a.key === "innerRowGap") ensureWrapControls(kids2[ki]);
                            setFx(kids2[ki], a.key === "innerGap" ? "AL Gap" : "AL Row Gap", a.value);
                        }
                        // pills row gap: every row of pills gets the same space, in a group or between groups
                        if (a.key === "innerRowGap") { ensureWrapControls(gs[gi2]); setFx(gs[gi2], "AL Row Gap", a.value); }
                    }
                } finally { app.endUndoGroup(); }
                return str({ ok: true, messages: MSG });
            }
            if (!gs.length || !LIVE[a.key]) return str({ ok: false });
            app.beginUndoGroup("Auto Layout: " + a.key);
            try {
                for (var i = 0; i < gs.length; i++) {
                    var g = gs[i], isMaster = Math.round(fxVal(g, "AL Layout") || 1) === 3;
                    if (a.key === "rowGap" || a.key === "wrapW" || a.key === "wrapMode" || a.key === "wrapCount") ensureWrapControls(g);   // older groups
                    var autoRows = false;
                    if (a.key === "layout" && a.value === 3) {
                        var hadWrap = Math.round(fxVal(g, "AL Layout") || 1) === 3;
                        setLayoutWrap(g);
                        autoRows = !hadWrap && Math.round(fxVal(g, "AL Wrap Mode") || 1) === 1;   // Auto: keep the rows you see
                    }
                    if (a.key === "wrapMode" && a.value === 1) autoRows = true;
                    if (autoRows) {
                        var bA = canMove(g) ? boxCenter(g, t) : null;
                        detectRows(c, g, t);
                        if (a.key === "wrapMode") setFx(g, "AL Wrap Mode", 1);
                        keepPlace(g, t, bA);
                        continue;
                    }
                    if (a.key === "alignH" || a.key === "alignV") { alignKeepPlace(c, g, a.key, a.value, t); continue; }
                    var before = canMove(g) ? boxCenter(g, t) : null;
                    setFx(g, LIVE[a.key], a.value);
                    if (a.key === "layout") syncTextJustification(c, g);
                    keepPlace(g, t, before);
                }
            } finally { app.endUndoGroup(); }
            return str({ ok: true, messages: MSG });
        } catch (e) { return str({ ok: false, messages: [e.toString()] }); }
    };


    // Alignment change: the group must not move. The layer's anchor point moves to the aligned side of
    // the box (left/centre/right, top/middle/bottom) and its position compensates, so on screen only
    // the anchor changes. The box's size is read from its rectangle (an invisible box has no visible
    // bounds, so sourceRectAtTime can't be trusted for it).
    function boxSizeOf(g, t) {
        var R = findRect(g);
        if (R) { try { var sz = R.property("ADBE Vector Rect Size").valueAtTime(t, false); if (sz[0] > 0.01 || sz[1] > 0.01) return [sz[0], sz[1]]; } catch (e) { } }
        var rr = g.sourceRectAtTime(t, false); return [rr.width, rr.height];
    }
    function alignKeepPlace(c, g, key, val, t) {
        var off = function (al, size) { al = Math.round(al); return al === 1 ? size / 2 : (al === 3 ? -size / 2 : 0); };
        var sz = boxSizeOf(g, t), W = sz[0], H = sz[1];
        ensureFx(g, "ADBE Point Control", "AL Origin");
        // where the box's centre is on screen, from the layer's live (evaluated) transform
        var boxScreen = function () {
            var A = g.transform.anchorPoint.valueAtTime(t, false), og = fxVal(g, "AL Origin") || [0, 0];
            var h = Math.round(fxVal(g, "AL Align H") || 2), v = Math.round(fxVal(g, "AL Align V") || 2);
            return toCompPt(g, [A[0] + og[0] + off(h, W), A[1] + og[1] + off(v, H)], t);
        };
        var before = boxScreen();
        var oH = Math.round(fxVal(g, "AL Align H") || 2), oV = Math.round(fxVal(g, "AL Align V") || 2);
        var nH = key === "alignH" ? Math.round(val) : oH, nV = key === "alignV" ? Math.round(val) : oV;
        var og0 = fxVal(g, "AL Origin") || [0, 0];
        var d = [og0[0] + off(oH, W) - off(nH, W), og0[1] + off(oV, H) - off(nV, H)];   // the aligned side, from the current anchor
        var ap = g.transform.anchorPoint;
        var apFree = ap.numKeys === 0 && !(ap.expressionEnabled && ap.expression);
        setFx(g, LIVE[key], val);
        if (apFree) {                    // the anchor point moves onto the aligned side of the box
            var A0 = ap.value, nA = A0.slice(0); nA[0] += d[0]; nA[1] += d[1];
            setFx(g, "AL Origin", [0, 0]);
            ap.setValue(nA);
        } else setFx(g, "AL Origin", d);  // anchor is animated: offset the box inside the layer instead
        if (key === "alignH") syncTextJustification(c, g);
        // a group inside a master is placed by the master; anything else: put the box back where it was
        if (!(g.parent && isBg(g.parent))) {
            for (var pass = 0; pass < 2; pass++) {
                var now = boxScreen(), dl = [before[0] - now[0], before[1] - now[1]];
                if (Math.abs(dl[0]) < 0.01 && Math.abs(dl[1]) < 0.01) break;
                nudgeLayerComp(g, dl, t);
            }
        }
    }

    // a group's items in their layout order (AL Item number, then layer order)
    function itemsInOrder(comp, bg) {
        var kids = childrenOf(comp, bg);
        kids.sort(function (a, b) { return ((fxVal(a, "AL Item") || 0) - (fxVal(b, "AL Item") || 0)) || (b.index - a.index); });
        return kids;
    }
    // what to call an item in the panel: a text layer's words, a pill's text, otherwise the layer name
    function itemLabel(comp, L) {
        function words(T) {
            try { var w = String(T.property("ADBE Text Properties").property("ADBE Text Document").value.text).replace(/[\r\n\u0003]+/g, " ").replace(/^\s+|\s+$/g, ""); return w; } catch (e) { return ""; }
        }
        if (L instanceof TextLayer) return words(L) || L.name;
        if (isBg(L)) {
            var kids = itemsInOrder(comp, L);
            for (var i = 0; i < kids.length; i++) if (kids[i] instanceof TextLayer) { var w = words(kids[i]); if (w) return w; }
        }
        return L.name;
    }
    $.global.BKAL_moveItem = function (json) {
        try {
            var c = activeComp(); if (!c) return str({ ok: false });
            var a = eval("(" + json + ")"), L = c.layer(a.id), g = L ? groupOf(L) : null;
            if (g === L) g = (L.parent && isBg(L.parent)) ? L.parent : null;   // a nested pill: its master
            if (!g) return str({ ok: false });
            var kids = itemsInOrder(c, g), i, k = -1;
            for (i = 0; i < kids.length; i++) if (kids[i].index === L.index) k = i;
            var j = (a.to !== undefined && a.to !== null) ? a.to : k + a.dir;   // drag & drop: 'to' = new position
            if (k < 0 || j < 0 || j >= kids.length || j === k) return str({ ok: true });
            app.beginUndoGroup("Auto Layout: reorder");
            try {
                var before = canMove(g) ? boxCenter(g, c.time) : null;
                var rowStarts = [];                                   // master: rows keep their shape
                for (i = 0; i < kids.length; i++) rowStarts.push(!!(getFx(kids[i], "AL Break") && fxVal(kids[i], "AL Break")));
                var moving = kids.splice(k, 1)[0]; kids.splice(j, 0, moving);
                for (i = 0; i < kids.length; i++) {
                    setFx(kids[i], "AL Item", i + 1);
                    if (rowStarts[i]) { ensureFx(kids[i], "ADBE Checkbox Control", "AL Break"); setFx(kids[i], "AL Break", 1); }
                    else if (getFx(kids[i], "AL Break")) setFx(kids[i], "AL Break", 0);
                }
                keepPlace(g, c.time, before);
            } finally { app.endUndoGroup(); }
            return str({ ok: true });
        } catch (e) { return str({ ok: false, messages: [e.toString()] }); }
    };

    // a pill inside a master is selected: select the master instead (to edit the space between pills)
    $.global.BKAL_selectMaster = function () {
        try {
            var c = activeComp(); if (!c) return str({ ok: false });
            var gs = uniqueGroups(c.selectedLayers), m = null;
            for (var i = 0; i < gs.length && !m; i++) if (isNested(gs[i])) m = gs[i].parent;
            if (!m) return str({ ok: false });
            for (i = 1; i <= c.numLayers; i++) c.layer(i).selected = false;
            m.selected = true;
            return str({ ok: true, name: m.name });
        } catch (e) { return str({ ok: false }); }
    };

    // what is selected right now (for the panel's status line)
    $.global.BKAL_info = function () {
        try {
            var c = app.project.activeItem;
            if (!(c && c instanceof CompItem)) return str({ ok: true, comp: null });
            var sel = c.selectedLayers, gs = [], loose = 0, out = [], gSeen = {};
            for (var i = 0; i < sel.length; i++) {
                var gi = groupOf(sel[i]);
                if (!gi || (sel.length > 1 && masterItemOf(sel[i]))) { loose++; continue; }   // a master's plain item, with others: it can become a group
                if (!gSeen[gi.index]) { gSeen[gi.index] = true; gs.push(gi); }
            }
            for (var j = 0; j < gs.length; j++) {
                out.push({ name: gs[j].name, items: childrenOf(c, gs[j]).length,
                           master: Math.round(fxVal(gs[j], "AL Layout") || 1) === 3, nested: isNested(gs[j]) });
            }
            var edit = null;
            if (gs.length) {
                var g0 = gs[0];
                edit = { id: g0.index + ":" + g0.name, name: g0.name, count: gs.length, values: groupValues(g0),
                         master: Math.round(fxVal(g0, "AL Layout") || 1) === 3, nested: isNested(g0),
                         masterName: isNested(g0) ? g0.parent.name : "", items: childrenOf(c, g0).length, list: [] };
                var ord = itemsInOrder(c, g0), subs = [];
                for (var sm = 0; sm < ord.length; sm++) if (isBg(ord[sm]) && Math.round(fxVal(ord[sm], "AL Layout") || 1) === 3) subs.push(ord[sm]);
                if (subs.length) {
                    var r2 = function (v) { return Math.round((v || 0) * 100) / 100; }, s0 = subs[0];
                    edit.subMasters = subs.length;
                    edit.inner = { gap: r2(fxVal(s0, "AL Gap")), rowGap: r2(fxVal(s0, "AL Row Gap")) };
                    // the pills' layout is the inner masters' layout
                    edit.values.layout = Math.round(fxVal(s0, "AL Layout") || 3);
                    edit.values.wrapMode = Math.round(fxVal(s0, "AL Wrap Mode") || 1);
                    edit.values.wrapCount = Math.round(fxVal(s0, "AL Wrap Count") || 2);
                    edit.values.wrapW = r2(fxVal(s0, "AL Wrap Width"));
                    // which spacing is visible: do groups have several rows? do groups sit side by side?
                    var multi = false, si, sk;
                    for (si = 0; si < subs.length && !multi; si++) {
                        var wmS = Math.round(fxVal(subs[si], "AL Wrap Mode") || 1);
                        if (Math.round(fxVal(subs[si], "AL Layout") || 1) === 2 || (Math.round(fxVal(subs[si], "AL Layout") || 1) === 3 && wmS !== 1)) multi = true;
                        var ks = childrenOf(c, subs[si]);
                        for (sk = 0; sk < ks.length && !multi; sk++) if (getFx(ks[sk], "AL Break") && fxVal(ks[sk], "AL Break")) multi = true;
                    }
                    var outerRows = 1, olay = Math.round(fxVal(g0, "AL Layout") || 1);
                    if (olay === 2) outerRows = ord.length;
                    else if (olay === 3) for (sk = 1; sk < ord.length; sk++) if (getFx(ord[sk], "AL Break") && fxVal(ord[sk], "AL Break")) outerRows++;
                    edit.innerMulti = multi;
                    edit.groupsSide = outerRows < ord.length;
                }
                for (var q = 0; q < ord.length; q++) {
                    var lab = itemLabel(c, ord[q]);
                    edit.list.push({ id: ord[q].index, name: ord[q].name, text: (lab !== ord[q].name && !(ord[q] instanceof TextLayer)) ? lab : "" });
                }
            }
            return str({ ok: true, comp: c.name, layers: sel.length, loose: loose, groups: out, edit: edit });
        } catch (e) {
            return str({ ok: false, error: e.toString() });
        }
    };

    if (typeof $ !== "undefined" && $.global && $.global.AL_TEST) $.global.AL_EXPR = EXPR;

})();

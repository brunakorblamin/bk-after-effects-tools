/*  BK Render - After Effects side (ExtendScript)
    Called from the panel with evalScript. Everything returns a JSON string.            */

function bkStr(v) {
    if (v === null || v === undefined) return "null";
    var t = typeof v;
    if (t === "number") return isFinite(v) ? String(v) : "null";
    if (t === "boolean") return v ? "true" : "false";
    if (t === "string") {
        return '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + '"';
    }
    if (v instanceof Array) {
        var a = [];
        for (var i = 0; i < v.length; i++) a.push(bkStr(v[i]));
        return "[" + a.join(",") + "]";
    }
    var o = [];
    for (var k in v) if (v.hasOwnProperty(k)) o.push(bkStr(k) + ":" + bkStr(v[k]));
    return "{" + o.join(",") + "}";
}

function bkTargetComps() {
    var out = [], sel = app.project.selection, i;
    for (i = 0; i < sel.length; i++) if (sel[i] instanceof CompItem) out.push(sel[i]);
    if (!out.length && app.project.activeItem instanceof CompItem) out.push(app.project.activeItem);
    return out;
}

function bkHasAudio(comp) {
    for (var i = 1; i <= comp.numLayers; i++) {
        var L = comp.layer(i);
        try { if (L.hasAudio && L.audioEnabled) return true; } catch (e) { }
    }
    return false;
}

// make sure the output module writes RGB + Alpha (switch to an alpha template if needed)
function bkChannels(om) {
    try { var st = om.getSettings(GetSettingsFormat.STRING); return String(st["Video Output"]["Channels"]); } catch (e) { return ""; }
}
function bkEnsureAlpha(om) {
    if (/alpha/i.test(bkChannels(om))) return true;
    try { om.setSettings({ "Video Output": { "Channels": "RGB + Alpha" } }); } catch (e1) { }
    if (/alpha/i.test(bkChannels(om))) return true;
    var list = [], pick = null, i;
    try { list = om.templates; } catch (e2) { }
    for (i = 0; i < list.length && !pick; i++) if (/lossless with alpha/i.test(list[i])) pick = list[i];
    for (i = 0; i < list.length && !pick; i++) if (/with alpha|4444/i.test(list[i])) pick = list[i];
    if (pick) {
        try { om.applyTemplate(pick); } catch (e3) { }
        if (!/alpha/i.test(bkChannels(om))) { try { om.setSettings({ "Video Output": { "Channels": "RGB + Alpha" } }); } catch (e4) { } }
    }
    return /alpha/i.test(bkChannels(om));
}

function BK_info() {
    try {
        var p = app.project, comps = bkTargetComps(), list = [];
        for (var i = 0; i < comps.length; i++) {
            var c = comps[i];
            list.push({ id: c.id, name: c.name, w: c.width, h: c.height, fps: c.frameRate, duration: c.workAreaDuration });
        }
        return bkStr({
            ok: true,
            saved: !!p.file,
            projectDir: p.file ? p.file.parent.fsName : "",
            projectName: p.file ? p.file.name : "",
            comps: list
        });
    } catch (e) {
        return bkStr({ ok: false, error: e.toString() });
    }
}

function BK_templates() {
    try {
        var comp = null, p = app.project, i, made = false;
        for (i = 1; i <= p.numItems; i++) if (p.item(i) instanceof CompItem) { comp = p.item(i); break; }
        if (!comp) { comp = p.items.addComp("bk_tmp", 100, 100, 1, 1, 25); made = true; }
        var item = p.renderQueue.items.add(comp);
        var list = item.outputModule(1).templates;
        var out = [];
        for (i = 0; i < list.length; i++) if (list[i].indexOf("_HIDDEN") !== 0) out.push(list[i]);
        item.remove();
        if (made) comp.remove();
        return bkStr({ ok: true, templates: out });
    } catch (e) {
        return bkStr({ ok: false, error: e.toString(), templates: [] });
    }
}

function BK_pickFolder() {
    var f = Folder.selectDialog("Choose where the MP4 files go");
    return bkStr({ ok: !!f, path: f ? f.fsName : "" });
}

/*  opts: { items:[{ id:compId, name:fileBase, outDir:"abs path", template:"Lossless" }] }
    (old form { ids, names, outDir, template } still accepted)                                  */
function BK_render(json) {
    var rq = app.project.renderQueue, paused = [], added = [], results = [], i;
    try {
        var o = eval("(" + json + ")");
        var list = o.items;
        if (!list) { list = []; for (i = 0; i < o.ids.length; i++) list.push({ id: o.ids[i], name: o.names[i], outDir: o.outDir, template: o.template }); }

        // only render our items: pause anything else that is queued
        for (i = 1; i <= rq.numItems; i++) {
            var it = rq.item(i);
            if (it.status === RQItemStatus.QUEUED) { paused.push(it); it.render = false; }
        }

        var slots = []; // keeps results aligned with the requested list
        for (i = 0; i < list.length; i++) {
            var L = list[i];
            var comp = null;
            try { comp = app.project.itemByID(L.id); } catch (eId) { comp = null; }
            if (!comp || !(comp instanceof CompItem)) { slots.push({ missing: true, name: L.name }); continue; }
            var item = rq.items.add(comp);
            try { item.applyTemplate("Best Settings"); } catch (e1) { }
            var om = item.outputModule(1);
            if (L.template) {
                try { om.applyTemplate(L.template); }
                catch (e2) { throw new Error('Output module template "' + L.template + '" not found.'); }
            }
            var alphaOk = L.alpha ? bkEnsureAlpha(om) : null;
            var ext = "mov";
            try {
                var nm = om.file ? om.file.name : "";
                if (nm.indexOf("[#") >= 0) throw new Error('"' + L.template + '" renders an image sequence. Pick a movie template (Lossless, ProRes...).');
                if (nm.lastIndexOf(".") > 0) ext = nm.substr(nm.lastIndexOf(".") + 1);
            } catch (e3) { if (String(e3).indexOf("image sequence") >= 0) throw e3; }
            om.file = new File(L.outDir + "/" + L.name + "__bk_tmp." + ext);
            var rec = { item: item, om: om, comp: comp, name: L.name, alphaOk: alphaOk };
            added.push(rec);
            slots.push(rec);
        }

        if (!added.length) throw new Error("Nothing to render.");
        rq.render();

        for (i = 0; i < slots.length; i++) {
            var a = slots[i];
            if (a.missing) { results.push({ name: a.name, status: "failed", error: "Comp not found in this project (deleted?)" }); continue; }
            results.push({
                comp: a.comp.name,
                name: a.name,
                file: a.om.file ? a.om.file.fsName : "",
                status: a.item.status === RQItemStatus.DONE ? "done" : (a.item.status === RQItemStatus.USER_STOPPED ? "stopped" : "failed"),
                duration: a.item.timeSpanDuration,
                fps: a.comp.frameRate,
                w: a.comp.width,
                h: a.comp.height,
                audio: bkHasAudio(a.comp),
                alphaOk: a.alphaOk
            });
        }
        for (i = 0; i < added.length; i++) { try { added[i].item.remove(); } catch (e4) { } }
        for (i = 0; i < paused.length; i++) { try { paused[i].render = true; } catch (e5) { } }
        return bkStr({ ok: true, items: results });
    } catch (e) {
        for (i = 0; i < added.length; i++) { try { added[i].item.remove(); } catch (e6) { } }
        for (i = 0; i < paused.length; i++) { try { paused[i].render = true; } catch (e7) { } }
        return bkStr({ ok: false, error: e.toString() });
    }
}

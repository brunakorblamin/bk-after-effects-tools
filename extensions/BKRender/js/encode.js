/*  BK Render - FFmpeg settings (shared by the panel; also loadable in Node for testing)
    Formats: h264 (MP4), h265 (MP4/HEVC), webm (VP9), gif                               */
(function (root) {
    'use strict';

    // Constant-quality levels per format (lower = better / bigger)
    var CRF = {
        h264: { low: 26, med: 22, high: 18 },
        h265: { low: 30, med: 26, high: 22 },
        webm: { low: 40, med: 33, high: 26 }
    };
    var GIF_Q = { // colours + dithering
        low:  { colors: 96,  dither: 'bayer:bayer_scale=3' },
        med:  { colors: 160, dither: 'bayer:bayer_scale=4' },
        high: { colors: 256, dither: 'sierra2_4a' }
    };
    var AUDIO = { h264: 192, h265: 192, webm: 128, gif: 0, prores: 0 };
    var EXT = { h264: 'mp4', h265: 'mp4', webm: 'webm', gif: 'gif', prores: 'mov' };
    var LABEL = { h264: 'H.264', h265: 'H.265', webm: 'WebM', gif: 'GIF', prores: 'ProRes 4444' };

    function targetKbps(maxMB, duration, withAudio, format) {
        var safety = format === 'webm' ? 0.92 : 0.96; // VP9 overshoots a bit more
        var totalKbits = maxMB * 8 * 1024 * 1024 / 1000 * safety;
        var v = totalKbits / Math.max(duration, 0.04) - (withAudio ? AUDIO[format || 'h264'] : 0);
        return Math.max(80, Math.floor(v));
    }

    function head(input) { return ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', '-i', input]; }

    /*  o: { format, quality:'low'|'med'|'high'|'size', tune, audio, alpha,
             kbps, pass, passlog, nul,            (size mode, video formats)
             gifFps, gifWidth }                   (gif)                              */
    function buildArgs(o, input, output) {
        var f = o.format || 'h264';
        if (f === 'gif') return gifArgs(o, input, output);
        if (f === 'prores') return proresArgs(o, input, output);

        var size = o.quality === 'size';
        var alpha = f === 'webm' && o.alpha;
        var a = head(input).concat(['-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=' + (alpha ? 'yuva420p' : 'yuv420p')]);

        if (f === 'h265') a.push('-c:v', 'libx265', '-preset', 'slow', '-tag:v', 'hvc1');
        else if (f === 'webm') a.push('-c:v', 'libvpx-vp9', '-deadline', 'good', '-cpu-used', '2', '-row-mt', '1', '-tile-columns', '2');
        else a.push('-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high');
        if (o.tune && f !== 'webm') a.push('-tune', 'animation');
        if (alpha) a.push('-auto-alt-ref', '0');

        if (!size) {
            a.push('-crf', String(CRF[f][o.quality] || CRF[f].high));
            if (f === 'webm') a.push('-b:v', '0');
            if (f === 'h265') a.push('-x265-params', 'log-level=error');
        } else {
            a.push('-b:v', o.kbps + 'k');
            if (f !== 'webm') a.push('-maxrate', Math.round(o.kbps * 1.5) + 'k', '-bufsize', Math.round(o.kbps * 2) + 'k');
            if (f === 'h265') a.push('-x265-params', 'pass=' + o.pass + ':stats=' + o.passlog + '.x265.log:log-level=error');
            else a.push('-pass', String(o.pass), '-passlogfile', o.passlog);
        }

        if (size && o.pass === 1) {
            a.push('-an', '-f', f === 'webm' ? 'webm' : 'mp4', o.nul || '/dev/null');
            return a;
        }
        if (o.audio) a.push('-c:a', f === 'webm' ? 'libopus' : 'aac', '-b:a', AUDIO[f] + 'k');
        else a.push('-an');
        if (f !== 'webm') a.push('-movflags', '+faststart');
        a.push(output);
        return a;
    }

    // ProRes 4444 (visually lossless master; keeps alpha). Quality / size settings don't apply.
    function proresArgs(o, input, output) {
        var a = head(input).concat(['-c:v', 'prores_ks', '-profile:v', '4', '-vendor', 'apl0',
            '-pix_fmt', o.alpha ? 'yuva444p10le' : 'yuv444p10le']);
        if (o.alpha) a.push('-alpha_bits', '16');
        if (o.audio) a.push('-c:a', 'pcm_s16le'); else a.push('-an');
        a.push(output);
        return a;
    }

    function gifArgs(o, input, output) {
        var q = GIF_Q[o.quality] || GIF_Q.high;
        var fps = Math.max(1, Math.min(50, o.gifFps || 15));
        var scale = o.gifWidth > 0 ? ',scale=' + Math.round(o.gifWidth) + ':-2:flags=lanczos' : '';
        var colors = o.alpha ? Math.min(q.colors, 255) : q.colors;
        var fc = '[0:v]fps=' + fps + scale + ',split[a][b];' +
                 '[a]palettegen=max_colors=' + colors + ':stats_mode=diff' + (o.alpha ? ':reserve_transparent=1' : ':reserve_transparent=0') + '[p];' +
                 '[b][p]paletteuse=dither=' + q.dither + ':diff_mode=rectangle' + (o.alpha ? ':alpha_threshold=128' : '');
        return head(input).concat(['-filter_complex', fc, '-loop', '0', output]);
    }

    var ALPHA_FORMATS = ['webm', 'gif', 'prores'];
    // does this pixel format carry transparency? (as printed by ffmpeg -i)
    function pixHasAlpha(pix) { return /^(argb|rgba|abgr|bgra|ya8|ya16|yuva|gbrap|rgba64|bgra64)/.test(pix || ''); }
    var api = { ALPHA_FORMATS: ALPHA_FORMATS, pixHasAlpha: pixHasAlpha, buildArgs: buildArgs, targetKbps: targetKbps, CRF: CRF, EXT: EXT, LABEL: LABEL, AUDIO: AUDIO };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.BKEncode = api;
})(typeof window !== 'undefined' ? window : this);

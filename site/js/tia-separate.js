// tia-separate.js - separating a sound into parts, for the sample editor (plans/tia_sample_editor_plan.md, section 13)
//
// Harmonic-percussive separation (HPSS, D. Fitzgerald, "Harmonic/percussive separation using median filtering",
// DAFx 2010): in a spectrogram, what holds (notes, pads) is smooth along time and what hits (drums' attacks, hats,
// clicks) is smooth along frequency. A median filter along time estimates the first and one along frequency the
// second; soft masks (each estimate squared, over the sum of both squared) split every bin between them, and the
// inverse transform gives two signals that add back to the source. A kick's body, a low tone decaying over a fifth
// of a second, is narrow in frequency, so it stays with what holds; the hits take its attack.
//
// The STFT uses a square-root Hann window both ways at a quarter-window hop, so the overlap-added frames sum to the
// window's overlap (2) and the parts add back exactly.
//
// One dependency-free script for the browser (window.TiaSeparate, and the worker tia-separate-worker.js) and node.
//
//   DEFAULTS                          the settings
//   hpss(source, params[, progress])  { sustained: { rate, data }, hits: { rate, data }, params } from a source
//                                     { rate, data: Float32Array }; progress(fraction), if given, as it goes

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.TiaSeparate = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var DEFAULTS = {
        window: 0.046,      // s: the analysis window, rounded to a power of two in samples (2048 at 44.1 kHz)
        time: 0.2,          // s: the median along time (what holds longer than half of this is sustained)
        freq: 370,          // Hz: the median along frequency (what spreads wider than half of this is a hit)
        power: 2            // the masks' exponent: higher splits harder, with more artifacts
    };

    function fft(re, im, inverse) {
        var n = re.length, i, j, k;
        for (i = 1, j = 0; i < n; i++) {
            var bit = n >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) {
                var t = re[i]; re[i] = re[j]; re[j] = t;
                t = im[i]; im[i] = im[j]; im[j] = t;
            }
        }
        for (var len = 2; len <= n; len <<= 1) {
            var ang = (inverse ? 2 : -2) * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
            for (i = 0; i < n; i += len) {
                var cr = 1, ci = 0;
                for (k = 0; k < len / 2; k++) {
                    var a = i + k, b = a + len / 2;
                    var xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
                    re[b] = re[a] - xr; im[b] = im[a] - xi;
                    re[a] += xr; im[a] += xi;
                    var nr = cr * wr - ci * wi;
                    ci = cr * wi + ci * wr;
                    cr = nr;
                }
            }
        }
    }

    function normalize(params) {
        var p = {};
        for (var k in DEFAULTS) p[k] = params && params[k] !== undefined ? params[k] : DEFAULTS[k];
        if (!(p.window > 0.005 && p.window < 1)) throw new Error('window must be between 5 ms and 1 s');
        if (!(p.time > 0 && p.freq > 0 && p.power > 0)) throw new Error('time, freq and power must be positive');
        return p;
    }

    // the median of the first n values of a (a scratch array, sorted in place)
    function median(a, n) {
        // insertion sort: n is small (a few tens)
        for (var i = 1; i < n; i++) {
            var v = a[i], j = i - 1;
            while (j >= 0 && a[j] > v) { a[j + 1] = a[j]; j--; }
            a[j + 1] = v;
        }
        return a[n >> 1];
    }

    function hpss(source, params, progress) {
        var report = typeof progress === 'function' ? progress : function () {};
        var p = normalize(params), x = source.data, rate = source.rate;
        var N = Math.pow(2, Math.round(Math.log(p.window * rate) / Math.LN2)), H = N / 4, bins = N / 2 + 1;
        var T = 2 * Math.round(p.time * rate / H / 2) + 1, F = 2 * Math.round(p.freq / (rate / N) / 2) + 1;
        var win = new Float64Array(N);
        for (var i = 0; i < N; i++) win[i] = Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / N));
        // frames start a window less a hop before the sound and run to past its end, so every sample is under four
        // (with fewer, at the ends, the parts don't add back: a sound that starts loud showed it)
        var first = -(N - H), frames = Math.ceil((x.length - first) / H);
        var RE = [], IM = [], MAG = [];
        report(0);
        for (var t = 0; t < frames; t++) {
            var re = new Float64Array(N), im = new Float64Array(N), s = first + t * H;
            for (i = 0; i < N; i++) { var q = s + i; re[i] = (q >= 0 && q < x.length ? x[q] : 0) * win[i]; }
            fft(re, im, false);
            var m = new Float32Array(bins);
            for (var k = 0; k < bins; k++) m[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
            RE.push(re); IM.push(im); MAG.push(m);
        }
        report(0.2);
        // the medians: along time per bin (what holds), along frequency per frame (what hits)
        var hold = [], hit = [], scratch = new Float64Array(Math.max(T, F)), ht = T >> 1, hf = F >> 1;
        for (t = 0; t < frames; t++) { hold.push(new Float32Array(bins)); hit.push(new Float32Array(bins)); }
        for (k = 0; k < bins; k++) {
            for (t = 0; t < frames; t++) {
                for (var u = 0; u < T; u++) { var tt = t - ht + u; scratch[u] = tt >= 0 && tt < frames ? MAG[tt][k] : 0; }
                hold[t][k] = median(scratch, T);
            }
            if (k % 64 === 0) report(0.2 + 0.4 * k / bins);
        }
        for (t = 0; t < frames; t++) {
            for (k = 0; k < bins; k++) {
                for (u = 0; u < F; u++) { var kk = k - hf + u; scratch[u] = kk >= 0 && kk < bins ? MAG[t][kk] : 0; }
                hit[t][k] = median(scratch, F);
            }
            if (t % 64 === 0) report(0.6 + 0.2 * t / frames);
        }
        // soft masks, and back to two signals
        var outS = new Float64Array(x.length), outH = new Float64Array(x.length), gain = 1 / (N * (N / (2 * H)));
        for (t = 0; t < frames; t++) {
            [[outS, 0], [outH, 1]].forEach(function (pair) {
                var dst = pair[0], which = pair[1], r2 = new Float64Array(N), i2 = new Float64Array(N);
                for (var b = 0; b < bins; b++) {
                    var a = Math.pow(hold[t][b], p.power), c = Math.pow(hit[t][b], p.power);
                    var mask = a + c > 0 ? (which ? c : a) / (a + c) : 0.5;
                    r2[b] = RE[t][b] * mask; i2[b] = IM[t][b] * mask;
                    if (b && b < N / 2) { r2[N - b] = r2[b]; i2[N - b] = -i2[b]; }
                }
                fft(r2, i2, true);
                var s2 = first + t * H;
                for (var j2 = 0; j2 < N; j2++) {
                    var at = s2 + j2;
                    if (at >= 0 && at < x.length) dst[at] += r2[j2] * win[j2] * gain;
                }
            });
            if (t % 64 === 0) report(0.8 + 0.2 * t / frames);
        }
        report(1);
        return {
            sustained: { rate: rate, data: Float32Array.from(outS) },
            hits: { rate: rate, data: Float32Array.from(outH) },
            params: p
        };
    }

    return { DEFAULTS: DEFAULTS, hpss: hpss };
}));

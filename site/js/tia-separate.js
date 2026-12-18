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
//   repet(source, params[, progress]) { repeats, rest, params (with the period used) }
//   separate(source, params[, ...])   either, by params.method: { parts: [[name, part], ...], params }

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.TiaSeparate = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var DEFAULTS = {
        window: 0.046,      // s: the analysis window, rounded to a power of two in samples (2048 at 44.1 kHz)
        time: 0.2,          // s: the median along time (what holds longer than half of this is sustained)
        freq: 370,          // Hz: the median along frequency (what spreads wider than half of this is a hit)
        power: 2,           // HPSS: the masks' exponent: higher splits harder, with more artifacts
        period: 0,          // REPET: the repeating period, s (0: found from the beat spectrum)
        shortest: 0.8       // REPET: the shortest period it looks for, s (a bar rather than a beat)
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
        if (!(p.period >= 0)) throw new Error('period must be 0 (found) or positive');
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

    // The spectrogram of x: a square-root Hann window of `seconds` (a power of two in samples) at a quarter-window hop,
    // frames from a window less a hop before the sound to past its end, so every sample is under four (with fewer, at
    // the ends, the parts don't add back: a sound that starts loud showed it)
    function stft(x, rate, seconds, report) {
        var N = Math.pow(2, Math.round(Math.log(seconds * rate) / Math.LN2)), H = N / 4, bins = N / 2 + 1, i;
        var win = new Float64Array(N);
        for (i = 0; i < N; i++) win[i] = Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / N));
        var first = -(N - H), frames = Math.ceil((x.length - first) / H);
        var RE = [], IM = [], MAG = [];
        for (var t = 0; t < frames; t++) {
            var re = new Float64Array(N), im = new Float64Array(N), s = first + t * H;
            for (i = 0; i < N; i++) { var q = s + i; re[i] = (q >= 0 && q < x.length ? x[q] : 0) * win[i]; }
            fft(re, im, false);
            var m = new Float32Array(bins);
            for (var k = 0; k < bins; k++) m[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
            RE.push(re); IM.push(im); MAG.push(m);
        }
        report(0.2);
        return { N: N, H: H, bins: bins, win: win, first: first, frames: frames, RE: RE, IM: IM, MAG: MAG, length: x.length, rate: rate };
    }

    // Two signals from a spectrogram: the first by mask(t, k) (0 to 1) on each bin, the second by the rest, so they add
    // back to the source
    function split(st, mask, report) {
        var N = st.N, outA = new Float64Array(st.length), outB = new Float64Array(st.length), gain = 1 / (N * (N / (2 * st.H)));
        var ra = new Float64Array(N), ia = new Float64Array(N), rb = new Float64Array(N), ib = new Float64Array(N);
        for (var t = 0; t < st.frames; t++) {
            ra.fill(0); ia.fill(0); rb.fill(0); ib.fill(0);
            for (var b = 0; b < st.bins; b++) {
                var m = mask(t, b);
                ra[b] = st.RE[t][b] * m; ia[b] = st.IM[t][b] * m;
                rb[b] = st.RE[t][b] - ra[b]; ib[b] = st.IM[t][b] - ia[b];
                if (b && b < N / 2) { ra[N - b] = ra[b]; ia[N - b] = -ia[b]; rb[N - b] = rb[b]; ib[N - b] = -ib[b]; }
            }
            fft(ra, ia, true);
            fft(rb, ib, true);
            var s = st.first + t * st.H;
            for (var j = 0; j < N; j++) {
                var at = s + j;
                if (at >= 0 && at < st.length) { outA[at] += ra[j] * st.win[j] * gain; outB[at] += rb[j] * st.win[j] * gain; }
            }
            if (t % 64 === 0) report(0.8 + 0.2 * t / st.frames);
        }
        return [Float32Array.from(outA), Float32Array.from(outB)];
    }

    function hpss(source, params, progress) {
        var report = typeof progress === 'function' ? progress : function () {};
        var p = normalize(params);
        report(0);
        var st = stft(source.data, source.rate, p.window, report), frames = st.frames, bins = st.bins, MAG = st.MAG;
        var T = 2 * Math.round(p.time * source.rate / st.H / 2) + 1, F = 2 * Math.round(p.freq / (source.rate / st.N) / 2) + 1;
        // the medians: along time per bin (what holds), along frequency per frame (what hits)
        var hold = [], hit = [], scratch = new Float64Array(Math.max(T, F)), ht = T >> 1, hf = F >> 1, t, k, u;
        for (t = 0; t < frames; t++) { hold.push(new Float32Array(bins)); hit.push(new Float32Array(bins)); }
        for (k = 0; k < bins; k++) {
            for (t = 0; t < frames; t++) {
                for (u = 0; u < T; u++) { var tt = t - ht + u; scratch[u] = tt >= 0 && tt < frames ? MAG[tt][k] : 0; }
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
        // soft masks: each estimate to the power, over the sum of both
        var parts = split(st, function (t2, b) {
            var a = Math.pow(hold[t2][b], p.power), c = Math.pow(hit[t2][b], p.power);
            return a + c > 0 ? a / (a + c) : 0.5;
        }, report);
        report(1);
        return { sustained: { rate: source.rate, data: parts[0] }, hits: { rate: source.rate, data: parts[1] }, params: p };
    }

    // The repeating period of a spectrogram (in frames), from its beat spectrum: the correlation of each bin's power
    // with itself at each lag, averaged over the bins and normalized at lag 0; the lag of its highest peak between
    // `shortest` seconds and a third of the sound (a loop needs three repeats for a median to find it)
    function beatPeriod(st, shortest) {
        var frames = st.frames, bins = Math.min(st.bins, Math.round(8000 / (st.rate / st.N))), lo = Math.max(2, Math.round(shortest * st.rate / st.H));
        var hi = Math.floor(frames / 3), acf = new Float64Array(hi + 2);
        if (hi <= lo) return 0;
        for (var k = 1; k < bins; k++) {
            var v = new Float64Array(frames), mean = 0;
            for (var t = 0; t < frames; t++) { v[t] = st.MAG[t][k] * st.MAG[t][k]; mean += v[t]; }
            mean /= frames;
            for (t = 0; t < frames; t++) v[t] -= mean;
            var zero = 0;
            for (t = 0; t < frames; t++) zero += v[t] * v[t];
            if (!zero) continue;
            for (var L = lo - 1; L <= hi + 1; L++) {
                var c = 0;
                for (t = 0; t + L < frames; t++) c += v[t] * v[t + L];
                acf[L] += c / zero * frames / (frames - L);
            }
        }
        var best = 0, at = 0;
        for (L = lo; L <= hi; L++) if (acf[L] > acf[L - 1] && acf[L] >= acf[L + 1] && acf[L] > best) { best = acf[L]; at = L; }
        return at;
    }

    // REPET (Z. Rafii and B. Pardo, "REpeating Pattern Extraction Technique", 2013): a loop at a steady tempo repeats
    // exactly, so the median of each bin across the periods is the loop, and each bin's share of it,
    // min(model, bin) / bin, splits it from what changes. params.period (s) sets the period, else the beat spectrum's.
    function repet(source, params, progress) {
        var report = typeof progress === 'function' ? progress : function () {};
        var p = normalize(params);
        report(0);
        var st = stft(source.data, source.rate, p.window, report), frames = st.frames, bins = st.bins, MAG = st.MAG;
        var per = p.period > 0 ? Math.round(p.period * source.rate / st.H) : beatPeriod(st, p.shortest);
        if (!(per >= 2) || per * 2 > frames) throw new Error('no repeating period found: select one repeat (a bar) and try again');
        var model = [], scratch = new Float64Array(Math.ceil(frames / per) + 1);
        for (var t = 0; t < frames; t++) model.push(new Float32Array(bins));
        for (var r = 0; r < per; r++) {
            for (var k = 0; k < bins; k++) {
                var n = 0;
                for (t = r; t < frames; t += per) scratch[n++] = MAG[t][k];
                var med = median(scratch, n);
                for (t = r; t < frames; t += per) model[t][k] = med;
            }
            if (r % 8 === 0) report(0.2 + 0.6 * r / per);
        }
        var parts = split(st, function (t2, b) {
            var v = MAG[t2][b];
            return v > 0 ? Math.min(model[t2][b], v) / v : 1;
        }, report);
        report(1);
        return { repeats: { rate: source.rate, data: parts[0] }, rest: { rate: source.rate, data: parts[1] },
            params: Object.assign({}, p, { period: per * st.H / source.rate }) };
    }

    // Either method, by params.method ('hpss' or 'repet'): { parts: [[name, { rate, data }], [name, ...]], params }
    function separate(source, params, progress) {
        var method = (params && params.method) || 'hpss';
        if (method === 'hpss') {
            var h = hpss(source, params, progress);
            return { parts: [['sustained', h.sustained], ['hits', h.hits]], params: Object.assign({ method: method }, h.params) };
        }
        if (method === 'repet') {
            var r = repet(source, params, progress);
            return { parts: [['repeats', r.repeats], ['rest', r.rest]], params: Object.assign({ method: method }, r.params) };
        }
        throw new Error('method must be hpss or repet');
    }

    return { DEFAULTS: DEFAULTS, hpss: hpss, repet: repet, separate: separate, beatPeriod: beatPeriod, stft: stft };
}));

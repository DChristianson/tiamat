// tia-resynth.js - resynthesis for the TIA sample editor (plans/tia_sample_editor_plan.md, section 12)
//
// Turns a recording into updates of the TIA's tone registers (AUDC, AUDF, AUDV for both channels) for the
// player samsynth, by analysis through synthesis:
//
//   1. a library: the power spectrum of every (AUDC, AUDF) setting, rendered by TiaSample.ToneChannel, the
//      exact model of the tone generator, in log-spaced bands
//   2. the source, cut into frames at the update rate, each measured the same way (a Hann window two
//      frames long), and its pitch tracked (YIN)
//   3. per frame, the settings and volumes for both channels whose summed spectrum comes closest to the
//      frame's in log power (channel 0 alone, then channel 1 against the frame, then channel 0 again), keeping
//      the best few pairs; on a tonal frame channel 0 only from the settings at its pitch, and channel 1 from
//      those at its harmonics and the noise modes, so the spectra choose the timbre and not the note
//   4. dynamic programming over the frames: the path through those choices with the least distance plus a
//      cost for every change of AUDC or AUDF (a change can glitch the divider, and sounds like a click)
//
// A resynthesis keeps none of the source's phases, so it is judged by spectra too: compare() renders the
// result with the exact model and measures its log-spectral distance from the source, frame by frame.
//
// One dependency-free script for the browser (window.TiaResynth, after tia-sample.js) and node
// (require, which loads ./tia-sample.js).
//
//   DEFAULTS                       the settings
//   library(params)                the rendered settings: { bands, entries: [{ audc, audf, power: Float64Array }] }
//   analyze(source, params)        the source's frames: { frames: [Float64Array power per band], ... }
//   resynthesize(source, params[, progress])
//                                  a synth conversion (TiaSample.synthConversion) with .analysis; progress(fraction),
//                                  if given, is called as it goes (for tia-resynth-worker.js)
//   compare(conv, source)          { lsd (dB), frames } from the exact render against the source

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tia-sample.js'));
    else root.TiaResynth = factory(root.TiaSample);
}(typeof self !== 'undefined' ? self : this, function (S) {
    'use strict';

    var DEFAULTS = {
        tv: 'ntsc',
        units: 131,             // pairs of lines an update: 131 is once an NTSC frame
        channels: 2,            // 1: channel 1 stays silent
        change: 1,              // the cost of changing AUDC or AUDF on a channel, in units of the mean distance
        keep: 8,                // choices kept a frame for the smoothing
        shortlist: 48,          // settings tried against a frame with the other channel beside them
        range: 30,              // dB: what is further under the frame's loudest band doesn't count in the choice.
                                // Deeper, the harmonics a pulse wave has and a sine doesn't outweighed the level,
                                // and a steady sine played at AUDV 2
        judgeRange: 50,         // dB: the same in compare(), the spectral distance the page shows
        headroom: 0,            // dB below the loudest a channel can play
        lowest: 40,             // Hz: the bands' range
        highest: 12000,
        perOctave: 6,
        pitch: true,            // track the pitch, and keep a tonal frame's channels on it (section 12)
        voicing: 0.2,           // YIN's aperiodicity under which a frame is tonal
        tolerance: 50,          // cents: how far from the pitch channel 0 may play (further when no setting is
                                // that close: the nearest, and up to half this beyond it)
        presence: 20,           // dB: a pitch whose band is further under the frame's loudest isn't sounding (the
                                // common period of a chord's notes, for one): the frame isn't tonal
        loudness: 4,            // the weight, in bands, of the total power in the choice: so the level follows the
                                // source's too, and not the spectrum's shape alone
        fineTolerance: 10,      // cents: the same with finer pitch, where the error is what a fraction reaches
        fine: 'auto'            // finer pitch (the player's KF kernel): a tonal frame's AUDF gets a fraction, in
                                // eighths, that aims its mean period at the pitch. 'auto': when the updates come
                                // every 8 pairs or more, which KF needs
    };

    // A tonal setting's fundamental: the audio clock over the waveform's length in divider periods, times
    // AUDF + 1 (plan section 3). AUDC 2, 3 and 8 repeat too slowly to be heard as a pitch: they are the noise
    // a tonal frame may add on channel 1. 0 and 11 hold a level.
    var PERIODS = [0, 15, 465, 465, 2, 2, 31, 31, 511, 31, 31, 0, 6, 6, 93, 93];
    var NOISE = { 2: true, 3: true, 8: true };
    // The modes that take KF's fraction cleanly: the square and pulse waves (93-98% of the power stays on the
    // mean pitch's harmonics). In the poly modes (1, 7, 9, 15) a hold of 4 divider periods cuts the bit
    // pattern at other points each time, and 15-30% of the power goes between the harmonics: a rough sound,
    // which the pitch tracker reads an octave low. Those keep their AUDF.
    var FRACTIONS = { 4: true, 5: true, 6: true, 10: true, 12: true, 13: true, 14: true };
    // the harmonics of a tonal frame's pitch channel 1 may play: not an octave under (the note read lower), and
    // not the pitch itself (two equal tones, at whatever phase their dividers have, can cancel)
    var HARMONICS = [2, 3, 4];

    // ------------------------------------------------------------------ spectra

    function fft(re, im) {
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
            var ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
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

    // The analysis frame: a Hann window of `size` samples (at least two updates, at least 512) in an FFT of
    // `n`, and the bands: triangles on a log scale, each at least a bin wide
    function setup(p, rate) {
        var size = Math.max(8 * p.units, 512);  // two updates of 4 samples (two a line) a pair of lines
        var n = 1;
        while (n < size) n <<= 1;
        var win = new Float64Array(size), wsum = 0;
        for (var i = 0; i < size; i++) { win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / size); wsum += win[i] * win[i]; }
        var binHz = rate / n;
        var centers = [];
        for (var f = p.lowest; f <= Math.min(p.highest, rate / 2 - binHz); f *= Math.pow(2, 1 / p.perOctave)) {
            if (!centers.length || f - centers[centers.length - 1] >= binHz) centers.push(f);
        }
        // band b: weights over bins, a triangle from center[b - 1] to center[b + 1]
        var bands = centers.map(function (c, b) {
            var lo = b ? centers[b - 1] : c / Math.pow(2, 1 / p.perOctave);
            var hi = b < centers.length - 1 ? centers[b + 1] : c * Math.pow(2, 1 / p.perOctave);
            var from = Math.max(1, Math.floor(lo / binHz)), to = Math.min(n / 2, Math.ceil(hi / binHz));
            var w = [];
            for (var k = from; k <= to; k++) {
                var hz = k * binHz;
                var v = hz <= c ? (hz - lo) / (c - lo) : (hi - hz) / (hi - c);
                if (v > 0) w.push([k, v]);
            }
            if (!w.length) w.push([Math.round(c / binHz), 1]);
            var total = w.reduce(function (s, x) { return s + x[1]; }, 0);
            return { center: c, weights: w.map(function (x) { return [x[0], x[1] / total]; }) };
        });
        return { size: size, n: n, win: win, wsum: wsum, rate: rate, binHz: binHz, bands: bands };
    }

    // Power in each band of data[from, from + size), windowed (zeros past the ends), DC removed
    function bandPower(data, from, a, mean) {
        var re = new Float64Array(a.n), im = new Float64Array(a.n);
        for (var i = 0; i < a.size; i++) {
            var j = from + i;
            var x = j >= 0 && j < data.length ? data[j] - (mean || 0) : 0;
            re[i] = x * a.win[i];
        }
        fft(re, im);
        var out = new Float64Array(a.bands.length);
        for (var b = 0; b < a.bands.length; b++) {
            var w = a.bands[b].weights, s = 0;
            for (var k = 0; k < w.length; k++) {
                var q = w[k][0];
                s += w[k][1] * (re[q] * re[q] + im[q] * im[q]);
            }
            out[b] = s / a.wsum;
        }
        return out;
    }

    function normalize(p) {
        var out = {};
        for (var k in DEFAULTS) out[k] = p && p[k] !== undefined ? p[k] : DEFAULTS[k];
        out.fine = out.fine === 'auto' ? out.units >= 8 : !!out.fine;
        S.synthParams(out);
        if (out.channels !== 1 && out.channels !== 2) throw new Error('channels must be 1 or 2');
        return out;
    }

    // ------------------------------------------------------------------ the library

    var libraries = {};

    // Every (AUDC, AUDF) setting at AUDV 15 alone on a channel, rendered by the model (one sample at each of
    // the line's two output ticks), its power in the bands averaged over 4 frames' windows. Settings that
    // repeat another (AUDC 4 and 5 are alike, for example) or are silent are left out.
    function library(params) {
        var p = normalize(params);
        var a = setup(p, 2 * S.LINE_RATE[p.tv].stellerator);
        var key = p.tv + '/' + a.size + '/' + p.lowest + '/' + p.highest + '/' + p.perOctave;
        if (libraries[key]) return libraries[key];
        var length = 8 * a.size + 4096, seen = {}, entries = [];
        for (var c = 0; c < 16; c++) {
            for (var f = 0; f < 32; f++) {
                var ch = new S.ToneChannel();
                ch.audc = c; ch.audf = f; ch.audv = 1;
                var bits = new Float64Array(length), sig = '', mean = 0;
                for (var i = 0; i < length; i++) {
                    ch.phase0();
                    bits[i] = ch.phase1();
                    mean += bits[i];
                }
                mean /= length;
                for (i = 4096; i < 4096 + 600; i++) sig += bits[i];
                if (seen[sig]) continue;
                seen[sig] = true;
                var power = new Float64Array(a.bands.length), total = 0;
                for (var w = 0; w < 4; w++) {
                    var bp = bandPower(bits, 4096 + w * a.size, a, mean);
                    for (var b = 0; b < power.length; b++) { power[b] += bp[b] / 4; total += bp[b] / 4; }
                }
                var tonal = PERIODS[c] && !NOISE[c];
                entries.push({ audc: c, audf: f, power: power, total: total, noise: !!NOISE[c],
                    f0: tonal ? a.rate / (PERIODS[c] * (f + 1)) : 0 });
            }
        }
        // settings that hold a steady level (AUDC 0, past its first ticks) make no sound
        var loudest = entries.reduce(function (m, e) { return Math.max(m, e.total); }, 0);
        entries = entries.filter(function (e) { return e.total > loudest * 1e-4; });
        // a channel's amplitude at each AUDV: the mix of one channel, as Stellerator computes it
        var amp = new Float64Array(16);
        for (var v = 0; v < 16; v++) amp[v] = S.STELLERATOR_LEVELS[v];
        libraries[key] = { setup: a, bands: a.bands, entries: entries, amp: amp };
        return libraries[key];
    }

    // ------------------------------------------------------------------ pitch

    // YIN (de Cheveigné and Kawahara, 2002), at the output rate: a window of 2048 samples (65 ms), lags up to
    // 1024 (31 Hz), worked out every 512 samples (16 ms) and used by the frame nearest
    var YIN = { window: 2048, lag: 1024, step: 512, n: 4096, highest: 4000 };

    // The pitch of x around `center`: { f0 (Hz, 0 when there is none), ap (YIN's aperiodicity at the dip,
    // 0 for a pure tone, 1 for none) }. The difference function d(τ) = Σ (x[j] - x[j + τ])² over the window
    // comes from the energies and one FFT, which gives the cross-correlation of the window with the window
    // and its lags (the two as the real and imaginary parts of one transform).
    function yin(x, center, rate, threshold, w) {
        var W = YIN.window, L = YIN.lag, N = YIN.n, s = Math.round(center - (W + L) / 2), i;
        var re = w.re, im = w.im, e = w.e, d = w.d;
        re.fill(0);
        im.fill(0);
        e[0] = 0;
        for (i = 0; i < W + L; i++) {
            var j = s + i, v = j >= 0 && j < x.length ? x[j] : 0;
            if (i < W) re[i] = v;
            im[i] = v;
            e[i + 1] = e[i] + v * v;
        }
        if (e[W] < 1e-9 * W) return { f0: 0, ap: 1 };
        fft(re, im);
        // A = FFT(window), B = FFT(window and lags), from Z = A + iB; the correlation is the inverse of
        // conj(A)·B, worked out as the transform of its conjugate (it is real)
        var pr = w.pr, pi = w.pi;
        for (i = 0; i < N; i++) {
            var m = (N - i) % N, zr = re[i], zi = im[i], mr = re[m], mi = im[m];
            var ar = (zr + mr) / 2, ai = (zi - mi) / 2, br = (zi + mi) / 2, bi = (mr - zr) / 2;
            pr[i] = ar * br + ai * bi;
            pi[i] = -(ar * bi - ai * br);
        }
        for (i = 0; i < N; i++) { re[i] = pr[i]; im[i] = pi[i]; }
        fft(re, im);
        // d'(τ): d(τ) over the mean of d(1..τ)
        var sum = 0, lo = Math.max(2, Math.floor(rate / YIN.highest));
        d[0] = 1;
        for (var t = 1; t < L; t++) {
            var dt = e[W] + (e[t + W] - e[t]) - 2 * re[t] / N;
            sum += dt;
            d[t] = sum > 0 ? dt * t / sum : 1;
        }
        // the first dip under the threshold, else the deepest
        var at = -1;
        for (t = lo; t < L - 1; t++) {
            if (d[t] < threshold) {
                while (t + 1 < L - 1 && d[t + 1] < d[t]) t++;
                at = t;
                break;
            }
        }
        if (at < 0) {
            at = lo;
            for (t = lo; t < L - 1; t++) if (d[t] < d[at]) at = t;
        }
        // between the lags, by a parabola through the dip
        var parabola = function (t) {
            var y0 = d[t - 1], y1 = d[t], y2 = d[t + 1], den = y0 - 2 * y1 + y2;
            return t + (den > 0 ? Math.max(-0.5, Math.min(0.5, (y0 - y2) / (2 * den))) : 0);
        };
        var period = parabola(at), ap = Math.max(0, Math.min(1, d[at]));
        // a short period is placed more finely by its dip some periods on (the same dip, k times as far):
        // the deepest lag near k periods, about 256 in
        var k = Math.floor(256 / period);
        if (k > 1) {
            var c = Math.round(k * period), best = c;
            for (t = c - 2; t <= c + 2; t++) if (t > 0 && t < L - 1 && d[t] < d[best]) best = t;
            if (best > 0 && best < L - 1 && d[best] <= d[best - 1] && d[best] <= d[best + 1]) period = parabola(best) / k;
        }
        return { f0: rate / period, ap: ap };
    }

    function yinScratch() {
        var N = YIN.n;
        return { re: new Float64Array(N), im: new Float64Array(N), pr: new Float64Array(N), pi: new Float64Array(N),
            e: new Float64Array(YIN.window + YIN.lag + 1), d: new Float64Array(YIN.lag) };
    }

    // The pitch track of x: { f0: Float32Array, ap: Float32Array }, a value every YIN.step samples
    function pitchTrack(x, rate, threshold) {
        var n = Math.ceil(x.length / YIN.step) + 1, f0 = new Float32Array(n), ap = new Float32Array(n), w = yinScratch();
        for (var m = 0; m < n; m++) {
            var r = yin(x, m * YIN.step, rate, threshold, w);
            f0[m] = r.f0;
            ap[m] = r.ap;
        }
        return { f0: f0, ap: ap };
    }

    function cents(a, b) { return 1200 * Math.log(a / b) / Math.LN2; }

    // The tonal settings near a pitch: within `tolerance` cents, or, when none is, the nearest and those up
    // to half the tolerance beyond it. With finer pitch (fine), a setting's error is what its mode reaches
    // with a fraction, for the AUDF just under the pitch's period and the one over (the others keep theirs).
    function near(lib, f, tolerance, fine) {
        var rate = lib.setup.rate;
        var errs = lib.entries.map(function (en) {
            if (!en.f0) return Infinity;
            if (fine && FRACTIONS[en.audc]) {
                var x = rate / (PERIODS[en.audc] * f) - 1, n = Math.floor(x);
                if (en.audf === n || en.audf === n + 1) {
                    var got = fineAudf(en, f, 0, rate);
                    return Math.abs(cents(rate / (PERIODS[en.audc] * ((got & 31) + 1 + (got >> 5) / 8)), f));
                }
            }
            return Math.abs(cents(en.f0, f));
        });
        var best = Math.min.apply(null, errs), limit = Math.max(tolerance, best + tolerance / 2), out = [];
        if (!isFinite(best)) return out;
        errs.forEach(function (x, e) { if (x <= limit) out.push(e); });
        return out;
    }

    // ------------------------------------------------------------------ the source

    function analyze(source, params) {
        var p = normalize(params);
        var lib = library(p);
        var a = lib.setup, hop = 4 * p.units;      // the library is shared by every units with its window: not its hop
        var rate = a.rate;
        // the source at the TIA's output rate
        var count = Math.ceil(source.data.length / source.rate * rate);
        var times = new Float64Array(count);
        for (var i = 0; i < count; i++) times[i] = i / rate;
        var x = S.resampleAt(source.data, source.rate, times, { cutoff: Math.min(source.rate, rate) * 0.45 });
        var updates = Math.ceil(count / hop);
        var frames = [], peak = 0;
        for (var k = 0; k < updates; k++) {
            // centered on the update's span
            var fp = bandPower(x, k * hop + hop / 2 - a.size / 2, a, 0);
            var total = 0;
            for (var b = 0; b < fp.length; b++) total += fp[b];
            if (total > peak) peak = total;
            frames.push(fp);
        }
        // the pitch at each frame's center, from the track's nearest value
        var pitch = null;
        if (p.pitch) {
            var track = pitchTrack(x, rate, p.voicing);
            pitch = { f0: new Float32Array(updates), ap: new Float32Array(updates) };
            for (k = 0; k < updates; k++) {
                var m = Math.min(track.f0.length - 1, Math.round((k * hop + hop / 2) / YIN.step));
                pitch.f0[k] = track.f0[m];
                pitch.ap[k] = track.ap[m];
            }
        }
        return { params: p, frames: frames, peak: peak, rate: rate, hop: hop, samples: count, pitch: pitch };
    }

    // ------------------------------------------------------------------ choosing

    // The power in the bands with the total after them, `weight` times: the choice compares the level too
    function withTotal(power, weight) {
        var n = power.length, out = new Float64Array(n + weight), t = 0;
        for (var b = 0; b < n; b++) { out[b] = power[b]; t += power[b]; }
        for (b = n; b < n + weight; b++) out[b] = t;
        return out;
    }

    // The library's powers with their totals (en.powerT), for a weight; the shortlist's logs go with them
    function useLoudness(lib, weight) {
        if (lib.loudness === weight) return;
        lib.entries.forEach(function (en) { en.powerT = withTotal(en.power, weight); });
        lib.logCache = {};
        lib.loudness = weight;
    }

    // log power with a floor: what is 60 dB under the loudest frame doesn't count
    function logs(power, floor) {
        var out = new Float64Array(power.length);
        for (var b = 0; b < power.length; b++) out[b] = Math.log(power[b] + floor);
        return out;
    }

    function distance(target, power, other, floor) {
        var d = 0;
        for (var b = 0; b < target.length; b++) {
            var e = target[b] - Math.log(power[b] + (other ? other[b] : 0) + floor);
            d += e * e;
        }
        return d / target.length;
    }

    function insert(best, item, keep) {
        if (best.length >= keep && item.d >= best[best.length - 1].d) return;
        var at = best.length;
        while (at > 0 && best[at - 1].d > item.d) at--;
        best.splice(at, 0, item);
        if (best.length > keep) best.pop();
    }

    // The settings that come closest to a frame alone, with the logs of every (setting, AUDV) worked out once
    // for the frame's floor: the shortlist, of entry indexes, for bestFor; only among `allowed`, if given
    function shortlist(target, lib, floor, count, allowed) {
        var n = target.length, best = [];
        var cache = lib.logCache || (lib.logCache = {});
        var table = cache[floor];
        if (!table) {
            table = cache[floor] = lib.entries.map(function (en) {
                var rows = [];
                for (var v = 1; v < 16; v++) {
                    var g = lib.amp[v] * lib.amp[v], row = new Float64Array(n);
                    for (var b = 0; b < n; b++) row[b] = Math.log(g * en.powerT[b] + floor);
                    rows.push(row);
                }
                return rows;
            });
        }
        for (var ai = 0, an = allowed ? allowed.length : table.length; ai < an; ai++) {
            var e = allowed ? allowed[ai] : ai;
            // as in bestFor, a sum stops once it can't be kept
            var bestV = Infinity, atV = 0, worst = best.length < count ? Infinity : best[best.length - 1].d;
            for (var v = 0; v < 15; v++) {
                var row = table[e][v], d = 0, bound = Math.min(bestV, worst) * (1 + 1e-9);
                for (var b = 0; b < n && d <= bound; b++) { var x = target[b] - row[b]; d += x * x; }
                if (d < bestV && b === n) { bestV = d; atV = v + 1; }
            }
            insert(best, { e: e, d: bestV, v: atV }, count);
        }
        var list = best.map(function (x) { return x.e; });
        // and each one's best AUDV alone, where bestFor starts its search beside the other channel
        list.alone = {};
        best.forEach(function (x) { list.alone[x.e] = x.v; });
        return list;
    }

    // The best settings for one channel against a frame, with the other channel's power (or none) beside it,
    // among the shortlisted entries. Returns the `keep` best { e (entry index, -1 silent), v, d, power }.
    function bestFor(target, lib, other, floor, keep, maxV, list, not) {
        var best = [], n = target.length;
        var silent = { e: -1, v: 0, d: distance(target, new Float64Array(n), other, floor), power: null };
        best.push(silent);
        // alone, the logs are the shortlist's, worked out for this floor already
        var table = other ? null : lib.logCache[floor];
        for (var li = 0; li < list.length; li++) {
            var e = list[li], pw = lib.entries[e].powerT;
            // never the other channel's own setting: the two dividers run out of phase, so the waves partly
            // cancel instead of adding as the powers here assume
            if (e === not) continue;
            // beside the other channel, AUDV from the one best alone, down and then up while it gets closer
            // (the distance has one dip in AUDV); alone, every AUDV
            var v0 = table ? 1 : Math.min(maxV, list.alone[e] || maxV), step = table ? 1 : -1, last = Infinity;
            for (var v = v0; v >= 1 && v <= maxV; v += step) {
                // the sum (as distance() works it out) stops once it is past the worst kept, as it only grows:
                // a little beyond it, so the bound's rounding never stops one that would have been kept
                var bound = best.length < keep ? Infinity : best[best.length - 1].d * n * (1 + 1e-9);
                var d = 0, b, x;
                if (table) {
                    var row = table[e][v - 1];
                    for (b = 0; b < n && d <= bound; b++) { x = target[b] - row[b]; d += x * x; }
                } else {
                    var g = lib.amp[v] * lib.amp[v];
                    for (b = 0; b < n && d <= bound; b++) { x = target[b] - Math.log(g * pw[b] + other[b] + floor); d += x * x; }
                }
                if (d > bound) {
                    if (table) continue;
                    // past the best kept: no closer this way
                    if (step < 0) { step = 1; v = v0; last = Infinity; continue; }
                    break;
                }
                d /= n;
                if (!table) {
                    if (d >= last) {
                        if (step < 0) { step = 1; v = v0; last = Infinity; continue; }
                        break;
                    }
                    last = d;
                }
                if (best.length < keep || d < best[best.length - 1].d) {
                    var item = { e: e, v: v, d: d, power: null };
                    var at = best.length;
                    while (at > 0 && best[at - 1].d > d) at--;
                    best.splice(at, 0, item);
                    if (best.length > keep) best.pop();
                }
            }
        }
        best.forEach(function (c) {
            if (c.e < 0) { c.power = new Float64Array(n); return; }
            var g = lib.amp[c.v] * lib.amp[c.v], pw = lib.entries[c.e].powerT, out = new Float64Array(n);
            for (var b = 0; b < n; b++) out[b] = g * pw[b];
            c.power = out;
        });
        return best;
    }

    // The power in the bands of a window of both channels playing a pair of choices, rendered by the model
    // with the real mix (from settled counters: the phases are not the ones the player will have, but the
    // beating of two close tones, and the mix's compression, are)
    function renderPair(lib, c0, c1) {
        var a = lib.setup, ch = [new S.ToneChannel(), new S.ToneChannel()], out = new Float64Array(a.size), mean = 0;
        [c0, c1].forEach(function (c, i) {
            if (c && c.e >= 0) { ch[i].audc = lib.entries[c.e].audc; ch[i].audf = lib.entries[c.e].audf; ch[i].audv = c.v; }
        });
        for (var i = 0; i < a.size; i++) {
            ch[0].phase0(); ch[1].phase0();
            out[i] = S.STELLERATOR_LEVELS[ch[0].phase1() + ch[1].phase1()];
            mean += out[i];
        }
        return bandPower(out, 0, a, mean / a.size);
    }

    // A tonal setting's AUDF byte aimed at the pitch with KF's fraction: the mean period, AUDF + 1 + fraction/8
    // ticks, as close to the pitch's as eighths go. Channel 0 aims at the pitch; channel 1 at the harmonic its
    // setting was chosen near (2 to 4 times the pitch). A poly mode, a setting near no harmonic, or a period
    // out of AUDF's range keeps its AUDF.
    function fineAudf(en, f0, chn, rate) {
        if (!en.f0 || !FRACTIONS[en.audc]) return en.audf;
        var target = f0;
        if (chn) {
            var best = Infinity;
            HARMONICS.forEach(function (h) {
                var e = Math.abs(cents(en.f0, f0 * h));
                if (e < best) { best = e; target = f0 * h; }
            });
            // a step of AUDF is at most an octave (1 to 0): further is a setting chosen for another reason
            if (best > 1200) return en.audf;
        }
        var x = rate / (PERIODS[en.audc] * target) - 1, n = Math.floor(x), frac = Math.round(8 * (x - n));
        if (frac === 8) { n++; frac = 0; }
        if (n < 0 || n > 31 || (frac && n > 30)) return en.audf;
        return frac << 5 | n;
    }

    function resynthesize(source, params, progress) {
        var report = typeof progress === 'function' ? progress : function () {};
        report(0);
        var an = analyze(source, params);
        report(0.05);
        var p = an.params, lib = library(p);
        useLoudness(lib, p.loudness);
        // the loudest frame at what one channel at full volume plays at its loudest
        var fullPower = 0;
        lib.entries.forEach(function (en) {
            var t = 0;
            for (var b = 0; b < en.power.length; b++) t += en.power[b];
            if (t > fullPower) fullPower = t;
        });
        fullPower *= lib.amp[15] * lib.amp[15] * Math.pow(10, -p.headroom / 10);
        var gain = an.peak > 0 ? fullPower / an.peak : 1;
        var nb = an.frames.length ? an.frames[0].length : 1;
        var globalFloor = fullPower / nb * 1e-6;
        var maxV = 15;

        // the pitch of each tonal frame (0 for the rest): voiced, no more than 40 dB under the loudest, and
        // with its fundamental sounding
        var centers = lib.bands.map(function (band) { return band.center; });
        var tonal = an.frames.map(function (fp, k) {
            var f = an.pitch ? an.pitch.f0[k] : 0;
            if (!(f > 0) || an.pitch.ap[k] >= p.voicing) return 0;
            var t = 0, top = 0, at = 0;
            for (var b = 0; b < fp.length; b++) {
                t += fp[b];
                if (fp[b] > top) top = fp[b];
                if (Math.abs(Math.log(centers[b] / f)) < Math.abs(Math.log(centers[at] / f))) at = b;
            }
            // the fundamental's band, or a neighbor (it can fall between two)
            var here = Math.max(fp[at], fp[Math.max(0, at - 1)], fp[Math.min(fp.length - 1, at + 1)]);
            if (here < top * Math.pow(10, -p.presence / 10)) return 0;
            return t > an.peak * 1e-4 ? f : 0;
        });

        // per frame: the kept choices of (channel 0, channel 1)
        var choices = an.frames.map(function (fp, k) {
            if (k % 64 === 63) report(0.05 + 0.85 * k / an.frames.length);
            var scaled = new Float64Array(fp.length), top = 0;
            for (var b = 0; b < fp.length; b++) { scaled[b] = fp[b] * gain; if (scaled[b] > top) top = scaled[b]; }
            // the frame's floor, rounded to a power of 10 so the shortlist's logs are shared between frames
            var floor = Math.max(globalFloor, top * Math.pow(10, -p.range / 10));
            floor = Math.pow(10, Math.round(Math.log10(floor) * 4) / 4);
            var target = logs(withTotal(scaled, p.loudness), floor);
            // a tonal frame: channel 0 plays its pitch, and channel 1 a harmonic of it (2 to 4 times),
            // or noise; the spectra choose among those. Other frames choose from every setting.
            var list = null, list1 = null, f0 = tonal[k];
            if (f0) {
                var tol = p.fine ? p.fineTolerance : p.tolerance;
                var allowed0 = near(lib, f0, tol, p.fine), allowed1 = {};
                HARMONICS.forEach(function (h) { near(lib, f0 * h, tol, p.fine).forEach(function (e) { allowed1[e] = true; }); });
                // and white noise (AUDC 2 and 3 are rumbles, which the ear takes for a low pitch)
                lib.entries.forEach(function (en, e) { if (en.audc === 8) allowed1[e] = true; });
                if (allowed0.length) {
                    list = shortlist(target, lib, floor, p.shortlist, allowed0);
                    list1 = shortlist(target, lib, floor, p.shortlist, Object.keys(allowed1).map(Number).sort(function (x, y) { return x - y; }));
                }
            }
            if (!list) list = list1 = shortlist(target, lib, floor, p.shortlist);
            var first = bestFor(target, lib, null, floor, p.keep, maxV, list);
            var pairs = [], agains = {};
            first.forEach(function (c0) {
                if (p.channels === 1) { pairs.push({ c0: c0, c1: null, d: c0.d }); return; }
                var c1 = bestFor(target, lib, c0.power, floor, 1, maxV, list1, c0.e)[0];
                // channel 0 again, against channel 1 (which several of the first picks may have led to)
                var key = c1.e + '/' + c1.v;
                var again = agains[key] || (agains[key] = bestFor(target, lib, c1.power, floor, 1, maxV, list, c1.e)[0]);
                pairs.push({ c0: again, c1: c1, d: again.d });
                // and channel 0 alone
                if (c1.e >= 0) pairs.push({ c0: c0, c1: { e: -1, v: 0 }, d: c0.d });
            });
            // the same pair twice is rendered once (the copy changes no choice: it ties the first, which wins)
            var seen = {}, id = function (c) { return c && c.e >= 0 ? c.e + '/' + c.v : '-'; };
            pairs = pairs.filter(function (pr) {
                var key = id(pr.c0) + ' ' + id(pr.c1);
                return seen[key] ? false : (seen[key] = true);
            });
            // analysis by synthesis: each pair's real distance, from its render
            pairs.forEach(function (pr) {
                if ((!pr.c0 || pr.c0.e < 0) && (!pr.c1 || pr.c1.e < 0)) return;
                pr.d = distance(target, withTotal(renderPair(lib, pr.c0, pr.c1), p.loudness), null, floor);
            });
            pairs.sort(function (x, y) { return x.d - y.d; });
            return pairs;
        });

        // smoothing: the path of least distance plus the cost of changing settings
        var meanD = 0;
        choices.forEach(function (c) { meanD += c[0].d; });
        meanD = meanD / (choices.length || 1) || 1;
        var lambda = p.change * meanD;
        var setting = function (c) { return c && c.e >= 0 ? c.e : -1; };
        var changes = function (x, y) {
            var n = 0;
            // silence (or volume alone) costs nothing: only a new AUDC or AUDF on a sounding channel
            if (setting(x.c0) !== setting(y.c0) && setting(y.c0) >= 0) n++;
            if (setting(x.c1) !== setting(y.c1) && setting(y.c1) >= 0) n++;
            return n;
        };
        var cost = [], back = [];
        for (var k = 0; k < choices.length; k++) {
            cost.push(new Float64Array(choices[k].length));
            back.push(new Int32Array(choices[k].length));
            for (var j = 0; j < choices[k].length; j++) {
                var here = choices[k][j].d;
                if (!k) { cost[k][j] = here; continue; }
                var best = Infinity, from = 0;
                for (var i = 0; i < choices[k - 1].length; i++) {
                    var t = cost[k - 1][i] + lambda * changes(choices[k - 1][i], choices[k][j]);
                    if (t < best) { best = t; from = i; }
                }
                cost[k][j] = best + here;
                back[k][j] = from;
            }
        }
        var path = new Array(choices.length);
        if (choices.length) {
            var last = choices.length - 1, at = 0;
            for (j = 1; j < choices[last].length; j++) if (cost[last][j] < cost[last][at]) at = j;
            for (k = last; k >= 0; k--) { path[k] = choices[k][at]; at = back[k][at]; }
        }

        // the updates; a silent channel keeps its last AUDC and AUDF (no change to glitch) at AUDV 0
        var bytes = new Uint8Array(4 * path.length);
        var keepC = [0, 0], keepF = [0, 0];
        path.forEach(function (pick, k) {
            [pick.c0, pick.c1].forEach(function (c, chn) {
                var v = 0;
                if (c && c.e >= 0) {
                    keepC[chn] = lib.entries[c.e].audc;
                    keepF[chn] = lib.entries[c.e].audf;
                    if (p.fine && tonal[k]) keepF[chn] = fineAudf(lib.entries[c.e], tonal[k], chn, lib.setup.rate);
                    v = c.v;
                }
                bytes[4 * k + 2 * chn] = keepC[chn] | v << 4;
                bytes[4 * k + 2 * chn + 1] = keepF[chn];
            });
        });
        // the preview maps the output back to the source's level: output power = source power * gain, around
        // the output's mean
        var conv = S.synthConversion(bytes, { tv: p.tv, units: p.units, fine: p.fine }, { center: 0, half: 1, scale: Math.sqrt(gain) });
        var r = S.render(conv), mean = 0;
        for (var m = 0; m < r.data.length; m++) mean += r.data[m];
        conv.map.center = r.data.length ? mean / r.data.length : 0;
        // every setting that made it, so kept conversions compare as they should
        conv.params = Object.assign({}, conv.params, p);
        conv.analysis = { gain: gain, lambda: lambda, distance: meanD, frames: an.frames.length, pitch: Float32Array.from(tonal) };
        var seconds = r.data.length / r.rate;
        conv.metrics = {
            writes: conv.count, seconds: seconds, rate: conv.rate, bytes: bytes.length,
            bytesPerSecond: bytes.length / (seconds || 1), clipped: 0
        };
        report(0.9);
        conv.metrics.lsd = compare(conv, source, p, an).lsd;
        report(1);
        return conv;
    }

    // ------------------------------------------------------------------ judging

    // The log-spectral distance (dB) between the exact render of a synth conversion and the source, frame by
    // frame in the same bands (what is params.range under the frame's loudest band counts as that), with the
    // level matched (the mean log difference removed); frames 60 dB under the source's loudest are left out.
    // Returns { lsd, frames, offset (dB) }.
    function compare(conv, source, params, analysis) {
        var p = normalize(Object.assign({ tv: conv.params.tv, units: conv.params.units }, params || {}));
        // the source's analysis, if the caller has it (resynthesize's, made with the same settings)
        var an = analysis || analyze(source, p);
        var lib = library(p), a = lib.setup;
        var r = S.render(conv);
        var mean = 0;
        for (var i = 0; i < r.data.length; i++) mean += r.data[i];
        mean /= r.data.length || 1;
        var n = Math.min(an.frames.length, conv.count);
        var g = conv.map.scale * conv.map.scale;          // source power to output power
        var diffs = [], sum = 0, used = 0;
        for (var k = 0; k < n; k++) {
            var got = bandPower(r.data, k * an.hop + an.hop / 2 - a.size / 2, a, mean);
            var want = an.frames[k], tw = 0, top = 0;
            for (var b = 0; b < want.length; b++) { tw += want[b]; if (want[b] > top) top = want[b]; }
            // frames 60 dB under the loudest are left out; in the rest, what is `range` dB under the frame's
            // loudest band doesn't count, as in the choice
            if (tw < an.peak * 1e-6) continue;
            var floor = top * g * Math.pow(10, -p.judgeRange / 10);
            var d = new Float64Array(want.length);
            for (b = 0; b < want.length; b++) {
                d[b] = 10 * Math.log10(got[b] + floor) - 10 * Math.log10(want[b] * g + floor);
                sum += d[b];
                used++;
            }
            diffs.push(d);
        }
        var offset = used ? sum / used : 0, total = 0;
        diffs.forEach(function (d) {
            var s = 0;
            for (var b = 0; b < d.length; b++) s += (d[b] - offset) * (d[b] - offset);
            total += Math.sqrt(s / d.length);
        });
        return { lsd: diffs.length ? total / diffs.length : NaN, frames: diffs.length, offset: offset };
    }

    return {
        DEFAULTS: DEFAULTS,
        library: library,
        analyze: analyze,
        resynthesize: resynthesize,
        compare: compare
    };
}));

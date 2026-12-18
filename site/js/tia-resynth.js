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
//   mix(tones, sample, params[, progress[, whole]])
//                                  a mixed conversion (TiaSample.mixConversion) for the player sammix: tones
//                                  resynthesized on channel 0, the sample as PCM on channel 1
//   leadTrack(x, rate)             the lead tracker's pitch (Hz, 0 for a rest) every 512 samples of x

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
        tracker: 'notes',       // how the pitch is tracked: 'notes' (YIN: one clean period, notes that hold) or 'lead'
                                // (the strongest line's harmonics, frame to frame: a lead that bends and glides, or
                                // is detuned against itself, over a bass; section 12, "The lead tracker")
        voicing: 0.2,           // YIN's aperiodicity under which a frame is tonal
        tolerance: 50,          // cents: how far from the pitch channel 0 may play (further when no setting is
                                // that close: the nearest, and up to half this beyond it)
        presence: 20,           // dB: a pitch whose band is further under the frame's loudest isn't sounding (the
                                // common period of a chord's notes, for one): the frame isn't tonal
        loudness: 4,            // the weight, in bands, of the total power in the choice: so the level follows the
                                // source's too, and not the spectrum's shape alone
        rumble: false,          // whether frames without a pitch may take AUDC 2 and 3 (pulses 2-67 times a second):
                                // they played a sweep's start, and a fifth of an organ recording, as clicks
        fineTolerance: 10,      // cents: the same with finer pitch, where the error is what a fraction reaches
        style: 'sound',         // 'sound': match the spectra (all of the above). 'melody': follow the melody's
                                // pitch and loudness on one waveform (the settings below). 'drums': hits, the low
                                // ones on channel 0 and the rest on channel 1 as noise, each sounding from its onset
                                // while it lasts (section 12, "Drums"); on one channel, the low hits where they
                                // sound and the rest's noise between them
        wave: 'square',         // melody: the waveform, 'square' (AUDC 4, 12), 'pulse' (6, 14) or 'buzz' (1)
        second: 'off',          // melody: channel 1, 'off', 'up' (an octave above) or 'down' (an octave below)
        octave: 0,              // melody: octaves to move the tune by, -1 to 1
        compress: 1,            // melody: the loudness's range divided by this (2: 2 to 1)
        voice: 'strongest',     // melody (with the notes tracker): the voice to follow where several sound: 'strongest' (the pitch tracker's),
                                // 'top' (the highest), 'bottom' (the lowest) or 'smooth' (the one that moves least
                                // from note to note, of the strong ones)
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
        if (out.tracker !== 'notes' && out.tracker !== 'lead') throw new Error('tracker must be notes or lead');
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
        if (e[W] < 1e-9 * W) return { f0: 0, ap: 1, at: 1, down: 1, up: 1 };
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
            // and the difference against the energy, 0 for a perfect repeat and 1 for none: unlike d', it has no
            // leaning to longer lags, so it can tell a period from twice it
            w.r[t] = dt / (e[W] + (e[t + W] - e[t]) || 1);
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
        // the octave candidates, by that difference: at the period, twice it (an octave down: a pitch whose
        // octave above is the stronger, as an organ's 4' pipe can be) and half (an octave up), the deepest
        // within a lag or two
        var r = w.r;
        var dip = function (lag) {
            if (!(lag >= 2 && lag + 2 < L)) return 1;
            var lo2 = Math.max(1, Math.floor(lag) - 1), hi2 = Math.min(L - 2, Math.ceil(lag) + 1), j0 = lo2;
            for (var j = lo2; j <= hi2; j++) if (r[j] < r[j0]) j0 = j;
            // between the lags, by a parabola: a period that isn't a whole number of samples doesn't repeat
            // cleanly at any whole lag, and at twice it may come nearer one
            var y0 = r[j0 - 1], y1 = r[j0], y2 = r[j0 + 1], den = y0 - 2 * y1 + y2;
            var m2 = den > 0 ? y1 - (y0 - y2) * (y0 - y2) / (8 * den) : y1;
            return Math.max(0, Math.min(1, m2));
        };
        return { f0: rate / period, ap: ap, at: dip(period), down: dip(2 * period), up: period / 2 >= lo ? dip(period / 2) : 1 };
    }

    function yinScratch() {
        var N = YIN.n;
        return { re: new Float64Array(N), im: new Float64Array(N), pr: new Float64Array(N), pi: new Float64Array(N),
            e: new Float64Array(YIN.window + YIN.lag + 1), d: new Float64Array(YIN.lag), r: new Float64Array(YIN.lag) };
    }

    // The pitch track of x: { f0: Float32Array, ap: Float32Array }, a value every YIN.step samples
    function pitchTrack(x, rate, threshold) {
        var n = Math.ceil(x.length / YIN.step) + 1, w = yinScratch();
        var f0 = new Float32Array(n), ap = new Float32Array(n), at = new Float32Array(n), down = new Float32Array(n), up = new Float32Array(n);
        for (var m = 0; m < n; m++) {
            var r = yin(x, m * YIN.step, rate, threshold, w);
            f0[m] = r.f0;
            ap[m] = r.ap;
            at[m] = r.at;
            down[m] = r.down;
            up[m] = r.up;
        }
        return { f0: f0, ap: ap, at: at, down: down, up: up };
    }

    function cents(a, b) { return 1200 * Math.log(a / b) / Math.LN2; }

    // ------------------------------------------------------------------ several pitches at once

    // The notes sounding together (after Klapuri, "Multiple fundamental frequency estimation by summing harmonic
    // amplitudes", 2006): in a spectrum of 4096 points (130 ms), each pitch on a grid of a fifth of a semitone
    // from 55 Hz to 1.76 kHz scores the weighted peaks at its first 10 harmonics; the best is a voice. Its
    // harmonics are then taken out, by as much as harmonics falling off from its fundamental would have (so a voice
    // an octave up, whose harmonics it shares, keeps what is beyond that), and the next best is found, up to
    // VOICES.most voices, while each scores at least VOICES.least of the first and its fundamental sounds. Returns [{ f (Hz, refined from the peaks), s (score) }].
    var VOICES = { n: 4096, lowest: 55, highest: 1760, perSemitone: 5, harmonics: 10, cancel: 40, most: 3, least: 0.4, fundamental: 0.25 };

    function voiceScratch(rate) {
        var V = VOICES, grid = [];
        for (var f = V.lowest; f <= V.highest; f *= Math.pow(2, 1 / (12 * V.perSemitone))) grid.push(f);
        var win = new Float64Array(V.n);
        for (var i = 0; i < V.n; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / V.n);
        return { grid: grid, win: win, re: new Float64Array(V.n), im: new Float64Array(V.n), mag: new Float64Array(V.n / 2),
            binHz: rate / V.n, weights: Array.from({ length: V.harmonics }, function (_, h) { return Math.pow(0.8, h); }) };
    }

    // the strongest bin within a quarter tone (or `width`, a fraction) of a frequency: { b, a }
    function peakNear(mag, f, binHz, width) {
        var c = f / binHz, w = Math.max(1, c * (width || 0.03)), lo = Math.max(1, Math.floor(c - w)), hi = Math.min(mag.length - 2, Math.ceil(c + w));
        var b = lo;
        for (var j = lo; j <= hi; j++) if (mag[j] > mag[b]) b = j;
        return { b: b, a: hi >= lo ? mag[b] : 0 };
    }

    function voicesAt(x, center, w) {
        var V = VOICES, n = V.n, s0 = Math.round(center - n / 2), i;
        for (i = 0; i < n; i++) {
            var j = s0 + i;
            w.re[i] = (j >= 0 && j < x.length ? x[j] : 0) * w.win[i];
            w.im[i] = 0;
        }
        fft(w.re, w.im);
        var mag = w.mag;
        for (i = 0; i < n / 2; i++) mag[i] = Math.sqrt(Math.sqrt(w.re[i] * w.re[i] + w.im[i] * w.im[i]));   // compressed
        var out = [], first = 0, nyq = (n / 2 - 2) * w.binHz;
        for (var v = 0; v < V.most; v++) {
            var best = -1, bestS = 0;
            for (var g = 0; g < w.grid.length; g++) {
                var f = w.grid[g], sc = 0;
                for (var h = 1; h <= V.harmonics && h * f < nyq; h++) sc += w.weights[h - 1] * peakNear(mag, h * f, w.binHz).a;
                if (sc > bestS) { bestS = sc; best = g; }
            }
            if (best < 0 || (v && bestS < V.least * first)) break;
            if (!v) first = bestS;
            // a voice's own fundamental must sound (what is left over after taking a voice out scores a little
            // everywhere)
            var top = 0;
            for (i = 1; i < mag.length; i++) if (mag[i] > top) top = mag[i];
            var fa = peakNear(mag, w.grid[best], w.binHz).a;
            if (v && fa < V.fundamental * top) break;
            // and at least one more harmonic (the 2nd or 3rd, at 0.3 of it): a partial left over alone is not a voice
            // (within an eighth of a tone of the exact multiple: wider, other voices' leftover partials pass for them)
            var f1 = peakNear(mag, w.grid[best], w.binHz).b * w.binHz;
            if (v && Math.max(peakNear(mag, 2 * f1, w.binHz, 0.012).a, peakNear(mag, 3 * f1, w.binHz, 0.012).a) < 0.3 * fa) break;
            // the pitch from its first harmonics' peaks (those at 0.3 of the fundamental or more: a square's even ones
            // are noise), each placed between bins by a parabola on the log
            // (its harmonics are taken out up to the 40th: past the 10th that score, a square's 11th and 13th were
            // left to pass for another voice)
            var f0 = w.grid[best], num = 0, den = 0, amps = [];
            for (h = 1; h <= V.cancel && h * f0 < nyq; h++) {
                var pk = peakNear(mag, h * f0, w.binHz);
                amps.push(pk);
                if (h <= 4 && pk.a >= 0.3 * (amps[0] ? amps[0].a : 0)) {
                    var y0 = Math.log(mag[pk.b - 1] + 1e-12), y1 = Math.log(mag[pk.b] + 1e-12), y2 = Math.log(mag[pk.b + 1] + 1e-12);
                    var dd = y0 - 2 * y1 + y2, off = dd < 0 ? Math.max(-0.5, Math.min(0.5, (y0 - y2) / (2 * dd))) : 0;
                    num += pk.a * (pk.b + off) * w.binHz / h;
                    den += pk.a;
                }
            }
            out.push({ f: den ? num / den : f0, s: bestS });
            // take out what the voice gives its harmonics, as falling off from its fundamental (1/h in amplitude: a
            // square's or a sawtooth's), no more than is there, over each peak's main lobe:
            // a square's missing even harmonics cost nothing, and a voice an octave up keeps what is beyond it
            var a1 = Math.max(amps[0] ? amps[0].a * amps[0].a : 0, 1e-12);      // linear
            // a square has only odd harmonics: when the even ones are mostly missing (by their median, so that
            // another voice on one of them doesn't hide it), the voice takes none of them, and a voice two octaves
            // up (at its 4th) keeps its own
            var med = function (hs) {
                var v2 = hs.filter(function (q) { return q - 1 < amps.length; }).map(function (q) { return amps[q - 1].a; }).sort(function (x, y) { return x - y; });
                return v2.length ? v2[(v2.length - 1) >> 1] : 0;      // the lower middle: one shared harmonic can't tip it
            };
            var oddOnly = med([2, 4, 6, 8]) < 0.3 * med([3, 5, 7, 9]);
            // (on the linear scale, where two voices in one bin roughly add: on the compressed one, taking one
            // voice's share out took too much of the other's)
            for (h = 0; h < amps.length; h++) {
                var a = amps[h].a * amps[h].a;
                if (!a || (oddOnly && (h + 1) % 2 === 0)) continue;
                var keep = Math.sqrt(Math.max(0, a - a1 / (h + 1)) / a);
                for (var b = Math.max(0, amps[h].b - 2); b <= Math.min(mag.length - 1, amps[h].b + 2); b++) mag[b] *= keep;
            }
        }
        return out;
    }

    // ------------------------------------------------------------------ the lead

    // The lead tracker, for a line YIN can't hold: a synth lead that bends and glides, or is detuned against itself
    // (two oscillators a few cents apart beat, so no period repeats cleanly), over a bass and a pad. Every YIN.step,
    // in a short spectrum (1024 samples, 33 ms, so a glide doesn't smear), the strongest peaks each propose a pitch,
    // as the 1st to 4th harmonic of it, scored by the peaks at its first harmonics (within 3%: a detuned or bending
    // partial is wide). Then the cheapest path over the frames: a pitch costs how much less it scores than the
    // frame's best and how many octaves it is under the highest strong one (else a bass, rich in harmonics, outscores
    // a lead); a move costs a little by its size, so a glide is cheap, and a jump a little more; a rest costs too
    // (a quiet frame's nothing). On a gliding, detuned saw over a saw bass and a pad: within 50 cents 90% of the
    // time, the rest in its changes of note.
    var LEAD = { window: 1024, n: 4096, lowest: 100, highest: 4000, peaks: 6, divisors: 4, harmonics: 6, width: 0.03, decay: 0.7,
        floor: -40, top: 0.6, glide: 0.002, jump: 0.25, far: 0.5, rest: 0.6, restCost: 2.5, quiet: 1e-4 };

    function leadScratch() {
        var win = new Float64Array(LEAD.window);
        for (var i = 0; i < LEAD.window; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / LEAD.window);
        return { win: win, re: new Float64Array(LEAD.n), im: new Float64Array(LEAD.n), mag: new Float64Array(LEAD.n / 2) };
    }

    // One step's candidates: { cands: [{ f, s }], energy }
    function leadAt(x, center, rate, w) {
        var N = LEAD.n, W = LEAD.window, s0 = Math.round(center - W / 2), i, k;
        w.re.fill(0);
        w.im.fill(0);
        for (i = 0; i < W; i++) {
            var j = s0 + i;
            w.re[i] = (j >= 0 && j < x.length ? x[j] : 0) * w.win[i];
        }
        fft(w.re, w.im);
        var binHz = rate / N, mag = w.mag, energy = 0;
        for (k = 0; k < N / 2; k++) {
            mag[k] = Math.sqrt(w.re[k] * w.re[k] + w.im[k] * w.im[k]);
            energy += mag[k] * mag[k];
        }
        // the peaks, placed between bins by a parabola on the log
        var peaks = [], hiBin = Math.min(N / 2 - 1, LEAD.highest * LEAD.harmonics / binHz);
        for (k = Math.max(2, Math.floor(LEAD.lowest / binHz)); k < hiBin; k++) {
            if (!(mag[k] > mag[k - 1] && mag[k] >= mag[k + 1])) continue;
            var y0 = Math.log(mag[k - 1] + 1e-12), y1 = Math.log(mag[k] + 1e-12), y2 = Math.log(mag[k + 1] + 1e-12), d = y0 - 2 * y1 + y2;
            peaks.push({ f: (k + (d < 0 ? Math.max(-0.5, Math.min(0.5, (y0 - y2) / (2 * d))) : 0)) * binHz, a: mag[k] });
        }
        peaks.sort(function (a, b) { return b.a - a.a; });
        var cands = [], top = peaks.length ? peaks[0].a : 0, least = top * Math.pow(10, LEAD.floor / 20);
        var at = function (f) {
            var best = 0;
            for (var q = 0; q < peaks.length; q++) if (Math.abs(peaks[q].f / f - 1) < LEAD.width && peaks[q].a > best) best = peaks[q].a;
            return best;
        };
        for (var pi = 0; pi < Math.min(LEAD.peaks, peaks.length) && peaks[pi].a >= least; pi++) {
            for (var h = 1; h <= LEAD.divisors; h++) {
                var f = peaks[pi].f / h;
                if (f < LEAD.lowest || f > LEAD.highest) continue;
                if (cands.some(function (c) { return Math.abs(cents(c.f, f)) < 40; })) continue;
                var sc = 0;
                for (var g = 1; g <= LEAD.harmonics; g++) sc += Math.pow(LEAD.decay, g - 1) * at(g * f);
                cands.push({ f: f, s: sc });
            }
        }
        return { cands: cands, energy: energy };
    }

    // The lead's pitch every YIN.step samples (0 for a rest): Float32Array
    function leadTrack(x, rate) {
        var n = Math.ceil(x.length / YIN.step) + 1, w = leadScratch(), steps = [], m, j, i;
        for (m = 0; m < n; m++) steps.push(leadAt(x, m * YIN.step, rate, w));
        // quiet: under LEAD.quiet of the loudest steps (but the top 2%)
        var es = steps.map(function (st) { return st.energy; }).sort(function (a, b) { return a - b; });
        var loud = es.length ? es[Math.min(es.length - 1, Math.floor(0.98 * es.length))] : 0;
        var states = steps.map(function (st) {
            var quiet = st.energy <= loud * LEAD.quiet, best = 1e-12, hi = 0;
            st.cands.forEach(function (c) { if (c.s > best) best = c.s; });
            st.cands.forEach(function (c) { if (c.s > 0.5 * best && c.f > hi) hi = c.f; });
            var out = [{ f: 0, c: quiet ? 0 : LEAD.restCost }];
            st.cands.forEach(function (c) {
                out.push({ f: c.f, c: -Math.log(Math.max(1e-6, c.s / best)) + LEAD.top * Math.max(0, Math.log(hi / c.f) / Math.LN2) + (quiet ? 2 : 0) });
            });
            return out;
        });
        var trans = function (a, b) {
            if (!a.f && !b.f) return 0;
            if (!a.f || !b.f) return LEAD.rest;
            var d = Math.abs(cents(b.f, a.f));
            return LEAD.glide * Math.min(d, 1200) + (d > 150 ? LEAD.jump : 0) + (d > 950 ? LEAD.far : 0);
        };
        var cost = [], back = [];
        for (m = 0; m < n; m++) {
            cost.push(new Float64Array(states[m].length));
            back.push(new Int32Array(states[m].length));
            for (j = 0; j < states[m].length; j++) {
                if (!m) { cost[m][j] = states[m][j].c; continue; }
                var best = Infinity, from = 0;
                for (i = 0; i < states[m - 1].length; i++) {
                    var t = cost[m - 1][i] + trans(states[m - 1][i], states[m][j]);
                    if (t < best) { best = t; from = i; }
                }
                cost[m][j] = best + states[m][j].c;
                back[m][j] = from;
            }
        }
        var line = new Float32Array(n);
        if (n) {
            var at = 0;
            for (j = 1; j < cost[n - 1].length; j++) if (cost[n - 1][j] < cost[n - 1][at]) at = j;
            for (m = n - 1; m >= 0; m--) { line[m] = states[m][at].f; at = back[m][at]; }
        }
        return line;
    }

    // A track's value at a sample position: between its two steps, on the log of the pitch while both sound and are
    // within 3 semitones (a glide), else the nearer
    function trackAt(line, pos) {
        var u = pos / YIN.step, a = Math.max(0, Math.min(line.length - 1, Math.floor(u))), b = Math.min(line.length - 1, a + 1), t = u - a;
        var fa = line[a], fb = line[b];
        if (fa > 0 && fb > 0 && Math.abs(cents(fb, fa)) <= 300) return fa * Math.pow(fb / fa, Math.max(0, Math.min(1, t)));
        return t < 0.5 ? fa : fb;
    }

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
        var frames = [], peak = 0, power = new Float64Array(updates);
        for (var k = 0; k < updates; k++) {
            // the signal's mean power over the update's span (the bands hold averages, not sums)
            var ms = 0, c0 = k * hop, c1 = Math.min(count, c0 + hop);
            for (var q = c0; q < c1; q++) ms += x[q] * x[q];
            power[k] = c1 > c0 ? ms / (c1 - c0) : 0;
            // centered on the update's span
            var fp = bandPower(x, k * hop + hop / 2 - a.size / 2, a, 0);
            var total = 0;
            for (var b = 0; b < fp.length; b++) total += fp[b];
            if (total > peak) peak = total;
            frames.push(fp);
        }
        // the pitch at each frame's center, from the track's nearest value
        var pitch = null;
        if (p.pitch && p.style !== 'drums') {
            var track = pitchTrack(x, rate, p.voicing);
            pitch = { f0: new Float32Array(updates), ap: new Float32Array(updates), at: new Float32Array(updates),
                down: new Float32Array(updates), up: new Float32Array(updates) };
            for (k = 0; k < updates; k++) {
                var m = Math.min(track.f0.length - 1, Math.round((k * hop + hop / 2) / YIN.step));
                pitch.f0[k] = track.f0[m];
                pitch.ap[k] = track.ap[m];
                pitch.at[k] = track.at[m];
                pitch.down[k] = track.down[m];
                pitch.up[k] = track.up[m];
            }
        }
        // the lead's pitch per frame, for the lead tracker
        var lead = null;
        if (p.pitch && p.tracker === 'lead') {
            var lt = leadTrack(x, rate);
            lead = new Float32Array(updates);
            for (k = 0; k < updates; k++) lead[k] = trackAt(lt, k * hop + hop / 2);
        }
        // the voices sounding together, for the melody style's Voice setting
        var voices = null;
        if (p.style === 'melody' && p.voice !== 'strongest' && p.tracker !== 'lead') {
            var vw = voiceScratch(rate), cache = {};
            voices = [];
            for (k = 0; k < updates; k++) {
                var vm = Math.round((k * hop + hop / 2) / YIN.step);
                voices.push(cache[vm] || (cache[vm] = voicesAt(x, vm * YIN.step, vw)));
            }
        }
        return { params: p, frames: frames, peak: peak, rate: rate, hop: hop, samples: count, pitch: pitch, power: power, voices: voices, lead: lead, signal: x };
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
        if (an.params.style === 'melody') return melody(source, an, report);
        if (an.params.style === 'drums') return drums(source, an, report);
        if (an.params.style !== 'sound') throw new Error('style must be sound, melody or drums');
        var p = an.params, lib = library(p);
        useLoudness(lib, p.loudness);
        // every setting but the rumbles (AUDC 2 and 3), for frames without a pitch
        if (!lib.calm) lib.calm = lib.entries.map(function (en, e) { return en.audc === 2 || en.audc === 3 ? -1 : e; }).filter(function (e) { return e >= 0; });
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
        // (the lead tracker's pitch, where it has one)
        var tonal = an.frames.map(function (fp, k) {
            var f = an.lead ? an.lead[k] : an.pitch ? an.pitch.f0[k] : 0;
            if (!(f > 0) || (!an.lead && an.pitch.ap[k] >= p.voicing)) return 0;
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
            if (!list) list = list1 = shortlist(target, lib, floor, p.shortlist, p.rumble ? null : lib.calm);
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
        return finish(bytes, p, gain, source, an,
            { gain: gain, lambda: lambda, distance: meanD, frames: an.frames.length, pitch: Float32Array.from(tonal) }, report);
    }

    // The conversion from the updates, with its preview's level, its settings, analysis and metrics
    function finish(bytes, p, gain, source, an, analysis, report) {
        // the preview maps the output back to the source's level: output power = source power * gain, around
        // the output's mean
        var conv = S.synthConversion(bytes, { tv: p.tv, units: p.units, fine: p.fine }, { center: 0, half: 1, scale: Math.sqrt(gain) });
        var r = S.render(conv), mean = 0;
        for (var m = 0; m < r.data.length; m++) mean += r.data[m];
        conv.map.center = r.data.length ? mean / r.data.length : 0;
        // the preview at the source's level, measured: the render's RMS over the source's (the gain worked out
        // above is in the analysis's units, which the melody style's loudness isn't, and B played 28 dB quiet)
        var rq = 0, sq = 0, sm = 0;
        for (m = 0; m < r.data.length; m++) rq += (r.data[m] - conv.map.center) * (r.data[m] - conv.map.center);
        for (m = 0; m < source.data.length; m++) sm += source.data[m];
        sm /= source.data.length || 1;
        for (m = 0; m < source.data.length; m++) sq += (source.data[m] - sm) * (source.data[m] - sm);
        if (rq > 0 && sq > 0) conv.map.scale = Math.sqrt(rq / r.data.length) / Math.sqrt(sq / source.data.length);
        // every setting that made it, so kept conversions compare as they should
        conv.params = Object.assign({}, conv.params, p);
        conv.analysis = analysis;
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

    // ------------------------------------------------------------------ the melody style

    // The tune as one line of pitch: per frame, a rest or one of three candidates, YIN's pitch and the octaves
    // under and over it, each costing how badly the sound repeats at that period (the difference against the
    // energy; the octaves a little more, as a tone repeats at twice its period too), plus a cost for each step
    // by its size, much more for a jump wider than a sixth, a cost for each rest, and one for straying more
    // than an octave from the tune's register (a second pass, around the first's median: an organ's pedal
    // voice). The cheapest path over the frames. Read frame by frame, an organ's octave pipe made the pitch
    // jump an octave 40 times in 12 s of a fugue; on the path the octave holds where the sound repeats at it.
    // A real octave leap shorter than about 0.3 s plays in the octave before it.
    var MELODY = { octaveBias: 0.07, step: 0.02, octaveJump: 0.3, rest: 0.1, loudRest: 0.5, gate: -35, quietNote: 1, hold: 0.06, shortest: 0.06,
        register: 1, weaker: 0.5, otherVoice: 1, twin: 0.15,
        smoothWeaker: 0.25 };

    function melodyLine(an, quiet, register) {
        var n = an.frames.length, pt = an.pitch, states = [], cost = [], back = [];
        // a frame's costs count by its length (as a 60th of a second's), so a note needs the same time to win
        // at any update rate
        var w = an.hop / an.rate * 60;
        var voice = an.params.voice;
        // away from the tune's register by more than an octave (another voice: an organ's pedal), a cost that grows
        // with the distance
        var away = function (g) {
            if (!register) return 0;
            var o = Math.abs(Math.log(g / register) / Math.LN2) - 1;
            return o > 0 ? MELODY.register * o * o : 0;
        };
        for (var k = 0; k < n; k++) {
            var f = pt.f0[k], st = [{ f: 0, c: w * (quiet[k] ? 0 : MELODY.loudRest) }], extra = quiet[k] ? MELODY.quietNote : 0;
            if (an.voices) {
                // the voices sounding together: each costs how much less it scores than the strongest, and how many
                // octaves it is under the highest ('top') or over the lowest ('bottom')
                var vs = an.voices[k];
                if (vs.length) {
                    var best = Math.max.apply(null, vs.map(function (x) { return x.s; }));
                    var hi = Math.max.apply(null, vs.map(function (x) { return x.f; })), lo = Math.min.apply(null, vs.map(function (x) { return x.f; }));
                    vs.forEach(function (x) {
                        // and its octaves, a little dearer: a voice doubled an octave up (an organ's 4' pipe) is found in
                        // some frames and not others, and the line can hold its octave through them
                        [[1, 0], [2, MELODY.twin], [0.5, MELODY.twin]].forEach(function (o) {
                            var g = x.f * o[0];
                            // ('smooth': no end preferred; a weaker voice costs less, so the path's step costs decide more)
                            var off = voice === 'smooth' ? 0 : Math.max(0, voice === 'top' ? Math.log(hi / g) / Math.LN2 : Math.log(g / lo) / Math.LN2);
                            var weaker = voice === 'smooth' ? MELODY.smoothWeaker : MELODY.weaker;
                            st.push({ f: g, c: w * (weaker * (1 - x.s / best) + o[1] + MELODY.otherVoice * off + extra + away(g)) });
                        });
                    });
                }
            } else if (f > 0) {
                st.push({ f: f / 2, c: w * (pt.down[k] + MELODY.octaveBias + extra + away(f / 2)) },
                    { f: f, c: w * (pt.at[k] + extra + away(f)) },
                    { f: f * 2, c: w * (pt.up[k] + MELODY.octaveBias + extra + away(f * 2)) });
            }
            states.push(st);
        }
        var trans = function (a, b) {
            if (!a.f && !b.f) return 0;
            if (!a.f || !b.f) return MELODY.rest;
            // a step costs a little by its size (semitones, to an octave); a jump wider than a major sixth, which
            // a tune seldom makes and an octave pipe does (an octave, or an octave and a step), much more
            var d = Math.abs(cents(b.f, a.f));
            return MELODY.step * Math.min(d / 100, 12) + (d > 950 ? MELODY.octaveJump : 0);
        };
        for (k = 0; k < n; k++) {
            cost.push(new Float64Array(states[k].length));
            back.push(new Int32Array(states[k].length));
            for (var j = 0; j < states[k].length; j++) {
                if (!k) { cost[k][j] = states[k][j].c; continue; }
                var best = Infinity, from = 0;
                for (var i = 0; i < states[k - 1].length; i++) {
                    var t = cost[k - 1][i] + trans(states[k - 1][i], states[k][j]);
                    if (t < best) { best = t; from = i; }
                }
                cost[k][j] = best + states[k][j].c;
                back[k][j] = from;
            }
        }
        var line = new Float32Array(n);
        if (n) {
            var at = 0;
            for (j = 1; j < cost[n - 1].length; j++) if (cost[n - 1][j] < cost[n - 1][at]) at = j;
            for (k = n - 1; k >= 0; k--) { line[k] = states[k][at].f; at = back[k][at]; }
        }
        return line;
    }

    // The setting of a waveform's modes that plays f closest (with a fraction, if fine and the mode takes one),
    // keeping the previous frame's mode while it is within 15 cents: { audc, audf (the byte), err (cents) }
    var WAVES = { square: [4, 12], pulse: [6, 14], buzz: [1] };

    function melodySetting(f, wave, fine, rate, previous) {
        var options = [];
        WAVES[wave].forEach(function (c) {
            var x = rate / (PERIODS[c] * f) - 1, byte, period;
            if (fine && FRACTIONS[c]) {
                var n = Math.floor(x), frac = Math.round(8 * (x - n));
                if (frac === 8) { n++; frac = 0; }
                if (n < 0 || n > 31 || (frac && n > 30)) return;
                byte = frac << 5 | n;
                period = n + 1 + frac / 8;
            } else {
                byte = Math.round(x);
                if (byte < 0 || byte > 31) return;
                period = byte + 1;
            }
            options.push({ audc: c, audf: byte, err: Math.abs(cents(rate / (PERIODS[c] * period), f)) });
        });
        var kept = options.filter(function (o) { return o.audc === previous && o.err <= 15; })[0];
        if (kept) return kept;
        options.sort(function (a, b) { return a.err - b.err; });
        return options[0] || null;
    }

    // The range a waveform's modes play: [lowest, highest] Hz
    function waveRange(wave, fine, rate) {
        var lo = Infinity, hi = 0;
        WAVES[wave].forEach(function (c) {
            var top = fine && FRACTIONS[c] ? 32 - 1 / 8 : 32;      // AUDF 30 + 7/8, or 31
            lo = Math.min(lo, rate / (PERIODS[c] * top));
            hi = Math.max(hi, rate / PERIODS[c]);
        });
        return [lo, hi];
    }

    // The AUDV whose level, one channel against full, is nearest a level in dB (0: full); 0 under AUDV 1's by
    // more than half its step
    function audvFor(db, amp) {
        var best = 0, bestErr = Infinity;
        for (var v = 1; v < 16; v++) {
            var e = Math.abs(20 * Math.log10(amp[v] / amp[15]) - db);
            if (e < bestErr) { bestErr = e; best = v; }
        }
        var step = 20 * Math.log10(amp[2] / amp[1]);
        return db < 20 * Math.log10(amp[1] / amp[15]) - step / 2 ? 0 : best;
    }

    function melody(source, an, report) {
        var p = an.params, lib = library(p), rate = lib.setup.rate, n = an.frames.length;
        if (!WAVES[p.wave]) throw new Error('wave must be square, pulse or buzz');
        if (['off', 'up', 'down'].indexOf(p.second) < 0) throw new Error('second must be off, up or down');
        if (['strongest', 'top', 'bottom', 'smooth'].indexOf(p.voice) < 0) throw new Error('voice must be strongest, top, bottom or smooth');
        if (!an.pitch) throw new Error('the melody style needs the pitch tracked');
        // the loudness of each frame, in dB against the loudest but the top 2% (a click doesn't set the scale)
        var totals = Array.from(an.power);
        var sorted = totals.slice().sort(function (x, y) { return x - y; });
        var ref = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(0.98 * sorted.length))] : 0;
        var level = totals.map(function (t) { return ref > 0 && t > 0 ? 10 * Math.log10(t / ref) : -200; });
        var quiet = level.map(function (db) { return db < MELODY.gate; });
        // twice: the second time with the first line's median as the tune's register. The lead tracker's line is
        // its own path (quiet frames rest)
        var line;
        if (an.lead) line = an.lead.map(function (f, k) { return quiet[k] ? 0 : f; });
        else {
            line = melodyLine(an, quiet, 0);
            var heard = Array.from(line).filter(function (f) { return f > 0; }).sort(function (a, b) { return a - b; });
            if (heard.length) line = melodyLine(an, quiet, heard[heard.length >> 1]);
        }
        // a rest shorter than MELODY.hold s where the sound isn't quiet (a frame the reverb or another voice
        // muddied) holds the note before it: a dropout of a frame is a click
        var hold = Math.max(1, Math.round(MELODY.hold * an.rate / an.hop));
        for (var k = 1; k < n; k++) {
            if (line[k] || !line[k - 1]) continue;
            var e = k;
            while (e < n && !line[e] && !quiet[e]) e++;
            if (e < n && line[e] && e - k <= hold) for (var j = k; j < e; j++) line[j] = line[k - 1];
            k = e;
        }
        // a note shorter than MELODY.shortest s (a blip where two voices change at once, or where a held voice shows
        // through as another starts) continues the note before; not the lead's, whose glides pass through many
        // (its path is smoothed already)
        var shortest = Math.max(1, Math.round(MELODY.shortest * an.rate / an.hop));
        for (k = 1; k < n && !an.lead; k++) {
            if (!line[k] || !line[k - 1] || Math.abs(cents(line[k], line[k - 1])) < 50) continue;
            var e2 = k;
            while (e2 < n && line[e2] && Math.abs(cents(line[e2], line[k])) < 50) e2++;
            if (e2 - k < shortest && (e2 === n || line[e2])) for (var j2 = k; j2 < e2; j2++) line[j2] = line[k - 1];
            k = e2 - 1;
        }
        report(0.5);
        // the tune moved by whole octaves so most of its notes fit the waveform (the square's lowest is 164 Hz:
        // a fugue's lower voice wouldn't play), then by the octave setting; a note still outside is folded in
        var range = waveRange(p.wave, p.fine, rate), fits = function (f) { return f >= range[0] && f <= range[1]; };
        // (the least move that fits 90% of the notes the best move fits)
        var counts = {}, most = 0, auto = 0;
        [0, 1, -1, 2, -2].forEach(function (o) {
            var count = 0;
            for (var j = 0; j < n; j++) if (line[j] > 0 && fits(line[j] * Math.pow(2, o))) count++;
            counts[o] = count;
            most = Math.max(most, count);
        });
        for (var o = 0; o <= 2; o++) {
            if (counts[o] >= 0.9 * most) { auto = o; break; }
            if (counts[-o] >= 0.9 * most) { auto = -o; break; }
        }
        var shift = Math.pow(2, auto + Math.max(-1, Math.min(1, Math.round(p.octave))));
        var fold = function (f) {
            while (f > 0 && f < range[0]) f *= 2;
            while (f > range[1]) f /= 2;
            return f;
        };
        var bytes = new Uint8Array(4 * n), keepC = [0, 0], keepF = [0, 0], previous = [null, null];
        var played = new Float32Array(n);
        for (k = 0; k < n; k++) {
            var f = fold(line[k] * shift), v0 = 0;
            if (f > 0) {
                // the level, compressed, and never under AUDV 1 for a note
                v0 = Math.max(1, audvFor(Math.min(0, level[k]) / p.compress, lib.amp));
                var s0 = melodySetting(f, p.wave, p.fine, rate, previous[0]);
                if (s0) {
                    keepC[0] = s0.audc; keepF[0] = s0.audf; previous[0] = s0.audc;
                    played[k] = f;
                } else v0 = 0;
            }
            var v1 = 0;
            if (f > 0 && v0 && p.second !== 'off') {
                var s1 = melodySetting(fold(p.second === 'up' ? 2 * f : f / 2), p.wave, p.fine, rate, previous[1]);
                if (s1) {
                    keepC[1] = s1.audc; keepF[1] = s1.audf; previous[1] = s1.audc;
                    // 6 dB under the tune
                    v1 = audvFor(20 * Math.log10(lib.amp[v0] / lib.amp[15]) - 6, lib.amp);
                }
            }
            bytes[4 * k] = keepC[0] | v0 << 4;
            bytes[4 * k + 1] = keepF[0];
            bytes[4 * k + 2] = keepC[1] | v1 << 4;
            bytes[4 * k + 3] = keepF[1];
        }
        // the preview's level: a full-volume square against the loudness's reference
        var full = 0;
        lib.entries.forEach(function (en) { if (en.total > full) full = en.total; });
        var gain = ref > 0 ? full * lib.amp[15] * lib.amp[15] / ref : 1;
        var conv = finish(bytes, p, gain, source, an, { gain: gain, frames: n, pitch: played, line: line, octaves: auto }, report);
        // the notes: each start of a sounding pitch, after a rest or a change of more than half a semitone
        var notes = 0;
        for (k = 0; k < n; k++) if (played[k] && (!k || !played[k - 1] || Math.abs(cents(played[k], played[k - 1])) > 50)) notes++;
        conv.metrics.notes = notes;
        conv.metrics.octaves = auto + Math.max(-1, Math.min(1, Math.round(p.octave)));
        return conv;
    }

    // ------------------------------------------------------------------ the drums style

    // Drums, as a 2600 plays them: the low hits (kick, toms) on channel 0 and the rest (snare, hats, cymbals) on
    // channel 1, as noise, each sounding only from an onset in its part while the hit lasts, so nothing hisses
    // between them (8bitsound's gating, section 6). Channel 0's part is the signal under DRUMS.split, channel 1's
    // what is over DRUMS.splitHigh (Linkwitz-Riley filters: with one split, at 150 Hz, the start of a kick set off the
    // noise at full volume); between them (a snare's or a tom's body) neither. Each part has its own level,
    // onsets and gate. A sounding frame takes
    // the setting whose spectrum is closest to its part's in shape (the level is AUDV's): channel 0 among the tonal
    // settings near the low part's strongest frequency (a kick's falling pitch), channel 1 among the noise
    // settings. The volume follows the part's level against the loudest, its range divided by `compress`.
    var DRUMS = { split: 150, splitHigh: 500, rise: 6, smooth: 0.012, lag: 0.02, gap: 0.05, tail: 30, floor: 45, kickWindow: 2048, kickLowest: 30, kickHighest: 250,
        kickTolerance: 150, hold: 0.1, noise: [8] };

    // a 2nd-order Butterworth low or high pass at f (RBJ), run twice: a Linkwitz-Riley filter (the signal less its
    // low part is not its high part: the filter turns the phase, and most of a low sine was left)
    function crossover(x, f, rate, high) {
        var w = 2 * Math.PI * f / rate, c = Math.cos(w), al = Math.sin(w) / Math.SQRT2, a0 = 1 + al;
        var b0 = (high ? (1 + c) : (1 - c)) / 2 / a0, b1 = (high ? -(1 + c) : (1 - c)) / a0, a1 = -2 * c / a0, a2 = (1 - al) / a0;
        var y = Float64Array.from(x);
        for (var pass = 0; pass < 2; pass++) {
            var x1 = 0, x2 = 0, y1 = 0, y2 = 0;
            for (var i = 0; i < y.length; i++) {
                var v = y[i], o = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
                x2 = x1; x1 = v; y2 = y1; y1 = o;
                y[i] = o;
            }
        }
        return y;
    }

    // the strongest frequency of x between DRUMS.kickLowest and kickHighest around a center (Hz, 0 for none)
    function lowPeak(x, center, rate, w) {
        var N = DRUMS.kickWindow, s0 = Math.round(center - N / 2), i;
        for (i = 0; i < N; i++) {
            var j = s0 + i;
            w.re[i] = (j >= 0 && j < x.length ? x[j] : 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / N));
            w.im[i] = 0;
        }
        for (i = N; i < w.re.length; i++) { w.re[i] = 0; w.im[i] = 0; }
        fft(w.re, w.im);
        var binHz = rate / w.re.length, lo = Math.max(2, Math.floor(DRUMS.kickLowest / binHz)), hi = Math.ceil(DRUMS.kickHighest / binHz);
        var m = function (k) { return w.re[k] * w.re[k] + w.im[k] * w.im[k]; }, best = lo;
        for (i = lo; i <= hi; i++) if (m(i) > m(best)) best = i;
        if (!(m(best) > 0)) return 0;
        var y0 = Math.log(m(best - 1) + 1e-30), y1 = Math.log(m(best) + 1e-30), y2 = Math.log(m(best + 1) + 1e-30), d = y0 - 2 * y1 + y2;
        return (best + (d < 0 ? Math.max(-0.5, Math.min(0.5, (y0 - y2) / (2 * d))) : 0)) * binHz;
    }

    // a part's frames: { bands: [Float64Array], level: dB per frame (its mean power over the update) }
    function partFrames(x, an, a) {
        var hop = an.hop, n = an.frames.length, bands = [], level = new Float64Array(n);
        for (var k = 0; k < n; k++) {
            bands.push(bandPower(x, k * hop + hop / 2 - a.size / 2, a, 0));
            var ms = 0, c0 = k * hop, c1 = Math.min(x.length, c0 + hop);
            for (var q = c0; q < c1; q++) ms += x[q] * x[q];
            level[k] = 10 * Math.log10((c1 > c0 ? ms / (c1 - c0) : 0) + 1e-20);
        }
        return { bands: bands, level: level };
    }

    // when a part sounds: from an onset (its level, over DRUMS.smooth s, DRUMS.rise dB over its least in the
    // DRUMS.lag s before, and within DRUMS.floor dB of the loudest; a noise's level, frame by frame, flickers by
    // that much) while it stays within DRUMS.tail dB of the hit's peak. Returns { on: Uint8Array, start: Uint8Array
    // (1 at an onset), hits }
    function gate(level, loudest, perSecond) {
        var n = level.length, on = new Uint8Array(n), start = new Uint8Array(n), hits = 0, last = -Infinity, peak = -Infinity, sounding = false;
        var gap = Math.max(1, Math.round(DRUMS.gap * perSecond)), span = Math.max(1, Math.round(DRUMS.smooth * perSecond));
        var lag = Math.max(1, Math.round(DRUMS.lag * perSecond)), smooth = new Float64Array(n), sum = 0;
        for (var k = 0; k < n; k++) {
            sum += Math.pow(10, level[k] / 10);
            if (k >= span) sum -= Math.pow(10, level[k - span] / 10);
            smooth[k] = 10 * Math.log10(Math.max(sum, 0) / Math.min(span, k + 1) + 1e-20);
        }
        for (k = 0; k < n; k++) {
            var before = 200;
            for (var j = Math.max(0, k - lag); j < k; j++) before = Math.min(before, smooth[j]);
            if (!k) before = -200;
            if (smooth[k] >= loudest - DRUMS.floor && smooth[k] - before >= DRUMS.rise && k - last >= gap) {
                sounding = true;
                peak = level[k];
                last = k;
                hits++;
                start[k] = 1;
            }
            if (sounding) {
                peak = Math.max(peak, level[k]);
                if (level[k] < peak - DRUMS.tail || level[k] < loudest - DRUMS.floor) sounding = false;
            }
            on[k] = sounding ? 1 : 0;
        }
        return { on: on, start: start, hits: hits };
    }

    // how far a setting's spectrum is from a part's in shape: the mean squared difference of their logs over the
    // bands within `range` dB of the part's loudest, less its mean (the level is AUDV's)
    function shapeDistance(target, power, range) {
        var top = 0, b;
        for (b = 0; b < target.length; b++) if (target[b] > top) top = target[b];
        var floor = top * Math.pow(10, -range / 10), ptop = 0;
        for (b = 0; b < power.length; b++) if (power[b] > ptop) ptop = power[b];
        var pfloor = ptop * Math.pow(10, -range / 10), d = [], mean = 0;
        for (b = 0; b < target.length; b++) {
            var e = Math.log(target[b] + floor) - Math.log(power[b] + pfloor);
            d.push(e);
            mean += e;
        }
        mean /= d.length || 1;
        var s = 0;
        for (b = 0; b < d.length; b++) s += (d[b] - mean) * (d[b] - mean);
        return s / (d.length || 1);
    }

    function drums(source, an, report) {
        var p = an.params, lib = library(p), a = lib.setup, rate = a.rate, n = an.frames.length, x = an.signal;
        var perSecond = rate / an.hop;
        var low = crossover(x, DRUMS.split, rate, false), high = crossover(x, DRUMS.splitHigh, rate, true);
        var parts = [partFrames(low, an, a), partFrames(high, an, a)];
        report(0.3);
        // the loudest of either part (but the top 2%: a click doesn't set the scale), the reference for the gate
        // and the volume
        var all = Array.from(parts[0].level).concat(Array.from(parts[1].level)).sort(function (u, v) { return u - v; });
        var loudest = all.length ? all[Math.min(all.length - 1, Math.floor(0.98 * all.length))] : 0;
        var gates = parts.map(function (part) { return gate(part.level, loudest, perSecond); });
        // the settings each channel may play
        var tonal = [], noisy = [];
        lib.entries.forEach(function (en, e) {
            if (en.f0) tonal.push(e);
            if (DRUMS.noise.indexOf(en.audc) >= 0) noisy.push(e);
        });
        var w = { re: new Float64Array(4 * DRUMS.kickWindow), im: new Float64Array(4 * DRUMS.kickWindow) };
        var bytes = new Uint8Array(4 * n), keepC = [0, 0], keepF = [0, 0], previous = [-1, -1], kick = new Float32Array(n);
        var held = Math.max(1, Math.round(DRUMS.hold * perSecond)), since = [0, 0];
        for (var k = 0; k < n; k++) {
            if (k % 64 === 63) report(0.3 + 0.55 * k / n);
            for (var chn = 0; chn < 2; chn++) {
                var part = parts[chn], v = 0;
                if (gates[chn].on[k]) v = audvFor(Math.min(0, part.level[k] - loudest) / p.compress, lib.amp);
                if (v) {
                    var list = noisy;
                    if (!chn) {
                        // near the low part's strongest frequency
                        var f = lowPeak(low, k * an.hop + an.hop / 2, rate, w);
                        kick[k] = f;
                        list = tonal.filter(function (e) { return f > 0 && Math.abs(cents(lib.entries[e].f0, f)) <= DRUMS.kickTolerance; });
                        // a hit keeps its mode (AUDC) while one is near: another mode mid-kick is another timbre
                        var mode = previous[0] >= 0 && !gates[0].start[k] ? lib.entries[previous[0]].audc : -1;
                        var same = list.filter(function (e) { return lib.entries[e].audc === mode; });
                        if (same.length) list = same;
                        if (!list.length) list = tonal.slice().sort(function (u, z) {
                            return Math.abs(cents(lib.entries[u].f0, f || 60)) - Math.abs(cents(lib.entries[z].f0, f || 60));
                        }).slice(0, 4);
                    }
                    var best = -1, bestD = Infinity, prevD = Infinity;
                    list.forEach(function (e) {
                        var d = shapeDistance(part.bands[k], lib.entries[e].power, p.range);
                        if (d < bestD) { bestD = d; best = e; }
                        if (e === previous[chn]) prevD = d;
                    });
                    // the setting before holds while it is nearly as close, for DRUMS.hold s at least (a change of
                    // setting mid-hit is a click)
                    if (previous[chn] >= 0 && prevD < Infinity && (prevD <= bestD * 1.25 || since[chn] < held)) best = previous[chn];
                    if (best !== previous[chn]) since[chn] = 0;
                    since[chn]++;
                    previous[chn] = best;
                    keepC[chn] = lib.entries[best].audc;
                    keepF[chn] = lib.entries[best].audf;
                } else {
                    since[chn] = held;
                }
                bytes[4 * k + 2 * chn] = keepC[chn] | v << 4;
                bytes[4 * k + 2 * chn + 1] = keepF[chn];
            }
        }
        // one channel (the mixed player's): the low hits where they sound, else the rest's noise
        if (p.channels === 1) {
            for (k = 0; k < n; k++) {
                if (!(bytes[4 * k] >> 4)) { bytes[4 * k] = bytes[4 * k + 2]; bytes[4 * k + 1] = bytes[4 * k + 3]; }
                bytes[4 * k + 2] &= 15;
            }
        }
        var full = 0;
        lib.entries.forEach(function (en) { if (en.total > full) full = en.total; });
        var ref = Math.pow(10, loudest / 10);
        var gain = ref > 0 ? full * lib.amp[15] * lib.amp[15] / ref : 1;
        var conv = finish(bytes, p, gain, source, an, { gain: gain, frames: n, pitch: kick, hits: [gates[0].hits, gates[1].hits] }, report);
        conv.metrics.hits = gates[0].hits + gates[1].hits;
        return conv;
    }

    // ------------------------------------------------------------------ the mixed player

    // A mixed conversion (plan section 12, "The mixed player"), for the player sammix: `tones` resynthesized on
    // channel 0 alone (any style, as resynthesize() with params, on one channel, without finer pitch), and `sample`
    // as 4-bit PCM on channel 1, a value every pair of lines. params: those of resynthesize() (units: 4 to 254, even),
    // and for the sample `balance` (dB: its level against the tones', 0 keeping the two parts' balance in the
    // source, but never louder than its peak at full scale), `dither` ('none' or 'diffuse', error feedback) and `drive` (dB into a soft clipper). The sample's
    // values are chosen beside what channel 0 plays (TiaSample.mixQuantize), as the mix compresses one channel
    // while the other plays loud. `whole` ({ rate, data }, default the two parts added) is what the conversion is
    // judged against. Returns TiaSample.mixConversion's, with metrics (lsd against the whole, the tones' own
    // lsd and the sample's snr against its part) and analysis.
    var MIX = { balance: 0, dither: 'none', drive: 0 };

    function mix(tones, sample, params, progress, whole) {
        var report = typeof progress === 'function' ? progress : function () {};
        var q = Object.assign({}, MIX, params || {});
        var mp = S.mixParams(q);
        if (q.dither !== 'none' && q.dither !== 'diffuse') throw new Error('the sample\'s error feedback must be none or diffuse');
        if (!(typeof q.balance === 'number' && isFinite(q.balance))) throw new Error('balance must be a number of dB');
        if (sample.rate !== tones.rate) sample = { rate: tones.rate, data: S.resampleAt(sample.data, sample.rate, uniform(Math.round(sample.data.length / sample.rate * tones.rate), tones.rate)) };
        // channel 0: the tones, alone
        var rs = resynthesize(tones, Object.assign({}, q, { tv: mp.tv, units: mp.units, channels: 1, second: 'off', fine: false }), function (f) { report(0.75 * f); });
        var n = rs.count, u = mp.units, updates = new Uint8Array(2 * n);
        for (var k = 0; k < n; k++) { updates[2 * k] = rs.bytes[4 * k] & 0xff; updates[2 * k + 1] = rs.bytes[4 * k + 1] & 31; }
        // channel 1: the sample's targets, at the tones' output per unit of the source (the parts as loud as in the
        // source) moved by the balance, but its peak no louder than the channel's full scale (fit)
        var t = S.pcmTarget(sample, { tv: mp.tv, clock: 'stellerator', lines: 2, channels: 1, drive: Math.max(0, q.drive) });
        var half = t.half, ks = rs.map.scale > 0 && isFinite(rs.map.scale) ? rs.map.scale : 0;
        var matched = ks / half, scale = ks ? Math.min(t.scale, matched * Math.pow(10, q.balance / 20)) : t.scale;
        var y = new Float64Array(n * u);
        for (var i = 0; i < y.length; i++) y[i] = i < t.y.length ? half + (t.y[i] - t.center) * scale / t.scale : half;
        report(0.8);
        var alone = S.mixPlay(updates, null, u, n).zero;
        var quant = S.mixQuantize(y, alone, q.dither === 'diffuse' ? 1 : 0);
        var bytes = S.mixStream(updates, quant.values, u);
        var keep = {};
        Object.keys(rs.params).forEach(function (key) { keep[key] = rs.params[key]; });
        delete keep.synth; delete keep.channels; delete keep.second; delete keep.fine;
        var conv = S.mixConversion(bytes, Object.assign(keep, { balance: q.balance, dither: q.dither, drive: q.drive }, mp));
        report(0.85);
        // the preview at the whole's level, as finish() does: the render's RMS over the whole's
        if (!whole) {
            var sum = new Float32Array(Math.max(tones.data.length, sample.data.length));
            for (i = 0; i < sum.length; i++) sum[i] = (tones.data[i] || 0) + (sample.data[i] || 0);
            whole = { rate: tones.rate, data: sum };
        }
        var r = S.render(conv), mean = 0;
        for (i = 0; i < r.data.length; i++) mean += r.data[i];
        mean /= r.data.length || 1;
        var rq = 0, sq = 0, sm = 0;
        for (i = 0; i < r.data.length; i++) rq += (r.data[i] - mean) * (r.data[i] - mean);
        for (i = 0; i < whole.data.length; i++) sm += whole.data[i];
        sm /= whole.data.length || 1;
        for (i = 0; i < whole.data.length; i++) sq += (whole.data[i] - sm) * (whole.data[i] - sm);
        conv.map = { center: mean, half: 1, scale: rq > 0 && sq > 0 ? Math.sqrt(rq / r.data.length) / Math.sqrt(sq / whole.data.length) : 1 };
        // the sample as heard: the render less channel 0's, against its part
        var L = S.STELLERATOR_LEVELS, heard = new Float32Array(alone.length), hm = 0;
        for (i = 0; i < alone.length; i++) { heard[i] = r.data[i] - L[alone[i]]; hm += heard[i]; }
        hm /= heard.length || 1;
        for (i = 0; i < heard.length; i++) heard[i] -= hm;
        var sampleSnr = S.compareToSource({ rate: r.rate, data: heard }, sample, { rate: conv.sampleRate }).snr;
        var seconds = r.data.length / r.rate;
        conv.metrics = {
            writes: n, seconds: seconds, rate: conv.rate, bytes: bytes.length, bytesPerSecond: bytes.length / (seconds || 1),
            clipped: quant.clipped, values: y.length, toneLsd: rs.metrics.lsd, sampleSnr: sampleSnr,
            // the sample's level against the tones', in dB from the source's balance: the balance asked for, or
            // less where the sample's peak would pass full scale
            balance: ks ? 20 * Math.log10(scale / matched) : NaN
        };
        if (rs.metrics.hits != null) conv.metrics.hits = rs.metrics.hits;
        if (rs.metrics.notes != null) conv.metrics.notes = rs.metrics.notes;
        conv.analysis = rs.analysis;
        // (the drums style's analysis of the whole: no pitch tracking, which compare() doesn't use)
        conv.metrics.lsd = compare(conv, whole, { units: u, tv: mp.tv, style: 'drums' }).lsd;
        report(1);
        return conv;
    }

    function uniform(count, rate) {
        var t = new Float64Array(count);
        for (var i = 0; i < count; i++) t[i] = i / rate;
        return t;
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
        mix: mix,
        compare: compare,
        leadTrack: leadTrack
    };
}));

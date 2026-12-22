// tia-separate-ml.js - separating drums from the rest with a trained model, SCNet (plans/tia_sample_editor_plan.md,
// section 13): everything around the network, which runs elsewhere (onnxruntime-web, in tia-separate-ml-worker.js)
// and comes in as run(input) -> Promise of its output.
//
// SCNet (Tong et al., ICASSP 2024; starrytong/SCNet, MIT, weights MIT by their author) as audiojs exported it,
// scnet.int8.onnx: one 11 s segment at 44.1 kHz stereo a run, its complex spectrogram in (mix_spec [1, 4, 2049, 476]:
// L re, L im, R re, R im) and each source's out (stems_spec [1, 16, 2049, 476]: drums, bass, other, vocals, each
// L re, L im, R re, R im). Around it, Music-Source-Separation-Training's demix() as the model card and audiojs's
// @audio/neural-separate describe it:
//
//   - the input at 44.1 kHz (resampled), mono as both channels, normalized by its mean and deviation
//   - an input longer than two segments less a step reflected out by that much at each end
//   - segments of 485,100 samples every quarter of one, each weighted by a window fading in and out linearly over a
//     tenth of it (not at the first segment's start nor the last's end), the weights summed to divide by (faster, and
//     further from it: every half of one, or back to back with no fades, options.overlap 2 or 1); a segment
//     past the end reflected out when more than half of it is input, else zero-padded; the segments stop at the first
//     to reach the end
//   - per segment, SCNet.forward's padding (to an odd number of hops), its STFT (n 4096, hop 1024, no window, scaled
//     by 1/sqrt(4096), centered with reflect padding: 476 frames), the network, the inverse
//   - each source back by the deviation (not the mean), at the source's rate; the rest is the source less the drums,
//     so the two add back exactly, and the four stems keep the network's drums, bass and vocals with "other" the
//     source less those three (the network's other and what it left out), so the four add back exactly too
//
// One dependency-free script (with tia-sample.js, for resampling) for the browser's worker and node, which tests it
// with stand-in networks.
//
//   SCNET                              the network's shapes and names
//   OVERLAPS                           the overlaps demix takes: 4 (the standard), 2, 1 (none)
//   demix(source, run[, progress[, options]])
//                                      Promise of { drums: { rate, data }, rest: { rate, data },
//                                      stems: { drums, bass, other, vocals }, segments, overlap }; options.overlap: how
//                                      many segments each moment is in, 4 (the default), 2 or 1, for less work; it runs
//                                      that or more, whichever takes the fewest segments (more on a tie): a source of
//                                      11-16.5 s takes as few at the standard, which reflects its ends out only past that
//   segmentCount(length, rate[, overlap])
//                                      how many segments demix runs for `length` samples at `rate`
//   overlapFor(length, rate, overlap)  the overlap demix runs, asked for `overlap`

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tia-sample.js'));
    else root.TiaSeparateML = factory(root.TiaSample);
}(typeof self !== 'undefined' ? self : this, function (S) {
    'use strict';

    var SCNET = { rate: 44100, chunk: 485100, nfft: 4096, hop: 1024, frames: 476, bins: 2049, channels: 2,
        sources: ['drums', 'bass', 'other', 'vocals'], input: 'mix_spec', output: 'stems_spec' };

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

    // x[i], reflected at the ends as torch's 'reflect' pads (the edge sample not repeated)
    function reflectAt(x, i) {
        var n = x.length;
        if (n === 1) return x[0];
        while (i < 0 || i >= n) {
            if (i < 0) i = -i;
            if (i >= n) i = 2 * (n - 1) - i;
        }
        return x[i];
    }

    // SCNet.forward's padding: up to a whole number of hops, and to an odd number of them
    function padLength(n, hop) {
        var padding = hop - n % hop;
        if (((n + padding) / hop) % 2 === 0) padding += hop;
        return n + padding;
    }

    // One segment's spectrogram, both channels the same (mono), into the network's input layout
    function segmentSpec(seg) {
        var N = SCNET.nfft, H = SCNET.hop, B = SCNET.bins, F = SCNET.frames, half = N / 2, scale = 1 / Math.sqrt(N);
        var x = new Float32Array(padLength(seg.length, H));
        x.set(seg);
        var input = new Float32Array(4 * B * F), re = new Float64Array(N), im = new Float64Array(N);
        for (var t = 0; t < F; t++) {
            for (var i = 0; i < N; i++) { re[i] = reflectAt(x, t * H + i - half); im[i] = 0; }
            fft(re, im, false);
            for (var f = 0; f < B; f++) {
                var at = f * F + t, r = re[f] * scale, q = im[f] * scale;
                input[at] = r;                      // L re
                input[B * F + at] = q;              // L im
                input[2 * B * F + at] = r;          // R re
                input[3 * B * F + at] = q;          // R im
            }
        }
        return input;
    }

    // A source's spectrogram from the network's output back to a signal of `length`, its channels averaged (mono)
    function sourceSignal(output, source, length) {
        var N = SCNET.nfft, H = SCNET.hop, B = SCNET.bins, F = SCNET.frames, half = N / 2, scale = Math.sqrt(N);
        var total = (F - 1) * H + N, sum = new Float64Array(total), env = new Float64Array(total);
        var re = new Float64Array(N), im = new Float64Array(N);
        for (var ch = 0; ch < 2; ch++) {
            var base = (source * 4 + ch * 2) * B * F;
            for (var t = 0; t < F; t++) {
                for (var f = 0; f < B; f++) { re[f] = output[base + f * F + t]; im[f] = output[base + B * F + f * F + t]; }
                for (f = 1; f < N / 2; f++) { re[N - f] = re[f]; im[N - f] = -im[f]; }
                im[0] = 0;
                im[N / 2] = 0;
                fft(re, im, true);
                for (var i = 0; i < N; i++) {
                    sum[t * H + i] += re[i] / N * scale / 2;     // the two channels' mean
                    if (!ch) env[t * H + i] += 1;                // no window: each frame counts once
                }
            }
        }
        var out = new Float32Array(length);
        for (var j = 0; j < length; j++) {
            var e = env[j + half];
            out[j] = e ? sum[j + half] / e : 0;
        }
        return out;
    }

    var OVERLAPS = [4, 2, 1];

    function overlapOf(options) {
        var o = options && options.overlap !== undefined ? options.overlap : 4;
        if (OVERLAPS.indexOf(o) < 0) throw new Error('overlap must be 4, 2 or 1');
        return o;
    }

    // The padded length (an input longer than two segments less a step, reflected out by that much at each end) and
    // the segments' starts, for n samples at 44.1 kHz
    function segmentPlan(n, overlap) {
        var C = SCNET.chunk, step = C / overlap, border = C - step;
        var pad = border && n > 2 * border ? border : 0, L = n + 2 * pad, starts = [];
        for (var s = 0; ; s += step) {
            starts.push(s);
            if (s + C >= L) break;
        }
        return { pad: pad, length: L, starts: starts };
    }

    // the overlap run for n samples at 44.1 kHz, asked for `asked`: that or more, the fewest segments, more on a tie
    function effectiveOverlap(n, asked) {
        var best = asked, fewest = segmentPlan(n, asked).starts.length;
        OVERLAPS.forEach(function (o) {
            if (o <= asked) return;
            var k = segmentPlan(n, o).starts.length;
            if (k <= fewest && (k < fewest || o > best)) { best = o; fewest = k; }
        });
        return best;
    }

    function samplesAt44(length, rate) { return rate === SCNET.rate ? length : Math.round(length / rate * SCNET.rate); }

    function overlapFor(length, rate, overlap) {
        var n = samplesAt44(length, rate), asked = overlapOf({ overlap: overlap });
        return n ? effectiveOverlap(n, asked) : asked;
    }

    function segmentCount(length, rate, overlap) {
        var n = samplesAt44(length, rate);
        return n ? segmentPlan(n, effectiveOverlap(n, overlapOf({ overlap: overlap }))).starts.length : 0;
    }

    function demix(source, run, progress, options) {
        var report = typeof progress === 'function' ? progress : function () {};
        var overlap = overlapOf(options);
        var C = SCNET.chunk, fade;
        // at 44.1 kHz
        var x = source.data;
        if (source.rate !== SCNET.rate) {
            var times = new Float64Array(Math.round(x.length / source.rate * SCNET.rate));
            for (var i = 0; i < times.length; i++) times[i] = i / SCNET.rate;
            x = S.resampleAt(x, source.rate, times, { cutoff: Math.min(source.rate, SCNET.rate) * 0.45 });
        }
        var n = x.length, mean = 0, dev = 0;
        for (i = 0; i < n; i++) mean += x[i];
        mean /= n || 1;
        for (i = 0; i < n; i++) dev += (x[i] - mean) * (x[i] - mean);
        dev = Math.sqrt(dev / (n || 1));
        var NS = SCNET.sources.length;
        // each source at 44.1 kHz back to the source's rate; the rest and "other" by difference
        var finish = function (at44) {
            var back = null, length = source.data.length, part = function (data) { return { rate: source.rate, data: data }; };
            if (source.rate !== SCNET.rate) {
                back = new Float64Array(length);
                for (var k = 0; k < length; k++) back[k] = k / source.rate;
            }
            var own = at44.map(function (y) {
                return back ? S.resampleAt(y, SCNET.rate, back, { cutoff: Math.min(source.rate, SCNET.rate) * 0.45 }) : y;
            });
            var rest = new Float32Array(length), other = new Float32Array(length);
            for (var k2 = 0; k2 < length; k2++) {
                rest[k2] = source.data[k2] - own[0][k2];
                other[k2] = rest[k2] - own[1][k2] - own[3][k2];
            }
            return { drums: part(own[0]), rest: part(rest),
                stems: { drums: part(own[0]), bass: part(own[1]), other: part(other), vocals: part(own[3]) } };
        };
        var silent = function () { var z = []; for (var q = 0; q < NS; q++) z.push(new Float32Array(n)); return z; };
        if (!n || !(dev > 0)) {
            report(1);
            return Promise.resolve(Object.assign(finish(silent()), { segments: 0, overlap: overlap }));
        }
        // normalized, and reflected out at the ends when long enough
        overlap = effectiveOverlap(n, overlap);
        // back to back, the segments don't fade
        fade = overlap > 1 ? Math.floor(C / 10) : 0;
        var plan = segmentPlan(n, overlap), pad = plan.pad, xp = new Float32Array(plan.length);
        for (i = 0; i < xp.length; i++) xp[i] = (reflectAt(x, i - pad) - mean) / dev;
        var L = xp.length, result = [], counter = new Float64Array(L), starts = plan.starts;
        for (i = 0; i < NS; i++) result.push(new Float64Array(L));
        var segment = function (k) {
            if (k === starts.length) return Promise.resolve();
            var st = starts[k], len = Math.min(C, L - st), part = new Float32Array(C);
            // a segment past the end: reflected out when more than half of it is input, else zeros
            if (len < C && len > C / 2 + 1) {
                var piece = xp.subarray(st, st + len);
                for (var j = 0; j < C; j++) part[j] = reflectAt(piece, j);
            } else {
                part.set(xp.subarray(st, st + len));
            }
            return run(segmentSpec(part)).then(function (output) {
                var first = k === 0, last = k === starts.length - 1, w, j2;
                for (var q = 0; q < NS; q++) {
                    var y = sourceSignal(output, q, C), acc = result[q];
                    for (j2 = 0; j2 < len; j2++) {
                        w = 1;
                        if (fade && !first && j2 < fade) w = j2 / (fade - 1);
                        if (fade && !last && j2 >= C - fade) w = (C - 1 - j2) / (fade - 1);
                        acc[st + j2] += y[j2] * w;
                        if (!q) counter[st + j2] += w;
                    }
                }
                report((k + 1) / starts.length);
                return segment(k + 1);
            });
        };
        report(0);
        return segment(0).then(function () {
            var at44 = silent();
            for (var q = 0; q < NS; q++) {
                for (var j = 0; j < n; j++) {
                    var c = counter[j + pad];
                    at44[q][j] = c > 0 ? result[q][j + pad] / c * dev : 0;
                }
            }
            return Object.assign(finish(at44), { segments: starts.length, overlap: overlap });
        });
    }

    return { SCNET: SCNET, OVERLAPS: OVERLAPS, demix: demix, segmentCount: segmentCount, overlapFor: overlapFor, padLength: padLength,
        segmentSpec: segmentSpec, sourceSignal: sourceSignal };
}));

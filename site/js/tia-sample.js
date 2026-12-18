// tia-sample.js: converts audio to 4-bit PCM for the TIA's volume registers, and back again.
//
// One plain script with no dependencies: in a browser it defines window.TiaSample, in node it is a
// CommonJS module. See plans/tia_sample_editor_plan.md, sections 4 and 5.
//
// A player holds AUDC = AUDF = 0, so AUDV drives the DAC, and writes one value every `lines`
// scanlines. One channel reaches 16 levels; two channels, written ceil(v/2) and floor(v/2), reach the
// 31 sums v = AUDV0 + AUDV1. The console and the emulators mix them as 2v / (30 + v), full scale 1.
//
//   parseWav(bytes)               { sampleRate, channels: [Float32Array] } from a WAV file
//   wav(samples, rate, bits)      a WAV file (16-bit PCM or 32-bit float) as a Uint8Array
//   mono(channels)                the channels averaged
//   applyEdits(source, edits)     the edit list applied to { rate, data }
//   resampleAt(data, rate, times, options)   windowed-sinc values at arbitrary instants (seconds)
//   levels(channels, table)       the reachable output levels, lowest first
//   convert(source, params)       the conversion: values, packed bytes, metrics
//   render(conversion, options)   what Stellerator plays from it: two samples a scanline
//   preview(conversion, options)  the same, mapped back to the source's scale for listening
//   pack / unpack                 PCM's data bytes, as a player reads them
//   CODECS, registerCodec(codec)  the codecs: how target levels become data bytes, and back (see below)
//   asmInclude(conversion)        the bytes as .byte lines for dasm or ca65
//   parsePlayer(template)         the header of the player ROM template (src/a26_demos/samplay.s)
//   buildRom(conversion, template, options)   a playable ROM: the template filled with the conversion
//   analyzeCapture(capture, conversion, built)   an emulator's capture of that ROM against render()
//   compareToSource(trace, source, conversion)    what's heard against the source, below the band
//
// MIT licensed, like the rest of TIAMAT.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.TiaSample = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // Recorded with every conversion. Bump it whenever the same source and params give other bytes.
    var VERSION = '1';

    // Scanlines per second: the console's, and Stellerator's idealized ones (262 or 312 lines a frame
    // at exactly 60 or 50 Hz)
    var LINE_RATE = {
        ntsc: { hardware: 3579545 / 228, stellerator: 15720 },
        pal: { hardware: 3546895 / 228, stellerator: 15600 }
    };
    // Stellerator's two samples per line are taken at color clocks 37 and 149 of 228
    var SAMPLE_PHASES = [37 / 228, 149 / 228];

    // Data bytes a cartridge can give the stream, before the player's own code
    var ROM_SIZES = [
        { name: '4K', bytes: 4096 },
        { name: 'F8 8K', bytes: 8192 },
        { name: 'F6 16K', bytes: 16384 }
    ];

    var DEFAULTS = {
        tv: 'ntsc',             // ntsc | pal
        clock: 'stellerator',   // stellerator (to check in the page) | hardware (to export)
        lines: 2,               // scanlines per write: 0.5 (two a line), 1, 2, 4 or 8
        channels: 1,            // 1: 16 levels, 2: 31 levels
        packing: 'nibble',      // one channel: nibble (two samples a byte) | byte
        table: 'mix',           // mix: 2v/(30+v), as Stella and Stellerator | linear: v/30, as js7800
        filter: true,           // anti-alias low-pass; false samples the source as is (bitcrush)
        cutoff: 0.45,           // the low-pass, as a fraction of the write rate
        drive: 0,               // dB into a tanh soft clipper before the filter; 0 is off
        gain: 'fit',            // fit: the peak fills the table | a number: gain in dB
        headroom: 0,            // dB below full table when gain is fit
        // none | diffuse (1st-order error feedback) | shape2 (2nd order). Feedback moves the error up
        // toward half the write rate, which helps only at 1 line a write or faster
        dither: 'none',
        // raise the highs before quantizing by what holding each value takes off them (sinc(f / fs), -3.2 dB
        // at 0.45 of the write rate): flat after an ideal hold, as in Stellerator. Off by default: the console's
        // own output stage filters the highs too, by an amount not measured. Ignored with filter off.
        boost: false,
        // how the levels are stored: a key of CODECS. 'pcm' stores each level (4 bits); the compressed codecs
        // of plans/tia_sample_editor_plan.md section 11 store moves from the level before
        codec: 'pcm'
    };

    // ------------------------------------------------------------------ levels

    function levelOf(table, v) { return table === 'linear' ? v / 30 : 2 * v / (30 + v); }

    // The output of sum v (0..30), as Stellerator computes it, in single precision
    var STELLERATOR_LEVELS = (function () {
        var t = new Float32Array(31);
        for (var v = 0; v <= 30; v++) t[v] = v / 30 * (30 + 30) / (30 + v);
        return t;
    }());

    // The levels a conversion can reach: index = value written (one channel: AUDV, two: the sum)
    function levels(channels, table) {
        var n = channels === 2 ? 31 : 16;
        var out = new Float64Array(n);
        for (var v = 0; v < n; v++) out[v] = levelOf(table || 'mix', v);
        return out;
    }

    // ------------------------------------------------------------------ WAV files

    function readStr(b, at, n) {
        var s = '';
        for (var i = 0; i < n; i++) s += String.fromCharCode(b[at + i]);
        return s;
    }

    function ulawSample(u) {
        u = ~u & 0xff;
        var t = ((u & 0x0f) << 3) + 0x84;
        t <<= (u & 0x70) >> 4;
        return ((u & 0x80) ? 0x84 - t : t - 0x84) / 32768;
    }

    function alawSample(a) {
        a ^= 0x55;
        var t = (a & 0x0f) << 4;
        var seg = (a & 0x70) >> 4;
        if (seg === 0) t += 8;
        else if (seg === 1) t += 0x108;
        else t = (t + 0x108) << (seg - 1);
        return ((a & 0x80) ? t : -t) / 32768;
    }

    // Reads PCM (8, 16, 24, 32-bit), float (32, 64), u-law and A-law WAV files.
    function parseWav(input) {
        var b = input instanceof Uint8Array ? input : new Uint8Array(input);
        var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        if (b.length < 12 || readStr(b, 0, 4) !== 'RIFF' || readStr(b, 8, 4) !== 'WAVE') {
            throw new Error('not a WAV file');
        }
        var fmt = null, data = null;
        for (var p = 12; p + 8 <= b.length;) {
            var id = readStr(b, p, 4), size = dv.getUint32(p + 4, true);
            var body = p + 8;
            if (id === 'fmt ') {
                fmt = {
                    format: dv.getUint16(body, true),
                    channels: dv.getUint16(body + 2, true),
                    rate: dv.getUint32(body + 4, true),
                    align: dv.getUint16(body + 12, true),
                    bits: dv.getUint16(body + 14, true)
                };
                if (fmt.format === 0xfffe && size >= 26) fmt.format = dv.getUint16(body + 24, true);
            } else if (id === 'data') {
                data = { at: body, size: Math.min(size, b.length - body) };
            }
            p = body + size + (size & 1);
        }
        if (!fmt) throw new Error('WAV file has no fmt chunk');
        if (!data) throw new Error('WAV file has no data chunk');
        var nch = fmt.channels, bytes = fmt.bits >> 3;
        if (!nch || !bytes || fmt.align !== nch * bytes) throw new Error('WAV format not understood');
        var read;
        if (fmt.format === 1) {
            if (bytes === 1) read = function (at) { return (b[at] - 128) / 128; };
            else if (bytes === 2) read = function (at) { return dv.getInt16(at, true) / 32768; };
            else if (bytes === 3) {
                read = function (at) { return ((b[at] | b[at + 1] << 8 | b[at + 2] << 16) << 8 >> 8) / 8388608; };
            } else if (bytes === 4) read = function (at) { return dv.getInt32(at, true) / 2147483648; };
        } else if (fmt.format === 3) {
            if (bytes === 4) read = function (at) { return dv.getFloat32(at, true); };
            else if (bytes === 8) read = function (at) { return dv.getFloat64(at, true); };
        } else if (fmt.format === 6 && bytes === 1) {
            read = function (at) { return alawSample(b[at]); };
        } else if (fmt.format === 7 && bytes === 1) {
            read = function (at) { return ulawSample(b[at]); };
        }
        if (!read) throw new Error('WAV encoding ' + fmt.format + ' with ' + fmt.bits + ' bits is not supported');
        var frames = Math.floor(data.size / fmt.align);
        var channels = [];
        for (var c = 0; c < nch; c++) {
            var ch = new Float32Array(frames);
            for (var i = 0, at = data.at + c * bytes; i < frames; i++, at += fmt.align) ch[i] = read(at);
            channels.push(ch);
        }
        return { sampleRate: fmt.rate, channels: channels, bits: fmt.bits, format: fmt.format };
    }

    // A mono WAV file: bits 16 (PCM, clipped to +-1) or 32 (float)
    function wav(samples, rate, bits) {
        bits = bits === 32 ? 32 : 16;
        var bytes = bits >> 3, n = samples.length;
        var out = new Uint8Array(44 + n * bytes);
        var dv = new DataView(out.buffer);
        function str(at, s) { for (var i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); }
        str(0, 'RIFF'); dv.setUint32(4, 36 + n * bytes, true); str(8, 'WAVE');
        str(12, 'fmt '); dv.setUint32(16, 16, true);
        dv.setUint16(20, bits === 32 ? 3 : 1, true); dv.setUint16(22, 1, true);
        dv.setUint32(24, Math.round(rate), true); dv.setUint32(28, Math.round(rate) * bytes, true);
        dv.setUint16(32, bytes, true); dv.setUint16(34, bits, true);
        str(36, 'data'); dv.setUint32(40, n * bytes, true);
        for (var i = 0; i < n; i++) {
            if (bits === 32) dv.setFloat32(44 + 4 * i, samples[i], true);
            else {
                var s = Math.max(-1, Math.min(1, samples[i]));
                dv.setInt16(44 + 2 * i, Math.round(s * 32767), true);
            }
        }
        return out;
    }

    function mono(channels) {
        if (channels.length === 1) return Float32Array.from(channels[0]);
        var n = channels[0].length, out = new Float32Array(n);
        for (var i = 0; i < n; i++) {
            var s = 0;
            for (var c = 0; c < channels.length; c++) s += channels[c][i];
            out[i] = s / channels.length;
        }
        return out;
    }

    // ------------------------------------------------------------------ resampling

    var KERNEL_ZEROS = 16;        // zero crossings of the sinc on each side
    var KERNEL_STEPS = 512;       // table entries per zero crossing
    var KAISER_BETA = 9;

    function besselI0(x) {
        var sum = 1, term = 1, q = x * x / 4;
        for (var k = 1; k < 60; k++) {
            term *= q / (k * k);
            sum += term;
            if (term < sum * 1e-17) break;
        }
        return sum;
    }

    // sinc(u) times a Kaiser window, for u = 0 .. KERNEL_ZEROS in KERNEL_STEPS steps
    var KERNEL = (function () {
        var n = KERNEL_ZEROS * KERNEL_STEPS;
        var t = new Float64Array(n + 2);
        var i0 = besselI0(KAISER_BETA);
        for (var i = 0; i <= n; i++) {
            var u = i / KERNEL_STEPS;
            var r = u / KERNEL_ZEROS;
            var w = besselI0(KAISER_BETA * Math.sqrt(Math.max(0, 1 - r * r))) / i0;
            t[i] = (i === 0 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u)) * w;
        }
        return t;
    }());

    function kernel(u) {
        u = Math.abs(u) * KERNEL_STEPS;
        var i = Math.floor(u);
        if (i >= KERNEL_ZEROS * KERNEL_STEPS) return 0;
        var f = u - i;
        return KERNEL[i] + f * (KERNEL[i + 1] - KERNEL[i]);
    }

    // The source's value at each instant in `times` (seconds from its first sample), low-passed at
    // options.cutoff Hz (default: just under the source's Nyquist). With options.filter false, the
    // nearest sample, unfiltered. Outside the source counts as silence. The taps are normalized, so
    // DC passes exactly.
    function resampleAt(data, rate, times, options) {
        options = options || {};
        var out = new Float32Array(times.length);
        var n = data.length;
        if (options.filter === false) {
            for (var j = 0; j < times.length; j++) {
                var k = Math.round(times[j] * rate);
                out[j] = k >= 0 && k < n ? data[k] : 0;
            }
            return out;
        }
        var fc = Math.min(options.cutoff || rate * 0.475, rate * 0.475) / rate;   // cycles per sample
        var scale = 2 * fc;                     // kernel argument per input sample
        var half = KERNEL_ZEROS / scale;        // reach, in input samples
        for (var m = 0; m < times.length; m++) {
            var t = times[m] * rate;
            var lo = Math.max(0, Math.ceil(t - half)), hi = Math.min(n - 1, Math.floor(t + half));
            var acc = 0, wsum = 0;
            // the weights over the whole reach, so a value near the edges fades instead of growing
            var flo = Math.ceil(t - half), fhi = Math.floor(t + half);
            for (var i = flo; i <= fhi; i++) {
                var w = kernel((t - i) * scale);
                wsum += w;
                if (i >= lo && i <= hi) acc += w * data[i];
            }
            out[m] = wsum ? acc / wsum : 0;
        }
        return out;
    }

    function uniformTimes(count, rate) {
        var t = new Float64Array(count);
        for (var i = 0; i < count; i++) t[i] = i / rate;
        return t;
    }

    function lowpass(data, rate, cutoff) {
        return resampleAt(data, rate, uniformTimes(data.length, rate), { cutoff: cutoff });
    }

    // ------------------------------------------------------------------ edits

    function range(e, n) {
        var s = e.start == null ? 0 : Math.max(0, Math.min(n, Math.round(e.start)));
        var t = e.end == null ? n : Math.max(s, Math.min(n, Math.round(e.end)));
        return [s, t];
    }

    function peakOf(d, s, t) {
        var p = 0;
        for (var i = s; i < t; i++) { var a = Math.abs(d[i]); if (a > p) p = a; }
        return p;
    }

    var EDITS = {
        // keep only start..end
        crop: function (src, e) {
            var r = range(e, src.data.length);
            return { rate: src.rate, data: src.data.slice(r[0], r[1]) };
        },
        // remove start..end
        'delete': function (src, e) {
            var r = range(e, src.data.length), d = src.data;
            var out = new Float32Array(d.length - (r[1] - r[0]));
            out.set(d.subarray(0, r[0]), 0);
            out.set(d.subarray(r[1]), r[0]);
            return { rate: src.rate, data: out };
        },
        silence: function (src, e) {
            var r = range(e, src.data.length), d = Float32Array.from(src.data);
            d.fill(0, r[0], r[1]);
            return { rate: src.rate, data: d };
        },
        // e.db over start..end
        gain: function (src, e) {
            var r = range(e, src.data.length), d = Float32Array.from(src.data);
            var g = Math.pow(10, (e.db || 0) / 20);
            for (var i = r[0]; i < r[1]; i++) d[i] *= g;
            return { rate: src.rate, data: d };
        },
        // a linear ramp from 0 (in) or to 0 (out) over start..end
        fade: function (src, e) {
            var r = range(e, src.data.length), d = Float32Array.from(src.data);
            var len = r[1] - r[0];
            for (var i = 0; i < len; i++) {
                var g = len > 1 ? i / (len - 1) : 1;
                d[r[0] + i] *= e.dir === 'out' ? 1 - g : g;
            }
            return { rate: src.rate, data: d };
        },
        // start..end scaled so its peak is e.db (default 0 dB)
        normalize: function (src, e) {
            var r = range(e, src.data.length), d = Float32Array.from(src.data);
            var p = peakOf(d, r[0], r[1]);
            if (p > 0) {
                var g = Math.pow(10, (e.db || 0) / 20) / p;
                for (var i = r[0]; i < r[1]; i++) d[i] *= g;
            }
            return { rate: src.rate, data: d };
        },
        reverse: function (src, e) {
            var r = range(e, src.data.length), d = Float32Array.from(src.data);
            d.subarray(r[0], r[1]).reverse();
            return { rate: src.rate, data: d };
        },
        // subtract the mean of start..end from it
        dc: function (src, e) {
            var r = range(e, src.data.length), d = Float32Array.from(src.data);
            var s = 0;
            for (var i = r[0]; i < r[1]; i++) s += d[i];
            var mean = r[1] > r[0] ? s / (r[1] - r[0]) : 0;
            for (var j = r[0]; j < r[1]; j++) d[j] -= mean;
            return { rate: src.rate, data: d };
        },
        // varispeed, as on a sampler: e.factor 2 plays twice as fast, an octave up, in half the time
        speed: function (src, e) {
            var f = e.factor > 0 ? e.factor : 1;
            var n = Math.floor(src.data.length / f);
            var times = new Float64Array(n);
            for (var i = 0; i < n; i++) times[i] = i * f / src.rate;
            var cutoff = src.rate * 0.475 / Math.max(1, f);
            return { rate: src.rate, data: resampleAt(src.data, src.rate, times, { cutoff: cutoff }) };
        }
    };

    function applyEdit(src, e) {
        var fn = EDITS[e.op];
        if (!fn) throw new Error('unknown edit "' + e.op + '"');
        return fn(src, e);
    }

    function applyEdits(src, edits) {
        var cur = { rate: src.rate, data: src.data };
        for (var i = 0; i < (edits || []).length; i++) cur = applyEdit(cur, edits[i]);
        return cur;
    }

    // ------------------------------------------------------------------ conversion

    function normalizeParams(p) {
        var out = {};
        for (var k in DEFAULTS) out[k] = p && p[k] !== undefined ? p[k] : DEFAULTS[k];
        if (!LINE_RATE[out.tv]) throw new Error('tv must be ntsc or pal');
        if (!LINE_RATE[out.tv][out.clock]) throw new Error('clock must be stellerator or hardware');
        if ([0.5, 1, 2, 4, 8].indexOf(out.lines) < 0) throw new Error('lines must be 0.5, 1, 2, 4 or 8');
        if (out.channels !== 1 && out.channels !== 2) throw new Error('channels must be 1 or 2');
        if (out.channels === 2) out.packing = 'byte';
        var codec = CODECS[out.codec];
        if (!codec) throw new Error('no codec "' + out.codec + '": the codecs are ' + Object.keys(CODECS).join(', '));
        if (codec.channels.indexOf(out.channels) < 0) {
            throw new Error('the ' + codec.name + ' codec plays ' + codec.channels.join(' or ') + ' channel' +
                (codec.channels.length > 1 || codec.channels[0] > 1 ? 's' : '') + ', not ' + out.channels);
        }
        if (out.lines < codec.minLines) {
            throw new Error('the ' + codec.name + ' codec plays at one write every ' + codec.minLines +
                ' lines or slower on a banked cart');
        }
        return out;
    }

    // The instants (seconds) the player's writes are heard
    function writeTimes(p, seconds) {
        var lineRate = LINE_RATE[p.tv][p.clock];
        var perSecond = lineRate / p.lines;
        var count = Math.max(0, Math.ceil(seconds * perSecond - 1e-9));
        var t = new Float64Array(count);
        for (var i = 0; i < count; i++) {
            if (p.lines === 0.5) {
                var line = i >> 1;
                t[i] = (line + SAMPLE_PHASES[i & 1] - SAMPLE_PHASES[0]) / lineRate;
            } else {
                t[i] = i * p.lines / lineRate;
            }
        }
        return { times: t, rate: perSecond, lineRate: lineRate };
    }

    // ------------------------------------------------------------------ the boost for the hold

    var BOOST_TAPS = 6;             // a side: 13 taps in all
    var BOOST_GRID = 200;

    // A symmetric FIR, h[0] and h[1..M] (h[-k] = h[k]), whose response h[0] + 2 sum h[k] cos(k w) fits
    // 1 / sinc(f) from f = 0 to `edge` (in cycles a write, at most 0.5) by least squares.
    function boostFilter(edge) {
        var m = BOOST_TAPS + 1, i, j, k;
        var a = [], b = new Float64Array(m);
        for (i = 0; i < m; i++) a.push(new Float64Array(m));
        for (var g = 0; g <= BOOST_GRID; g++) {
            var f = edge * g / BOOST_GRID;
            var target = f === 0 ? 1 : Math.PI * f / Math.sin(Math.PI * f);
            var basis = new Float64Array(m);
            basis[0] = 1;
            for (k = 1; k < m; k++) basis[k] = 2 * Math.cos(2 * Math.PI * f * k);
            for (i = 0; i < m; i++) {
                b[i] += basis[i] * target;
                for (j = 0; j < m; j++) a[i][j] += basis[i] * basis[j];
            }
        }
        // Gaussian elimination with partial pivoting
        for (i = 0; i < m; i++) {
            var pivot = i;
            for (j = i + 1; j < m; j++) if (Math.abs(a[j][i]) > Math.abs(a[pivot][i])) pivot = j;
            var row = a[i]; a[i] = a[pivot]; a[pivot] = row;
            var t = b[i]; b[i] = b[pivot]; b[pivot] = t;
            for (j = i + 1; j < m; j++) {
                var factor = a[j][i] / a[i][i];
                for (k = i; k < m; k++) a[j][k] -= factor * a[i][k];
                b[j] -= factor * b[i];
            }
        }
        var h = new Float64Array(m);
        for (i = m - 1; i >= 0; i--) {
            var sum = b[i];
            for (k = i + 1; k < m; k++) sum -= a[i][k] * h[k];
            h[i] = sum / a[i][i];
        }
        return h;
    }

    // its gain at f (cycles a write)
    function boostResponse(h, f) {
        var r = h[0];
        for (var k = 1; k < h.length; k++) r += 2 * h[k] * Math.cos(2 * Math.PI * f * k);
        return r;
    }

    // x filtered by h; outside x counts as silence
    function applyBoost(x, h) {
        var n = x.length, out = new Float32Array(n), m = h.length - 1;
        for (var i = 0; i < n; i++) {
            var acc = h[0] * x[i];
            for (var k = 1; k <= m; k++) {
                if (i - k >= 0) acc += h[k] * x[i - k];
                if (i + k < n) acc += h[k] * x[i + k];
            }
            out[i] = acc;
        }
        return out;
    }

    function nearest(table, u) {
        var lo = 0, hi = table.length - 1;
        while (hi - lo > 1) {
            var mid = (lo + hi) >> 1;
            if (table[mid] <= u) lo = mid; else hi = mid;
        }
        return u - table[lo] <= table[hi] - u ? lo : hi;
    }

    // Quantizes y (in level units) onto table, feeding the error forward (order 0, 1 or 2).
    function quantize(y, table, order) {
        var n = y.length, values = new Uint8Array(n);
        var lo = table[0], hi = table[table.length - 1];
        var e1 = 0, e2 = 0;
        for (var i = 0; i < n; i++) {
            var u = y[i];
            if (order === 1) u -= e1;
            else if (order === 2) u -= 2 * e1 - e2;
            if (u < lo) u = lo; else if (u > hi) u = hi;
            var q = nearest(table, u);
            values[i] = q;
            e2 = e1;
            e1 = table[q] - u;
        }
        return values;
    }

    function snr(signal, error) {
        var mean = 0, i;
        for (i = 0; i < signal.length; i++) mean += signal[i];
        mean /= signal.length || 1;
        var ps = 0, pe = 0;
        for (i = 0; i < signal.length; i++) {
            ps += (signal[i] - mean) * (signal[i] - mean);
            pe += error[i] * error[i];
        }
        if (!pe) return Infinity;
        if (!ps) return -Infinity;
        return 10 * Math.log10(ps / pe);
    }

    // source: { rate, data } (mono). Returns the conversion: { version, params, rate, lineRate,
    // values (Uint8Array, the level written at each step), bytes (packed), map, metrics }.
    function convert(source, params) {
        var t = pcmTarget(source, params), p = t.p;
        var encoded = CODECS[p.codec].encode(t.y, t.table, p);

        var conv = {
            version: VERSION,
            params: p,
            rate: t.rate,
            lineRate: t.lineRate,
            values: encoded.values,
            bytes: encoded.bytes,
            map: { center: t.center, half: t.half, scale: t.scale }
        };
        conv.metrics = metrics(conv, t.y, t.clipped, t.table);
        return conv;
    }

    // The converter's targets: the source driven, filtered, resampled to the writes and scaled into the table.
    // Returns { p (the params, normalized), y (a target a write, in output units), table, center, half, scale,
    // clipped (targets out of the table), rate (writes a second), lineRate }.
    function pcmTarget(source, params) {
        var p = normalizeParams(params);
        var data = source.data;
        if (p.drive > 0) {
            var g = Math.pow(10, p.drive / 20), norm = Math.tanh(g);
            var driven = new Float32Array(data.length);
            for (var i = 0; i < data.length; i++) driven[i] = Math.tanh(g * data[i]) / norm;
            data = driven;
        }
        var seconds = data.length / source.rate;
        var w = writeTimes(p, seconds);
        var x = resampleAt(data, source.rate, w.times, { filter: p.filter, cutoff: p.cutoff * w.rate });
        if (p.boost && p.filter) x = applyBoost(x, boostFilter(Math.min(0.5, p.cutoff)));

        var table = levels(p.channels, p.table);
        var lo = table[0], hi = table[table.length - 1];
        var center = (lo + hi) / 2, half = (hi - lo) / 2;
        var scale;
        if (p.gain === 'fit') {
            var peak = peakOf(x, 0, x.length);
            scale = (peak > 0 ? 1 / peak : 1) * Math.pow(10, -p.headroom / 20);
        } else {
            scale = Math.pow(10, Number(p.gain) / 20);
        }
        var align = CODECS[p.codec].align;
        var y = new Float64Array(Math.ceil(x.length / align) * align), clipped = 0;
        for (var k = 0; k < y.length; k++) {
            // past the end (padding to the codec's align): the last target again
            y[k] = k < x.length ? center + half * scale * x[k] : k ? y[k - 1] : center;
            if (y[k] < lo - 1e-12 || y[k] > hi + 1e-12) clipped++;
        }
        return { p: p, y: y, table: table, center: center, half: half, scale: scale, clipped: clipped, rate: w.rate, lineRate: w.lineRate };
    }

    function metrics(conv, y, clipped, table) {
        var n = conv.values.length, err = new Float64Array(n), used = new Uint32Array(table.length);
        for (var i = 0; i < n; i++) {
            err[i] = table[conv.values[i]] - y[i];
            used[conv.values[i]]++;
        }
        // the error heard below 4 kHz (or the band, if lower), where noise shaping should help
        var band = Math.min(4000, conv.rate * 0.45);
        var bandSnr = n > 1 ? snr(lowpass(y, conv.rate, band), lowpass(err, conv.rate, band)) : NaN;
        var lowest = -1, highest = -1;
        for (var v = 0; v < used.length; v++) if (used[v]) { if (lowest < 0) lowest = v; highest = v; }
        var bytes = conv.bytes.length;
        return {
            writes: n,
            seconds: n / conv.rate,
            rate: conv.rate,
            bytes: bytes,
            bytesPerSecond: bytes / (n / conv.rate || 1),
            clipped: clipped,
            lowest: lowest,
            highest: highest,
            snr: snr(y, err),
            bandSnr: bandSnr,
            band: band,
            rom: ROM_SIZES.map(function (r) { return { name: r.name, bytes: r.bytes, use: bytes / r.bytes }; })
        };
    }

    // ------------------------------------------------------------------ packing

    // One channel, nibble: two values a byte, the first in the low nibble (AUDV ignores the high one).
    // One channel, byte: one value a byte. Two channels: AUDV0 = ceil(v/2) in the low nibble and
    // AUDV1 = floor(v/2) in the high one.
    function pack(values, p) {
        var out, i;
        if (p.channels === 2) {
            out = new Uint8Array(values.length);
            for (i = 0; i < values.length; i++) out[i] = ((values[i] + 1) >> 1) | ((values[i] >> 1) << 4);
        } else if (p.packing === 'byte') {
            out = Uint8Array.from(values);
        } else {
            out = new Uint8Array((values.length + 1) >> 1);
            for (i = 0; i < values.length; i++) out[i >> 1] |= (values[i] & 15) << ((i & 1) * 4);
        }
        return out;
    }

    function unpack(bytes, p, count) {
        var out, i;
        if (p.channels === 2) {
            out = new Uint8Array(bytes.length);
            for (i = 0; i < bytes.length; i++) out[i] = (bytes[i] & 15) + (bytes[i] >> 4);
        } else if (p.packing === 'byte') {
            out = Uint8Array.from(bytes, function (b) { return b & 15; });
        } else {
            var n = count == null ? bytes.length * 2 : count;
            out = new Uint8Array(n);
            for (i = 0; i < n; i++) out[i] = (bytes[i >> 1] >> ((i & 1) * 4)) & 15;
        }
        return out;
    }

    // ------------------------------------------------------------------ codecs
    //
    // A codec turns the converter's target levels into the data bytes a player reads, and says exactly what
    // the player makes of them (plans/tia_sample_editor_plan.md, section 11). Each is an object:
    //
    //   id, name        its key in CODECS, and what the page calls it
    //   bits            bits a sample in the data: 1, 2 or 4
    //   minLines        the fastest rate (lines a write) the banked player decodes it at
    //   encode(y, levels, params)   { values, bytes }: y is the target for each write, in output units;
    //                   levels the reachable outputs (levels()); values the level index the player will
    //                   write for each, as decode() gives it
    //   decode(bytes, count, params)   the level index of each of the first `count` writes: exactly what
    //                   the player does, so that the round trip in Stellerator checks the 6502 against it
    //   tables(params)  the bytes the codec's decoder needs in the ROM, or null (PCM)
    //   channels        optional: the channel counts it plays (default [1, 2])
    //   align           optional: the converter pads the targets to a multiple of this many writes (default 1),
    //                   repeating the last, so that the data ends on a whole number of codes and bytes
    //   start           optional: the decoder's state before the first code (default 0)
    //
    // The converter keeps `values` from encode(), so rendering, previews, comparisons and the Stellerator
    // check work for every codec unchanged.

    var CODECS = {};

    function registerCodec(codec) {
        if (!codec || typeof codec.id !== 'string' || !codec.id) throw new Error('a codec needs an id');
        ['encode', 'decode', 'tables'].forEach(function (f) {
            if (typeof codec[f] !== 'function') throw new Error('the codec "' + codec.id + '" has no ' + f + '()');
        });
        if ([1, 2, 4].indexOf(codec.bits) < 0) throw new Error('the codec "' + codec.id + '" must have 1, 2 or 4 bits a sample');
        if ([0.5, 1, 2, 4, 8].indexOf(codec.minLines) < 0) throw new Error('the codec "' + codec.id + '" needs a minLines');
        if (codec.channels === undefined) codec.channels = [1, 2];
        if (codec.align === undefined) codec.align = 1;
        if (codec.start === undefined) codec.start = 0;
        CODECS[codec.id] = codec;
        return codec;
    }

    // PCM: each level as it is, rounded (with error feedback if asked), packed as pack() packs it
    registerCodec({
        id: 'pcm',
        name: '4-bit PCM',
        bits: 4,
        minLines: 0.5,
        encode: function (y, table, p) {
            var order = p.dither === 'shape2' ? 2 : p.dither === 'diffuse' ? 1 : 0;
            var values = quantize(y, table, order);
            return { values: values, bytes: pack(values, p) };
        },
        decode: function (bytes, count, p) {
            var v = unpack(bytes, p, count);
            return v.length > count ? v.subarray(0, count) : v;
        },
        tables: function () { return null; }
    });

    // A codec of section 11's table kind. Its state is a byte whose low nibble is the level written (AUDV
    // ignores the rest), and each code read moves it: state = next[code << (8 - bits) | state], with the codes
    // of a byte taken from its top bits down. The player's generic kernel for `bits` does exactly that with the
    // 256-byte table in each bank, so a codec of this kind needs no new assembly. spec: id, name, bits (1 or 2),
    // minLines, start (a state at level 0, so the silence before the sample stays silent), next(state, code).
    //
    // The encoder is exact: of every sequence of codes, it finds the one whose levels come closest to the
    // targets in total squared error (the Viterbi algorithm: for each state it keeps the best path that ends
    // there, write by write, then follows the best one back). Its cost is the states times the codes, 256
    // steps a write.
    function tableCodec(spec) {
        var bits = spec.bits, shift = 8 - bits, states = 1 << shift, codes = 1 << bits, perByte = 8 / bits;
        if (bits !== 1 && bits !== 2) throw new Error('a table codec has 1 or 2 bits a code');
        if ((spec.start & 15) !== 0 || spec.start >= states) throw new Error('a table codec must start at level 0');
        var next = new Uint8Array(256);
        for (var s = 0; s < states; s++) {
            for (var c = 0; c < codes; c++) {
                var t = spec.next(s, c);
                if (!(t >= 0 && t < states && t === Math.floor(t))) throw new Error(spec.id + ': no next state for ' + s + ', ' + c);
                next[c << shift | s] = t;
            }
        }

        function decode(bytes, count) {
            var out = new Uint8Array(count), state = spec.start;
            for (var i = 0; i < count; i++) {
                var code = (bytes[(i / perByte) | 0] >> (8 - bits * (i % perByte + 1))) & (codes - 1);
                state = next[code << shift | state];
                out[i] = state & 15;
            }
            return out;
        }

        function encode(y, table) {
            var n = y.length;
            var cost = new Float64Array(states), nc = new Float64Array(states), err = new Float64Array(16);
            // back[i * states + t]: the index into next (code and state before) of the best path to t at write i
            var back = new Uint8Array(n * states);
            var i, st, c2;
            for (st = 0; st < states; st++) cost[st] = Infinity;
            cost[spec.start] = 0;
            for (i = 0; i < n; i++) {
                for (var v = 0; v < 16; v++) {
                    var e = (v < table.length ? table[v] : Infinity) - y[i];
                    err[v] = e * e;
                }
                for (st = 0; st < states; st++) nc[st] = Infinity;
                for (st = 0; st < states; st++) {
                    var base = cost[st];
                    if (base === Infinity) continue;
                    for (c2 = 0; c2 < codes; c2++) {
                        var idx = c2 << shift | st, to = next[idx], total = base + err[to & 15];
                        if (total < nc[to]) { nc[to] = total; back[i * states + to] = idx; }
                    }
                }
                var swap = cost; cost = nc; nc = swap;
            }
            var best = 0;
            for (st = 1; st < states; st++) if (cost[st] < cost[best]) best = st;
            var bytes = new Uint8Array(Math.ceil(n / perByte));
            for (i = n - 1; i >= 0; i--) {
                var from = back[i * states + best];
                bytes[(i / perByte) | 0] |= (from >> shift) << (8 - bits * (i % perByte + 1));
                best = from & (states - 1);
            }
            return { values: decode(bytes, n), bytes: bytes };
        }

        return registerCodec({
            id: spec.id,
            name: spec.name,
            bits: bits,
            minLines: spec.minLines,
            channels: [1],
            // whole bytes, and an even number of them, as the player's end check needs
            align: perByte * 2,
            start: spec.start,
            next: next,
            encode: encode,
            decode: decode,
            tables: function () { return next; }
        });
    }

    // 2-bit ADPCM: 16 levels times 4 step sizes. Each code is a move (big down, small down, small up, big up);
    // big moves go to the next larger step size and small ones to the next smaller. The smallest step's
    // small moves are both 0, the second also going up a size, so silence can hold still. The moves were
    // picked by the SNR against sources (tones, a sweep, noise and a voice-like pulse train) at 2 lines a
    // write: see plans/tia_sample_editor_plan.md, section 11.
    var ADPCM2_MOVES = [
        [[-2, 1], [0, 0], [0, 1], [2, 1]],
        [[-3, 1], [-1, -1], [1, -1], [3, 1]],
        [[-9, 1], [-2, -1], [2, -1], [9, 1]],
        [[-13, 0], [-5, -1], [5, -1], [13, 0]]
    ];
    tableCodec({
        id: 'adpcm2',
        name: '2-bit ADPCM',
        bits: 2,
        minLines: 2,
        start: 0x30,                // the largest step, at level 0
        next: function (state, code) {
            var level = state & 15, size = state >> 4, m = ADPCM2_MOVES[size][code];
            level = Math.max(0, Math.min(15, level + m[0]));
            size = Math.max(0, Math.min(3, size + m[1]));
            return size << 4 | level;
        }
    });

    // 1-bit adaptive delta: each bit moves the level down or up. The state remembers the last direction and
    // a step size: a bit that goes the same way as the one before grows the size, one that turns shrinks it,
    // and the move is the new size, of 0, 1, 2 or 4 levels. A size of 0 lets silence hold still (a turn at
    // the smallest size doesn't move). Chosen as section 11 says, from the same sources as ADPCM's.
    var DELTA1_SIZES = [0, 1, 2, 4];
    tableCodec({
        id: 'delta1',
        name: '1-bit delta',
        bits: 1,
        minLines: 2,
        start: 3 << 4 | 1 << 6,     // the largest size, last going up, at level 0
        next: function (state, code) {
            var level = state & 15, size = (state >> 4) & 3, up = state >> 6;
            size = code === up ? Math.min(3, size + 1) : Math.max(0, size - 1);
            var move = DELTA1_SIZES[size];
            level = Math.max(0, Math.min(15, level + (code ? move : -move)));
            return level | size << 4 | code << 6;
        }
    });

    // ------------------------------------------------------------------ the TIA's tone generator
    //
    // One audio channel as 6502.ts models it (src/machine/stella/tia/PCMChannel.ts, after Stella's
    // AudioChannel): the divider and the two counters step in phase0, at color clocks 9 and 81 of a line, and
    // phase1, at 37 and 149, gives the output, (pulse counter bit 0) * AUDV.
    function ToneChannel() {
        this.audc = this.audf = this.audv = 0;
        this.clkEnable = false;
        this.noiseFeedback = false;
        this.noiseBit4 = false;
        this.pulseHold = false;
        this.div = 0;
        this.noise = 0;
        this.pulse = 0;
    }

    ToneChannel.prototype.phase0 = function () {
        var c = this.audc;
        if (this.clkEnable) {
            this.noiseBit4 = !!(this.noise & 1);
            switch (c & 3) {
                case 0: case 1: this.pulseHold = false; break;
                case 2: this.pulseHold = (this.noise & 0x1e) !== 2; break;
                case 3: this.pulseHold = !this.noiseBit4; break;
            }
            if ((c & 3) === 0) {
                this.noiseFeedback = !!((this.pulse ^ this.noise) & 1) || !(this.noise !== 0 || this.pulse !== 0x0a) ||
                    !(c & 0x0c);
            } else {
                this.noiseFeedback = !!(((this.noise & 4) ? 1 : 0) ^ (this.noise & 1)) || this.noise === 0;
            }
        }
        this.clkEnable = this.div === this.audf;
        if (this.div === this.audf || this.div === 0x1f) this.div = 0;
        else this.div++;
    };

    ToneChannel.prototype.phase1 = function () {
        if (this.clkEnable) {
            var c = this.audc, p = this.pulse, feedback = false;
            switch (c >> 2) {
                case 0: feedback = !!(((p & 2) ? 1 : 0) ^ (p & 1)) && p !== 0x0a && !!(c & 3); break;
                case 1: feedback = !(p & 8); break;
                case 2: feedback = !this.noiseBit4; break;
                case 3: feedback = !(!!(p & 2) || !(p & 0x0e)); break;
            }
            this.noise >>= 1;
            if (this.noiseFeedback) this.noise |= 0x10;
            if (!this.pulseHold) {
                this.pulse = ~(p >> 1) & 7;
                if (feedback) this.pulse |= 8;
            }
        }
        return (this.pulse & 1) * this.audv;
    };

    // The audio ticks of a line, in color clocks, and which the 6502 cycle of a write falls between: a write
    // on cycle c (counting from 0 after WSYNC) lands on color clock 3c + 2 or 3c + 3 (the calibration ROM
    // places it: cycle 11 is heard at clock 37, cycle 12 is not). A write that might land on a tick is refused.
    var TICKS = [9, 37, 81, 149];
    function tickSlot(cycle) {
        var lo = 3 * cycle + 2, hi = 3 * cycle + 3, slot = 0;
        for (var i = 0; i < TICKS.length; i++) {
            if (lo <= TICKS[i] && TICKS[i] <= hi) throw new Error('a write on cycle ' + cycle + ' may land on the tick at ' + TICKS[i]);
            if (TICKS[i] < lo) slot = i + 1;
        }
        return slot;
    }

    // The two channels after a long time at AUDC = AUDF = AUDV = 0, as in the player's gap: every counter has
    // settled (the pulse counter to 5, the noise counter to $1F)
    function settledChannels() {
        var ch = [new ToneChannel(), new ToneChannel()];
        for (var i = 0; i < 64; i++) ch.forEach(function (c) { c.phase0(); c.phase1(); });
        return ch;
    }

    // ------------------------------------------------------------------ the synth player's data
    //
    // A synth conversion (plan step 7) is a list of updates of the tone registers, 4 bytes each:
    // AUDV0 << 4 | AUDC0, AUDF0, AUDV1 << 4 | AUDC1, AUDF1. The player samsynth makes one every `units` pairs
    // of lines (2 to 255): channel 0's writes on the update's first line, channel 1's two lines later, each
    // on the same cycles of its line; at the end, AUDV0 = AUDV1 = 0 on the update's last line.
    var SYNTH_WRITES = { audc: 7, audv: 18, audf: 28, end: 33 };    // cycles (the end's: 33 or 40)
    //
    // With params.fine the player's kernel is KF (finer pitch, TIunA's): the AUDF byte's top 3 bits are a
    // fraction in eighths. Each channel is serviced every second line (channel 0 on A lines, 1 on B lines),
    // its AUDF written on cycle 5; a value N is held for N + 1 services, and when a hold ends the fraction
    // (<< 5) is added to an 8-bit accumulator: the next hold is N, or N + 1 on a carry. An update is read
    // over the B lines of 6 pairs (the count, AUDC and AUDV of channel 0 on cycles 50 and 61, its AUDF, the
    // same for channel 1, the page), so it comes every 8 pairs or more; its first step is on the second pair.
    var FINE_WRITES = { audf: 5, audc: 50, audv: 61, end0: 60, end1: 63 };
    var FINE_STEPS = 6;

    function synthParams(p) {
        var out = { synth: true, tv: (p && p.tv) || 'ntsc', clock: 'stellerator', units: (p && p.units) || 131,
            fine: !!(p && p.fine) };
        if (!LINE_RATE[out.tv]) throw new Error('tv must be ntsc or pal');
        if (!(out.units >= 2 && out.units <= 255 && out.units === Math.floor(out.units))) {
            throw new Error('a synth update comes every 2 to 255 pairs of lines');
        }
        if (out.fine && out.units < FINE_STEPS + 2) {
            throw new Error('with finer pitch, a synth update comes every ' + (FINE_STEPS + 2) + ' to 255 pairs of lines');
        }
        return out;
    }

    // A conversion from register updates (bytes: 4 an update). Returns the same shape as convert(), with
    // kind 'synth', count (updates) and rate (updates a second).
    function synthConversion(bytes, params, map) {
        var p = synthParams(params);
        if (bytes.length % 4) throw new Error('a synth update is 4 bytes');
        var lineRate = LINE_RATE[p.tv].stellerator;
        return {
            version: VERSION,
            kind: 'synth',
            params: p,
            rate: lineRate / (2 * p.units),
            lineRate: lineRate,
            count: bytes.length / 4,
            bytes: bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes),
            map: map || { center: 0, half: 1, scale: 1 }
        };
    }

    // What Stellerator plays for a synth conversion, from the kernel's first line: two samples a line
    function renderSynth(conv) {
        if (conv.params.fine) return renderFine(conv);
        var p = conv.params, b = conv.bytes, n = conv.count, period = 2 * p.units;
        var lines = n * period, out = new Float32Array(2 * lines);
        var ch = settledChannels();
        var slots = { audc: tickSlot(SYNTH_WRITES.audc), audv: tickSlot(SYNTH_WRITES.audv), audf: tickSlot(SYNTH_WRITES.audf),
            end: tickSlot(SYNTH_WRITES.end) };
        if (tickSlot(SYNTH_WRITES.end + 7) !== slots.end) throw new Error('the end\'s writes straddle a tick');
        var o = 0;
        for (var line = 0; line < lines; line++) {
            var at = line % period, k = (line - at) / period, writes = null, which = -1;
            if (at === 0 || at === 2) {
                which = at / 2;
                var cv = b[4 * k + 2 * which], f = b[4 * k + 2 * which + 1];
                writes = [[slots.audc, 'audc', cv & 15], [slots.audv, 'audv', cv >> 4], [slots.audf, 'audf', f & 31]];
            }
            var last = line === lines - 1;
            for (var slot = 0; slot <= TICKS.length; slot++) {
                if (writes) {
                    for (var w = 0; w < writes.length; w++) if (writes[w][0] === slot) ch[which][writes[w][1]] = writes[w][2];
                }
                if (last && slot === slots.end) { ch[0].audv = 0; ch[1].audv = 0; }
                if (slot === TICKS.length) break;
                if (slot === 0 || slot === 2) { ch[0].phase0(); ch[1].phase0(); }
                else out[o++] = STELLERATOR_LEVELS[ch[0].phase1() + ch[1].phase1()];
            }
        }
        return { rate: 2 * conv.lineRate, data: out };
    }

    // KF's playback: the kernel's pairs from its first, through the B line of the pair whose first step finds
    // no update left (where AUDV goes to 0)
    function renderFine(conv) {
        var p = conv.params, b = conv.bytes, n = conv.count, U = p.units;
        var pairs = n * U + 2, out = new Float32Array(4 * pairs), o = 0;
        var ch = settledChannels();
        var slot = {};
        Object.keys(FINE_WRITES).forEach(function (k) { slot[k] = tickSlot(FINE_WRITES[k]); });
        // the kernel's state, per channel: the AUDF it writes next, services left, accumulator, update's N and fraction
        var f = [0, 0], cnt = [0, 0], acc = [0, 0], nn = [0, 0], fr = [0, 0];
        var service = function (c) {
            cnt[c] = (cnt[c] - 1) & 255;
            if (cnt[c] & 128) {
                var sum = acc[c] + fr[c];
                acc[c] = sum & 255;
                f[c] = nn[c] + (sum > 255 ? 1 : 0);
                cnt[c] = f[c];
            }
        };
        for (var q = 0; q < pairs; q++) {
            var r = q ? (q - 1) % U : -1, k = q ? (q - 1 - r) / U : -1, end = r === 0 && k === n;
            for (var half = 0; half < 2; half++) {
                var c = half, writes = [[slot.audf, c, 'audf', f[c] & 31]];
                service(c);
                if (half === 1 && k >= 0 && k < n) {
                    if (r === 1 || r === 3) {
                        var w = r === 1 ? 0 : 1, cv = b[4 * k + 2 * w];
                        writes.push([slot.audc, w, 'audc', cv & 15], [slot.audv, w, 'audv', cv >> 4]);
                    } else if (r === 2 || r === 4) {
                        var x = b[4 * k + (r === 2 ? 1 : 3)], v = r === 2 ? 0 : 1;
                        nn[v] = x & 31;
                        fr[v] = x & 0xe0;
                    }
                }
                if (half === 1 && end) writes.push([slot.end0, 0, 'audv', 0], [slot.end1, 1, 'audv', 0]);
                for (var s = 0; s <= TICKS.length; s++) {
                    for (var i = 0; i < writes.length; i++) if (writes[i][0] === s) ch[writes[i][1]][writes[i][2]] = writes[i][3];
                    if (s === TICKS.length) break;
                    if (s === 0 || s === 2) { ch[0].phase0(); ch[1].phase0(); }
                    else out[o++] = STELLERATOR_LEVELS[ch[0].phase1() + ch[1].phase1()];
                }
            }
        }
        return { rate: 2 * conv.lineRate, data: out };
    }

    // ------------------------------------------------------------------ the mixed player's data
    //
    // A mixed conversion (plan section 12, "The mixed player") plays the tone registers on channel 0 and a
    // sample, 4-bit PCM, on channel 1: the player sammix. Channel 0 has an update of 2 bytes (AUDV0 << 4 | AUDC0,
    // AUDF0) every `units` pairs of lines (4 to 254, even), written on the A line of the update's first pair; channel
    // 1 a value every pair, AUDV1 written at the start of both its lines. Its data interleaves them in the order the
    // kernel reads them (mixStream). The writes' cycles, all after the tick at clock 9 that steps the divider:
    var MIX_WRITES = { pcm: 5, audc: 11, audv: 22, audf: 28 };

    function mixParams(p) {
        var out = { mixed: true, tv: (p && p.tv) || 'ntsc', clock: 'stellerator', units: (p && p.units) || 32 };
        if (!LINE_RATE[out.tv]) throw new Error('tv must be ntsc or pal');
        if (!(out.units >= 4 && out.units <= 254 && out.units % 2 === 0)) {
            throw new Error('a mixed update comes every 4 to 254 pairs of lines, an even number');
        }
        return out;
    }

    // The bytes in the order the player reads them, from channel 0's updates (2 bytes each) and channel 1's values
    // (units an update): CV0 F0 P(0,0), then for every update k CV(k+1) P(k,1) F(k+1) P(k,2) .. P(k,m-1) P(k+1,0),
    // where m = units / 2 and P(k,i) holds the update's pairs 2i (low nibble) and 2i + 1; the reads past the last
    // update are 0.
    function mixStream(updates, values, units) {
        var n = updates.length >> 1, m = units >> 1;
        var pb = function (k, i) {
            var at = k * units + 2 * i;
            return k < n ? (values[at] & 15) | (values[at + 1] & 15) << 4 : 0;
        };
        var up = function (k, b) { return k < n ? updates[2 * k + b] : 0; };
        var out = new Uint8Array(3 + n * (m + 2)), o = 0;
        out[o++] = up(0, 0); out[o++] = up(0, 1); out[o++] = pb(0, 0);
        for (var k = 0; k < n; k++) {
            out[o++] = up(k + 1, 0);
            out[o++] = pb(k, 1);
            out[o++] = up(k + 1, 1);
            for (var i = 2; i < m; i++) out[o++] = pb(k, i);
            out[o++] = pb(k + 1, 0);
        }
        return out;
    }

    // mixStream undone: { updates, values, count }
    function mixParse(bytes, units) {
        var m = units >> 1, n = (bytes.length - 3) / (m + 2);
        if (n !== Math.floor(n) || n < 1) throw new Error('not a mixed stream of ' + units + ' pairs an update');
        var updates = new Uint8Array(2 * n), values = new Uint8Array(n * units);
        var put = function (k, i, b) { values[k * units + 2 * i] = b & 15; values[k * units + 2 * i + 1] = b >> 4; };
        updates[0] = bytes[0]; updates[1] = bytes[1];
        put(0, 0, bytes[2]);
        var o = 3;
        for (var k = 0; k < n; k++) {
            var cv = bytes[o++];
            put(k, 1, bytes[o++]);
            var f = bytes[o++];
            for (var i = 2; i < m; i++) put(k, i, bytes[o++]);
            var next = bytes[o++];
            if (k + 1 < n) { updates[2 * k + 2] = cv; updates[2 * k + 3] = f; put(k + 1, 0, next); }
        }
        return { updates: updates, values: values, count: n };
    }

    // A mixed conversion from its stream. Returns the shape of convert()'s, with kind 'mixed', count (updates),
    // rate (updates a second), sampleRate (channel 1's values a second), updates and values.
    function mixConversion(bytes, params, map) {
        var p = Object.assign({}, params || {}, mixParams(params));
        var b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
        var parsed = mixParse(b, p.units);
        var lineRate = LINE_RATE[p.tv].stellerator;
        return {
            version: VERSION,
            kind: 'mixed',
            params: p,
            rate: lineRate / (2 * p.units),
            sampleRate: lineRate / 2,
            lineRate: lineRate,
            count: parsed.count,
            updates: parsed.updates,
            values: parsed.values,
            bytes: b,
            map: map || { center: 0, half: 1, scale: 1 }
        };
    }

    // The channels' outputs, two samples a line from the kernel's first update: channel 0's (0..15) and their sum
    // (0..30), as Uint8Arrays. values null: channel 1 silent.
    function mixPlay(updates, values, units, count) {
        var lines = 2 * count * units, sum = new Uint8Array(2 * lines), zero = new Uint8Array(2 * lines);
        var ch = settledChannels(), o = 0;
        var slot = {};
        Object.keys(MIX_WRITES).forEach(function (k) { slot[k] = tickSlot(MIX_WRITES[k]); });
        for (var line = 0; line < lines; line++) {
            var q = line >> 1, j = q % units, k = (q - j) / units;
            var writes = [[slot.pcm, 1, 'audv', values ? values[q] : 0]];
            if (!(line & 1) && j === 0) {
                var cv = updates[2 * k];
                writes.push([slot.audc, 0, 'audc', cv & 15], [slot.audv, 0, 'audv', cv >> 4], [slot.audf, 0, 'audf', updates[2 * k + 1] & 31]);
            }
            for (var s = 0; s <= TICKS.length; s++) {
                for (var i = 0; i < writes.length; i++) if (writes[i][0] === s) ch[writes[i][1]][writes[i][2]] = writes[i][3];
                if (s === TICKS.length) break;
                if (s === 0 || s === 2) { ch[0].phase0(); ch[1].phase0(); }
                else {
                    var a = ch[0].phase1();
                    zero[o] = a;
                    sum[o++] = a + ch[1].phase1();
                }
            }
        }
        return { zero: zero, sum: sum };
    }

    function renderMix(conv) {
        var s = mixPlay(conv.updates, conv.values, conv.params.units, conv.count).sum;
        var out = new Float32Array(s.length);
        for (var i = 0; i < s.length; i++) out[i] = STELLERATOR_LEVELS[s[i]];
        return { rate: 2 * conv.lineRate, data: out };
    }

    // Channel 1's values for targets y (one a pair of lines, in the one-channel table's units: what the value
    // alone would play), beside channel 0's output a (Uint8Array, 4 samples a pair): each value is the one whose
    // rise over channel 0 alone, L[a + v] - L[a], comes closest to its target over the pair's samples, as the mix
    // compresses (2v/(30+v)) what channel 1 adds while channel 0 plays loud. order 1 carries each error into the
    // next target. Returns { values, clipped: targets out of reach }.
    function mixQuantize(y, a, order) {
        var n = y.length, values = new Uint8Array(n), L = STELLERATOR_LEVELS, e1 = 0, clipped = 0;
        var rise = new Float64Array(16);
        for (var q = 0; q < n; q++) {
            var t = y[q] - (order ? e1 : 0), best = 0, bestD = Infinity;
            for (var v = 0; v < 16; v++) {
                var d = 0, r = 0;
                for (var s = 4 * q; s < 4 * q + 4; s++) {
                    var up = L[a[s] + v] - L[a[s]];
                    r += up;
                    d += (up - t) * (up - t);
                }
                rise[v] = r / 4;
                if (d < bestD) { bestD = d; best = v; }
            }
            if (y[q] > rise[15] + 1e-9 || y[q] < -1e-9) clipped++;
            values[q] = best;
            e1 = rise[best] - t;
        }
        return { values: values, clipped: clipped };
    }

    // ------------------------------------------------------------------ playback models

    // The emulator's output for the conversion: two samples a scanline at its own rate (31,440 Hz NTSC,
    // 31,200 PAL), each write held until the next. options.table 'linear' gives js7800's mix instead.
    function render(conv, options) {
        if (conv.kind === 'synth') return renderSynth(conv);
        if (conv.kind === 'mixed') return renderMix(conv);
        options = options || {};
        var p = conv.params;
        var perWrite = p.lines * 2;
        var lv = options.table === 'linear' ? levels(2, 'linear') : STELLERATOR_LEVELS;
        var out = new Float32Array(conv.values.length * perWrite);
        for (var i = 0, o = 0; i < conv.values.length; i++) {
            var level = lv[conv.values[i]];
            for (var j = 0; j < perWrite; j++) out[o++] = level;
        }
        return { rate: LINE_RATE[p.tv].stellerator * 2, data: out };
    }

    // render(), mapped back through the conversion's gain and offset, so it plays at the source's level
    function preview(conv, options) {
        var r = render(conv, options), m = conv.map;
        var d = r.data, k = 1 / (m.half * m.scale);
        for (var i = 0; i < d.length; i++) d[i] = (d[i] - m.center) * k;
        return r;
    }

    function asmInclude(conv, options) {
        options = options || {};
        var p = conv.params, b = conv.bytes;
        var lines = [
            conv.kind === 'mixed' ? '; TIA mixed: ' + conv.count + ' updates of channel 0 (AUDV0 << 4 | AUDC0, AUDF0) every ' +
                conv.params.units + ' pairs of lines, and channel 1\'s values two a byte, interleaved as sammix reads them, ' + b.length + ' bytes' :
            conv.kind === 'synth' ? '; TIA resynthesis: ' + conv.count + ' updates (AUDV0 << 4 | AUDC0, AUDF0, AUDV1 << 4 | ' +
                'AUDC1, AUDF1) at ' + conv.rate.toFixed(2) + ' Hz, ' + b.length + ' bytes' :
            '; TIA sample: ' + conv.values.length + ' writes at ' + conv.rate.toFixed(2) + ' Hz, ' + b.length + ' bytes',
            '; converter ' + VERSION + ': ' + JSON.stringify(p)
        ];
        if (options.label) lines.push(options.label + ':');
        for (var i = 0; i < b.length; i += 16) {
            var row = [];
            for (var j = i; j < Math.min(b.length, i + 16); j++) row.push('$' + (b[j] < 16 ? '0' : '') + b[j].toString(16).toUpperCase());
            lines.push('    .byte ' + row.join(','));
        }
        return lines.join('\n') + '\n';
    }

    // ------------------------------------------------------------------ the player ROM

    var PLAYER_SIGNATURE = 'TIAPLY';
    var PLAYER_VERSION = 4;
    var BANK = 4096;
    // Cartridges the player runs on: the bank is repeated, and the header names the first hotspot
    var CARTS = {
        '4K': { banks: 1, hotspot: 0, type: 'vanilla_4k' },
        F8: { banks: 2, hotspot: 0xf8, type: 'bankswitch_8k_F8' },
        F6: { banks: 4, hotspot: 0xf6, type: 'bankswitch_16k_F6' }
    };
    var KERNELS = { K1B: 0, K1N: 1, KNB: 2, KNN: 3, K2N: 4, KC2: 5, KC1: 6, KS: 7, KF: 8, KM: 9 };
    // The four players: samplay plays PCM, samcodec the table codecs, samsynth the tone registers, sammix the tone
    // registers on channel 0 and PCM on channel 1 (each serves as roms/<name>_NTSC.a26). A template's kernel byte
    // holds its first kernel's number.
    var PLAYERS = { pcm: 'samplay', table: 'samcodec', synth: 'samsynth', mixed: 'sammix' };
    var PLAYER_BY_KERNEL = { 0: PLAYERS.pcm, 5: PLAYERS.table, 7: PLAYERS.synth, 9: PLAYERS.mixed };
    var FLAG_MARKER = 1, FLAG_LOOP = 2;

    // Finds the header in a 4K template. Returns { at, fields, dataStart, dataEnd, perBank, table, lead, marker,
    // gap } as offsets in the bank (table: the codec table's, or -1 for the PCM player), or throws.
    function parsePlayer(template) {
        var t = template instanceof Uint8Array ? template : new Uint8Array(template);
        if (t.length !== BANK) throw new Error('the player template should be 4K, not ' + t.length + ' bytes');
        var at = -1;
        for (var i = 0; i + PLAYER_SIGNATURE.length < t.length && at < 0; i++) {
            var k = 0;
            while (k < PLAYER_SIGNATURE.length && t[i + k] === PLAYER_SIGNATURE.charCodeAt(k)) k++;
            if (k === PLAYER_SIGNATURE.length) at = i;
        }
        if (at < 0) throw new Error('not the sample player: no "' + PLAYER_SIGNATURE + '" header');
        var h = at + PLAYER_SIGNATURE.length;
        if (t[h] !== PLAYER_VERSION) throw new Error('player version ' + t[h] + ', expected ' + PLAYER_VERSION);
        var dataStart = (t[h + 1] - 0xf0) << 8, dataEnd = (t[h + 2] - 0xf0) << 8;
        return {
            at: at,
            fields: {
                hotspot: h + 3, kernel: h + 4, units: h + 5, frameUnits: h + 6,
                endBank: h + 7, endHi: h + 8, endLo: h + 9, flags: h + 10, start: h + 15,
                countLo: h + 16, countHi: h + 17
            },
            name: PLAYER_BY_KERNEL[t[h + 4]] || 'unknown',
            dataStart: dataStart,
            dataEnd: dataEnd,
            perBank: dataEnd - dataStart,
            table: t[h + 14] ? (t[h + 14] - 0xf0) << 8 : -1,
            lead: t[h + 11],
            marker: t[h + 12],
            gap: t[h + 13]
        };
    }

    // How the player plays a conversion: its kernel, the pairs of lines a write (KNB, KNN), and the lines
    // from the kernel's first line to the first value's.
    function playerMode(p) {
        // the mixed player's first update plays 2 lines after its first line, which reads
        if (p.mixed) return { kernel: 'KM', units: p.units, delay: 2, even: false, player: PLAYERS.mixed };
        if (p.synth) return { kernel: p.fine ? 'KF' : 'KS', units: p.units, delay: p.fine ? 0 : 1, even: false, player: PLAYERS.synth };
        var codec = CODECS[p.codec];
        if (codec.bits < 4) {
            // the A line decodes, and the value is written at the B line's start
            return { kernel: 'KC' + codec.bits, units: p.lines / 2, delay: 1, even: true, player: PLAYERS.table };
        }
        var bytes = p.channels === 2 || p.packing === 'byte';
        if (p.lines === 0.5) {
            if (p.channels === 2) {
                throw new Error('the player has no kernel for two channels at two writes a line: four AUDV writes and ' +
                    'two reads don\'t fit in a line (and an F6 would hold 0.4 s)');
            }
            // one channel: nibbles, whatever the conversion's packing (repack says so)
            return { kernel: 'K2N', units: 1, delay: 1, even: true, repack: p.packing === 'byte', player: PLAYERS.pcm };
        }
        if (p.lines === 1) return { kernel: bytes ? 'K1B' : 'K1N', units: 1, delay: 1, even: bytes, player: PLAYERS.pcm };
        if (p.lines >= 2) return { kernel: bytes ? 'KNB' : 'KNN', units: p.lines / 2, delay: 2, even: bytes, player: PLAYERS.pcm };
        throw new Error('the player has no kernel yet for ' + p.lines + ' lines a write');
    }

    // The name of the player template a conversion needs: samplay (PCM) or samcodec (the table codecs)
    function playerFor(params) {
        return playerMode(params && params.mixed ? mixParams(params) : params && params.synth ? synthParams(params) : normalizeParams(params)).player;
    }

    // The conversion in the player (the template playerFor names). options: cart ('auto', '4K', 'F8', 'F6'), marker (default true: a
    // full-scale pulse before the sample, to align a capture), loop (default false). Returns { rom, cart,
    // cartridgeType (Stellerator's name), banks, kernel, data (bytes in the ROM, after padding),
    // capacity, use (data / capacity), startLine, ... } where startLine counts lines from the marker's
    // first line to the sample's.
    function buildRom(conv, template, options) {
        options = options || {};
        var p = conv.params;
        var info = parsePlayer(template);
        var mode = playerMode(p);
        var regs = p.synth || p.mixed;
        var codec = regs ? { name: 'synth', start: 0, tables: function () { return null; } } : CODECS[p.codec];
        if (info.name !== mode.player) {
            throw new Error((p.mixed ? 'a mixed conversion' : p.synth ? 'a synth conversion' : 'the ' + codec.name + ' codec') + ' plays in the ' +
                mode.player + ' player, not ' + info.name);
        }
        var codecTable = codec.tables(p);
        var data = mode.repack ? pack(conv.values, { channels: 1, packing: 'nibble' }) : conv.bytes;
        if (mode.even && data.length % 2) {
            var padded = new Uint8Array(data.length + 1);
            padded.set(data);
            data = padded;
        }
        var cartName = options.cart || 'auto';
        if (cartName === 'auto') {
            cartName = ['4K', 'F8', 'F6'].filter(function (c) { return data.length <= CARTS[c].banks * info.perBank; })[0];
            if (!cartName) {
                throw new Error('the data, ' + data.length + ' bytes, is more than an F6 cart holds (' +
                    CARTS.F6.banks * info.perBank + ')');
            }
        }
        var cart = CARTS[cartName];
        if (!cart) throw new Error('cart must be auto, 4K, F8 or F6');
        var capacity = cart.banks * info.perBank;
        if (data.length > capacity) {
            throw new Error('the data, ' + data.length + ' bytes, is more than a ' + cartName + ' cart holds (' + capacity + ')');
        }
        var rom = new Uint8Array(cart.banks * BANK);
        var end = data.length;
        var endBank = Math.floor(end / info.perBank), within = end % info.perBank;
        var f = info.fields;
        for (var b = 0; b < cart.banks; b++) {
            var o = b * BANK;
            rom.set(template instanceof Uint8Array ? template : new Uint8Array(template), o);
            var chunk = data.subarray(b * info.perBank, Math.min(data.length, (b + 1) * info.perBank));
            rom.set(chunk, o + info.dataStart);
            rom[o + f.hotspot] = cart.hotspot;
            rom[o + f.kernel] = KERNELS[mode.kernel];
            rom[o + f.units] = mode.units;
            // options.frameUnits is for tests: a short frame meets every slow path of the player often
            rom[o + f.frameUnits] = options.frameUnits || (p.tv === 'pal' ? 156 : 131);
            rom[o + f.endBank] = cart.hotspot + endBank;     // the player keeps the bank as its hotspot
            rom[o + f.endHi] = 0xf0 + ((info.dataStart + within) >> 8);
            rom[o + f.endLo] = within & 255;
            rom[o + f.flags] = (options.marker === false ? 0 : FLAG_MARKER) | (options.loop ? FLAG_LOOP : 0);
            rom[o + f.start] = codec.start;
            rom[o + f.countLo] = regs ? conv.count & 255 : 0;
            rom[o + f.countHi] = regs ? conv.count >> 8 : 0;
            if (info.table >= 0) rom.set(codecTable, o + info.table);
        }
        return {
            rom: rom,
            cart: cartName,
            cartridgeType: cart.type,
            banks: cart.banks,
            kernel: mode.kernel,
            player: mode.player,
            data: data.length,
            capacity: capacity,
            use: data.length / capacity,
            marker: options.marker !== false,
            loop: !!options.loop,
            leadLines: 2 * info.lead,
            markerLines: 2 * info.marker,
            startLine: 2 * (info.marker + info.gap) + mode.delay
        };
    }

    // Samples to capture to hear the whole sample once: the boot, lead, marker, gap and the sample, and
    // `after` (default 2000) samples of what follows
    function captureLength(conv, built, after) {
        return 2 * (built.leadLines + built.startLine + 40) + render(conv).data.length + (after == null ? 2000 : after);
    }

    // Lines up an emulator's capture of buildRom's ROM (with its marker) with render(conv), and compares
    // them sample for sample. Returns { ok, marker (the marker's first sample), start (the sample's
    // first), length, mismatches, firstMismatch, worst, after (nonzero samples in the silence after,
    // up to `after`), report: lines of text }.
    function analyzeCapture(capture, conv, built, options) {
        options = options || {};
        var expect = render(conv).data;
        var full = STELLERATOR_LEVELS[30];
        var r = { ok: false, marker: -1, start: -1, length: expect.length, mismatches: 0, firstMismatch: -1, worst: 0, after: 0 };
        for (var i = 0; i < capture.length; i++) {
            if (capture[i] > full * 0.99) { r.marker = i; break; }
        }
        if (r.marker < 0) { r.report = ['No marker in the capture: was the ROM built with one?']; return r; }
        var markerSamples = 2 * built.markerLines;
        var steady = true;
        for (var m = r.marker; m < r.marker + markerSamples && m < capture.length; m++) {
            if (Math.abs(capture[m] - full) > 1e-6) steady = false;
        }
        r.start = r.marker + 2 * built.startLine;
        if (r.start + expect.length > capture.length) {
            r.report = ['The capture ends before the sample does: ' + capture.length + ' samples, the sample ends at ' +
                (r.start + expect.length) + '.'];
            return r;
        }
        var silentBefore = 0;
        for (var s = r.marker + markerSamples; s < r.start; s++) if (capture[s] !== 0) silentBefore++;
        for (var k = 0; k < expect.length; k++) {
            var d = Math.abs(capture[r.start + k] - expect[k]);
            if (d > 1e-6) {
                r.mismatches++;
                if (r.firstMismatch < 0) r.firstMismatch = k;
                if (d > r.worst) r.worst = d;
            }
        }
        var afterLen = Math.min(options.after == null ? 2000 : options.after, capture.length - r.start - expect.length);
        // the player may pad the data with one silent value (an odd count of nibbles, or of bytes)
        for (var a = 0; a < afterLen; a++) if (capture[r.start + expect.length + a] !== 0) r.after++;
        r.ok = steady && silentBefore === 0 && r.mismatches === 0 && r.after === 0;
        var synth = conv.kind === 'synth' || conv.kind === 'mixed';
        var perWrite = synth ? conv.params.units * 4 : conv.params.lines * 2;
        r.report = [
            (r.ok ? 'Exact: ' : 'Differs: ') + 'Stellerator played ' + expect.length + ' samples (' +
                (synth ? conv.count + ' updates' : conv.values.length + ' writes') + ') from sample ' + r.start +
                ', marker at ' + r.marker + '.',
            r.mismatches ? r.mismatches + ' samples differ, the first at ' + (synth ? 'update ' : 'write ') +
                Math.floor(r.firstMismatch / perWrite) +
                ' (sample ' + r.firstMismatch + '), by up to ' + r.worst.toFixed(4) + '.' : 'Every sample matches the model.',
            steady ? 'The marker is steady at full scale.' : 'The marker is not steady at full scale.',
            silentBefore ? silentBefore + ' samples between the marker and the sample are not silent.' : 'Silent between the marker and the sample.',
            r.after ? r.after + ' samples after the sample are not silent.' : 'Silent after the sample (' + afterLen + ' samples checked).'
        ];
        return r;
    }

    // How close a playback (trace: { rate, data } from the conversion's first write, at the source's scale,
    // as preview() or a mapped capture) is to the source, as heard: both low-passed to options.band (default
    // 4 kHz, or 0.4 of the write rate if lower, below the converter's anti-alias roll-off, which would
    // otherwise filter the playback twice and the source once), the source delayed as the hold delays it, and
    // the gain fitted by least squares. Both are compared on a grid of 2.5 times the band (options.gridRate),
    // which is all a band-limited comparison needs. Returns { snr, band, gain }.
    function compareToSource(trace, source, conv, options) {
        options = options || {};
        var band = options.band || Math.min(4000, conv.rate * 0.4);
        var grid = Math.min(trace.rate, options.gridRate || band * 2.5);
        // a write's value is held for the trace's samples from i to i + P - 1: their mean is (P - 1) / 2 on
        var delay = 0.5 / conv.rate - 0.5 / trace.rate;
        var n = Math.floor(trace.data.length / trace.rate * grid);
        var at = new Float64Array(n), shifted = new Float64Array(n);
        for (var i = 0; i < n; i++) {
            at[i] = i / grid;
            shifted[i] = at[i] - delay;
        }
        var ref = resampleAt(source.data, source.rate, shifted, { cutoff: band });
        var got = resampleAt(trace.data, trace.rate, at, { cutoff: band });
        var num = 0, den = 0, k;
        for (k = 0; k < n; k++) { num += got[k] * ref[k]; den += ref[k] * ref[k]; }
        var g = den ? num / den : 0;
        var ps = 0, pe = 0;
        for (k = 0; k < n; k++) {
            var r = g * ref[k], e = got[k] - r;
            ps += r * r;
            pe += e * e;
        }
        return { snr: pe ? 10 * Math.log10(ps / pe) : Infinity, band: band, gain: g };
    }

    return {
        VERSION: VERSION,
        DEFAULTS: DEFAULTS,
        LINE_RATE: LINE_RATE,
        SAMPLE_PHASES: SAMPLE_PHASES,
        ROM_SIZES: ROM_SIZES,
        STELLERATOR_LEVELS: STELLERATOR_LEVELS,
        levels: levels,
        parseWav: parseWav,
        wav: wav,
        mono: mono,
        resampleAt: resampleAt,
        lowpass: lowpass,
        applyEdit: applyEdit,
        applyEdits: applyEdits,
        EDIT_OPS: Object.keys(EDITS),
        normalizeParams: normalizeParams,
        writeTimes: writeTimes,
        quantize: quantize,
        convert: convert,
        render: render,
        preview: preview,
        pack: pack,
        unpack: unpack,
        CODECS: CODECS,
        registerCodec: registerCodec,
        tableCodec: tableCodec,
        asmInclude: asmInclude,
        boostFilter: boostFilter,
        boostResponse: boostResponse,
        CARTS: CARTS,
        parsePlayer: parsePlayer,
        playerMode: playerMode,
        playerFor: playerFor,
        ToneChannel: ToneChannel,
        synthParams: synthParams,
        synthConversion: synthConversion,
        mixParams: mixParams,
        mixStream: mixStream,
        mixParse: mixParse,
        mixConversion: mixConversion,
        mixPlay: mixPlay,
        mixQuantize: mixQuantize,
        pcmTarget: pcmTarget,
        PLAYERS: PLAYERS,
        buildRom: buildRom,
        captureLength: captureLength,
        analyzeCapture: analyzeCapture,
        compareToSource: compareToSource
    };
}));

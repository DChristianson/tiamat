// tia-calibrate.js: reads the calibration ROM (src/a26_demos/calibrate.s), renders the audio an
// emulator should capture from it, and compares a capture with that.
//
// One plain script with no dependencies: in a browser it defines window.TiaCalibrate, in node it is
// a CommonJS module. See plans/tia_sample_editor_plan.md, sections 7 and 8.
//
// The ROM plays a stream of (AUDV0, AUDV1) pairs, one per step of two scanlines, with AUDC = AUDF = 0
// so that AUDV drives the DAC. The emulator takes two samples per scanline (Stellerator at 31,440 Hz
// for NTSC), so a step is 4 samples: line 1's two, then line 2's. AUDV0 is written on cycle 2 of
// line 1 and AUDV1 on cycle 5, before either sample. The probe section writes AUDV0 later and later
// in line 1, which shows on which cycles the two samples are taken.
//
//   parseRom(bytes)              the stream and probe parameters, from the ROM image
//   expand(parsed)               one entry per step
//   render(parsed, options)      the samples a capture should hold, from the stream's first step
//   analyze(capture, parsed)     alignment, sample points, level table and an exact comparison
//   formatReport(report)         the analysis as lines of text
//   wavFloat32(samples, rate)    a 32-bit float WAV file, which keeps the samples exactly
//
// MIT licensed, like the rest of TIAMAT.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.TiaCalibrate = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var VERSION = '0.1';
    var SIGNATURE = 'TIACAL';
    var FORMAT_VERSION = 1;
    var SAMPLES_PER_STEP = 4;
    var LOOP_TAIL = 0x80;
    var CMD_END = 0, CMD_PROBE = 1;
    // Stellerator's sample rates: two samples per scanline, 262 lines at 60 Hz or 312 at 50 Hz
    var SAMPLE_RATE = { ntsc: 31440, pal: 31200 };
    // Stellerator, for programs that never write RSYNC: a write on cycle 11 or earlier (counting
    // from 0 after WSYNC) is heard by a line's first sample, one on cycle 48 or earlier by its second
    var STELLERATOR_THRESHOLDS = [12, 49];
    var EXACT = 1e-6;

    // Stellerator's and Stella's mix of the two channels, v = AUDV0 + AUDV1 (0-30), full scale 1
    function mixLevel(v) { return 2 * v / (30 + v); }
    // as Stellerator computes it, in single precision
    var STELLERATOR_LEVELS = (function () {
        var table = new Float32Array(31);
        for (var v = 0; v <= 30; v++) table[v] = v / 30 * (30 + 30) / (30 + v);
        return table;
    }());

    // ------------------------------------------------------------------ the ROM

    // Finds the stream in a ROM image (an array of bytes). Returns { offset, probe, records } or
    // throws. Each record is { kind: 'hold', steps, v0, v1, tail } or { kind: 'loop', count },
    // { kind: 'probe' } or { kind: 'end' }.
    function parseRom(bytes) {
        var sig = [];
        for (var i = 0; i < SIGNATURE.length; i++) sig.push(SIGNATURE.charCodeAt(i));
        var at = -1;
        for (var j = 0; j + sig.length < bytes.length && at < 0; j++) {
            var k = 0;
            while (k < sig.length && bytes[j + k] === sig[k]) k++;
            if (k === sig.length) at = j;
        }
        if (at < 0) throw new Error('not a calibration ROM: no "' + SIGNATURE + '" stream');
        var p = at + sig.length;
        if (bytes[p] !== FORMAT_VERSION) {
            throw new Error('calibration stream version ' + bytes[p] + ', expected ' + FORMAT_VERSION);
        }
        var probe = { firstCycle: bytes[p + 1], steps: bytes[p + 2], repeat: bytes[p + 3], value: bytes[p + 4] };
        p += 5;
        var records = [];
        for (;;) {
            if (p + 1 >= bytes.length) throw new Error('the calibration stream has no end');
            var n = bytes[p], v = bytes[p + 1];
            p += 2;
            if (n === 0) {
                if (v === CMD_END) { records.push({ kind: 'end' }); break; }
                records.push(v === CMD_PROBE ? { kind: 'probe' } : { kind: 'loop', count: v });
            } else {
                records.push({ kind: 'hold', steps: n & ~LOOP_TAIL, v0: v & 15, v1: v >> 4, tail: !!(n & LOOP_TAIL) });
            }
        }
        return { offset: at, probe: probe, records: records };
    }

    // One entry per step, as the ROM plays them: { v0, v1 }, plus probeCycle (the cycle of line 1's
    // AUDV0 write) on a probe step, and the index of the record that set it. The first step is
    // silent; a loop or probe record takes one step holding the previous values; a probe is followed
    // by one silent step; the stream ends with the step after its last hold (silent).
    function expand(parsed) {
        var steps = [];
        var v0 = 0, v1 = 0;
        var loopStart = -1, loopCount = 0;
        function push(record, extra) {
            var step = { v0: v0, v1: v1, record: record };
            if (extra) for (var key in extra) step[key] = extra[key];
            steps.push(step);
        }
        push(-1);
        var records = parsed.records, probe = parsed.probe;
        var ptr = 0, guard = 0;
        while (ptr < records.length) {
            if (++guard > 1e7) throw new Error('the calibration stream does not end');
            var r = records[ptr];
            if (r.kind === 'hold') {
                v0 = r.v0; v1 = r.v1;
                for (var s = 0; s < r.steps; s++) push(ptr);
                ptr++;
                if (r.tail) {
                    if (loopStart < 0) throw new Error('a loop tail with no loop at record ' + (ptr - 1));
                    if (--loopCount > 0) ptr = loopStart;
                    else loopStart = -1;
                }
            } else if (r.kind === 'loop') {
                push(ptr);
                loopCount = r.count;
                loopStart = ++ptr;
            } else if (r.kind === 'probe') {
                push(ptr);
                for (var d = 0; d < probe.steps; d++) {
                    for (var rep = 0; rep < probe.repeat; rep++) {
                        v0 = 0; v1 = 0;
                        push(ptr, { probeCycle: probe.firstCycle + d });
                    }
                }
                push(ptr);
                ptr++;
            } else { // end
                v0 = 0; v1 = 0;
                push(ptr);
                break;
            }
        }
        return steps;
    }

    // The level for a pair of AUDV values: options.levels is a table by v0 + v1 (0-30), or a
    // function (v0, v1).
    function levelFn(options) {
        var levels = options && options.levels;
        if (typeof levels === 'function') return levels;
        var table = levels || STELLERATOR_LEVELS;
        return function (v0, v1) { return table[v0 + v1]; };
    }

    // The samples of every step, 4 a step. options.thresholds = [t0, t1]: the first write cycle a
    // line's first and second sample no longer hear (default: Stellerator's).
    function render(parsed, options) {
        options = options || {};
        var steps = options.steps || expand(parsed);
        var thresholds = options.thresholds || STELLERATOR_THRESHOLDS;
        var level = levelFn(options);
        var probeValue = parsed.probe.value;
        var out = new Float32Array(steps.length * SAMPLES_PER_STEP);
        var prev0 = 0, prev1 = 0;
        for (var i = 0; i < steps.length; i++) {
            var st = steps[i], o = i * SAMPLES_PER_STEP;
            if (st.probeCycle !== undefined) {
                // line 1: AUDV0 = probeValue from probeCycle on; line 2: AUDV0 = 0 from cycle 2
                for (var k = 0; k < 2; k++) {
                    out[o + k] = st.probeCycle < thresholds[k] ? level(probeValue, 0) : level(prev0, prev1);
                }
                out[o + 2] = out[o + 3] = level(0, 0);
                prev0 = 0; prev1 = 0;
            } else {
                out[o] = out[o + 1] = out[o + 2] = out[o + 3] = level(st.v0, st.v1);
                prev0 = st.v0; prev1 = st.v1;
            }
        }
        return out;
    }

    // ------------------------------------------------------------------ analysis

    // The first sample at or above `at`, or -1
    function firstAbove(samples, at, from) {
        for (var i = from || 0; i < samples.length; i++) if (samples[i] >= at) return i;
        return -1;
    }

    // Rising edges to full scale (the markers)
    function markers(samples) {
        var found = [];
        for (var i = 0; i < samples.length; i++) {
            if (samples[i] >= 0.99 && (i === 0 || samples[i - 1] < 0.99)) found.push(i);
        }
        return found;
    }

    // Compares a capture (an array of samples from power-on) with the stream in a parsed ROM.
    // Returns a report: { ok, offset, thresholds, probe, comparison, levels, markers, notes }.
    function analyze(capture, parsed, options) {
        options = options || {};
        var steps = expand(parsed);
        var expected = render(parsed, { steps: steps });
        var report = { ok: false, sampleRate: options.sampleRate || SAMPLE_RATE.ntsc, captured: capture.length,
            expectedLength: expected.length, notes: [] };

        // 1. alignment, on the first marker: the stream's first step is at capture[offset]
        var capMark = firstAbove(capture, 0.9), expMark = firstAbove(expected, 0.9);
        if (capMark < 0) {
            report.notes.push('No marker in the capture: is this the calibration ROM, and is the capture long enough?');
            return report;
        }
        var offset = capMark - expMark;
        report.offset = offset;
        if (offset < 0) {
            report.notes.push('The marker comes earlier in the capture than the stream allows.');
            return report;
        }
        if (offset + expected.length > capture.length) {
            report.notes.push('The capture ends ' + (offset + expected.length - capture.length) +
                ' samples before the stream does; only the part captured is compared.');
        }
        // where line 1 of each step falls among the emulator's sample pairs from power-on
        report.linePhase = offset % 2;

        // 2. the probe: for each write cycle, whether each sample of line 1 heard the write
        var probeLevel = levelFn(options)(parsed.probe.value, 0);
        var heard = {}; // cycle -> [count heard by sample 0, by sample 1, steps]
        for (var i = 0; i < steps.length; i++) {
            var c = steps[i].probeCycle;
            if (c === undefined) continue;
            var at = offset + i * SAMPLES_PER_STEP;
            if (at + 1 >= capture.length) break;
            var h = heard[c] || (heard[c] = [0, 0, 0]);
            if (capture[at] > probeLevel / 2) h[0]++;
            if (capture[at + 1] > probeLevel / 2) h[1]++;
            h[2]++;
        }
        var cycles = Object.keys(heard).map(Number).sort(function (a, b) { return a - b; });
        var thresholds = [null, null], consistent = true;
        report.probe = { cycles: cycles.map(function (c) { return { cycle: c, heard: [heard[c][0], heard[c][1]], steps: heard[c][2] }; }) };
        for (var k = 0; k < 2; k++) {
            for (var j = 0; j < cycles.length; j++) {
                var hk = heard[cycles[j]];
                var all = hk[k] === hk[2], none = hk[k] === 0;
                if (!all && !none) consistent = false;
                if (thresholds[k] === null) {
                    if (!all) thresholds[k] = cycles[j];
                } else if (!none) {
                    consistent = false;
                }
            }
        }
        report.thresholds = thresholds;
        report.probe.consistent = consistent;
        if (!cycles.length) report.notes.push('The capture ends before the probe.');
        else if (!consistent) report.notes.push('The probe is not a clean step: some write cycles were heard only some of the time.');
        if (cycles.length && (thresholds[0] === null || thresholds[1] === null)) {
            report.notes.push('A sample point lies beyond the probe\'s last write cycle (' + cycles[cycles.length - 1] + ').');
        }

        // 3. render with the measured sample points and compare sample by sample
        var used = [thresholds[0] === null ? Infinity : thresholds[0], thresholds[1] === null ? Infinity : thresholds[1]];
        var model = render(parsed, { steps: steps, thresholds: used, levels: options.levels });
        var n = Math.min(model.length, capture.length - offset);
        var mismatches = 0, maxDiff = 0, firstMismatch = -1;
        for (var m = 0; m < n; m++) {
            var diff = Math.abs(capture[offset + m] - model[m]);
            if (diff > maxDiff) maxDiff = diff;
            if (diff > EXACT) {
                mismatches++;
                if (firstMismatch < 0) firstMismatch = m;
            }
        }
        var before = 0;
        for (var b = 0; b < offset; b++) if (Math.abs(capture[b]) > EXACT) before++;
        report.comparison = { compared: n, mismatches: mismatches, maxDiff: maxDiff, firstMismatch: firstMismatch,
            firstMismatchStep: firstMismatch < 0 ? -1 : Math.floor(firstMismatch / SAMPLES_PER_STEP),
            nonzeroBefore: before };

        // 4. the level table: every captured sample of a plain step, by v0 + v1, and by channel
        function stats() { return { sum: 0, n: 0, min: Infinity, max: -Infinity }; }
        var bySum = [], byCh = [[], []];
        for (var v = 0; v <= 30; v++) bySum.push(stats());
        for (v = 0; v <= 15; v++) { byCh[0].push(stats()); byCh[1].push(stats()); }
        function add(s, x) { s.sum += x; s.n++; if (x < s.min) s.min = x; if (x > s.max) s.max = x; }
        for (i = 0; i < steps.length; i++) {
            var st = steps[i];
            if (st.probeCycle !== undefined) continue;
            var base = offset + i * SAMPLES_PER_STEP;
            if (base + SAMPLES_PER_STEP > capture.length) break;
            for (var q = 0; q < SAMPLES_PER_STEP; q++) {
                var x = capture[base + q];
                add(bySum[st.v0 + st.v1], x);
                if (st.v1 === 0) add(byCh[0][st.v0], x);
                if (st.v0 === 0) add(byCh[1][st.v1], x);
            }
        }
        function table(list, ideal) {
            var rows = [], maxDev = 0, spread = 0;
            for (var v = 0; v < list.length; v++) {
                var s = list[v];
                if (!s.n) { rows.push(null); continue; }
                var mean = s.sum / s.n, dev = Math.abs(mean - ideal(v));
                if (dev > maxDev) maxDev = dev;
                if (s.max - s.min > spread) spread = s.max - s.min;
                rows.push({ v: v, mean: mean, min: s.min, max: s.max, n: s.n, ideal: ideal(v) });
            }
            return { rows: rows, maxDev: maxDev, spread: spread };
        }
        report.levels = {
            sum: table(bySum, mixLevel),
            ch0: table(byCh[0], mixLevel),
            ch1: table(byCh[1], mixLevel)
        };
        var asym = 0;
        for (v = 0; v <= 15; v++) {
            var r0 = report.levels.ch0.rows[v], r1 = report.levels.ch1.rows[v];
            if (r0 && r1) asym = Math.max(asym, Math.abs(r0.mean - r1.mean));
        }
        report.levels.channelDiff = asym;

        // 5. every rise to full scale (the markers, and the tops of the two-channel staircase and sine)
        // should be exactly where the stream puts it: no drift
        var em = markers(expected), cm = markers(capture.subarray ? capture.subarray(offset) : capture.slice(offset));
        var drift = [];
        for (i = 0; i < em.length && i < cm.length; i++) drift.push(cm[i] - em[i]);
        report.markers = { expected: em.length, found: cm.length, drift: drift };

        report.ok = mismatches === 0 && n === model.length && consistent &&
            thresholds[0] !== null && thresholds[1] !== null && before === 0 &&
            em.length === cm.length && drift.every(function (d) { return d === 0; });
        return report;
    }

    function fixed(x, digits) { return x === null || x === undefined ? '-' : x.toFixed(digits); }

    // The report as lines of text
    function formatReport(report) {
        var lines = [];
        var seconds = report.captured / report.sampleRate;
        lines.push('Captured ' + report.captured + ' samples (' + fixed(seconds, 2) + ' s at ' + report.sampleRate + ' Hz); the stream is ' +
            report.expectedLength + ' (' + report.expectedLength / SAMPLES_PER_STEP + ' steps).');
        if (report.offset !== undefined) {
            lines.push('Stream starts at sample ' + report.offset + ' (line 1 of each step on the ' +
                (report.linePhase ? 'odd' : 'even') + ' samples).');
        }
        if (report.thresholds) {
            var t = report.thresholds;
            lines.push('Sample points: a line\'s first sample hears AUDV writes on cycles ' +
                (t[0] === null ? '(all probed)' : '<= ' + (t[0] - 1)) + ', its second on cycles ' +
                (t[1] === null ? '(all probed)' : '<= ' + (t[1] - 1)) + ' (cycles from WSYNC).');
        }
        if (report.comparison) {
            var c = report.comparison;
            lines.push('Model vs capture: ' + (c.compared - c.mismatches) + ' of ' + c.compared + ' samples match' +
                (c.mismatches ? '; first mismatch at step ' + c.firstMismatchStep + ', largest difference ' + fixed(c.maxDiff, 5) : ' exactly') + '.');
            if (c.nonzeroBefore) lines.push(c.nonzeroBefore + ' samples before the stream are not silent.');
        }
        if (report.levels) {
            var l = report.levels;
            lines.push('Levels vs 2v/(30+v): largest difference ' + fixed(l.sum.maxDev, 6) + ' over v = 0-30; spread within a level ' +
                fixed(l.sum.spread, 6) + '; AUDV0 vs AUDV1 alone differ by ' + fixed(l.channelDiff, 6) + '.');
        }
        if (report.markers) {
            var mk = report.markers;
            var most = 0;
            mk.drift.forEach(function (d) { if (Math.abs(d) > Math.abs(most)) most = d; });
            lines.push('Full-scale edges: ' + mk.found + ' of ' + mk.expected + ' where expected, largest drift ' + most + ' samples.');
        }
        report.notes.forEach(function (n) { lines.push('Note: ' + n); });
        lines.push(report.ok ? 'Result: the capture matches the model.' : 'Result: the capture does not match the model.');
        return lines;
    }

    // ------------------------------------------------------------------ files

    // A mono 32-bit float WAV (format 3), as a Uint8Array
    function wavFloat32(samples, rate) {
        var dataBytes = samples.length * 4;
        var buf = new ArrayBuffer(44 + dataBytes), dv = new DataView(buf);
        function str(o, s) { for (var i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); }
        str(0, 'RIFF'); dv.setUint32(4, 36 + dataBytes, true); str(8, 'WAVE');
        str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 3, true); dv.setUint16(22, 1, true);
        dv.setUint32(24, rate, true); dv.setUint32(28, rate * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 32, true);
        str(36, 'data'); dv.setUint32(40, dataBytes, true);
        for (var i = 0; i < samples.length; i++) dv.setFloat32(44 + i * 4, samples[i], true);
        return new Uint8Array(buf);
    }

    return {
        VERSION: VERSION,
        SAMPLE_RATE: SAMPLE_RATE,
        SAMPLES_PER_STEP: SAMPLES_PER_STEP,
        STELLERATOR_THRESHOLDS: STELLERATOR_THRESHOLDS,
        STELLERATOR_LEVELS: STELLERATOR_LEVELS,
        mixLevel: mixLevel,
        parseRom: parseRom,
        expand: expand,
        render: render,
        analyze: analyze,
        formatReport: formatReport,
        wavFloat32: wavFloat32
    };
}));

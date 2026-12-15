#!/usr/bin/env node
// Tests for the TIA sample converter (site/js/tia-sample.js).
//
//   node scripts/run_tia_sample_tests.mjs [--only GLOB] [--update]
//
// 1. Properties: WAV reading and writing, the resampler's passband, stopband and DC, packing, the
//    level tables (against the calibration model, site/js/tia-calibrate.js), quantization, the
//    edits and the render model.
// 2. Goldens: synthetic sources (sine, chirp, noise, all made here, so no audio files are kept)
//    converted with different params; each conversion's metrics and a hash of its bytes are
//    compared with test/tia_sample/<case>.json. --update rewrites the goldens of failing cases:
//    check that the change in the metrics explains itself, and bump TiaSample.VERSION when the
//    bytes change.
//
// Exit status is nonzero on any failure.

import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = require(path.join(ROOT, 'site/js/tia-sample.js'));
const C = require(path.join(ROOT, 'site/js/tia-calibrate.js'));
const GOLDEN_DIR = path.join(ROOT, 'test/tia_sample');

const args = { only: null, update: false };
for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--only') args.only = process.argv[++i];
    else if (process.argv[i] === '--update') args.update = true;
    else { console.error('unknown argument ' + process.argv[i]); process.exit(2); }
}
const onlyRe = args.only ? new RegExp('^' + args.only.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*').replace(/\?/g, '.') + '$') : null;
const selected = (name) => !onlyRe || onlyRe.test(name);

let failures = 0, passes = 0, updated = 0;
function check(name, ok, detail) {
    if (!selected(name)) return;
    if (ok) { passes++; console.log('PASS ' + name); }
    else { failures++; console.log('FAIL ' + name + (detail ? '\n     ' + detail : '')); }
}

// ------------------------------------------------------------------ sources

function sine(rate, seconds, freq, amp) {
    const d = new Float32Array(Math.round(rate * seconds));
    for (let i = 0; i < d.length; i++) d[i] = amp * Math.sin(2 * Math.PI * freq * i / rate);
    return { rate, data: d };
}

// a linear sweep from f0 to f1
function chirp(rate, seconds, f0, f1, amp) {
    const d = new Float32Array(Math.round(rate * seconds));
    const k = (f1 - f0) / seconds;
    for (let i = 0; i < d.length; i++) {
        const t = i / rate;
        d[i] = amp * Math.sin(2 * Math.PI * (f0 * t + k * t * t / 2));
    }
    return { rate, data: d };
}

// white noise from a fixed LCG, so every run is the same
function noise(rate, seconds, amp) {
    const d = new Float32Array(Math.round(rate * seconds));
    let s = 12345;
    for (let i = 0; i < d.length; i++) {
        s = (Math.imul(s, 1103515245) + 12345) >>> 0;
        d[i] = amp * ((s >>> 8) / 8388608 - 1);
    }
    return { rate, data: d };
}

// amplitude of a sinusoid of freq in d (at rate), by correlation over [from, to)
function amplitude(d, rate, freq, from, to) {
    let re = 0, im = 0;
    for (let i = from; i < to; i++) {
        re += d[i] * Math.cos(2 * Math.PI * freq * i / rate);
        im += d[i] * Math.sin(2 * Math.PI * freq * i / rate);
    }
    return 2 * Math.hypot(re, im) / (to - from);
}

const db = (x) => 20 * Math.log10(x);
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ------------------------------------------------------------------ WAV

{
    const src = sine(22050, 0.05, 1000, 0.7).data;
    const back = S.parseWav(S.wav(src, 22050, 16));
    let worst = 0;
    for (let i = 0; i < src.length; i++) worst = Math.max(worst, Math.abs(back.channels[0][i] - src[i]));
    check('wav: 16-bit round trip', back.sampleRate === 22050 && back.channels[0].length === src.length &&
        worst <= 1.5 / 32767, 'worst ' + worst);
    const f = S.parseWav(S.wav(src, 31440, 32));
    check('wav: float round trip', f.sampleRate === 31440 && f.channels[0].every((v, i) => v === src[i]));
}

// hand-built files: 8-bit, 24-bit stereo, u-law, and a chunk before fmt
function wavBytes(format, channels, bits, frames, rate, extra) {
    const align = channels * (bits >> 3);
    const head = [];
    const push32 = (v) => head.push(v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24);
    const push16 = (v) => head.push(v & 255, v >> 8 & 255);
    const str = (s) => [...s].forEach((c) => head.push(c.charCodeAt(0)));
    str('RIFF'); push32(0); str('WAVE');
    if (extra) { str('LIST'); push32(3); head.push(1, 2, 3, 0); }
    str('fmt '); push32(16); push16(format); push16(channels); push32(rate); push32(rate * align);
    push16(align); push16(bits);
    str('data'); push32(frames.length);
    return new Uint8Array([...head, ...frames]);
}
{
    const w = S.parseWav(wavBytes(1, 1, 8, [0, 128, 255], 8000));
    check('wav: 8-bit unsigned', w.channels[0][0] === -1 && w.channels[0][1] === 0 &&
        near(w.channels[0][2], 127 / 128, 1e-7), String([...w.channels[0]]));
    const s = S.parseWav(wavBytes(1, 2, 24, [0, 0, 0x80, 0xff, 0xff, 0x7f, 1, 0, 0, 0xff, 0xff, 0xff], 48000, true));
    check('wav: 24-bit stereo, odd chunk first', s.channels.length === 2 && s.channels[0][0] === -1 &&
        near(s.channels[1][0], 8388607 / 8388608, 1e-9) && s.channels[0][1] === 1 / 8388608 &&
        s.channels[1][1] === -1 / 8388608, JSON.stringify(s.channels.map((c) => [...c])));
    const u = S.parseWav(wavBytes(7, 1, 8, [0xff, 0x7f, 0x00, 0x80], 8000));
    check('wav: u-law', u.channels[0][0] === 0 && u.channels[0][1] === 0 &&
        near(u.channels[0][2], -32124 / 32768, 1e-9) && near(u.channels[0][3], 32124 / 32768, 1e-9),
    String([...u.channels[0]]));
    const a = S.parseWav(wavBytes(6, 1, 8, [0xd5, 0x55, 0x2a, 0xaa], 8000));
    check('wav: A-law', near(a.channels[0][0], 8 / 32768, 1e-9) && near(a.channels[0][1], -8 / 32768, 1e-9) &&
        near(a.channels[0][2], -32256 / 32768, 1e-9) && near(a.channels[0][3], 32256 / 32768, 1e-9),
    String([...a.channels[0]]));
    let threw = false;
    try { S.parseWav(new Uint8Array(20)); } catch (e) { threw = /not a WAV/.test(e.message); }
    check('wav: rejects other files', threw);
    const m = S.mono([new Float32Array([1, 0.5]), new Float32Array([0, -0.5])]);
    check('wav: mono mixdown', m[0] === 0.5 && m[1] === 0);
}

// ------------------------------------------------------------------ resampling

{
    const rate = 44100, out = 7860;
    const times = Float64Array.from({ length: 1000 }, (_, i) => i / out);
    const dc = S.resampleAt(new Float32Array(rate).fill(0.25), rate, times, { cutoff: 0.45 * out });
    let worst = 0;
    for (let i = 30; i < 970; i++) worst = Math.max(worst, Math.abs(dc[i] - 0.25));
    check('resample: DC passes', worst < 1e-6, 'worst ' + worst);
    const pass = S.resampleAt(sine(rate, 1, 1000, 1).data, rate, times, { cutoff: 0.45 * out });
    const pa = amplitude(pass, out, 1000, 100, 900);
    check('resample: 1 kHz passes', Math.abs(db(pa)) < 0.05, db(pa).toFixed(3) + ' dB');
    const edge = S.resampleAt(sine(rate, 1, 0.38 * out, 1).data, rate, times, { cutoff: 0.45 * out });
    const ea = amplitude(edge, out, 0.38 * out, 100, 900);
    check('resample: 0.38 fs passes', Math.abs(db(ea)) < 0.5, db(ea).toFixed(3) + ' dB');
    // 6 kHz would alias to 1.86 kHz at 7.86 kHz
    const stop = S.resampleAt(sine(rate, 1, 6000, 1).data, rate, times, { cutoff: 0.45 * out });
    const sa = amplitude(stop, out, out - 6000, 100, 900);
    check('resample: 6 kHz stopped', db(sa) < -60, db(sa).toFixed(1) + ' dB');
    const raw = S.resampleAt(sine(rate, 1, 6000, 1).data, rate, times, { filter: false });
    const ra = amplitude(raw, out, out - 6000, 100, 900);
    check('resample: unfiltered aliases', db(ra) > -1, db(ra).toFixed(1) + ' dB');
}

// ------------------------------------------------------------------ levels and packing

{
    const two = S.levels(2, 'mix');
    check('levels: two channels match the calibration model',
        two.length === 31 && two.every((v, i) => Math.fround(v) === C.STELLERATOR_LEVELS[i]) &&
        S.STELLERATOR_LEVELS.every((v, i) => v === C.STELLERATOR_LEVELS[i]));
    const one = S.levels(1, 'mix');
    check('levels: one channel', one.length === 16 && one[0] === 0 && near(one[15], 2 / 3, 1e-12));
    check('levels: linear', near(S.levels(2, 'linear')[30], 1, 1e-12) && near(S.levels(1, 'linear')[15], 0.5, 1e-12));
}
{
    const v1 = Uint8Array.from({ length: 33 }, (_, i) => (i * 7) % 16);
    const pn = S.pack(v1, { channels: 1, packing: 'nibble' });
    check('pack: nibbles', pn.length === 17 && pn[0] === (v1[0] | v1[1] << 4) &&
        S.unpack(pn, { channels: 1, packing: 'nibble' }, 33).every((v, i) => v === v1[i]));
    const pb = S.pack(v1, { channels: 1, packing: 'byte' });
    check('pack: bytes', pb.length === 33 && S.unpack(pb, { channels: 1, packing: 'byte' }).every((v, i) => v === v1[i]));
    const v2 = Uint8Array.from({ length: 31 }, (_, i) => i);
    const p2 = S.pack(v2, { channels: 2 });
    check('pack: two channels, ceil and floor', p2[29] === (15 | 14 << 4) && p2[30] === 0xff && p2[1] === 1 &&
        S.unpack(p2, { channels: 2 }).every((v, i) => v === v2[i]));
}

// ------------------------------------------------------------------ quantization

{
    const table = S.levels(1, 'mix');
    const exact = S.quantize(Float64Array.from(table), table, 1);
    check('quantize: levels map to themselves', exact.every((v, i) => v === i));
    const between = (table[5] + table[6]) / 2 + 0.003;
    const q = S.quantize(new Float64Array(4000).fill(between), table, 1);
    let mean = 0;
    for (const v of q) mean += table[v];
    mean /= q.length;
    check('quantize: error feedback holds the mean', near(mean, between, 1e-4), mean + ' vs ' + between);
    const plain = S.quantize(new Float64Array(10).fill(between), table, 0);
    check('quantize: no feedback rounds', plain.every((v) => v === 6));
    const over = S.quantize(Float64Array.from([-1, 2]), table, 2);
    check('quantize: clamps', over[0] === 0 && over[1] === 15);
}

// ------------------------------------------------------------------ edits

{
    const src = { rate: 1000, data: Float32Array.from({ length: 100 }, (_, i) => i / 100) };
    const crop = S.applyEdits(src, [{ op: 'crop', start: 10, end: 30 }]);
    check('edit: crop', crop.data.length === 20 && crop.data[0] === src.data[10]);
    const del = S.applyEdits(src, [{ op: 'delete', start: 10, end: 30 }]);
    check('edit: delete', del.data.length === 80 && del.data[10] === src.data[30]);
    const rev = S.applyEdits(src, [{ op: 'reverse', start: 5, end: 50 }, { op: 'reverse', start: 5, end: 50 }]);
    check('edit: reverse twice', rev.data.every((v, i) => v === src.data[i]));
    const norm = S.applyEdits(src, [{ op: 'normalize', db: -6 }]);
    check('edit: normalize', near(Math.max(...norm.data), Math.pow(10, -6 / 20), 1e-6));
    const fade = S.applyEdits({ rate: 1000, data: new Float32Array(11).fill(1) }, [{ op: 'fade', dir: 'out' }]);
    check('edit: fade out', fade.data[0] === 1 && fade.data[10] === 0 && near(fade.data[5], 0.5, 1e-7));
    const g = S.applyEdits(src, [{ op: 'gain', db: 20, start: 50 }, { op: 'silence', end: 10 }]);
    check('edit: gain and silence', near(g.data[60], 6, 1e-5) && g.data[40] === src.data[40] && g.data[9] === 0);
    const dc = S.applyEdits({ rate: 1000, data: new Float32Array([1, 2, 3]) }, [{ op: 'dc' }]);
    check('edit: remove DC', dc.data[0] === -1 && dc.data[2] === 1);
    const fast = S.applyEdits(sine(8000, 1, 500, 0.5), [{ op: 'speed', factor: 2 }]);
    const fa = amplitude(fast.data, 8000, 1000, 200, 3800);
    check('edit: speed doubles the pitch and halves the length', fast.data.length === 4000 &&
        Math.abs(db(fa / 0.5)) < 0.05, fast.data.length + ' samples, ' + db(fa / 0.5).toFixed(3) + ' dB');
    check('edit: input untouched', src.data[10] === Math.fround(0.1) && src.data.length === 100);
}

// ------------------------------------------------------------------ conversion and render

{
    const src = sine(22050, 0.1, 440, 0.8);
    const conv = S.convert(src, { lines: 2 });
    check('convert: write rate', conv.rate === 7860 && conv.values.length === 786, conv.rate + ' Hz, ' + conv.values.length);
    const r = S.render(conv);
    check('render: two samples a line, held', r.rate === 31440 && r.data.length === 786 * 4 &&
        r.data[4] === S.STELLERATOR_LEVELS[conv.values[1]] && r.data[7] === r.data[4]);
    const pv = S.preview(conv);
    const pa = amplitude(pv.data, pv.rate, 440, 0, pv.data.length);
    check('preview: back at the source level', Math.abs(db(pa / 0.8)) < 0.5, db(pa / 0.8).toFixed(2) + ' dB');
    const again = S.convert(src, { lines: 2 });
    check('convert: deterministic', Buffer.from(again.bytes).equals(Buffer.from(conv.bytes)));
    const half = S.convert(src, { lines: 0.5, channels: 2 });
    const t = S.writeTimes(half.params, 0.001).times;
    check('convert: two writes a line at the sample points', half.rate === 31440 && near(t[1] * 15720, 112 / 228, 1e-9) &&
        near(t[2] * 15720, 1, 1e-9) && S.render(half).data.length === half.values.length);
    const shaped = S.convert(src, { lines: 0.5, dither: 'diffuse' });
    const plainHalf = S.convert(src, { lines: 0.5, dither: 'none' });
    check('convert: error feedback moves error out of the band', shaped.metrics.bandSnr > plainHalf.metrics.bandSnr + 2 &&
        shaped.metrics.snr < plainHalf.metrics.snr,
    shaped.metrics.bandSnr.toFixed(2) + ' vs ' + plainHalf.metrics.bandSnr.toFixed(2) + ' dB');
    const flat = S.convert(src, { lines: 1, dither: 'none' });
    const two = S.convert(src, { lines: 1, channels: 2, dither: 'none' });
    check('convert: two channels beat one', two.metrics.snr > flat.metrics.snr + 3,
        two.metrics.snr.toFixed(2) + ' vs ' + flat.metrics.snr.toFixed(2) + ' dB');
    const asm = S.asmInclude(conv, { label: 'Sample' });
    check('asm include', /^Sample:$/m.test(asm) && (asm.match(/\$[0-9A-F]{2}/g) || []).length === conv.bytes.length);
    let threw = false;
    try { S.convert(src, { lines: 3 }); } catch (e) { threw = true; }
    check('convert: rejects bad params', threw);
}

// ------------------------------------------------------------------ goldens

const CASES = [
    { name: 'sine440_2line', source: () => sine(22050, 0.25, 440, 0.8), params: { lines: 2 } },
    { name: 'sine440_1line_2ch', source: () => sine(22050, 0.25, 440, 0.8), params: { lines: 1, channels: 2 } },
    { name: 'chirp_1line_shape2', source: () => chirp(44100, 0.25, 100, 6000, 0.9), params: { lines: 1, dither: 'shape2' } },
    { name: 'chirp_2line_bitcrush', source: () => chirp(44100, 0.25, 100, 6000, 0.9), params: { lines: 2, filter: false, dither: 'none' } },
    { name: 'noise_4line_2ch_linear_drive', source: () => noise(16000, 0.1, 0.5), params: { lines: 4, channels: 2, table: 'linear', drive: 6 } },
    { name: 'sine1k_halfline_2ch_pal_hw', source: () => sine(48000, 0.1, 1000, 0.5), params: { lines: 0.5, channels: 2, tv: 'pal', clock: 'hardware' } },
    { name: 'sine110_8line_byte_gain', source: () => sine(22050, 0.25, 110, 0.8), params: { lines: 8, packing: 'byte', gain: -3, dither: 'none' } },
    {
        name: 'edits_1line',
        source: () => S.applyEdits(chirp(44100, 0.3, 200, 2000, 0.6), [
            { op: 'crop', start: 1000, end: 12000 }, { op: 'fade', dir: 'in', end: 2000 },
            { op: 'gain', db: -6, start: 5000 }, { op: 'reverse', start: 2000, end: 4000 },
            { op: 'speed', factor: 1.5 }, { op: 'normalize' }]),
        params: { lines: 1, dither: 'diffuse' }
    }
];

const round = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : String(x));

function summarize(conv) {
    const m = conv.metrics;
    return {
        version: S.VERSION,
        params: conv.params,
        writes: m.writes,
        rate: round(m.rate),
        bytes: m.bytes,
        seconds: round(m.seconds),
        clipped: m.clipped,
        levels: [m.lowest, m.highest],
        snr: round(m.snr),
        bandSnr: round(m.bandSnr),
        sha256: crypto.createHash('sha256').update(conv.bytes).digest('hex'),
        head: Buffer.from(conv.bytes.subarray(0, 24)).toString('hex')
    };
}

for (const c of CASES) {
    const name = 'golden: ' + c.name;
    if (!selected(name) && !selected(c.name)) continue;
    const got = summarize(S.convert(c.source(), c.params));
    const file = path.join(GOLDEN_DIR, c.name + '.json');
    const text = JSON.stringify(got, null, 2) + '\n';
    const want = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (want === text) { passes++; console.log('PASS ' + name); continue; }
    if (args.update) {
        fs.mkdirSync(GOLDEN_DIR, { recursive: true });
        fs.writeFileSync(file, text);
        updated++;
        console.log('UPDATED ' + name);
        continue;
    }
    failures++;
    if (want === null) { console.log('FAIL ' + name + '\n     no golden: ' + path.relative(ROOT, file)); continue; }
    const old = JSON.parse(want);
    const diff = Object.keys(got).filter((k) => JSON.stringify(got[k]) !== JSON.stringify(old[k]))
        .map((k) => k + ': ' + JSON.stringify(old[k]) + ' -> ' + JSON.stringify(got[k]));
    console.log('FAIL ' + name + '\n     ' + diff.join('\n     '));
}

console.log((failures ? 'FAILED: ' : 'OK: ') + passes + ' passed, ' + failures + ' failed' +
    (updated ? ', ' + updated + ' goldens updated' : ''));
process.exit(failures ? 1 : 0);

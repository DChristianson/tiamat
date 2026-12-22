#!/usr/bin/env node
// Tests for the TIA sample converter (site/js/tia-sample.js).
//
//   node scripts/run_tia_sample_tests.mjs [--player build/a26_demos/samplay_NTSC.a26]
//       [--codec-player build/a26_demos/samcodec_NTSC.a26] [--synth-player build/a26_demos/samsynth_NTSC.a26]
//       [--mix-player build/a26_demos/sammix_NTSC.a26]
//       [--only GLOB] [--update]
//
// 1. Properties: WAV reading and writing, the resampler's passband, stopband and DC, packing, the
//    level tables (against the calibration model, site/js/tia-calibrate.js), quantization, the
//    edits, the render model and the codecs (the ADPCM encoder against every path, on a short one).
// 2. Goldens: synthetic sources (sine, chirp, noise, all made here, so no audio files are kept)
//    converted with different params; each conversion's metrics and a hash of its bytes are
//    compared with test/tia_sample/<case>.json. --update rewrites the goldens of failing cases:
//    check that the change in the metrics explains itself, and bump TiaSample.VERSION when the
//    bytes change.
// 3. The round trip: conversions built into the player ROMs (src/a26_demos/samplay.s, --player, and the
//    same source built as the codec player, --codec-player, the synth player, --synth-player, and the mixed player,
//    --mix-player) and run in
//    Stellerator's worker headless (stellerator_node.mjs): every kernel and cart must play exactly what
//    render() predicts. The stress runs use frames of 1 to 3 pairs of lines (with 1, every A line takes
//    the frame's slow path), so it meets every other slow path of the player (page and bank changes, a
//    partial match of the end): a line that runs past 76 cycles shifts the rest of the capture by a line.
//    Skipped, with a warning, when a player ROM is not built.
//
// Exit status is nonzero on any failure.

import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureAudio } from './stellerator_node.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = require(path.join(ROOT, 'site/js/tia-sample.js'));
const C = require(path.join(ROOT, 'site/js/tia-calibrate.js'));
const R = require(path.join(ROOT, 'site/js/tia-resynth.js'));
const P = require(path.join(ROOT, 'site/js/sample-projects.js'));
const T = require(path.join(ROOT, 'site/js/tia-separate.js'));
const ML = require(path.join(ROOT, 'site/js/tia-separate-ml.js'));
const GOLDEN_DIR = path.join(ROOT, 'test/tia_sample');

const args = {
    only: null, update: false,
    player: path.join(ROOT, 'build/a26_demos/samplay_NTSC.a26'),
    codecPlayer: path.join(ROOT, 'build/a26_demos/samcodec_NTSC.a26'),
    synthPlayer: path.join(ROOT, 'build/a26_demos/samsynth_NTSC.a26'),
    mixPlayer: path.join(ROOT, 'build/a26_demos/sammix_NTSC.a26')
};
for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--only') args.only = process.argv[++i];
    else if (process.argv[i] === '--player') args.player = process.argv[++i];
    else if (process.argv[i] === '--codec-player') args.codecPlayer = process.argv[++i];
    else if (process.argv[i] === '--synth-player') args.synthPlayer = process.argv[++i];
    else if (process.argv[i] === '--mix-player') args.mixPlayer = process.argv[++i];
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

// ------------------------------------------------------------------ codecs

{
    check('codec: PCM is registered and the default', S.CODECS.pcm && S.CODECS.pcm.bits === 4 &&
        S.normalizeParams({}).codec === 'pcm' && S.CODECS.pcm.tables({}) === null);
    // decode(encode) gives the values, for every packing
    const src = chirp(44100, 0.2, 100, 5000, 0.8);
    for (const params of [{ lines: 2 }, { lines: 2, packing: 'byte' }, { lines: 1, channels: 2 }, { lines: 0.5, dither: 'diffuse' }]) {
        const conv = S.convert(src, params);
        const back = S.CODECS.pcm.decode(conv.bytes, conv.values.length, conv.params);
        check('codec: PCM decodes what it encodes, ' + JSON.stringify(params), back.length === conv.values.length &&
            back.every((v, i) => v === conv.values[i]));
    }
    let threw = '';
    try { S.convert(src, { codec: 'nope' }); } catch (e) { threw = e.message; }
    check('codec: an unknown codec is refused', /no codec "nope"/.test(threw), threw);
    threw = '';
    try { S.registerCodec({ id: 'broken', bits: 4, minLines: 2, encode() {}, tables() {} }); } catch (e) { threw = e.message; }
    check('codec: a codec without decode() is refused', /has no decode/.test(threw), threw);
    // a codec plugged in from outside: PCM rounding to every other level, at 2 lines or slower
    S.registerCodec({
        id: 'test-even', name: 'even levels', bits: 4, minLines: 2,
        encode(y, levels, p) {
            const values = S.quantize(y, levels, 0).map((v) => v & ~1);
            return { values, bytes: S.pack(values, p) };
        },
        decode(bytes, count, p) { return S.unpack(bytes, p, count); },
        tables() { return null; }
    });
    const even = S.convert(src, { lines: 2, codec: 'test-even' });
    check('codec: a registered codec converts, renders and compares', even.values.every((v) => v % 2 === 0) &&
        S.render(even).data.length === even.values.length * 4 &&
        Number.isFinite(S.compareToSource(S.preview(even), src, even).snr));
    threw = '';
    try { S.convert(src, { lines: 1, codec: 'test-even' }); } catch (e) { threw = e.message; }
    check('codec: too fast for the codec is refused', /every 2 lines or slower/.test(threw), threw);
    delete S.CODECS['test-even'];
}

// ------------------------------------------------------------------ 2-bit ADPCM

{
    const A = S.CODECS.adpcm2;
    const t = A.tables({});
    let inRange = t.length === 256;
    for (let i = 0; i < 256; i++) if (t[i] >= 64) inRange = false;
    check('adpcm: a 256-byte table of 64 states, starting silent', inRange && A.bits === 2 && A.minLines === 2 &&
        (A.start & 15) === 0 && A.start < 64 && JSON.stringify(A.channels) === '[1]');
    // the encoder's path is the best of all 4^6 code sequences on a short target
    const levels = S.levels(1, 'mix');
    const y = Float64Array.from([0.1, 0.5, 0.55, 0.3, 0.62, 0.05]);
    const enc = A.encode(y, levels, {});
    const cost = (v) => v.reduce((sum, x, i) => sum + (levels[x] - y[i]) ** 2, 0);
    let best = Infinity;
    for (let codes = 0; codes < 1 << 12; codes++) {
        const bytes = Uint8Array.from([codes >> 4, (codes & 15) << 4]);
        best = Math.min(best, cost(A.decode(bytes, 6)));
    }
    check('adpcm: the encoder finds the best path', Math.abs(cost(enc.values) - best) < 1e-12,
        cost(enc.values) + ' vs ' + best);
    const src = chirp(44100, 0.3, 100, 3500, 0.8);
    const conv = S.convert(src, { lines: 2, codec: 'adpcm2' });
    const back = A.decode(conv.bytes, conv.values.length, conv.params);
    check('adpcm: decodes what it encodes, padded to a whole even number of bytes', conv.values.length % 8 === 0 &&
        conv.bytes.length === conv.values.length / 4 && conv.bytes.length % 2 === 0 &&
        back.every((v, i) => v === conv.values[i]) && conv.metrics.writes === conv.values.length);
    // the codec's point: at the same bytes a second, twice the band of PCM
    const band = { band: 3000 };
    const a = S.compareToSource(S.preview(conv), src, conv, band).snr;
    const pcm4 = S.convert(src, { lines: 4 });
    const p = S.compareToSource(S.preview(pcm4), src, pcm4, band).snr;
    check('adpcm: a sweep to 3.5 kHz beats PCM at the same bytes a second', a > p + 5 &&
        Math.abs(conv.bytes.length - pcm4.bytes.length) < 4, 'ADPCM ' + a.toFixed(1) + ' dB, PCM at 4 lines ' + p.toFixed(1));
    let threw = '';
    try { S.convert(src, { lines: 1, codec: 'adpcm2' }); } catch (e) { threw = e.message; }
    let threw2 = '';
    try { S.convert(src, { lines: 2, channels: 2, codec: 'adpcm2' }); } catch (e) { threw2 = e.message; }
    check('adpcm: refuses 1 line a write and two channels', /every 2 lines or slower/.test(threw) &&
        /plays 1 channel, not 2/.test(threw2), threw + ' / ' + threw2);
    check('adpcm: the codec player', S.playerFor({ lines: 2, codec: 'adpcm2' }) === 'samcodec' &&
        S.playerFor({ lines: 2 }) === 'samplay');
}

// ------------------------------------------------------------------ 1-bit delta

{
    const D = S.CODECS.delta1;
    const t = D.tables({});
    let inRange = t.length === 256;
    for (let i = 0; i < 256; i++) if (t[i] >= 128) inRange = false;
    check('delta: a 256-byte table of 128 states, starting silent', inRange && D.bits === 1 && D.minLines === 2 &&
        (D.start & 15) === 0 && D.start < 128 && JSON.stringify(D.channels) === '[1]');
    // silence holds still: at the smallest size a turn doesn't move, so a steady target gives a steady level
    const held = S.convert({ rate: 15720, data: new Float32Array(15720) }, { lines: 2, codec: 'delta1', gain: 0 });
    const tail = held.values.subarray(64);
    check('delta: silence holds still', tail.every((v) => v === tail[0]), Array.from(tail.subarray(0, 16)).join(','));
    // the encoder's path is the best of all 2^12 code sequences on a short target
    const levels = S.levels(1, 'mix');
    const y = Float64Array.from([0.1, 0.3, 0.5, 0.55, 0.3, 0.62, 0.05, 0.2, 0.4, 0.4, 0.41, 0.6]);
    const enc = D.encode(y, levels, {});
    const cost = (v) => v.reduce((sum, x, i) => sum + (levels[x] - y[i]) ** 2, 0);
    let best = Infinity;
    for (let codes = 0; codes < 1 << 12; codes++) {
        const bytes = Uint8Array.from([codes >> 4, (codes & 15) << 4]);
        best = Math.min(best, cost(D.decode(bytes, 12)));
    }
    check('delta: the encoder finds the best path', Math.abs(cost(enc.values) - best) < 1e-12,
        cost(enc.values) + ' vs ' + best);
    const src = chirp(44100, 0.3, 100, 3500, 0.8);
    const conv = S.convert(src, { lines: 2, codec: 'delta1' });
    const back = D.decode(conv.bytes, conv.values.length, conv.params);
    check('delta: decodes what it encodes, padded to a whole even number of bytes', conv.values.length % 16 === 0 &&
        conv.bytes.length === conv.values.length / 8 && conv.bytes.length % 2 === 0 &&
        back.every((v, i) => v === conv.values[i]));
    // at the same bytes a second, PCM plays every 8 lines: nothing above 1 kHz
    const band = { band: 3000 };
    const d = S.compareToSource(S.preview(conv), src, conv, band).snr;
    const pcm8 = S.convert(src, { lines: 8 });
    const p = S.compareToSource(S.preview(pcm8), src, pcm8, band).snr;
    check('delta: a sweep to 3.5 kHz beats PCM at the same bytes a second', d > p + 3 &&
        Math.abs(conv.bytes.length - pcm8.bytes.length) < 4, 'delta ' + d.toFixed(1) + ' dB, PCM at 8 lines ' + p.toFixed(1));
    check('delta: the codec player, kernel KC1', S.playerFor({ lines: 2, codec: 'delta1' }) === 'samcodec' &&
        S.playerMode(S.normalizeParams({ lines: 4, codec: 'delta1' })).kernel === 'KC1');
}

// ------------------------------------------------------------------ the boost for the hold

{
    const h = S.boostFilter(0.45);
    let worst = 0;
    for (let f = 0; f <= 0.45; f += 0.005) {
        const target = f ? Math.PI * f / Math.sin(Math.PI * f) : 1;
        worst = Math.max(worst, Math.abs(db(S.boostResponse(h, f) / target)));
    }
    check('boost: the filter is 1/sinc to the cutoff', h.length === 7 && worst < 0.1, 'worst ' + worst.toFixed(3) + ' dB');
    // a tone's level after the hold, from preview(), with a fixed gain
    const level = (f, boost) => {
        const conv = S.convert(sine(44100, 0.5, f, 0.5), { lines: 2, gain: 0, boost });
        const pv = S.preview(conv);
        return db(amplitude(pv.data, pv.rate, f, 2000, pv.data.length - 2000) / 0.5);
    };
    const hi = 0.38 * 7860;
    check('boost: a tone at 0.38 of the write rate keeps its level', Math.abs(level(hi, true)) < 0.3 && level(hi, false) < -1.5,
        level(hi, true).toFixed(2) + ' dB with, ' + level(hi, false).toFixed(2) + ' dB without');
    check('boost: low tones unchanged', Math.abs(level(200, true)) < 0.1 && Math.abs(level(200, false)) < 0.1);
    const src = chirp(44100, 0.5, 100, 5000, 0.8);
    const plain = S.convert(src, { lines: 2 }), boosted = S.convert(src, { lines: 2, boost: true });
    const a = S.compareToSource(S.preview(plain), src, plain), b = S.compareToSource(S.preview(boosted), src, boosted);
    check('boost: a sweep is closer to its source', b.snr > a.snr + 2 && Math.abs(b.gain - 1) < 0.02,
        b.snr.toFixed(2) + ' vs ' + a.snr.toFixed(2) + ' dB, gain ' + b.gain.toFixed(3) + ' vs ' + a.gain.toFixed(3));
    const raw = S.convert(src, { lines: 2, boost: true, filter: false, dither: 'none' });
    const raw0 = S.convert(src, { lines: 2, filter: false, dither: 'none' });
    check('boost: ignored when the filter is off', Buffer.from(raw.bytes).equals(Buffer.from(raw0.bytes)));
    check('boost: off by default', S.convert(src, { lines: 2 }).params.boost === false);
}

// ------------------------------------------------------------------ comparing with the source

{
    const src = sine(22050, 0.5, 1000, 0.8);
    for (const params of [{ lines: 2 }, { lines: 1, channels: 2 }]) {
        const conv = S.convert(src, params);
        const r = S.compareToSource(S.preview(conv), src, conv);
        check('compare: tracks the band SNR, ' + JSON.stringify(params), Math.abs(r.snr - conv.metrics.bandSnr) < 2 &&
            Math.abs(r.gain - 1) < 0.03, r.snr.toFixed(2) + ' vs ' + conv.metrics.bandSnr.toFixed(2) + ' dB, gain ' + r.gain.toFixed(3));
    }
}

// ------------------------------------------------------------------ the player ROM

const player = fs.existsSync(args.player) ? new Uint8Array(fs.readFileSync(args.player)) : null;
if (!player) console.log('WARN ' + path.relative(ROOT, args.player) + ' is missing (make build-a26-demos): skipping the player tests');

if (player) {
    const info = S.parsePlayer(player);
    check('player: header', info.dataStart === 0 && info.perBank === 3328 && info.lead === 60 && info.marker === 4 &&
        info.gap === 60, JSON.stringify(info));
    const conv = S.convert(sine(22050, 0.3, 440, 0.8), { lines: 2 });
    const b = S.buildRom(conv, player);
    const f = info.fields;
    check('player: build 4K', b.cart === '4K' && b.rom.length === 4096 && b.kernel === 'KNN' && b.data === conv.bytes.length &&
        b.rom[f.kernel] === 3 && b.rom[f.units] === 1 && b.rom[f.frameUnits] === 131 && b.rom[f.flags] === 1 &&
        b.rom[f.endBank] === 0 && b.rom[f.endHi] === 0xf0 + (b.data >> 8) && b.rom[f.endLo] === (b.data & 255) &&
        b.rom.subarray(0, b.data).every((v, i) => v === conv.bytes[i]));
    const two = S.convert(noise(15720, 0.4, 0.5), { lines: 1, channels: 2 });
    const b8 = S.buildRom(two, player, { loop: true, marker: false });
    check('player: build F8, padded even, every bank the same player', b8.cart === 'F8' && b8.rom.length === 8192 &&
        b8.data === two.bytes.length + (two.bytes.length % 2) && b8.data % 2 === 0 && b8.rom[4096 + f.hotspot] === 0xf8 &&
        b8.rom[f.flags] === 2 && b8.rom[4096 + f.endBank] === 0xf9 &&
        b8.rom.subarray(info.dataEnd, 4096).every((v, i) => v === b8.rom[4096 + info.dataEnd + i]) &&
        b8.rom[4096] === two.bytes[3328], 'data ' + b8.data);
    let threw = '';
    try { S.buildRom(S.convert(noise(31440, 1, 0.5), { lines: 1, channels: 2 }), player); } catch (e) { threw = e.message; }
    check('player: too big for F6', /more than an F6/.test(threw), threw);
    threw = '';
    try { S.buildRom(S.convert(sine(22050, 0.05, 440, 0.8), { lines: 0.5, channels: 2 }), player); } catch (e) { threw = e.message; }
    check('player: no kernel for two channels at two writes a line', /no kernel for two channels/.test(threw), threw);
    const half = S.convert(sine(22050, 0.05, 440, 0.8), { lines: 0.5, packing: 'byte' });
    const hb = S.buildRom(half, player);
    check('player: two a line, one channel bytes repacked as nibbles', hb.kernel === 'K2N' && hb.rom[f.kernel] === 4 &&
        hb.data % 2 === 0 && hb.data >= half.values.length / 2 && hb.rom[0] === (half.values[0] | half.values[1] << 4));
    threw = '';
    try { S.buildRom(conv, player, { cart: '4K' }); S.buildRom(two, player, { cart: '4K' }); } catch (e) { threw = e.message; }
    check('player: a cart too small', /4K cart holds/.test(threw), threw);
    threw = '';
    try { S.buildRom(S.convert(sine(22050, 0.1, 440, 0.8), { lines: 2, codec: 'adpcm2' }), player); } catch (e) { threw = e.message; }
    check('player: refuses a table codec', /plays in the samcodec player, not samplay/.test(threw), threw);
}

const codecPlayer = fs.existsSync(args.codecPlayer) ? new Uint8Array(fs.readFileSync(args.codecPlayer)) : null;
if (!codecPlayer) console.log('WARN ' + path.relative(ROOT, args.codecPlayer) + ' is missing (make build-a26-demos): skipping the codec player tests');

if (codecPlayer) {
    const info = S.parsePlayer(codecPlayer);
    check('codec player: header', info.dataStart === 0 && info.perBank === 3072 && info.table === 0xc00 &&
        info.lead === 60 && info.marker === 4 && info.gap === 60, JSON.stringify(info));
    const conv = S.convert(chirp(44100, 1.7, 100, 3000, 0.8), { lines: 2, codec: 'adpcm2' });
    const b = S.buildRom(conv, codecPlayer);
    const f = info.fields, table = S.CODECS.adpcm2.tables({});
    const sameTable = (o) => b.rom.subarray(o + info.table, o + info.table + 256).every((v, i) => v === table[i]);
    check('codec player: build F8, the table and start in every bank', b.cart === 'F8' && b.kernel === 'KC2' &&
        b.player === 'samcodec' && b.rom[f.kernel] === 5 && b.rom[4096 + f.kernel] === 5 && b.rom[f.units] === 1 &&
        b.rom[f.start] === S.CODECS.adpcm2.start && b.rom[4096 + f.start] === S.CODECS.adpcm2.start &&
        sameTable(0) && sameTable(4096) && b.rom[4096] === conv.bytes[3072], b.cart + ' ' + b.data);
    let threw = '';
    try { S.buildRom(S.convert(sine(22050, 0.1, 440, 0.8), { lines: 2 }), codecPlayer); } catch (e) { threw = e.message; }
    check('codec player: refuses PCM', /plays in the samplay player, not samcodec/.test(threw), threw);
    const pcmInfo = player && S.parsePlayer(player);
    check('codec player: the PCM player has no table and a start of 0', !player ||
        (pcmInfo.table === -1 && player[pcmInfo.fields.start] === 0));
}

// ------------------------------------------------------------------ the tone model and the synth data

// random register updates: every AUDC mode, AUDF and AUDV
// random updates in every AUDC mode; with fractions, the AUDF bytes' top 3 bits too (KF plays them, KS ignores them)
function randomUpdates(n, seed, fractions) {
    const b = new Uint8Array(4 * n);
    let x = seed >>> 0;
    const next = (m) => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return (x >>> 8) % m; };
    for (let i = 0; i < b.length; i += 2) { b[i] = next(16) | next(16) << 4; b[i + 1] = next(32) | (fractions ? next(8) << 5 : 0); }
    return b;
}

{
    // a pure tone: AUDC 4 halves the divider's rate, so the output's period is 2 (AUDF + 1) ticks
    const period = (audc, audf) => {
        const ch = new S.ToneChannel();
        ch.audc = audc; ch.audf = audf; ch.audv = 15;
        const out = [];
        for (let i = 0; i < 4000; i++) { ch.phase0(); out.push(ch.phase1()); }
        const tail = out.slice(1000);
        for (let p = 1; p < 1500; p++) if (tail.slice(0, 2000).every((v, i) => v === tail[i + p])) return p;
        return -1;
    };
    check('tone: periods of the pure, div 6, div 31 and 4-bit modes', period(4, 0) === 2 && period(4, 9) === 20 &&
        period(12, 2) === 18 && period(6, 0) === 31 && period(1, 0) === 15 && period(8, 0) === 511,
        [period(4, 0), period(4, 9), period(12, 2), period(6, 0), period(1, 0), period(8, 0)].join(','));
    const conv = S.synthConversion(randomUpdates(10, 1), { units: 3 });
    const r = S.render(conv);
    check('synth: render length and the silence at the end', r.data.length === 10 * 6 * 2 && r.rate === 31440 &&
        r.data[r.data.length - 1] === 0 && conv.count === 10 && near(conv.rate, 15720 / 6, 1e-9));
    let threw = '';
    try { S.synthConversion(new Uint8Array(4), { units: 1 }); } catch (e) { threw = e.message; }
    check('synth: refuses an update every pair', /every 2 to 255 pairs/.test(threw), threw);
    check('synth: the synth player', S.playerFor({ synth: true, units: 4 }) === 'samsynth');
}

// ------------------------------------------------------------------ resynthesis

// a square wave, a tune of squares, and noise, at the TIA's own output rate
function square(rate, seconds, freqAt, amp) {
    const d = new Float32Array(Math.round(rate * seconds));
    let phase = 0;
    for (let i = 0; i < d.length; i++) {
        phase += freqAt(i / rate) / rate;
        d[i] = (phase % 1 < 0.5 ? 1 : -1) * amp;
    }
    return { rate, data: d };
}
const tune = () => square(31440, 2, (t) => [262, 330, 392, 523][Math.floor(t * 4) % 4], 0.6);

{
    const lib = R.library({});
    check('resynth: the library has every distinct sounding setting, and not AUDC 0', lib.entries.length > 300 && lib.entries.length < 512 &&
        lib.entries.every((e) => e.audc !== 0), lib.entries.length + ' settings');
    // a 218 Hz square is AUDC 12 at AUDF 23 (5240 / 24 Hz): the analysis finds it, on one channel or the other
    const sq = square(31440, 1, () => 5240 / 24, 0.5);
    const conv = R.resynthesize(sq, { units: 131 });
    let found = 0;
    for (let k = 1; k < conv.count - 1; k++) {
        for (const ch of [0, 1]) {
            const cv = conv.bytes[4 * k + 2 * ch], f = conv.bytes[4 * k + 2 * ch + 1];
            if ((cv & 15) === 12 && f === 23 && cv >> 4 >= 12) { found++; break; }
        }
    }
    check('resynth: a square finds its own setting', found >= conv.count - 4 && conv.metrics.lsd < 3,
        found + ' of ' + conv.count + ' updates, distance ' + conv.metrics.lsd.toFixed(2) + ' dB');
    const nz = R.resynthesize(noise(31440, 1, 0.5), { units: 131, channels: 1 });
    const noiseModes = Array.from({ length: nz.count }, (_, k) => nz.bytes[4 * k] & 15);
    check('resynth: white noise picks the noise modes, one channel', noiseModes.slice(1, -1).every((c) => c === 8) &&
        Array.from({ length: nz.count }, (_, k) => nz.bytes[4 * k + 2] >> 4).every((v) => v === 0), noiseModes.join(','));
    const t = tune();
    const free = R.resynthesize(t, { units: 32, change: 0 }), held = R.resynthesize(t, { units: 32, change: 3 });
    const changes = (c) => {
        let n = 0;
        for (let k = 1; k < c.count; k++) {
            for (const ch of [0, 1]) {
                const a = 4 * (k - 1) + 2 * ch, b = 4 * k + 2 * ch;
                if (c.bytes[b] >> 4 && ((c.bytes[a] ^ c.bytes[b]) & 15 || c.bytes[a + 1] !== c.bytes[b + 1])) n++;
            }
        }
        return n;
    };
    check('resynth: a cost on tone changes makes fewer', changes(held) < changes(free), changes(free) + ' -> ' + changes(held));
    check('resynth: the preview is centered and at the source\'s scale', Math.abs(S.preview(conv).data.reduce((a, x) => a + x, 0) /
        S.preview(conv).data.length) < 0.02 && conv.map.scale > 0);
    // updates faster than the library's window still get a frame each (the window is shared, not its hop)
    const fast = R.resynthesize(sq, { units: 8 }), slow = R.resynthesize(sq, { units: 32 });
    check('resynth: an update every 8 pairs makes 4 times the updates of 32', fast.count === 4 * slow.count ||
        Math.abs(fast.count - 4 * slow.count) <= 3, fast.count + ' and ' + slow.count);
    const marks = [];
    R.resynthesize(sq, { units: 131 }, (f) => marks.push(f));
    check('resynth: progress goes from 0 to 1, never back', marks[0] === 0 && marks[marks.length - 1] === 1 &&
        marks.every((f, i) => !i || f >= marks[i - 1]), marks.length + ' calls');
    await workerCheck(sq);
    pitchChecks();
    melodyChecks();
    drumChecks();
    mixChecks();
}

// ------------------------------------------------------------------ the mixed player's data and converter

// random updates of channel 0 (2 bytes each) and values for channel 1 (units an update): a mixed conversion
function randomMix(n, units, seed, tv) {
    const up = new Uint8Array(2 * n), v = new Uint8Array(n * units);
    let x = seed >>> 0;
    const next = (m) => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return (x >>> 8) % m; };
    for (let i = 0; i < up.length; i += 2) { up[i] = next(16) | next(16) << 4; up[i + 1] = next(32); }
    for (let i = 0; i < v.length; i++) v[i] = next(16);
    return S.mixConversion(S.mixStream(up, v, units), { units, tv });
}

// The drums and the organ tune, added: { drums, organ, whole }
function drumsAndOrgan() {
    const drums = drumLoop(2), organ = organTune(), n = Math.max(drums.data.length, organ.data.length);
    const whole = { rate: drums.rate, data: new Float32Array(n) };
    for (let i = 0; i < n; i++) whole.data[i] = (drums.data[i] || 0) + (organ.data[i] || 0);
    return { drums, organ, whole };
}

// The stream undoes to what made it, for every units; the model plays channel 1's values as the PCM player
// would where channel 0 is silent; the values chosen beside a silent channel 0 are plain rounding; drums on one
// channel keep channel 1 silent; and mix() puts the tones on channel 0 as resynthesize() would, the sample on
// channel 1 within reach of the channel and at the source's balance, closer to the whole than either part alone.
function mixChecks() {
    const bad = [];
    for (const [n, units] of [[1, 4], [7, 4], [5, 6], [9, 32], [3, 254]]) {
        const c = randomMix(n, units, n + units), back = S.mixParse(c.bytes, units);
        const same = S.mixStream(back.updates, back.values, units).every((b, i) => b === c.bytes[i]);
        if (!same || c.bytes.length !== 3 + n * (units / 2 + 2) || back.count !== n) bad.push(n + '/' + units);
    }
    check('mixed: the stream undoes to its updates and values', !bad.length, bad.join(' '));
    const refused = [5, 2, 256].map((units) => { try { S.mixParams({ units }); return ''; } catch (e) { return e.message; } });
    check('mixed: refuses odd units, and fewer than 4 or more than 254', refused.every((m) => /every 4 to 254 pairs of lines, an even/.test(m)), refused.join('; '));
    check('mixed: the mixed player', S.playerFor({ mixed: true, units: 32 }) === 'sammix');
    // channel 0 silent: each value held for its pair, two samples a line
    const quiet = randomMix(6, 8, 3);
    for (let k = 0; k < quiet.count; k++) quiet.updates[2 * k] &= 15;
    const r = S.render(quiet);
    check('mixed: with channel 0 silent, channel 1 plays its values a pair each', r.data.length === 4 * 6 * 8 && r.rate === 31440 &&
        r.data.every((x, i) => x === S.STELLERATOR_LEVELS[quiet.values[i >> 2]]));
    const y = Float64Array.from({ length: 500 }, (_, i) => 0.33 + 0.33 * Math.sin(i / 7));
    const q = S.mixQuantize(y, new Uint8Array(2000), 0), plain = S.quantize(y, S.levels(1, 'mix'), 0);
    check('mixed: beside a silent channel 0, the values are rounded as for one channel', q.values.every((v, i) => v === plain[i]) && q.clipped === 0);
    const { drums, organ, whole } = drumsAndOrgan();
    const one = R.resynthesize(drums, { style: 'drums', units: 32, channels: 1 });
    let ch1 = 0, noise = 0, tone = 0;
    for (let k = 0; k < one.count; k++) {
        if (one.bytes[4 * k + 2] >> 4) ch1++;
        if (one.bytes[4 * k] >> 4) (one.bytes[4 * k] & 15) === 8 ? noise++ : tone++;
    }
    check('mixed: drums on one channel: channel 1 silent, channel 0 the kicks\' tones and the rest\'s noise', !ch1 && noise > 20 && tone > 20,
        ch1 + ' frames on channel 1, ' + noise + ' of noise and ' + tone + ' of tones');
    const marks = [], c = R.mix(drums, organ, { style: 'drums', units: 32, compress: 2 }, (f) => marks.push(f));
    const tones = R.resynthesize(drums, { style: 'drums', units: 32, compress: 2, channels: 1, fine: false });
    let same0 = c.count === tones.count;
    for (let k = 0; same0 && k < c.count; k++) same0 = c.updates[2 * k] === tones.bytes[4 * k] && c.updates[2 * k + 1] === (tones.bytes[4 * k + 1] & 31);
    check('mixed: channel 0 plays the tones as resynthesize() does on one channel', same0);
    check('mixed: progress from 0 to 1, never back', marks[0] === 0 && marks[marks.length - 1] === 1 && marks.every((f, i) => !i || f >= marks[i - 1]));
    const m = c.metrics;
    check('mixed: the sample within the channel\'s reach (under 5% clipped), at the balance it could have, heard at 12 dB SNR or more',
        m.clipped < 0.05 * m.values && m.balance <= 1e-9 && m.sampleSnr > 12, m.clipped + ' of ' + m.values + ' clipped, balance ' +
        m.balance.toFixed(1) + ' dB, SNR ' + m.sampleSnr.toFixed(1));
    const tonesOnly = R.compare(tones, whole, { units: 32, style: 'drums' }).lsd;
    check('mixed: closer to the whole than the tones alone', m.lsd < tonesOnly - 3, m.lsd.toFixed(2) + ' dB against ' + tonesOnly.toFixed(2));
    const quieter = R.mix(drums, organ, { style: 'drums', units: 32, compress: 2, balance: m.balance - 6 });
    check('mixed: the balance moves the sample', Math.abs(quieter.metrics.balance - m.balance + 6) < 1e-6 && quieter.metrics.clipped < m.clipped,
        quieter.metrics.balance.toFixed(1) + ' dB, ' + quieter.metrics.clipped + ' clipped');
    let threw = '';
    try { R.mix(drums, organ, { units: 31 }); } catch (e) { threw = e.message; }
    check('mixed: refuses odd units', /an even number/.test(threw), threw);
}

// Pitch tracking (YIN) and the choice it steers: steady tones within a few cents, noise aperiodic; a scale
// played as a sawtooth (whose spectrum looks like the buzzy and noise modes, and once lost its pitch to
// them) lands every note on its own pitch, or the nearest the TIA has, with one setting a note; a chord's
// common period, which no note plays, isn't taken for a pitch.
function pitchChecks() {
    const rate = 31440, D = [0, 15, 465, 465, 2, 2, 31, 31, 511, 31, 31, 0, 6, 6, 93, 93], noisy = [2, 3, 8];
    const fOf = (c, f) => (D[c] && !noisy.includes(c) ? 2 * S.LINE_RATE.ntsc.stellerator / (D[c] * (f + 1)) : 0);
    const cents = (a, b) => 1200 * Math.log2(a / b);
    const tone = (f, wave, seconds) => {
        const d = new Float32Array(Math.round(rate * seconds));
        let ph = 0;
        for (let i = 0; i < d.length; i++) {
            ph += f / rate;
            d[i] = 0.5 * (wave === 'sine' ? Math.sin(2 * Math.PI * ph) : 2 * (ph % 1) - 1);
        }
        return d;
    };
    const worst = [];
    for (const wave of ['sine', 'saw']) {
        for (const f of [55, 220, 880, 2000]) {
            const an = R.analyze({ rate, data: tone(f, wave, 0.5) }, {}), k = an.frames.length >> 1;
            worst.push(Math.abs(cents(an.pitch.f0[k], f)));
        }
    }
    check('pitch: steady sines and saws within 1 cent, 55 Hz to 2 kHz', Math.max(...worst) < 1, worst.map((x) => x.toFixed(1)).join(' '));
    const n = new Float32Array(rate / 2);
    let seed = 5;
    for (let i = 0; i < n.length; i++) n[i] = ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296 - 0.5);
    const na = R.analyze({ rate, data: n }, {});
    check('pitch: noise is aperiodic', na.pitch.ap[na.frames.length >> 1] > 0.5, na.pitch.ap[na.frames.length >> 1]);

    // the scale: A3 to A5 in sawtooth notes of 0.3 s
    const notes = [57, 60, 62, 64, 67, 69, 72, 76, 81].map((m) => 440 * Math.pow(2, (m - 69) / 12)), dur = 0.3;
    const data = new Float32Array(Math.round(rate * dur * notes.length));
    notes.forEach((f, j) => data.set(tone(f, 'saw', dur), Math.round(j * dur * rate)));
    // channel 0's pitch from its bytes: with finer pitch the mean period is AUDF + 1 + fraction/8
    const played = (c, af) => (D[c] && !noisy.includes(c) ? 2 * S.LINE_RATE.ntsc.stellerator / (D[c] * ((af & 31) + 1 + (af >> 5) / 8)) : 0);
    const lib = R.library({});
    const tonalF = lib.entries.map((en) => fOf(en.audc, en.audf)).filter((x) => x);
    for (const fine of [false, true]) {
        const conv = R.resynthesize({ rate, data }, { units: 131, fine });
        const out = [], settings = [], errs = [];
        notes.forEach((f, j) => {
            const nearest = Math.min(...tonalF.map((g) => Math.abs(cents(g, f))));
            const modes = new Set();
            for (let k = 0; k < conv.count; k++) {
                const t = (k + 0.5) / conv.rate;
                if (t < j * dur + 0.06 || t > (j + 1) * dur - 0.04) continue;
                const c = conv.bytes[4 * k] & 15, af = conv.bytes[4 * k + 1];
                modes.add(c);
                const e = Math.abs(cents(played(c, af) || 1, f));
                errs.push(e);
                if (e > Math.max(50, nearest + 25)) out.push(Math.round(f) + ' Hz: ' + c + '/' + af + ' ' + Math.round(e) + 'c');
            }
            settings.push(modes.size);
        });
        const name = fine ? ', finer pitch' : '';
        check('resynth: a sawtooth scale plays every note on its pitch, on channel 0' + name, !out.length, out.slice(0, 4).join(', '));
        check('resynth: one mode a note' + name, settings.every((x) => x === 1), settings.join(' '));
        if (fine) {
            errs.sort((x, y) => x - y);
            const median = errs[errs.length >> 1];
            check('resynth: finer pitch lands the median note within 8 cents', median < 8, median.toFixed(1) + ' cents');
        }
    }

    // the volume follows the loudness: a sine melody rising and falling 18 dB plays each note within 3 dB of its
    // level, its loudest at full volume (it once played at AUDV 2: the pulse's harmonics outweighed the level)
    {
        const amps = [0.1, 0.2, 0.4, 0.8, 0.8, 0.4, 0.2, 0.1], fs = [220, 262, 330, 392, 440, 392, 330, 262], nd = 0.4;
        const m = new Float32Array(Math.round(rate * nd * amps.length));
        let ph = 0;
        for (let i = 0; i < m.length; i++) { const j = Math.floor(i / (rate * nd)); ph += fs[j] / rate; m[i] = amps[j] * Math.sin(2 * Math.PI * ph); }
        const c = R.resynthesize({ rate, data: m }, { units: 131 }), r = S.render(c);
        const level = (j) => {
            const a = Math.round((j * nd + 0.1) * r.rate), b = Math.round((j * nd + 0.3) * r.rate);
            let mean = 0, q = 0;
            for (let i = a; i < b; i++) mean += r.data[i];
            mean /= b - a;
            for (let i = a; i < b; i++) q += (r.data[i] - mean) ** 2;
            return 10 * Math.log10(q / (b - a));
        };
        const errs = amps.map((x, j) => level(j) - level(3) - 20 * Math.log10(x / 0.8));
        const loudest = c.bytes[4 * Math.round((3 * nd + 0.2) * c.rate)] >> 4;
        check('resynth: the volume follows the loudness, within 3 dB, the loudest note at full volume',
            errs.every((e) => Math.abs(e) <= 3) && loudest === 15, errs.map((e) => e.toFixed(1)).join(' ') + ', AUDV ' + loudest);
    }

    // no rumbles (AUDC 2 and 3, pulses 2-67 times a second) by default: a sweep, whose start has no pitch to
    // find, once began with four of them at full volume, a click
    {
        const sweep = chirp(44100, 1, 100, 4000, 0.8), sc = R.resynthesize(sweep, { units: 32, channels: 1, change: 0.5 });
        let rumbles = 0;
        for (let k = 0; k < sc.count; k++) for (const o of [0, 2]) if ([2, 3].includes(sc.bytes[4 * k + o] & 15) && sc.bytes[4 * k + o] >> 4) rumbles++;
        const asked = R.resynthesize(sweep, { units: 32, channels: 1, change: 0.5, rumble: true });
        let allowed = 0;
        for (let k = 0; k < asked.count; k++) for (const o of [0, 2]) if ([2, 3].includes(asked.bytes[4 * k + o] & 15) && asked.bytes[4 * k + o] >> 4) allowed++;
        check('resynth: no rumble modes unless asked for', rumbles === 0 && allowed > 0, rumbles + ' by default, ' + allowed + ' when allowed');
    }

    // a chord whose notes share only a period no note plays (330 and 523 Hz: 65 Hz)
    const chord = new Float32Array(rate / 2), a = tone(330, 'saw', 0.5), b = tone(523.25, 'saw', 0.5);
    for (let i = 0; i < chord.length; i++) chord[i] = (a[i] + b[i]) / 2;
    const cc = R.resynthesize({ rate, data: chord }, { units: 131 }), pitched = Array.from(cc.analysis.pitch).filter((x) => x > 0 && x < 200);
    check('resynth: a chord\'s common period is not taken for a pitch', pitched.length === 0, pitched.slice(0, 4).join(' '));
}

// The page's worker, tia-resynth-worker.js, in a vm context with importScripts and postMessage: the same bytes as
// resynthesize here, with progress before them, and an error message for bad params
async function workerCheck(source) {
    const vm = await import('node:vm');
    const posted = [];
    const ctx = { console };
    ctx.self = ctx;
    ctx.postMessage = (m) => posted.push(m);
    ctx.importScripts = (...files) => files.forEach((f) =>
        vm.runInContext(fs.readFileSync(path.join(ROOT, 'site/js', f), 'utf8'), ctx, { filename: f }));
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'site/js/tia-resynth-worker.js'), 'utf8'), ctx, { filename: 'tia-resynth-worker.js' });
    const params = { units: 32, channels: 2 };
    ctx.onmessage({ data: { id: 7, source, params } });
    const done = posted[posted.length - 1], direct = R.resynthesize(source, params);
    check('resynth worker: progress, then the same bytes as here', posted.length > 2 && posted[0].progress === 0 &&
        done.id === 7 && done.conv && Buffer.from(done.conv.bytes).equals(Buffer.from(direct.bytes)) &&
        done.conv.metrics.lsd === direct.metrics.lsd, posted.length + ' messages');
    posted.length = 0;
    ctx.onmessage({ data: { id: 8, source, params: { units: 1 } } });
    const last = posted[posted.length - 1];
    check('resynth worker: an error comes back as its last message', last.id === 8 && /pairs of lines/.test(last.error) && !last.conv,
        JSON.stringify(last));
}

// ------------------------------------------------------------------ the melody style

// A tune of notes [midi, seconds, amplitude], at the output rate: square waves, or with organ true an organ-like
// tone, its octave above twice as loud as the note and a little noise (an organ's 4' pipe made the pitch read
// jump an octave frame by frame)
function notesTune(notes, organ) {
    const rate = 31440, total = notes.reduce((a, n) => a + n[1], 0), d = new Float32Array(Math.round(rate * total));
    let i0 = 0, seed = 9;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296 - 0.5);
    for (const [m, dur, amp] of notes) {
        const f = 440 * 2 ** ((m - 69) / 12), len = Math.round(dur * rate);
        for (let i = 0; i < len; i++) {
            const t = i / rate, env = Math.min(1, t * 80, (dur - t) * 80);
            let x = Math.sign(Math.sin(2 * Math.PI * f * t));
            if (organ) x = 0.5 * x + Math.sign(Math.sin(4 * Math.PI * f * t)) + 0.2 * rnd();
            d[i0 + i] = (amp || 1) * env * x * 0.4;
        }
        i0 += len;
    }
    return { rate, data: d, notes };
}
// the Toccata's opening phrase
function organTune() {
    return notesTune([[57, 0.4], [55, 0.2], [57, 0.6], [55, 0.15], [53, 0.15], [52, 0.15], [50, 0.15], [49, 0.4], [50, 0.8]], true);
}

// A synth lead that glides between quick notes (80-250 ms, a 40 ms glide, a little vibrato), three saws detuned
// against each other, over a louder saw bass on E2 and a quiet pad: { rate, data, truth (Hz per sample) }
function leadMix(seconds, seed) {
    const rate = 31440, n = Math.round(rate * seconds), data = new Float32Array(n), truth = new Float32Array(n);
    const notes = [659.3, 784, 987.8, 1046.5, 880, 1318.5, 1568, 1975.5, 2093, 1760];
    let s = seed;
    const rnd = () => (s = (s * 1103515245 + 12345) >>> 0) / 4294967296;
    const seq = [];
    for (let t = 0; t < seconds; t += 0.08 + 0.17 * rnd()) seq.push({ t, f: notes[Math.floor(rnd() * notes.length)] });
    const ph = [0, 0, 0], pad = [0, 0];
    let si = 0, prev = seq[0].f, bass = 0;
    for (let i = 0; i < n; i++) {
        const t = i / rate;
        while (si + 1 < seq.length && seq[si + 1].t <= t) { prev = seq[si].f; si++; }
        const f = prev * Math.pow(seq[si].f / prev, Math.min(1, (t - seq[si].t) / 0.04)) * (1 + 0.004 * Math.sin(2 * Math.PI * 5.5 * t));
        truth[i] = f;
        let v = 0;
        [-0.007, 0, 0.007].forEach((dt, j) => { ph[j] = (ph[j] + f * (1 + dt) / rate) % 1; v += 0.12 * (2 * ph[j] - 1); });
        bass = (bass + 82.4 / rate) % 1;
        v += 0.35 * (2 * bass - 1) * (0.6 + 0.4 * Math.cos(2 * Math.PI * 2 * t) ** 2);
        [329.6, 415.3].forEach((fp, j) => { pad[j] = (pad[j] + fp / rate) % 1; v += 0.04 * (2 * pad[j] - 1); });
        data[i] = v;
    }
    return { rate, data, truth };
}

// A drum loop at 120 bpm in eighths, every hit over (faded out) before the next eighth: kicks (a sine falling from 150 to 50 Hz),
// snares (noise over a 185 Hz body) and hats (high-passed noise). { rate, data, hits: [{ t, kind: K, S or H }] }
function drumLoop(bars) {
    const rate = 31440, step = 0.25, pat = ['K', '', 'H', '', 'S', '', 'H', '', 'K', 'K', 'H', '', 'S', '', 'H', 'H'];
    const n = Math.round(rate * step * pat.length * bars / 2), data = new Float32Array(n), hits = [];
    let s = 5;
    const rnd = () => (s = (s * 1103515245 + 12345) >>> 0) / 4294967296 * 2 - 1;
    for (let b = 0; b < bars / 2; b++) pat.forEach((h, j) => {
        if (!h) return;
        const t0 = (b * pat.length + j) * step, i0 = Math.round(t0 * rate);
        hits.push({ t: t0, kind: h });
        let ph = 0, hp = 0, prev = 0;
        for (let i = 0; i < Math.round(0.2 * rate) && i0 + i < n; i++) {
            const t = i / rate;
            let v = 0;
            if (h === 'K') { ph += (50 + 100 * Math.exp(-t * 30)) / rate; v = 0.9 * Math.exp(-t * 18) * Math.sin(2 * Math.PI * ph); }
            if (h === 'S') { ph += 185 / rate; v = 0.35 * Math.exp(-t * 25) * Math.sin(2 * Math.PI * ph) + 0.4 * Math.exp(-t * 20) * rnd(); }
            if (h === 'H') { const r = rnd(); hp = 0.9 * (hp + r - prev); prev = r; v = 0.25 * Math.exp(-t * 60) * hp; }
            data[i0 + i] += v * Math.min(1, (0.2 - t) / 0.01);      // (faded out: a cut is a click)
        }
    });
    return { rate, data, hits };
}

// For each note of a tune, the semitones its played pitch is from the note (median, inside the note), its median
// AUDV and the modes it used
function notesPlayed(src, conv) {
    let t0 = 0;
    return src.notes.map(([m, dur]) => {
        const ks = [];
        for (let k = 0; k < conv.count; k++) { const t = (k + 0.5) / conv.rate; if (t > t0 + 0.05 && t < t0 + dur - 0.05) ks.push(k); }
        t0 += dur;
        const ps = ks.map((k) => conv.analysis.pitch[k]).filter((x) => x > 0).sort((a, b) => a - b);
        const med = ps[ps.length >> 1];
        return { m, semis: med ? 12 * Math.log2(med / (440 * 2 ** ((m - 69) / 12))) : null,
            v: ks.map((k) => conv.bytes[4 * k] >> 4).sort((a, b) => a - b)[ks.length >> 1],
            modes: [...new Set(ks.map((k) => conv.bytes[4 * k] & 15))] };
    });
}

function melodyChecks() {
    // the organ-like tune: every note on its pitch class, all in one octave, on the square modes
    const organ = organTune(), oc = R.resynthesize(organ, { style: 'melody', units: 131 }), on = notesPlayed(organ, oc);
    const shifts = on.map((x) => x.semis === null ? null : Math.round(x.semis));
    check('melody: an organ-like tune holds one octave, every note on its pitch',
        shifts.every((x) => x !== null && x === shifts[0] && x % 12 === 0) && on.every((x) => Math.abs(x.semis - shifts[0]) < 0.25),
        shifts.join(' ') + ' semitones');
    check('melody: a square plays on the square modes', on.every((x) => x.modes.every((c) => c === 4 || c === 12)), on.map((x) => x.modes.join('/')).join(' '));
    // a real octave leap of half a second plays (the path holds octaves, but not against a note that long)
    const leap = notesTune([[57, 0.5], [69, 0.5], [57, 0.5]]), ln = notesPlayed(leap, R.resynthesize(leap, { style: 'melody', units: 131 }));
    check('melody: a half-second octave leap plays', ln.every((x) => x.semis !== null && Math.abs(x.semis - Math.round(ln[0].semis)) < 0.25),
        ln.map((x) => x.semis && x.semis.toFixed(1)).join(' '));
    // the volume follows the loudness: notes 6 dB apart play about 6 dB apart (AUDV's steps are up to 6 dB at the bottom)
    const dyn = notesTune([[64, 0.4, 0.2], [64, 0.4, 0.4], [64, 0.4, 0.8], [64, 0.4, 0.4], [64, 0.4, 0.2]]);
    const dc = R.resynthesize(dyn, { style: 'melody', units: 131 }), dn = notesPlayed(dyn, dc);
    const lv = dn.map((x) => 20 * Math.log10(R.library({}).amp[x.v] / R.library({}).amp[15]));
    const errs = lv.map((x, j) => x - lv[2] - 20 * Math.log10(dyn.notes[j][2] / 0.8));
    check('melody: the volume follows the loudness, within 3.5 dB', errs.every((e) => Math.abs(e) <= 3.5) && dn[2].v === 15,
        errs.map((e) => e.toFixed(1)).join(' ') + ', AUDV ' + dn.map((x) => x.v).join(' '));
    const half = dn.map((x) => x.v), hc = notesPlayed(dyn, R.resynthesize(dyn, { style: 'melody', units: 131, compress: 2 })).map((x) => x.v);
    check('melody: halving the loudness range lifts the quiet notes', hc[0] > half[0] && hc[2] === 15, half.join(' ') + ' -> ' + hc.join(' '));
    // channel 1 an octave above, 6 dB under
    const up = R.resynthesize(organ, { style: 'melody', units: 131, second: 'up' });
    let octaveAbove = 0, sounding = 0;
    for (let k = 0; k < up.count; k++) {
        const b = up.bytes.subarray(4 * k, 4 * k + 4);
        if (!(b[0] >> 4) || !(b[2] >> 4)) continue;
        sounding++;
        const f = (c, x) => 2 * S.LINE_RATE.ntsc.stellerator / ([0, 15, 465, 465, 2, 2, 31, 31, 511, 31, 31, 0, 6, 6, 93, 93][c] * ((x & 31) + 1 + (x >> 5) / 8));
        if (Math.abs(1200 * Math.log2(f(b[2] & 15, b[3]) / f(b[0] & 15, b[1])) - 1200) < 20 && (b[2] >> 4) < (b[0] >> 4)) octaveAbove++;
    }
    check('melody: channel 1 an octave above, quieter', sounding > 50 && octaveAbove === sounding, octaveAbove + ' of ' + sounding);
    // B, the preview, plays at the source's level in both styles (the melody's once came 28 dB quiet)
    const rms = (d) => { let m = 0; for (const v of d) m += v; m /= d.length; let q = 0; for (const v of d) q += (v - m) ** 2; return Math.sqrt(q / d.length); };
    const levels = ['sound', 'melody'].map((style) => 20 * Math.log10(rms(S.preview(R.resynthesize(organ, { style, units: 131 })).data) / rms(organ.data)));
    check('resynth: the preview plays at the source\'s level, in both styles', levels.every((x) => Math.abs(x) < 0.5),
        levels.map((x) => x.toFixed(2) + ' dB').join(', '));
    // two parts, a tune over a louder bass line: Highest follows the tune and Lowest the bass, note for note
    {
        const rate = 31440, tuneNotes = [[72, 0.3], [74, 0.3], [76, 0.3], [77, 0.3], [79, 0.6], [77, 0.3], [76, 0.3], [74, 0.6]];
        const bassNotes = [[48, 1.2], [43, 1.2], [45, 0.6]], d = new Float32Array(Math.round(rate * 3));
        [[tuneNotes, 0.25], [bassNotes, 0.4]].forEach(([notes, amp]) => {
            let i0 = 0, ph = 0;
            for (const [m, dur] of notes) {
                const f = 440 * 2 ** ((m - 69) / 12), len = Math.round(dur * rate);
                for (let i = 0; i < len && i0 + i < d.length; i++) {
                    ph += f / rate;
                    const t = i / rate;
                    d[i0 + i] += amp * Math.min(1, t * 80, (dur - t) * 80) * (ph % 1 < 0.5 ? 1 : -1);
                }
                i0 += len;
            }
        });
        const follows = (voice, notes) => {
            const c = R.resynthesize({ rate, data: d }, { style: 'melody', units: 131, voice, octave: 0 });
            let t0 = 0, wrong = [];
            for (const [m, dur] of notes) {
                const ks = [];
                for (let k = 0; k < c.count; k++) { const t = (k + 0.5) / c.rate; if (t > t0 + 0.06 && t < t0 + dur - 0.06) ks.push(k); }
                const off = ks.map((k) => c.analysis.line[k] ? 12 * Math.log2(c.analysis.line[k] / (440 * 2 ** ((m - 69) / 12))) : 99);
                if (off.some((x) => Math.abs(x) > 0.3)) wrong.push(m + ': ' + off.map((x) => x.toFixed(1)).filter((x, i, a) => a.indexOf(x) === i).join('/'));
                t0 += dur;
            }
            return wrong;
        };
        const top = follows('top', tuneNotes), bottom = follows('bottom', bassNotes);
        check('melody: Highest follows the tune over a bass line', !top.length, top.join(', '));
        check('melody: Lowest follows the bass under a tune', !bottom.length, bottom.join(', '));
    }
    // a tune that dips below a quieter held note: Smoothest stays with the tune, where Highest takes the held note
    {
        const rate = 31440, tuneNotes = [[67, 0.3], [65, 0.3], [64, 0.3], [62, 0.3], [59, 0.3], [57, 0.3], [55, 0.6], [57, 0.3], [59, 0.3], [62, 0.3], [64, 0.6]];
        const d = new Float32Array(Math.round(rate * 4.2));
        [[tuneNotes, 0.3], [[[60, 4.2]], 0.2]].forEach(([notes, amp]) => {
            let i0 = 0, ph = 0;
            for (const [m, dur] of notes) {
                const f = 440 * 2 ** ((m - 69) / 12), len = Math.round(dur * rate);
                for (let i = 0; i < len && i0 + i < d.length; i++) {
                    ph += f / rate;
                    const t = i / rate;
                    d[i0 + i] += amp * Math.min(1, t * 80, (dur - t) * 80) * (2 * (ph % 1) - 1);
                }
                i0 += len;
            }
        });
        const notesOf = (voice) => {
            const c = R.resynthesize({ rate, data: d }, { style: 'melody', units: 131, voice, octave: 0 });
            let t0 = 0;
            return tuneNotes.map(([m, dur]) => {
                const ks = [];
                for (let k = 0; k < c.count; k++) { const t = (k + 0.5) / c.rate; if (t > t0 + 0.06 && t < t0 + dur - 0.06) ks.push(k); }
                t0 += dur;
                return ks.every((k) => c.analysis.line[k] && Math.abs(12 * Math.log2(c.analysis.line[k] / (440 * 2 ** ((m - 69) / 12)))) < 0.3);
            });
        };
        const smooth = notesOf('smooth'), top = notesOf('top');
        check('melody: Smoothest follows a tune below a held note, Highest leaves it', smooth.every(Boolean) && !top.every(Boolean),
            'smooth ' + smooth.map((x) => x ? 'y' : 'n').join('') + ', top ' + top.map((x) => x ? 'y' : 'n').join(''));
    }
    // the lead tracker, on a gliding, detuned lead over a louder bass: where the lead holds (no change within the
    // tracker's window) within 50 cents, and an octave off almost never; YIN finds little of it
    {
        let held = 0, ok = 0, octave = 0, steps = 0, pitched = 0;
        for (const seed of [3, 5, 9]) {
            const mix = leadMix(6, seed), line = R.leadTrack(mix.data, mix.rate);
            for (let m = 2; m < line.length - 2; m++) {
                const i = Math.min(mix.truth.length - 1, m * 512), t = mix.truth[i];
                steps++;
                if (line[m] > 0) {
                    const c = 1200 * Math.log2(line[m] / t), r = ((c % 1200) + 1800) % 1200 - 600;
                    if (Math.abs(c) >= 50 && Math.abs(r) < 50) octave++;
                }
                const a = mix.truth[Math.max(0, i - 1024)], b = mix.truth[Math.min(mix.truth.length - 1, i + 1024)];
                if (Math.abs(1200 * Math.log2(b / a)) > 30) continue;
                held++;
                if (line[m] > 0 && Math.abs(1200 * Math.log2(line[m] / t)) < 50) ok++;
            }
            const yin = R.resynthesize({ rate: mix.rate, data: mix.data }, { units: 131 });
            pitched += Array.from(yin.analysis.pitch).filter((f) => f > 0).length / yin.count / 3;
        }
        check('lead: the lead tracker follows a gliding, detuned lead over a bass', ok / held > 0.97 && octave / steps < 0.01,
            (100 * ok / held).toFixed(1) + '% of held steps within 50 cents, ' + (100 * octave / steps).toFixed(1) + '% an octave off; the notes tracker pitched ' + (100 * pitched).toFixed(0) + '%');
        // both styles play it: the melody's line and the sound's channel 0 on the lead, between notes too (a glide
        // isn't held as steps)
        const mix = leadMix(3, 7), src = { rate: mix.rate, data: mix.data };
        const score = (conv) => {
            let good = 0, all = 0;
            for (let k = 0; k < conv.count; k++) {
                const i = Math.min(mix.truth.length - 1, Math.round((k + 0.5) / conv.rate * mix.rate)), f = conv.analysis.pitch[k];
                all++;
                if (f > 0 && Math.abs(1200 * Math.log2(f / mix.truth[i])) < 50) good++;
            }
            return good / all;
        };
        const mel = score(R.resynthesize(src, { style: 'melody', tracker: 'lead', units: 32 }));
        const snd = score(R.resynthesize(src, { tracker: 'lead', units: 32 }));
        check('lead: both styles play the lead, glides and all', mel > 0.85 && snd > 0.85,
            'melody ' + (100 * mel).toFixed(0) + '%, sound ' + (100 * snd).toFixed(0) + '% of updates within 50 cents');
        let refused = '';
        try { R.resynthesize(src, { tracker: 'yin' }); } catch (e) { refused = e.message; }
        check('lead: refuses an unknown tracker', /tracker must be/.test(refused), refused);
    }
    let threw = '';
    try { R.resynthesize(organ, { style: 'melody', wave: 'saw' }); } catch (e) { threw = e.message; }
    check('melody: refuses an unknown waveform', /wave must be/.test(threw), threw);
}

// The drums style on a drum loop: silent between hits, each hit starting its channel at once (the kick channel 0,
// the snare and hats channel 1), the kick's falling pitch on one mode, noise on channel 1, closer than Match the sound
function drumChecks() {
    const loop = drumLoop(4), c = R.resynthesize(loop, { style: 'drums', units: 32, compress: 2 });
    const v = (k, ch) => c.bytes[4 * k + 2 * ch] >> 4, frame = (t) => Math.floor(t * c.rate);
    let loud = [], late = [];
    for (const h of loop.hits) {
        for (let k = frame(h.t + 0.21); k < frame(h.t + 0.249); k++) if (v(k, 0) || v(k, 1)) { loud.push(h.t.toFixed(2)); break; }
        const ch = h.kind === 'K' ? 0 : 1, k0 = frame(h.t);
        if (![0, 1].some((d) => v(k0 + d, ch))) late.push(h.kind + '@' + h.t.toFixed(2));
    }
    // (each channel counts its own onsets: a kick's click is one on channel 1, a snare's body one on channel 0, and the
    // step a hat starts with can be one on channel 0, at AUDV 1)
    const kinds = (x) => loop.hits.filter((h) => x.indexOf(h.kind) >= 0).length, hits = c.analysis.hits;
    check('drums: silent between hits, each starting its channel at once', !loud.length && !late.length &&
        hits[0] >= kinds('K') && hits[0] <= kinds('KS') + 2 && hits[1] >= kinds('SH') && hits[1] <= loop.hits.length,
        'sounding in the gaps after ' + (loud.join(' ') || 'none') + '; late ' + (late.join(' ') || 'none') + '; hits ' + hits.join(' and '));
    const P = [0, 0, 465, 465, 2, 2, 31, 31, 511, 31, 31, 0, 6, 6, 93, 93], hatLow = [];
    let worst = 0, modes = new Set();
    for (const h of loop.hits) {
        const k0 = frame(h.t), seen = new Set();
        for (let k = k0; k < frame(h.t + 0.2); k++) {
            if (h.kind === 'H' && v(k, 0) > 1) hatLow.push(h.t.toFixed(2));
            if (h.kind !== 'K' || !v(k, 0) || (k - k0) / c.rate < 0.02 || v(k, 0) < 4) continue;
            const t = (k + 0.5) / c.rate - h.t, truth = 50 + 100 * Math.exp(-t * 30), b = c.bytes[4 * k], f = c.bytes[4 * k + 1];
            worst = Math.max(worst, Math.abs(1200 * Math.log2(31440 / (P[b & 15] * ((f & 31) + 1)) / truth)));
            seen.add(b & 15);
        }
        if (h.kind === 'K') modes.add(seen.size);
    }
    // (within 3 semitones: where it falls fastest, the 65 ms window behind it lags)
    check('drums: channel 0 follows the kick\'s falling pitch on one mode, and leaves the hats', worst < 300 && [...modes].every((x) => x === 1) && !hatLow.length,
        'worst ' + worst.toFixed(0) + ' cents; modes a kick ' + [...modes].join('/') + '; hats on channel 0 at ' + (hatLow.join(' ') || 'none'));
    const noise = Array.from({ length: c.count }, (_, k) => k).filter((k) => v(k, 1)).every((k) => (c.bytes[4 * k + 2] & 15) === 8);
    const sound = R.resynthesize(loop, { units: 32 });
    check('drums: channel 1 plays noise, and the loop comes closer than Match the sound', noise && c.metrics.lsd < sound.metrics.lsd,
        'drums ' + c.metrics.lsd.toFixed(2) + ' dB, Match the sound ' + sound.metrics.lsd.toFixed(2));
}

// ------------------------------------------------------------------ projects and clips (sample-projects.js)

{
    const ws = [
        { id: 'w1', name: 'loop.wav', created: 10, modified: 20, source: { kind: 'file', name: 'loop.wav', url: null, rate: 44100, length: 88200, bytes: 176444, how: 'WAV, 16-bit' },
            edits: [{ kind: 'crop', start: 0, end: 22050 }], params: { method: 'synth', units: 32 } },
        { id: 'w2', name: 'voice', created: 30, modified: 40, source: { kind: 'url', name: 'voice.mp3', url: 'https://example.com/voice.mp3', rate: 48000, length: 48000, bytes: 9000, how: 'decoded by the browser' },
            edits: [], params: {} }
    ];
    const convs = [{ id: 'c1', ws: 'w1', created: 50, params: { units: 32 } }, { id: 'c2', ws: 'w2', created: 60, params: {} }];
    const m = P.migrate(ws, convs);
    const p1 = m.projects[0], k1 = m.clips[0];
    check('projects: a workspace becomes a project of one source and one clip, keeping its ids and blob keys',
        m.projects.length === 2 && m.clips.length === 2 && p1.id === 'w1' && k1.id === 'w1' && k1.project === 'w1' && p1.lastClip === 'w1' &&
        p1.sources.length === 1 && p1.sources[0].pcm === 'w1/pcm' && P.originalKey('w1') === 'w1/original' &&
        p1.sources[0].rate === 44100 && p1.sources[0].length === 88200 && p1.original.name === 'loop.wav' && p1.modified === 20 &&
        k1.source === 'original' && k1.edits[0].end === 22050 && k1.params.units === 32 && m.projects[1].original.url === 'https://example.com/voice.mp3',
        JSON.stringify(m.projects[0]));
    check('projects: conversions follow their workspace\'s clip', m.conversions.every((c, i) => c.clip === convs[i].ws && !('ws' in c)),
        JSON.stringify(m.conversions));
    const copy = P.newClip('k2', p1, 'original', 'loop.wav 2', 70, k1.edits, k1.params);
    copy.edits[0].end = 1;
    check('projects: a new clip copies the edit list, not shares it', k1.edits[0].end === 22050 && copy.project === 'w1');
    // a made source (as separation will add) and the zip's metadata both ways
    p1.sources.push({ id: 'hits', name: 'Hits', kind: 'separated', rate: 44100, length: 22050, pcm: P.pcmKey('w1', 'hits') });
    const back = P.importMeta(JSON.parse(JSON.stringify(P.exportMeta(p1, [k1, copy], [Object.assign({ data: new ArrayBuffer(4) }, m.conversions[0])], '7'))));
    check('projects: a project\'s zip metadata reads back, with its files',
        back.project.sources.length === 2 && back.sourceFiles.hits === 'sources/hits.wav' && back.originalFile === 'original/loop.wav' &&
        back.clips.length === 2 && back.conversions.length === 1 && !('data' in back.conversions[0]) && P.pcmKey('w1', 'hits') === 'w1/hits/pcm',
        JSON.stringify(back.sourceFiles));
    const v1 = P.importMeta({ format: 'tiamat-sample-workspace', formatVersion: 1, workspace: ws[0], conversions: [{ id: 'c9', ws: 'w1' }] });
    check('projects: a workspace\'s zip from before projects imports as a project of one clip',
        v1.clips.length === 1 && v1.conversions[0].clip === v1.clips[0].id && v1.originalFile === 'original/loop.wav' && !Object.keys(v1.sourceFiles).length);
    let threw = '';
    try { P.importMeta({ format: 'something else' }); } catch (e) { threw = e.message; }
    check('projects: refuses a zip that isn\'t one', /not a sample editor project/.test(threw), threw);
}

// ------------------------------------------------------------------ separation (tia-separate.js)

{
    // a held tone with clicks every quarter second (short bursts of noise): the tone must go to what holds and the
    // clicks to what hits, and the two add back to the mix
    const rate = 44100, n = rate * 2, tone = new Float32Array(n), clicks = new Float32Array(n);
    let seed = 3;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296 - 0.5);
    for (let i = 0; i < n; i++) tone[i] = 0.3 * Math.sin(2 * Math.PI * 440 * i / rate);
    for (let c = 0.1; c < 2; c += 0.25) for (let i = 0; i < 0.004 * rate; i++) clicks[Math.round(c * rate) + i] = 0.8 * rnd() * Math.exp(-i / (0.001 * rate));
    const mix = Float32Array.from(tone, (v, i) => v + clicks[i]);
    const r = T.hpss({ rate, data: mix });
    const pow = (a) => a.reduce((q, v) => q + v * v, 0);
    let sumErr = 0;
    for (let i = 0; i < n; i++) sumErr += (mix[i] - r.sustained.data[i] - r.hits.data[i]) ** 2;
    check('separate: the parts add back to the source', 10 * Math.log10(sumErr / pow(mix)) < -80, (10 * Math.log10(sumErr / pow(mix))).toFixed(1) + ' dB');
    // how much of each part is the tone and how much the clicks (by projecting on each)
    const dot = (a, b) => a.reduce((q, v, i) => q + v * b[i], 0);
    const toneIn = (part) => dot(part, tone) / pow(tone), clickIn = (part) => dot(part, clicks) / pow(clicks);
    const st = toneIn(r.sustained.data), sc = clickIn(r.sustained.data), ht = toneIn(r.hits.data), hc = clickIn(r.hits.data);
    check('separate: the held tone goes to what holds, the clicks to what hits', st > 0.9 && hc > 0.6 && ht < 0.1 && sc < 0.4,
        'sustained: ' + (100 * st).toFixed(0) + '% of the tone, ' + (100 * sc).toFixed(0) + '% of the clicks; hits: ' +
        (100 * ht).toFixed(0) + '% of the tone, ' + (100 * hc).toFixed(0) + '% of the clicks');
    // short, silent and at another rate
    const short = T.hpss({ rate: 22050, data: Float32Array.from({ length: 300 }, (_, i) => Math.sin(i / 5)) });
    const silent = T.hpss({ rate: 31440, data: new Float32Array(5000) });
    check('separate: a sound shorter than the window, silence and another rate', short.sustained.data.length === 300 &&
        short.hits.data.length === 300 && silent.sustained.data.every((v) => v === 0) && silent.hits.data.every((v) => v === 0));
    // the worker, as the page runs it: progress, then the same parts
    const vm = await import('node:vm');
    const posted = [], ctx = { console };
    ctx.self = ctx;
    ctx.postMessage = (m) => posted.push(m);
    ctx.importScripts = (...files) => files.forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, 'site/js', f), 'utf8'), ctx, { filename: f }));
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'site/js/tia-separate-worker.js'), 'utf8'), ctx, { filename: 'tia-separate-worker.js' });
    const small = { rate, data: mix.slice(0, rate / 2) };
    ctx.onmessage({ data: { id: 4, source: small, params: {} } });
    const done = posted[posted.length - 1], direct = T.hpss(small, {});
    check('separate worker: progress, then the same parts as here', posted[0].progress === 0 && done.id === 4 &&
        done.parts[0][0] === 'sustained' && done.parts[0][1].data.every((v, i) => v === direct.sustained.data[i]) &&
        done.parts[1][1].data.every((v, i) => v === direct.hits.data[i]), posted.length + ' messages');

    // REPET: a drum loop repeating every half second (a low thump and noise bursts) under a tune that changes:
    // the loop goes to what repeats and the tune to the rest; the period is found when not given
    const loop = new Float32Array(n * 3), tuneOver = new Float32Array(n * 3);
    for (let i = 0; i < loop.length; i++) {
        const t = i / rate, inLoop = t % 0.5, beat = Math.floor(t / 0.125) % 4;
        loop[i] = (beat === 0 ? 0.6 * Math.sin(2 * Math.PI * 60 * inLoop) * Math.exp(-inLoop * 25) : 0) +
            (beat === 2 ? 0.4 * rnd() * Math.exp(-(inLoop - 0.25) * 60) * (inLoop >= 0.25) : 0);
        const notes = [523.25, 587.33, 659.26, 698.46, 783.99, 880, 987.77, 1046.5, 880, 783.99, 698.46, 659.26];
        tuneOver[i] = 0.15 * Math.sin(2 * Math.PI * notes[Math.floor(t / 0.37) % notes.length] * t);
    }
    const loopMix = Float32Array.from(loop, (v, i) => v + tuneOver[i]);
    const given = T.repet({ rate, data: loopMix }, { period: 0.5 }), found = T.repet({ rate, data: loopMix }, {});
    let loopErr = 0;
    for (let i = 0; i < loopMix.length; i++) loopErr += (loopMix[i] - given.repeats.data[i] - given.rest.data[i]) ** 2;
    const lp = dot(given.repeats.data, loop) / pow(loop), lt = dot(given.repeats.data, tuneOver) / pow(tuneOver);
    const rt = dot(given.rest.data, tuneOver) / pow(tuneOver);
    check('separate: REPET puts a loop in what repeats and a changing tune in the rest, adding back',
        10 * Math.log10(loopErr / pow(loopMix)) < -80 && lp > 0.8 && lt < 0.3 && rt > 0.7,
        'repeats: ' + (100 * lp).toFixed(0) + '% of the loop, ' + (100 * lt).toFixed(0) + '% of the tune; rest: ' + (100 * rt).toFixed(0) + '% of the tune');
    const multiple = found.params.period / 0.5;
    check('separate: REPET finds the loop\'s period (or a whole number of them)', Math.abs(multiple - Math.round(multiple)) < 0.05 && multiple >= 1,
        found.params.period.toFixed(3) + ' s');
    let none = '';
    try { T.repet({ rate, data: new Float32Array(rate) }, {}); } catch (e) { none = e.message; }
    check('separate: REPET says so when nothing repeats', /no repeating period/.test(none), none);
}

// ------------------------------------------------------------------ the model's separation (tia-separate-ml.js)

// Everything around SCNet, with stand-in networks (the model itself runs only in the browser): one that hands its input
// back as the drums must give the input less its mean through every path (one segment, two, the reflected ends), one
// that gives nothing must give no drums, and the drums and the rest always add back to the source
{
    const K = ML.SCNET;
    check('separate ML: SCNet.forward\'s padding gives 476 frames for a segment', ML.padLength(K.chunk, K.hop) === 486400 &&
        1 + ML.padLength(K.chunk, K.hop) / K.hop === K.frames, String(ML.padLength(K.chunk, K.hop)));
    const identity = (input) => { const out = new Float32Array(16 * K.bins * K.frames); out.set(input, 0); return Promise.resolve(out); };
    const nothing = () => Promise.resolve(new Float32Array(16 * K.bins * K.frames));
    const tone = (rate, seconds) => {
        const d = new Float32Array(Math.round(rate * seconds));
        let seed = 7;
        for (let i = 0; i < d.length; i++) { seed = (seed * 1103515245 + 12345) >>> 0; d[i] = 0.3 * Math.sin(2 * Math.PI * 220 * i / rate) + 0.1 * (seed / 4294967296 - 0.5) + 0.05; }
        return { rate, data: d };
    };
    const results = [];
    for (const [rate, seconds] of [[44100, 3], [44100, 13], [44100, 20]]) {
        const src = tone(rate, seconds);
        let mean = 0;
        for (const v of src.data) mean += v;
        mean /= src.data.length;
        const r = await ML.demix(src, identity), z = await ML.demix(src, nothing);
        let e = 0, p = 0, sum = 0, zmax = 0;
        for (let i = 0; i < src.data.length; i++) {
            const want = src.data[i] - mean;
            e += (r.drums.data[i] - want) ** 2;
            p += want * want;
            sum += (src.data[i] - r.drums.data[i] - r.rest.data[i]) ** 2;
            zmax = Math.max(zmax, Math.abs(z.drums.data[i]));
        }
        results.push({ seconds, segments: r.segments, db: 10 * Math.log10(e / p), sum: 10 * Math.log10(sum / p + 1e-30), zmax });
    }
    check('separate ML: the harness gives a stand-in\'s drums back exactly: one segment, two, the reflected ends',
        results.every((x) => x.db < -120 && x.sum < -120 && x.zmax === 0) && results.map((x) => x.segments).join() === '1,2,11',
        results.map((x) => x.seconds + ' s: ' + x.segments + ' segments, ' + x.db.toFixed(0) + ' dB').join('; '));
    // a stand-in that puts the input on the bass: the bass comes back, the four stems add back
    const onBass = (input) => { const out = new Float32Array(16 * K.bins * K.frames); out.set(input, 4 * K.bins * K.frames); return Promise.resolve(out); };
    const src4 = tone(44100, 13), four = await ML.demix(src4, onBass);
    let mean4 = 0;
    for (const v of src4.data) mean4 += v;
    mean4 /= src4.data.length;
    let e4 = 0, p4 = 0, s4 = 0, dz = 0;
    for (let i = 0; i < src4.data.length; i++) {
        const want = src4.data[i] - mean4, st = four.stems;
        e4 += (st.bass.data[i] - want) ** 2;
        p4 += want * want;
        s4 += (src4.data[i] - st.drums.data[i] - st.bass.data[i] - st.vocals.data[i] - st.other.data[i]) ** 2;
        dz = Math.max(dz, Math.abs(st.drums.data[i]), Math.abs(st.vocals.data[i]));
    }
    check('separate ML: four stems: a stand-in\'s bass comes back, the four adding back', 10 * Math.log10(e4 / p4) < -120 &&
        10 * Math.log10(s4 / p4 + 1e-30) < -120 && dz === 0 && four.stems.drums.data === four.drums.data,
        (10 * Math.log10(e4 / p4)).toFixed(0) + ' dB');
    const other = await ML.demix(tone(22050, 2), identity);
    check('separate ML: another rate comes back at its own rate, the parts adding back', other.drums.rate === 22050 &&
        other.drums.data.length === 44100 && other.rest.data.every((v, i) => Math.abs(other.drums.data[i] + v - tone(22050, 2).data[i]) < 1e-6));
    // less overlap: the stand-in's drums still come back exactly, in half or a quarter of the segments
    const src6 = tone(44100, 40);
    let mean6 = 0;
    for (const v of src6.data) mean6 += v;
    mean6 /= src6.data.length;
    const overlaps = [];
    for (const overlap of [4, 2, 1]) {
        const r = await ML.demix(src6, identity, null, { overlap });
        let e = 0, p = 0;
        for (let i = 0; i < src6.data.length; i++) { const want = src6.data[i] - mean6; e += (r.drums.data[i] - want) ** 2; p += want * want; }
        overlaps.push({ overlap, used: r.overlap, segments: r.segments, count: ML.segmentCount(src6.data.length, 44100, overlap), db: 10 * Math.log10(e / p) });
    }
    let badOverlap = '';
    try { await ML.demix(src6, identity, null, { overlap: 3 }); } catch (e) { badOverlap = e.message; }
    check('separate ML: half and no overlap give a stand-in\'s drums back exactly, in half and a quarter of the segments',
        overlaps.every((x) => x.db < -120 && x.count === x.segments && x.used === x.overlap) && overlaps.map((x) => x.segments).join() === '18,9,4' &&
        /overlap must be/.test(badOverlap), overlaps.map((x) => x.overlap + ': ' + x.segments + ' segments, ' + x.db.toFixed(0) + ' dB').join('; '));
    // 11-16.5 s takes as few segments at the standard (its ends aren't reflected out), so it runs that
    const short = await ML.demix(tone(44100, 13), identity, null, { overlap: 1 });
    check('separate ML: a source too short for less overlap to save a segment runs the standard',
        short.overlap === 4 && short.segments === 2 && ML.overlapFor(16 * 44100, 44100, 2) === 4 && ML.overlapFor(16 * 44100, 44100, 1) === 1 &&
        ML.overlapFor(40 * 44100, 44100, 2) === 2, 'overlap ' + short.overlap + ', ' + short.segments + ' segments');
}

const synthPlayer = fs.existsSync(args.synthPlayer) ? new Uint8Array(fs.readFileSync(args.synthPlayer)) : null;
if (!synthPlayer) console.log('WARN ' + path.relative(ROOT, args.synthPlayer) + ' is missing (make build-a26-demos): skipping the synth player tests');

if (synthPlayer) {
    const info = S.parsePlayer(synthPlayer);
    check('synth player: header', info.name === 'samsynth' && info.perBank === 3072 && info.table === -1, JSON.stringify(info));
    const conv = S.synthConversion(randomUpdates(900, 2), { units: 4 });
    const b = S.buildRom(conv, synthPlayer);
    check('synth player: build F8 with the count', b.cart === 'F8' && b.kernel === 'KS' && b.rom[info.fields.kernel] === 7 &&
        b.rom[info.fields.countLo] === (900 & 255) && b.rom[4096 + info.fields.countHi] === 900 >> 8 && b.rom[4096] === conv.bytes[3072]);
    const fine = S.buildRom(S.synthConversion(randomUpdates(20, 2, true), { units: 8, fine: true }), synthPlayer);
    check('synth player: finer pitch plays in KF', fine.kernel === 'KF' && fine.rom[info.fields.kernel] === 8);
    let refused = '';
    try { S.synthConversion(new Uint8Array(4), { units: 7, fine: true }); } catch (e) { refused = e.message; }
    check('synth player: KF refuses an update every 7 pairs', /every 8 to 255/.test(refused), refused);
    let threw = '';
    try { S.buildRom(conv, player || codecPlayer); } catch (e) { threw = e.message; }
    check('synth player: the other players refuse a synth conversion', /plays in the samsynth player/.test(threw), threw);
}

async function synthTrip(name, conv, options) {
    if (!synthPlayer || !selected('stellerator: ' + name)) return;
    const built = S.buildRom(conv, synthPlayer, options);
    const cap = await captureAudio({ rom: built.rom, samples: S.captureLength(conv, built), cartridgeType: built.cartridgeType,
        tvMode: conv.params.tv, cpu: (options && options.cpu) || 'cycle' });
    const r = S.analyzeCapture(cap.samples, conv, built);
    check('stellerator: ' + name, r.ok, built.cart + ' ' + built.kernel + '\n     ' + r.report.join('\n     '));
}

if (synthPlayer) {
    await synthTrip('KS, once a frame, 4K', S.synthConversion(randomUpdates(60, 3), { units: 131 }));
    await synthTrip('KS, every 2 pairs, F6 across all banks', S.synthConversion(randomUpdates(3000, 4), { units: 2 }));
    await synthTrip('KS, fractions ignored', S.synthConversion(randomUpdates(200, 14, true), { units: 5 }));
    await synthTrip('KS, PAL', S.synthConversion(randomUpdates(300, 5), { units: 7, tv: 'pal' }));
    await synthTrip('KS, instruction CPU', S.synthConversion(randomUpdates(300, 6), { units: 3 }), { cpu: 'instruction' });
    await synthTrip('KS, a resynthesized tune', R.resynthesize(tune(), { units: 32, fine: false }));
    await synthTrip('KF, a resynthesized tune', R.resynthesize(tune(), { units: 32 }));
    await synthTrip('KF, a melody with its octave above', R.resynthesize(organTune(), { style: 'melody', units: 32, second: 'up' }));
    for (const [fu, extra] of [[1, 0], [1, 37], [2, 1], [3, 64]]) {
        await synthTrip('stress synth, ' + fu + '-pair frames, +' + extra,
            S.synthConversion(randomUpdates(768 + 64 + extra, 7 + fu), { units: 2 }), { cart: 'F6', frameUnits: fu });
    }
    // KF, finer pitch: fractions in every update
    await synthTrip('KF, once a frame, 4K', S.synthConversion(randomUpdates(60, 21, true), { units: 131, fine: true }));
    await synthTrip('KF, every 8 pairs, F6 across all banks', S.synthConversion(randomUpdates(3000, 22, true), { units: 8, fine: true }));
    await synthTrip('KF, PAL', S.synthConversion(randomUpdates(200, 23, true), { units: 11, tv: 'pal', fine: true }));
    await synthTrip('KF, instruction CPU', S.synthConversion(randomUpdates(200, 24, true), { units: 9, fine: true }), { cpu: 'instruction' });
    for (const [fu, extra] of [[1, 0], [1, 37], [2, 1], [3, 64]]) {
        await synthTrip('stress KF, ' + fu + '-pair frames, +' + extra,
            S.synthConversion(randomUpdates(768 + 64 + extra, 27 + fu, true), { units: 8, fine: true }), { cart: 'F6', frameUnits: fu });
    }
}

const mixPlayer = fs.existsSync(args.mixPlayer) ? new Uint8Array(fs.readFileSync(args.mixPlayer)) : null;
if (!mixPlayer) console.log('WARN ' + path.relative(ROOT, args.mixPlayer) + ' is missing (make build-a26-demos): skipping the mixed player tests');

if (mixPlayer) {
    const info = S.parsePlayer(mixPlayer);
    check('mixed player: header', info.name === 'sammix' && info.perBank === 3328 && info.table === -1, JSON.stringify(info));
    const conv = randomMix(1400, 6, 2), b = S.buildRom(conv, mixPlayer);
    check('mixed player: build F6 with the count', b.cart === 'F6' && b.kernel === 'KM' && b.rom[info.fields.kernel] === 9 &&
        b.rom[info.fields.units] === 6 && b.rom[info.fields.countLo] === (1400 & 255) && b.rom[4096 + info.fields.countHi] === 1400 >> 8 &&
        b.rom[4096] === conv.bytes[3328], b.cart + ' ' + b.data);
    let threw = '';
    try { S.buildRom(conv, synthPlayer || player); } catch (e) { threw = e.message; }
    check('mixed player: the other players refuse a mixed conversion', /plays in the sammix player/.test(threw), threw);
}

async function mixTrip(name, conv, options) {
    if (!mixPlayer || !selected('stellerator: ' + name)) return;
    const built = S.buildRom(conv, mixPlayer, options);
    const cap = await captureAudio({ rom: built.rom, samples: S.captureLength(conv, built), cartridgeType: built.cartridgeType,
        tvMode: conv.params.tv, cpu: (options && options.cpu) || 'cycle' });
    const r = S.analyzeCapture(cap.samples, conv, built);
    check('stellerator: ' + name, r.ok, built.cart + ' ' + built.kernel + '\n     ' + r.report.join('\n     '));
}

if (mixPlayer) {
    await mixTrip('KM, every 4 pairs, 4K', randomMix(50, 4, 31));
    await mixTrip('KM, every 32 pairs, F8', randomMix(300, 32, 32));
    await mixTrip('KM, every 6 pairs, F6 across all banks', randomMix(2300, 6, 33));
    await mixTrip('KM, about once a frame, PAL', randomMix(20, 130, 34, 'pal'));
    await mixTrip('KM, instruction CPU', randomMix(300, 10, 35), { cpu: 'instruction' });
    {
        // (2.5 s: at 4,400 bytes a second, 4 s is more than an F6 holds)
        const { drums, organ } = drumsAndOrgan(), cut = (x) => ({ rate: x.rate, data: x.data.subarray(0, Math.round(2.5 * x.rate)) });
        await mixTrip('KM, drums resynthesized and an organ sampled', R.mix(cut(drums), cut(organ), { style: 'drums', units: 32, compress: 2 }));
    }
    // every step's read meets a page or a bank change somewhere in these, and with 1-pair frames the frame's slow path
    for (const [fu, units, n] of [[1, 4, 2300], [1, 6, 1700], [2, 8, 2000], [3, 12, 1190], [1, 254, 52]]) {
        await mixTrip('stress mixed, ' + fu + '-pair frames, every ' + units + ' pairs', randomMix(n, units, 40 + fu + units), { cart: 'F6', frameUnits: fu });
    }
}

async function roundTrip(name, source, params, options) {
    const template = S.playerFor(params) === 'samcodec' ? codecPlayer : player;
    if (!template || !selected('stellerator: ' + name)) return;
    const conv = S.convert(source, params);
    const built = S.buildRom(conv, template, options);
    const cap = await captureAudio({ rom: built.rom, samples: S.captureLength(conv, built), cartridgeType: built.cartridgeType,
        tvMode: params.tv || 'ntsc', cpu: (options && options.cpu) || 'cycle' });
    const r = S.analyzeCapture(cap.samples, conv, built);
    check('stellerator: ' + name, r.ok, built.cart + ' ' + built.kernel + '\n     ' + r.report.join('\n     '));
    return { conv, built, cap, r };
}

if (player) {
    const sweep = (sec) => chirp(44100, sec, 100, 5000, 0.8);
    await roundTrip('K1N, 1 line, nibbles, 4K', sweep(0.3), { lines: 1 });
    await roundTrip('K1B, 1 line, two channels, F8', sweep(0.3), { lines: 1, channels: 2 });
    await roundTrip('KNN, 2 lines, nibbles, F6 across all banks', chirp(44100, 3.3, 100, 3000, 0.8), { lines: 2 });
    await roundTrip('KNB, 4 lines, bytes', sweep(0.5), { lines: 4, packing: 'byte' });
    await roundTrip('KNB, 8 lines, two channels', sweep(0.5), { lines: 8, channels: 2 });
    await roundTrip('PAL, 2 lines, odd length', sine(22050, 0.2501, 440, 0.8), { lines: 2, tv: 'pal' });
    await roundTrip('instruction CPU', sweep(0.3), { lines: 1, channels: 2 }, { cpu: 'instruction' });
    await roundTrip('boost, 2 lines', sweep(0.3), { lines: 2, boost: true });
    await roundTrip('K2N, two writes a line, F8', chirp(44100, 0.3, 100, 12000, 0.8), { lines: 0.5 });
    await roundTrip('K2N, F6 across all banks, bytes repacked', chirp(44100, 0.84, 100, 12000, 0.8), { lines: 0.5, packing: 'byte' });
    // short frames: the frame's slow path meets the others
    for (const params of [{ lines: 0.5 }, { lines: 1 }, { lines: 1, channels: 2 }, { lines: 2 }, { lines: 2, packing: 'byte' },
        { lines: 8, channels: 2 }]) {
        const bytes = params.channels === 2 || params.packing === 'byte';
        // 1-pair frames take the frame's slow path on every A line, so it meets all the others
        for (const [fu, extra] of [[1, 0], [1, 37], [2, 1], [3, 256]]) {
            const writes = (3328 + 512 + extra) * (bytes ? 1 : 2) + (extra % 2);
            await roundTrip('stress ' + JSON.stringify(params) + ', ' + fu + '-pair frames, +' + extra,
                { rate: 15720 / params.lines, data: noise(15720 / params.lines, writes / (15720 / params.lines), 0.9).data },
                Object.assign({ filter: false }, params), { cart: 'F6', frameUnits: fu });
        }
    }
}

if (codecPlayer) {
    const sweep = (sec) => chirp(44100, sec, 100, 3500, 0.8);
    await roundTrip('KC2, ADPCM, 2 lines, 4K', sweep(0.4), { lines: 2, codec: 'adpcm2' });
    await roundTrip('KC2, ADPCM, 4 lines, F8', sweep(1.7), { lines: 4, codec: 'adpcm2' });
    await roundTrip('KC2, ADPCM, 8 lines, PAL, hardware clock', sweep(0.5), { lines: 8, codec: 'adpcm2', tv: 'pal', clock: 'hardware' });
    await roundTrip('KC2, ADPCM, instruction CPU', sweep(0.4), { lines: 2, codec: 'adpcm2' }, { cpu: 'instruction' });
    await roundTrip('KC2, ADPCM, F6 across all banks', chirp(44100, 6.2, 100, 3000, 0.8), { lines: 2, codec: 'adpcm2' });
    await roundTrip('KC1, delta, 2 lines, 4K', sweep(0.5), { lines: 2, codec: 'delta1' });
    await roundTrip('KC1, delta, 8 lines, PAL, hardware clock', sweep(0.5), { lines: 8, codec: 'delta1', tv: 'pal', clock: 'hardware' });
    await roundTrip('KC1, delta, instruction CPU', sweep(0.4), { lines: 2, codec: 'delta1' }, { cpu: 'instruction' });
    await roundTrip('KC1, delta, F6 across all banks', chirp(22050, 12.4, 100, 3000, 0.8), { lines: 2, codec: 'delta1' });
    for (const [codec, perByte] of [['adpcm2', 4], ['delta1', 8]]) {
        for (const lines of [2, 4]) {
            for (const [fu, extra] of [[1, 0], [1, 37], [2, 1], [3, 256]]) {
                const writes = (3072 + 512 + extra) * perByte;
                const rate = 15720 / lines;
                await roundTrip('stress ' + (codec === 'adpcm2' ? 'ADPCM' : 'delta') + ', ' + lines + ' lines, ' + fu +
                    '-pair frames, +' + extra, { rate, data: noise(rate, writes / rate, 0.9).data },
                    { lines, codec, filter: false }, { cart: 'F6', frameUnits: fu });
            }
        }
    }
}

for (const [label, template, params] of [['loop', player, { lines: 2 }], ['loop, ADPCM', codecPlayer, { lines: 2, codec: 'adpcm2' }],
    ['loop, delta', codecPlayer, { lines: 2, codec: 'delta1' }],
    ['loop, synth', synthPlayer, null], ['loop, mixed', mixPlayer, 'mixed']]) {
    // looping: the sample comes round again, after its silence
    if (!template) continue;
    const looped = params === 'mixed' ? randomMix(20, 10, 9) : params ? S.convert(sine(22050, 0.1, 440, 0.8), params) :
        S.synthConversion(randomUpdates(20, 9), { units: 10 });
    const lb = S.buildRom(looped, template, { loop: true });
    if (selected('stellerator: ' + label)) {
        const once = S.render(looped).data;
        const cap = await captureAudio({ rom: lb.rom, samples: S.captureLength(looped, lb) * 2, cartridgeType: lb.cartridgeType });
        const first = S.analyzeCapture(cap.samples, looped, lb, { after: 0 });
        let again = -1;
        for (let at = first.start + once.length; at < cap.samples.length - once.length && again < 0; at++) {
            let k = 0;
            while (k < once.length && cap.samples[at + k] === once[k]) k++;
            if (k === once.length) again = at;
        }
        const gapSamples = again - first.start - once.length;
        check('stellerator: ' + label, first.mismatches === 0 && again > 0 && gapSamples >= 4 * 60 && gapSamples < 4 * 64,
            'again at ' + again + ', ' + gapSamples + ' samples after the end');
    }
}

// ------------------------------------------------------------------ goldens

const CASES = [
    { name: 'sine440_2line', source: () => sine(22050, 0.25, 440, 0.8), params: { lines: 2 } },
    { name: 'sine440_1line_2ch', source: () => sine(22050, 0.25, 440, 0.8), params: { lines: 1, channels: 2 } },
    { name: 'chirp_1line_shape2', source: () => chirp(44100, 0.25, 100, 6000, 0.9), params: { lines: 1, dither: 'shape2' } },
    { name: 'chirp_2line_boost', source: () => chirp(44100, 0.25, 100, 6000, 0.9), params: { lines: 2, boost: true } },
    { name: 'chirp_2line_bitcrush', source: () => chirp(44100, 0.25, 100, 6000, 0.9), params: { lines: 2, filter: false, dither: 'none' } },
    { name: 'noise_4line_2ch_linear_drive', source: () => noise(16000, 0.1, 0.5), params: { lines: 4, channels: 2, table: 'linear', drive: 6 } },
    { name: 'sine1k_halfline_2ch_pal_hw', source: () => sine(48000, 0.1, 1000, 0.5), params: { lines: 0.5, channels: 2, tv: 'pal', clock: 'hardware' } },
    { name: 'chirp_2line_adpcm2', source: () => chirp(44100, 0.25, 100, 6000, 0.9), params: { lines: 2, codec: 'adpcm2' } },
    { name: 'noise_4line_adpcm2_pal_linear', source: () => noise(16000, 0.1, 0.5), params: { lines: 4, codec: 'adpcm2', tv: 'pal', table: 'linear' } },
    { name: 'chirp_2line_delta1', source: () => chirp(44100, 0.25, 100, 6000, 0.9), params: { lines: 2, codec: 'delta1' } },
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

const SYNTH_CASES = [
    { name: 'resynth_tune_frame', source: tune, params: { units: 131 } },
    { name: 'resynth_chirp_32_onechannel', source: () => chirp(44100, 1, 100, 4000, 0.8), params: { units: 32, channels: 1, change: 0.5 } },
    { name: 'resynth_melody_organ', source: organTune, params: { style: 'melody', units: 131, second: 'down', compress: 2 } },
    { name: 'resynth_melody_organ_top', source: organTune, params: { style: 'melody', units: 32, voice: 'top' } },
    { name: 'resynth_lead_sound', source: () => leadMix(2, 11), params: { units: 32, tracker: 'lead' } },
    { name: 'resynth_lead_melody', source: () => leadMix(2, 11), params: { style: 'melody', units: 32, tracker: 'lead' } },
    { name: 'resynth_drums', source: () => drumLoop(2), params: { style: 'drums', units: 32, compress: 2 } }
];

// mixed: [tones, sample] for R.mix
const MIX_CASES = [
    { name: 'mix_drums_organ', sources: () => { const d = drumsAndOrgan(); return [d.drums, d.organ]; }, params: { style: 'drums', units: 32, compress: 2 } },
    { name: 'mix_organ_melody_drums', sources: () => { const d = drumsAndOrgan(); return [d.organ, d.drums]; },
        params: { style: 'melody', units: 130, dither: 'diffuse', tv: 'ntsc' } }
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

function summarizeSynth(conv) {
    const m = conv.metrics;
    return {
        version: S.VERSION,
        params: conv.params,
        updates: conv.count,
        rate: round(conv.rate),
        bytes: m.bytes,
        seconds: round(m.seconds),
        distance: round(m.lsd),
        sha256: crypto.createHash('sha256').update(conv.bytes).digest('hex'),
        head: Buffer.from(conv.bytes.subarray(0, 24)).toString('hex')
    };
}

function summarizeMix(conv) {
    const m = conv.metrics;
    return {
        version: S.VERSION,
        params: conv.params,
        updates: conv.count,
        values: m.values,
        rate: round(conv.rate),
        bytes: m.bytes,
        seconds: round(m.seconds),
        distance: round(m.lsd),
        toneDistance: round(m.toneLsd),
        sampleSnr: round(m.sampleSnr),
        balance: round(m.balance),
        clipped: m.clipped,
        sha256: crypto.createHash('sha256').update(conv.bytes).digest('hex'),
        head: Buffer.from(conv.bytes.subarray(0, 24)).toString('hex')
    };
}

for (const c of CASES.concat(SYNTH_CASES, MIX_CASES)) {
    const name = 'golden: ' + c.name;
    if (!selected(name) && !selected(c.name)) continue;
    const synth = SYNTH_CASES.indexOf(c) >= 0, mixed = MIX_CASES.indexOf(c) >= 0;
    const got = mixed ? summarizeMix(R.mix(...c.sources(), c.params)) : synth ? summarizeSynth(R.resynthesize(c.source(), c.params)) :
        summarize(S.convert(c.source(), c.params));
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

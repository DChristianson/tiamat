#!/usr/bin/env node
// Tests for the TIA calibration ROM and its analysis (site/js/tia-calibrate.js).
//
//   node scripts/run_tia_calibrate_tests.mjs [--rom build/a26_demos/calibrate_NTSC.a26] [--wav out.wav]
//
// 1. The analysis on synthetic captures rendered from the ROM's stream: it must find the sample
//    points and levels it was given, and notice a capture that differs.
// 2. The ROM in Stellerator's emulation worker (js/stellerator.js, run headless by
//    stellerator_node.mjs), on both of its CPU models: the capture must match the model exactly,
//    with the sample points Stellerator is known to use. --wav saves that capture.
//
// Exit status is nonzero on any failure.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureAudio } from './stellerator_node.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const C = require(path.join(ROOT, 'site/js/tia-calibrate.js'));

const args = { rom: path.join(ROOT, 'build/a26_demos/calibrate_NTSC.a26'), wav: null };
for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--rom') args.rom = process.argv[++i];
    else if (process.argv[i] === '--wav') args.wav = process.argv[++i];
    else { console.error('unknown argument ' + process.argv[i]); process.exit(2); }
}

let failures = 0, passes = 0;
function check(name, ok, detail) {
    if (ok) { passes++; console.log('PASS ' + name); }
    else { failures++; console.log('FAIL ' + name + (detail ? '\n     ' + detail : '')); }
}

if (!fs.existsSync(args.rom)) {
    console.error(args.rom + ' is missing: run make build-a26-demos');
    process.exit(2);
}
const rom = new Uint8Array(fs.readFileSync(args.rom));
const parsed = C.parseRom(rom);
const steps = C.expand(parsed);

// ------------------------------------------------------------------ the stream

check('stream: probe parameters', parsed.probe.firstCycle === 10 && parsed.probe.steps === 56 &&
    parsed.probe.repeat === 4 && parsed.probe.value === 15, JSON.stringify(parsed.probe));
check('stream: ends', parsed.records[parsed.records.length - 1].kind === 'end');
const sums = new Set(steps.filter((s) => s.probeCycle === undefined).map((s) => s.v0 + s.v1));
check('stream: every level 0-30', sums.size === 31, [...sums].sort((a, b) => a - b).join(' '));
check('stream: fits a capture', steps.length * C.SAMPLES_PER_STEP < 31440 * 3, steps.length + ' steps');

// ------------------------------------------------------------------ synthetic captures

function synthetic(lead, options) {
    const body = C.render(parsed, options);
    const out = new Float32Array(lead + body.length + 1000);
    out.set(body, lead);
    return out;
}

{
    const report = C.analyze(synthetic(534), parsed);
    check('synthetic: Stellerator model', report.ok && report.offset === 534 &&
        report.thresholds[0] === 12 && report.thresholds[1] === 49, C.formatReport(report).join('\n     '));
}
{
    const report = C.analyze(synthetic(777, { thresholds: [20, 60] }), parsed);
    check('synthetic: other sample points', report.ok && report.offset === 777 &&
        report.thresholds[0] === 20 && report.thresholds[1] === 60, C.formatReport(report).join('\n     '));
}
{
    // a linear mix, as js7800 has: the levels are off, so the exact comparison fails
    const linear = (v0, v1) => (v0 + v1) / 30;
    const report = C.analyze(synthetic(500, { levels: linear }), parsed);
    check('synthetic: a linear mix is noticed', !report.ok && report.levels.sum.maxDev > 0.1 &&
        report.comparison.mismatches > 0, C.formatReport(report).join('\n     '));
    const matched = C.analyze(synthetic(500, { levels: linear }), parsed, { levels: linear });
    check('synthetic: a linear mix, given', matched.ok, C.formatReport(matched).join('\n     '));
}
{
    const capture = synthetic(600);
    capture[600 + 4000] += 0.01;
    const report = C.analyze(capture, parsed);
    check('synthetic: one bad sample is noticed', !report.ok && report.comparison.mismatches === 1 &&
        report.comparison.firstMismatch === 4000, C.formatReport(report).join('\n     '));
}
{
    const full = synthetic(600);
    const report = C.analyze(full.subarray(0, 20000), parsed);
    check('synthetic: a short capture is not a pass', !report.ok, C.formatReport(report).join('\n     '));
}
{
    const wav = C.wavFloat32(new Float32Array([0, 0.5, 1]), 31440);
    const dv = new DataView(wav.buffer);
    check('wav: header and data', wav.length === 56 && dv.getUint16(20, true) === 3 &&
        dv.getUint32(24, true) === 31440 && dv.getFloat32(48, true) === 0.5);
}

// ------------------------------------------------------------------ Stellerator

const length = steps.length * C.SAMPLES_PER_STEP + 31440 / 2; // and half a second of lead
for (const cpu of ['cycle', 'instruction']) {
    let report, capture;
    try {
        capture = await captureAudio({ rom, samples: length, cpu });
        report = C.analyze(capture.samples, parsed, { sampleRate: capture.sampleRate });
    } catch (e) {
        check('stellerator (' + cpu + '): runs', false, e && e.stack || String(e));
        continue;
    }
    check('stellerator (' + cpu + '): sample rate', capture.sampleRate === 31440, String(capture.sampleRate));
    check('stellerator (' + cpu + '): capture matches the model', report.ok, C.formatReport(report).join('\n     '));
    check('stellerator (' + cpu + '): sample points', report.thresholds && report.thresholds[0] === C.STELLERATOR_THRESHOLDS[0] &&
        report.thresholds[1] === C.STELLERATOR_THRESHOLDS[1], JSON.stringify(report.thresholds));
    check('stellerator (' + cpu + '): line 1 on the even samples', report.linePhase === 0, String(report.linePhase));
    if (cpu === 'cycle') {
        console.log('     ' + C.formatReport(report).join('\n     '));
        if (args.wav) {
            fs.writeFileSync(args.wav, C.wavFloat32(capture.samples, capture.sampleRate));
            console.log('     wrote ' + args.wav);
        }
    }
}

console.log((failures ? 'FAILED' : 'OK') + ': ' + passes + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);

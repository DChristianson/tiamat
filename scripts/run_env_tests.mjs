#!/usr/bin/env node
// The 6502 envelope events and step against the C (make test-env).
//
//   node scripts/run_env_tests.mjs --rom build/envtest/envtest.a26 --levels build/envtest/levels.json
//
// envtest.a26 (src/a26_demos/envtest.s) runs src/a78/envelope_event.inc and envelope_step.inc on a
// script of events made by the host's C code (envelope_test --envtest), and plays each frame's level
// as a constant on channel 0, or 15 from any event after which its state differs from the C's. This runs it in Stellerator's emulation worker, headless
// (stellerator_node.mjs), reads one level a frame out of the audio, and compares them with the
// levels the C step gave (levels.json), on both of Stellerator's CPU models.
//
// The audio: LEAD_FRAMES of silence, a ladder of the levels 1..15 (one a frame), the script, then
// silence. The ladder gives the frame's length (where each level starts) and each level's sample
// value, so nothing here depends on the TIA's mixing.
//
// Exit status is nonzero on any failure.

import fs from 'node:fs';
import { captureAudio } from './stellerator_node.mjs';

const LEAD_FRAMES = 30; // envtest.s

const args = { rom: 'build/envtest/envtest.a26', levels: 'build/envtest/levels.json' };
for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--rom') args.rom = process.argv[++i];
    else if (process.argv[i] === '--levels') args.levels = process.argv[++i];
    else { console.error('unknown argument ' + process.argv[i]); process.exit(2); }
}
for (const f of [args.rom, args.levels]) {
    if (!fs.existsSync(f)) { console.error(f + ' is missing: run make test-env'); process.exit(2); }
}

const rom = new Uint8Array(fs.readFileSync(args.rom));
const expected = JSON.parse(fs.readFileSync(args.levels, 'utf8')).levels;

let failures = 0, passes = 0;
function check(name, ok, detail) {
    if (ok) { passes++; console.log('PASS ' + name); }
    else { failures++; console.log('FAIL ' + name + (detail ? '\n     ' + detail : '')); }
}

// Levels from a capture: find the ladder's first two steps (silence to level 1, then 2), which
// give the frame's length, then read the middle of every frame from there.
function readLevels(samples, frames) {
    const quiet = samples[0];
    let t1 = 1;
    while (t1 < samples.length && samples[t1] === quiet) t1++;
    let t2 = t1 + 1;
    while (t2 < samples.length && samples[t2] === samples[t1]) t2++;
    const period = t2 - t1;
    const at = (frame) => samples[t1 + Math.floor((frame + 0.5) * period)];
    // the ladder: frame 0 is level 1
    const value = [quiet];
    for (let level = 1; level <= 15; level++) value.push(at(level - 1));
    const levels = [];
    for (let f = 0; f < frames; f++) {
        const v = at(15 + f);
        let best = 0;
        for (let level = 1; level <= 15; level++) {
            if (Math.abs(value[level] - v) < Math.abs(value[best] - v)) best = level;
        }
        levels.push({ level: best, exact: value[best] === v });
    }
    return { period, start: t1, value, levels };
}

for (const cpu of ['cycle', 'instruction']) {
    const name = 'stellerator (' + cpu + ')';
    // enough for the lead, the ladder, the script and a few frames after, at 262 lines a frame
    const frames = LEAD_FRAMES + 15 + expected.length + 10;
    let capture;
    try {
        capture = await captureAudio({ rom, samples: frames * 524 + 2000, cpu });
    } catch (e) {
        check(name + ': runs', false, e.message);
        continue;
    }
    const { period, start, value, levels } = readLevels(capture.samples, expected.length);
    check(name + ': a frame is 262 lines', period === 524, 'period ' + period + ' samples');
    check(name + ': the lead is silent', start > (LEAD_FRAMES - 2) * period, 'the ladder starts at ' + start);
    const rising = value.every((v, i) => i === 0 || v > value[i - 1]);
    check(name + ': the ladder rises', rising, value.map((v) => v.toFixed(4)).join(' '));
    const inexact = levels.filter((l) => !l.exact).length;
    check(name + ': every frame is one level', inexact === 0, inexact + ' frames between levels');
    const mismatches = [];
    for (let f = 0; f < expected.length; f++) {
        if (levels[f].level !== expected[f]) mismatches.push(f);
    }
    const show = (f) => 'frame ' + f + ': 6502 ' + levels[f].level + ', C ' + expected[f] +
        '  (C ' + expected.slice(Math.max(0, f - 4), f + 5).join(' ') +
        ' | 6502 ' + levels.slice(Math.max(0, f - 4), f + 5).map((l) => l.level).join(' ') + ')';
    check(name + ': ' + expected.length + ' frames match the C', mismatches.length === 0,
        mismatches.length + ' differ; ' + mismatches.slice(0, 5).map(show).join('\n     '));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
// Tests for the ABC <-> TIAMAT translator (site/js/tiamat-abc.js).
//
//   node scripts/run_abc_tests.mjs --binary build/<host>/tiamat_test [--only GLOB] [--update]
//
// Three kinds of test:
//
// 1. ABC cases: every test/abc/<folder>/.../<case>.abc (folders other than tmt2abc). A case may have a
//    <case>.opts.json with {"options": {...}} for abcToTiamat. Goldens next to it:
//      <case>.tmt     ABC -> TIAMAT
//      <case>.rt.abc  TIAMAT -> ABC (the round trip)
//      <case>.warn    the warnings of both directions
//    Checks: the goldens; the compiler oracle (tiamat_test plays the .tmt and its notes and onsets
//    must match the events the translator derived from the ABC); the JS evaluator gives the same
//    events; the estimated size matches the compiler's; the round trip ABC has the same events as
//    the original; TIAMAT -> ABC -> TIAMAT gives the .tmt back (fixed point); and abcjs (js/, vendored)
//    reads the same notes from the ABC, in the same order. A check that does not hold for a case is
//    turned off in its .opts.json: {"expect": {"fixedPoint": false, "abcjs": false, "reason": "..."}}.
// 2. TIAMAT -> ABC: the programs listed in test/abc/tmt2abc/programs.txt, with goldens
//    test/abc/tmt2abc/<name>.abc and .warn. Checks: the goldens, the evaluator against tiamat_test,
//    that the ABC translates back to the same events, and that abcjs reads the same notes from it.
// 3. Evaluator: every program and section in test/tmt is evaluated in JS and compared with the
//    playback log in its golden file in test/golden.
//
// Exit status is nonzero on any failure. --update rewrites the text goldens of failing cases.

import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = require(path.join(ROOT, 'site/js/tiamat-abc.js'));
// abcjs (vendored, MIT): an independent reading of the ABC, for the pitch check
const ABCJS = require(path.join(ROOT, 'js/abcjs-basic-min.js'));

// ------------------------------------------------------------------ args

const args = { binary: null, abcDir: 'test/abc', tmtDir: 'test/tmt', goldenDir: 'test/golden',
    outputDir: 'test/output/abc', only: null, update: false, verbose: false };
for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    const next = () => process.argv[++i];
    if (a === '--binary') args.binary = next();
    else if (a === '--abc-dir') args.abcDir = next();
    else if (a === '--tmt-dir') args.tmtDir = next();
    else if (a === '--golden-dir') args.goldenDir = next();
    else if (a === '--output-dir') args.outputDir = next();
    else if (a === '--only') args.only = next();
    else if (a === '--update') args.update = true;
    else if (a === '-v' || a === '--verbose') args.verbose = true;
    else { console.error('unknown argument ' + a); process.exit(2); }
}
if (!args.binary) { console.error('--binary is required'); process.exit(2); }
const abs = (p) => path.resolve(ROOT, p);

function globToRe(g) {
    return new RegExp('^' + g.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
}
const onlyRe = args.only ? globToRe(args.only) : null;
const selected = (name) => !onlyRe || onlyRe.test(name);

const color = process.stdout.isTTY;
const paint = (c, s) => (color ? `\x1b[${c}m${s}\x1b[0m` : s);

// ------------------------------------------------------------------ tiamat_test

const NOTE_INDEX = { c: 0, 'c#': 1, d: 2, 'd#': 3, e: 4, f: 5, 'f#': 6, g: 7, 'g#': 8, a: 9, 'a#': 10, b: 11 };

function noteCodeFromLog(name) {
    if (name === '---') return 0;
    const s = /^S0(\d)$/.exec(name);
    if (s) return 84 + +s[1];
    const m = /^([a-g]#?)(\d)$/.exec(name);
    if (!m) return null;
    return 1 + (+m[2] - 1) * 12 + NOTE_INDEX[m[1]];
}

// playback log -> {channels: [[{frame, code}]], end, bytes, error}
function parsePlayback(output) {
    const res = { channels: [[], []], end: null, bytes: null, error: null, present: [true, true] };
    const size = /Compiled output \((\d+) bytes\)/.exec(output);
    if (size) res.bytes = +size[1];
    const err = /^.*error.*$/im.exec(output.split('Compiled output')[0] || '');
    if (!size && err) res.error = err[0];
    for (const line of output.split('\n')) {
        const q = /^Channel (\d) queue_offset: (-?\d+)/.exec(line);
        if (q) { res.present[+q[1]] = +q[2] >= 0; continue; }
        const m = /^(\d+): Ch(\d): +(\S+)/.exec(line);
        if (m) {
            const code = noteCodeFromLog(m[3]);
            res.channels[+m[2]].push({ frame: +m[1], code });
            continue;
        }
        const e = /^(\d+): END/.exec(line);
        if (e) res.end = +e[1];
    }
    res.channels = res.channels.map((list, i) => (res.present[i] ? list : []));
    return res;
}

function runBinary(source, frames) {
    const p = spawnSync(abs(args.binary), ['-n', String(frames), '-'], { input: source, encoding: 'utf8', timeout: 20000 });
    if (p.error) throw p.error;
    return { status: p.status, output: p.stdout + p.stderr };
}

// merge rests; [{frame, code}] -> [{frame, code}]
function mergeRests(list) {
    const out = [];
    for (const e of list) {
        const last = out[out.length - 1];
        if (last && last.code === 0 && e.code === 0) continue;
        out.push({ frame: e.frame, code: e.code });
    }
    // a trailing rest is silence
    while (out.length && out[out.length - 1].code === 0) out.pop();
    return out;
}

// compare onsets: within 1 frame plus 0.5% of the time
function compareFrames(expected, actual, limitFrame) {
    const exp = limitFrame === undefined ? expected : expected.filter((e) => e.frame < limitFrame - 1);
    const act = limitFrame === undefined ? actual : actual.filter((e) => e.frame < limitFrame - 1);
    const n = Math.min(exp.length, act.length);
    for (let i = 0; i < n; i++) {
        const tol = 1 + 0.005 * exp[i].frame;
        if (exp[i].code !== act[i].code) return `event ${i}: expected ${T.noteName(exp[i].code)} at frame ${exp[i].frame.toFixed(1)}, got ${T.noteName(act[i].code)} at ${act[i].frame}`;
        if (Math.abs(exp[i].frame - act[i].frame) > tol) return `event ${i} (${T.noteName(exp[i].code)}): expected frame ${exp[i].frame.toFixed(1)}, got ${act[i].frame}`;
    }
    if (exp.length !== act.length) {
        const extra = exp.length > act.length ? exp[n] : act[n];
        return `expected ${exp.length} events, got ${act.length} (first difference ${T.noteName(extra.code)} at frame ${(+extra.frame).toFixed(1)})`;
    }
    return null;
}

// exact comparison of two event lists in steps
function compareEvents(a, b, labelA, labelB) {
    const n = Math.min(a.length, b.length);
    const fmt = (e) => `${e.pitches.map(T.noteName).join('+') || '~'} at ${T.rstr(e.t)} for ${T.rstr(e.dur)}`;
    for (let i = 0; i < n; i++) {
        const x = a[i], y = b[i];
        if (!T.eq(x.t, y.t) || !T.eq(x.dur, y.dur) || x.pitches.join() !== y.pitches.join()) {
            return `event ${i}: ${labelA} ${fmt(x)}, ${labelB} ${fmt(y)}`;
        }
    }
    if (a.length !== b.length) return `${labelA} has ${a.length} events, ${labelB} ${b.length}`;
    return null;
}

function scaleEvents(events, factor) {
    return events.map((e) => ({ t: T.mul(e.t, factor), dur: T.mul(e.dur, factor), pitches: e.pitches }));
}
function trimRests(list) {
    const out = list.slice();
    while (out.length && !out[out.length - 1].pitches.length) out.pop();
    return out;
}
// events in whole notes -> steps, without trailing rests
function stepsEvents(events, stepsPerWhole) {
    return trimRests(scaleEvents(events, stepsPerWhole));
}

// ------------------------------------------------------------------ goldens

const results = { pass: 0, fail: 0, updated: 0 };
const failures = [];

function readIf(p) { return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; }

function checkGolden(name, file, actual, problems) {
    const expected = readIf(file);
    const outFile = path.join(abs(args.outputDir), path.relative(abs(args.abcDir), file));
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, actual);
    if (expected === actual) return;
    if (args.update) {
        fs.writeFileSync(file, actual);
        results.updated++;
        return;
    }
    if (expected === null) { problems.push(`missing golden ${path.relative(ROOT, file)}`); return; }
    problems.push(`${path.relative(ROOT, file)} differs:\n` + diffText(expected, actual));
}

function diffText(a, b) {
    const al = a.split('\n'), bl = b.split('\n');
    const out = [];
    const n = Math.max(al.length, bl.length);
    for (let i = 0; i < n && out.length < 24; i++) {
        if (al[i] !== bl[i]) {
            if (al[i] !== undefined) out.push(paint(31, '    - ' + al[i]));
            if (bl[i] !== undefined) out.push(paint(32, '    + ' + bl[i]));
        }
    }
    return out.join('\n');
}

function report(name, problems, notes) {
    if (problems.length) {
        results.fail++;
        failures.push(name);
        console.log(paint(31, 'FAIL ') + name);
        problems.forEach((p) => console.log('  ' + p.split('\n').join('\n  ')));
    } else {
        results.pass++;
        if (args.verbose || notes.length) console.log(paint(32, 'ok   ') + name + (notes.length ? '  (' + notes.join('; ') + ')' : ''));
    }
}

// ------------------------------------------------------------------ 1. ABC cases

function abcCases() {
    const root = abs(args.abcDir);
    const cases = [];
    // every folder below test/abc (corpus/oneills/ is two deep), but tmt2abc
    const walk = (d) => {
        for (const f of fs.readdirSync(d).sort()) {
            const p = path.join(d, f);
            if (fs.statSync(p).isDirectory()) {
                if (path.relative(root, p) !== 'tmt2abc') walk(p);
                continue;
            }
            if (d === root || !f.endsWith('.abc') || f.endsWith('.rt.abc')) continue;
            const stem = p.slice(0, -4);
            cases.push({ name: path.relative(root, stem).split(path.sep).join('/'), file: p, stem });
        }
    };
    walk(root);
    return cases;
}

function runAbcCase(c) {
    const problems = [], notes = [];
    const abc = fs.readFileSync(c.file, 'utf8');
    const optsFile = readIf(c.stem + '.opts.json');
    const spec = optsFile ? JSON.parse(optsFile) : {};
    const opts = spec.options || {};
    const expect = spec.expect || {};

    // ABC -> TIAMAT
    const fwd = T.abcToTiamat(abc, opts);
    checkGolden(c.name, c.stem + '.tmt', fwd.tiamat, problems);
    // TIAMAT -> ABC
    const back = T.tiamatToAbc(fwd.tiamat, {});
    checkGolden(c.name, c.stem + '.rt.abc', back.abc, problems);
    const warnText = T.formatWarnings(fwd.warnings) + '--- tiamat -> abc\n' + T.formatWarnings(back.warnings);
    checkGolden(c.name, c.stem + '.warn', warnText, problems);

    const spw = fwd.stepsPerWhole;
    const expected = fwd.events.map((ev) => stepsEvents(ev, spw));

    // compiler oracle
    const maxSteps = Math.max(1, ...expected.map((ev) => {
        const last = ev[ev.length - 1];
        return last ? (last.t.n / last.t.d) + (last.dur.n / last.dur.d) : 0;
    }));
    // tempo= changes how long a step plays; the evaluator's tempo map converts steps to frames
    const evald = T.tiamatEvents(fwd.tiamat);
    const toFrames = (t) => T.stepsToFrames(t, evald.tempoMap);
    const frames = Math.ceil(toFrames(maxSteps)) + 120;
    const run = runBinary(fwd.tiamat, frames);
    const log = parsePlayback(run.output);
    if (run.status !== 0 || log.bytes === null) {
        problems.push(`tiamat_test failed (exit ${run.status}): ${(log.error || run.output.slice(0, 300)).trim()}`);
    } else {
        if (log.bytes > T.PROGRAM_LIMIT) problems.push(`compiled to ${log.bytes} bytes, over ${T.PROGRAM_LIMIT}`);
        if (fwd.stats.bytes !== log.bytes) problems.push(`size estimate ${fwd.stats.bytes} bytes, compiler ${log.bytes}`);
        expected.forEach((ev, ch) => {
            const exp = mergeRests(ev.map((e) => ({ frame: toFrames(e.t.n / e.t.d), code: e.pitches.length ? e.pitches[e.pitches.length - 1] : 0 })));
            const act = mergeRests(log.channels[ch] || []);
            const diff = compareFrames(exp, act);
            if (diff) problems.push(`compiler oracle, ch${ch}: ${diff}`);
        });
    }
    // JS evaluator
    expected.forEach((ev, ch) => {
        const diff = compareEvents(ev, trimRests(evald[ch] || []), 'abc', 'evaluator');
        if (diff) problems.push(`evaluator, ch${ch}: ${diff}`);
    });
    // round trip: the ABC written back has the same events
    const rt = T.abcToTiamat(back.abc, opts);
    const rtEvents = rt.events.map((ev) => stepsEvents(ev, rt.stepsPerWhole));
    if (expect.roundTrip !== false) {
        expected.forEach((ev, ch) => {
            const diff = compareEvents(ev, rtEvents[ch] || [], 'abc', 'round trip');
            if (diff) problems.push(`round trip, ch${ch}: ${diff}`);
        });
    } else notes.push('round trip not expected: ' + (expect.reason || ''));
    // abcjs: the same notes in the same order (top note of a chord), read literally: repeats and
    // endings played, no pickup moved, grace notes and ornaments left out
    if (expect.abcjs !== false) {
        const diff = abcjsCheck(abc, opts);
        if (diff) problems.push('abcjs: ' + diff);
    } else notes.push('abcjs not expected: ' + (expect.abcjsReason || expect.reason || ''));
    // fixed point
    if (expect.fixedPoint !== false) {
        const music = (t) => t.split('\n').map((l) => l.replace(/\s*;.*$/, '')).filter((l) => l.trim()).join('\n');
        if (music(rt.tiamat) !== music(fwd.tiamat)) problems.push('fixed point: TIAMAT -> ABC -> TIAMAT differs:\n' + diffText(music(fwd.tiamat), music(rt.tiamat)));
    } else notes.push('fixed point not expected: ' + (expect.reason || ''));

    report(c.name, problems, notes);
}

function abcjsCheck(abc, opts) {
    const lit = T.abcEvents(abc, Object.assign({}, opts, { literal: true }));
    const tune = ABCJS.parseOnly(/^X:/m.test(abc) ? abc : 'X:1\n' + abc)[opts.tune || 0];
    if (!tune) return 'abcjs read no tune';
    const audio = tune.setUpAudio();
    const voices = audio.tracks.map((track) => {
        const top = new Map();
        const put = (start, pitch) => {
            const k = start.toFixed(6);
            top.set(k, Math.max(top.get(k) || 0, pitch - 23)); // MIDI 60 = c4 = code 37
        };
        // abcjs plays an ornament (trill, mordent, turn) in place of its note, as notes of style
        // decoration that end on the written note; grace notes have style grace
        let run = null;
        const notesOf = track.filter((e) => e.cmd === 'note').sort((a, b) => a.start - b.start);
        let melody = false;
        for (const e of notesOf) {
            if (e.style === 'grace') continue;
            if (e.style === 'decoration') {
                if (!run) run = { start: e.start, pitch: e.pitch };
                else run.pitch = e.pitch;
                continue;
            }
            if (run) { put(run.start, run.pitch); run = null; }
            if (e.startChar === undefined) continue; // chord-symbol accompaniment
            melody = true;
            put(e.start, e.pitch);
        }
        if (run) put(run.start, run.pitch);
        return melody ? [...top.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]) : [];
    }).filter((v) => v.length);
    const ours = lit.voices.map((v) => v.filter((e) => e.pitches.length).map((e) => Math.max(...e.pitches)));
    for (let ch = 0; ch < Math.max(ours.length, voices.length); ch++) {
        const a = ours[ch] || [], b = voices[ch] || [];
        if (a.some((code) => code > 84)) continue; // drums: our percussion mapping is not abcjs's
        let i = 0;
        while (i < a.length && i < b.length && a[i] === b[i]) i++;
        if (i < a.length || i < b.length) {
            return `voice ${ch + 1}, note ${i}: ours ${a.slice(i, i + 4).map(T.noteName).join(' ') || '(end)'}, abcjs ${b.slice(i, i + 4).map(T.noteName).join(' ') || '(end)'}`;
        }
    }
    return null;
}

// ------------------------------------------------------------------ 2. TIAMAT -> ABC

function runTmtCase(name) {
    const problems = [], notes = [];
    const src = fs.readFileSync(path.join(abs(args.tmtDir), name + '.tmt'), 'utf8');
    const back = T.tiamatToAbc(src, {});
    const base = path.join(abs(args.abcDir), 'tmt2abc', name);
    checkGolden('tmt2abc/' + name, base + '.abc', back.abc, problems);
    // the ABC translated back: same notes as the evaluator
    const fwd = T.abcToTiamat(back.abc, {});
    checkGolden('tmt2abc/' + name, base + '.warn', T.formatWarnings(back.warnings) + '--- abc -> tiamat\n' + T.formatWarnings(fwd.warnings), problems);
    const evald = T.tiamatEvents(src, { passes: 'period' }).map(trimRests).filter((e) => e.length);
    const again = fwd.events.map((ev) => stepsEvents(ev, fwd.stepsPerWhole));
    evald.forEach((ev, ch) => {
        const diff = compareEvents(ev, again[ch] || [], 'program', 'abc');
        if (diff) problems.push(`round trip, ch${ch}: ${diff}`);
    });
    // abcjs reads the ABC we wrote the same way
    const ajs = abcjsCheck(back.abc, {});
    if (ajs) problems.push('abcjs: ' + ajs);
    report('tmt2abc/' + name, problems, notes);
}

// ------------------------------------------------------------------ 3. evaluator vs golden logs

function tmtSections(text) {
    const lines = text.split(/(?<=\n)/);
    const sections = [];
    let cur = null, n = 0;
    let any = false;
    for (const line of lines) {
        if (/^\s*;-{3,}/.test(line)) { if (cur) { sections.push(cur); n++; cur = null; } any = true; continue; }
        const h = /^\s*;\s*TEST:\s*(.*?)\s*$/.exec(line);
        if (h) { cur = { subject: String(n).padStart(3, '0') + '_' + h[1], lines: [], expect: 'ok' }; any = true; continue; }
        const x = /^\s*;\s*EXPECT:\s*(\w+)/.exec(line);
        if (x && cur && !cur.lines.length) { cur.expect = x[1]; continue; }
        if (cur) cur.lines.push(line);
    }
    if (cur) sections.push(cur);
    return any ? sections : null;
}
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'section';

function runEvaluatorChecks(skip) {
    const dir = abs(args.tmtDir);
    for (const f of fs.readdirSync(dir).sort()) {
        if (!f.endsWith('.tmt')) continue;
        const stem = f.slice(0, -4);
        const text = fs.readFileSync(path.join(dir, f), 'utf8');
        const secs = tmtSections(text);
        const units = secs ? secs.filter((s) => s.expect === 'ok').map((s) => ({ id: stem + '__' + slugify(s.subject), src: s.lines.join('') }))
            : [{ id: stem, src: text }];
        for (const u of units) {
            const name = 'evaluator/' + u.id;
            if (!selected(name)) continue;
            const golden = readIf(path.join(abs(args.goldenDir), u.id + '.out'));
            if (golden === null) continue;
            if (skip[u.id]) { console.log(paint(33, 'skip ') + name + '  (' + skip[u.id] + ')'); continue; }
            const problems = [];
            const log = parsePlayback(golden);
            const cyc = /Test playback \(cycles=(\d+)\)/.exec(golden);
            const limit = log.end === null && cyc ? +cyc[1] : undefined;
            let evs;
            try {
                // enough steps for the frame limit at the fastest tempo
                evs = T.tiamatEvents(u.src, { maxSteps: Math.ceil((limit || 4096 * 60) / T.framesPerStep(15)) + 2 });
            } catch (e) { problems.push('evaluator threw: ' + e.stack.split('\n').slice(0, 3).join(' ')); report(name, problems, []); continue; }
            for (let ch = 0; ch < 2; ch++) {
                const exp = mergeRests((evs[ch] || []).map((e) => ({ frame: T.stepsToFrames(e.t.n / e.t.d, evs.tempoMap), code: e.pitches.length ? e.pitches[0] : 0 })));
                const act = mergeRests(log.channels[ch] || []);
                const diff = compareFrames(exp, act, limit);
                if (diff) problems.push(`ch${ch}: ${diff}`);
            }
            report(name, problems, []);
        }
    }
}

// ------------------------------------------------------------------ main

fs.mkdirSync(abs(args.outputDir), { recursive: true });
for (const c of abcCases()) if (selected(c.name)) runAbcCase(c);
const listFile = path.join(abs(args.abcDir), 'tmt2abc', 'programs.txt');
for (const line of (readIf(listFile) || '').split('\n')) {
    const name = line.replace(/#.*/, '').trim();
    if (name && selected('tmt2abc/' + name)) runTmtCase(name);
}
const skipFile = readIf(path.join(abs(args.abcDir), 'evaluator_skip.txt')) || '';
const skip = {};
for (const line of skipFile.split('\n')) {
    const m = /^\s*([^\s#]+)\s*#?\s*(.*)$/.exec(line);
    if (m) skip[m[1]] = m[2] || 'skipped';
}
runEvaluatorChecks(skip);

const summary = `${results.pass} passed, ${results.fail} failed` + (results.updated ? `, ${results.updated} goldens updated` : '');
console.log((results.fail ? paint(31, summary) : paint(32, summary)));
if (results.fail) process.exit(1);

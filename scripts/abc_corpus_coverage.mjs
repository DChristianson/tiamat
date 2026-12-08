#!/usr/bin/env node
// Choose a small ABC test corpus that covers the features the translator handles.
//
//   node scripts/abc_corpus_coverage.mjs [--pick N] [--per K] [--out DIR] [--prefix P] FILE.abc...
//
// Reads every tune in the given files (multi-tune files are fine), finds the features each one
// uses (meter, rhythm, key mode, broken rhythm, triplets, rolls, grace notes, endings, pickups,
// ties, chords, ...) and translates it with site/js/tiamat-abc.js. A tune is a candidate only if it
// translates without an error and the program fits the test harness: at most 512 bytes and at most
// 32 rows (tiamat_test's source grid). It then picks tunes greedily until every feature is covered
// --per times (default 2) or --pick tunes (default 40) are chosen, preferring smaller programs and
// taking one transcription of each tune (X: number).
//
// Prints a table of the chosen tunes and the feature counts. With --out, writes each chosen tune,
// verbatim, to DIR/<prefix><X>_<title>_<transcriber>.abc (the initials that end the
// O'Neill's block file names). Run by hand (see test/abc/README.md); nothing in the
// build depends on it.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = require(path.join(ROOT, 'site/js/tiamat-abc.js'));

const args = { pick: 40, per: 2, out: null, prefix: '', files: [] };
for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a === '--pick') args.pick = +process.argv[++i];
    else if (a === '--per') args.per = +process.argv[++i];
    else if (a === '--out') args.out = process.argv[++i];
    else if (a === '--prefix') args.prefix = process.argv[++i];
    else if (a.startsWith('--')) { console.error('unknown argument ' + a); process.exit(2); }
    else args.files.push(a);
}
if (!args.files.length) { console.error('usage: abc_corpus_coverage.mjs [--pick N] [--per K] [--out DIR] FILE.abc...'); process.exit(2); }

// ------------------------------------------------------------------ tunes

function splitTunes(text, file) {
    const tunes = [];
    let cur = null;
    for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
        if (/^X:/.test(line)) { cur = { file, lines: [] }; tunes.push(cur); }
        if (!cur) continue;
        if (/^\s*$/.test(line)) { cur = null; continue; }
        cur.lines.push(line);
    }
    return tunes.map((t) => ({ ...t, text: t.lines.join('\n') + '\n' }));
}

const field = (t, k) => { const m = new RegExp('^' + k + ':\\s*(.*)$', 'm').exec(t.text); return m ? m[1].trim() : ''; };

// ------------------------------------------------------------------ features

function features(t, warnings) {
    const f = new Set();
    const header = [], body = [];
    let inBody = false;
    for (const line of t.lines) {
        if (!inBody && /^K:/.test(line)) { header.push(line); inBody = true; continue; }
        (inBody ? body : header).push(line);
    }
    const music = body.filter((l) => !/^[A-Za-z+]:/.test(l) && !/^%/.test(l)).join('\n')
        .replace(/"[^"]*"/g, (s) => (/^"[\^_<>@]/.test(s) ? '' : 'G')) // chord symbols -> a marker letter
        .replace(/![^!\n]*!/g, '');
    const bodyFields = body.filter((l) => /^[A-Za-z]:/.test(l)).map((l) => l[0]);

    const meter = field(t, 'M').replace(/\s+/g, '') || 'none';
    f.add('meter ' + (meter === 'C' ? '4/4' : meter));
    const r = field(t, 'R').toLowerCase().replace(/[^a-z ]/g, '').trim();
    if (r) f.add('rhythm ' + r.split(' ')[0]);
    const key = field(t, 'K');
    const km = /^([A-G][#b]?)\s*([A-Za-z]*)/.exec(key);
    if (km) {
        const mode = km[2].toLowerCase().slice(0, 3);
        f.add('mode ' + ({ '': 'maj', maj: 'maj', ion: 'maj', m: 'min', min: 'min', aeo: 'min' }[mode] || mode));
        if (/b$|^F$/.test(km[1]) && !km[2]) f.add('key flat');
    } else f.add('key other');

    if (/[A-Ga-gz][,']*\d*\/*\d*\s*[<>]/.test(music)) f.add('broken rhythm');
    if (/\(3/.test(music)) f.add('triplet');
    if (/\([2456789]/.test(music)) f.add('other tuplet');
    if (/~/.test(music)) f.add('roll');
    if (/T[\^_=]?[A-Ga-g]/.test(music)) f.add('trill');
    if (/\{/.test(music)) f.add('grace notes');
    if (/\|\s*\[?1|\[1/.test(music)) f.add('endings');
    if (/\|:|:\|/.test(music)) f.add('repeat');
    if (/::/.test(music)) f.add('double repeat');
    if (/-/.test(music)) f.add('tie');
    if (/\((?![0-9])/.test(music)) f.add('slur');
    if (/\[[\^_=]?[A-Ga-g][,']*\d*[\^_=]?[A-Ga-g]/.test(music)) f.add('chord');
    if (/[A-Ga-g][,']*([4-9]|1[0-9])/.test(music)) f.add('long note');
    if (/[A-Ga-g][,']*\d*\/+/.test(music)) f.add('short note');
    if (/[\^_=]/.test(music)) f.add('accidental');
    if (/\[[KML]:/.test(music) || bodyFields.some((k) => 'KML'.includes(k))) f.add('mid-tune field');
    if (/^P:/m.test(t.text)) f.add('parts');
    if (/^V:/m.test(t.text)) f.add('voices');
    if (/![^!]+!/.test(body.join('\n'))) f.add('decoration');
    for (const w of warnings) {
        if (/pickup|anacrusis/i.test(w.message)) f.add('pickup');
        if (/padded/.test(w.message)) f.add('padded bar');
        if (/played faster to fit/.test(w.message)) f.add('bar fit to meter');
        if (/unrolled|written out/.test(w.message)) f.add('unrolled');
        if (/whole tune is left/.test(w.message)) f.add('whole-tune repeat');
    }
    return f;
}

// ------------------------------------------------------------------ main

const tunes = [];
for (const file of args.files) tunes.push(...splitTunes(fs.readFileSync(file, 'utf8'), file));

let rejected = { error: 0, size: 0, rows: 0 };
const candidates = [];
for (const t of tunes) {
    let r;
    try { r = T.abcToTiamat(t.text, {}); } catch (e) { rejected.error++; continue; }
    if (r.warnings.some((w) => w.severity === 'error')) { rejected.error++; continue; }
    if (r.stats.bytes > T.PROGRAM_LIMIT) { rejected.size++; continue; }
    if (r.stats.rows > 32) { rejected.rows++; continue; }
    candidates.push({ ...t, x: field(t, 'X'), title: field(t, 'T'), bytes: r.stats.bytes, rows: r.stats.rows, f: features(t, r.warnings) });
}

const all = new Map();
for (const c of candidates) for (const f of c.f) all.set(f, (all.get(f) || 0) + 1);

const need = new Map([...all.keys()].map((f) => [f, args.per]));
const chosen = [];
const pool = candidates.slice();
while (chosen.length < args.pick && pool.length) {
    let best = -1, bestScore = 0;
    pool.forEach((c, i) => {
        let score = 0;
        for (const f of c.f) score += need.get(f) > 0 ? 1 : 0;
        // smaller programs win ties
        const adj = score - c.bytes / 10000;
        if (score > 0 && (best < 0 || adj > bestScore)) { best = i; bestScore = adj; }
    });
    if (best < 0) break;
    const c = pool.splice(best, 1)[0];
    for (const f of c.f) if (need.get(f) > 0) need.set(f, need.get(f) - 1);
    chosen.push(c);
    // one transcription of each tune: the others go
    for (let i = pool.length - 1; i >= 0; i--) if (pool[i].x === c.x) pool.splice(i, 1);
}

console.log(`${tunes.length} tunes, ${candidates.length} candidates (rejected: ${rejected.error} errors, ${rejected.size} over ${T.PROGRAM_LIMIT} bytes, ${rejected.rows} over 32 rows)`);
console.log(`chosen ${chosen.length}:`);
for (const c of chosen) console.log(`  X:${c.x.padEnd(5)} ${String(c.bytes).padStart(3)}B ${String(c.rows).padStart(2)}r  ${c.title}  [${path.basename(c.file)}]`);
console.log('features (candidates / chosen):');
for (const [f, n] of [...all.entries()].sort()) {
    const k = chosen.filter((c) => c.f.has(f)).length;
    console.log(`  ${f.padEnd(24)} ${String(n).padStart(4)} / ${k}`);
}

if (args.out) {
    fs.mkdirSync(args.out, { recursive: true });
    for (const c of chosen) {
        const slug = c.title.toLowerCase().replace(/[.,\s]+(the|a)\.?$/, '').replace(/^(the|a) /, '')
            .replace(/'/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32);
        // two transcribers may have done the same tune: the block file name ends in their initials
        const who = (/_([a-z]+)\.abc$/.exec(path.basename(c.file)) || [])[1];
        fs.writeFileSync(path.join(args.out, `${args.prefix}${c.x.padStart(4, '0')}_${slug}${who ? '_' + who : ''}.abc`), c.text);
    }
}

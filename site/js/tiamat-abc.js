// tiamat-abc.js: ABC notation <-> TIAMAT translator.
//
// One plain script with no dependencies: in a browser it defines window.TiamatAbc, in node it is
// a CommonJS module. See plans/abc_translator_plan.md for the design.
//
//   ABC text --parseAbc--> Score IR --emitTiamat--> TIAMAT text
//   TIAMAT text --parseTiamat/evaluate--> channel events --emitAbc--> ABC text
//
// The Score IR holds voices of bars; a bar holds events with rational durations in whole notes.
// MIT licensed, like the rest of TIAMAT.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.TiamatAbc = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var VERSION = '0.1';

    // ================================================================ rationals

    function gcd(a, b) {
        a = Math.abs(a); b = Math.abs(b);
        while (b) { var t = a % b; a = b; b = t; }
        return a;
    }
    function lcm(a, b) { return a / gcd(a, b) * b; }

    function R(n, d) {
        if (d === undefined) d = 1;
        if (d < 0) { n = -n; d = -d; }
        var g = gcd(n, d) || 1;
        return { n: n / g, d: d / g };
    }
    var ZERO = R(0), ONE = R(1);
    function add(a, b) { return R(a.n * b.d + b.n * a.d, a.d * b.d); }
    function sub(a, b) { return R(a.n * b.d - b.n * a.d, a.d * b.d); }
    function mul(a, b) { return R(a.n * b.n, a.d * b.d); }
    function div(a, b) { return R(a.n * b.d, a.d * b.n); }
    function cmp(a, b) { return a.n * b.d - b.n * a.d; }
    function eq(a, b) { return a.n === b.n && a.d === b.d; }
    function isInt(a) { return a.d === 1; }
    function num(a) { return a.n / a.d; }
    function isDyadic(a) { var d = a.d; while (d % 2 === 0) d /= 2; return d === 1; }
    function rgcd(a, b) { return R(gcd(a.n * b.d, b.n * a.d), a.d * b.d); } // gcd of two rationals
    function rstr(a) { return a.d === 1 ? String(a.n) : a.n + '/' + a.d; }

    // ================================================================ warnings

    function Warnings() { this.list = []; this.seen = {}; }
    // severity: info | approx | dropped | error. `key` folds repeats into one warning with a count.
    Warnings.prototype.add = function (severity, message, src, key) {
        key = key || (severity + ':' + message);
        if (this.seen[key]) { this.seen[key].count++; return; }
        var w = { severity: severity, message: message, src: src || null, count: 1 };
        this.seen[key] = w;
        this.list.push(w);
    };
    function formatWarnings(list) {
        return list.map(function (w) {
            var s = w.severity + ': ' + w.message;
            if (w.count > 1) s += ' (x' + w.count + ')';
            if (w.src) s += ' [line ' + w.src.line + ']';
            return s;
        }).join('\n') + (list.length ? '\n' : '');
    }

    // ================================================================ pitch

    // TIAMAT note codes: 0 rest, c1 = 1 ... b7 = 84; drums 85..89.
    var PC_NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
    var LETTER_PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
    var DRUMS = { kd: 85, bd: 85, hh: 86, sn: 87, sd: 87, cr: 88, rd: 89 };
    var DRUM_NAMES = { 85: 'kd', 86: 'hh', 87: 'sn', 88: 'cr', 89: 'rd' };
    var NOTE_MIN = 1, NOTE_MAX = 84;

    function noteName(code) {
        if (code === 0) return '~';
        if (DRUM_NAMES[code]) return DRUM_NAMES[code];
        var o = Math.floor((code - 1) / 12) + 1;
        return PC_NAMES[(code - 1) % 12] + o;
    }
    function noteCode(letter, octave, semis) {
        return 1 + (octave - 1) * 12 + LETTER_PC[letter] + (semis || 0);
    }

    // key signatures: sharps (+) or flats (-) for a major tonic
    var MAJOR_SIG = { 'C': 0, 'G': 1, 'D': 2, 'A': 3, 'E': 4, 'B': 5, 'F#': 6, 'C#': 7,
        'F': -1, 'Bb': -2, 'Eb': -3, 'Ab': -4, 'Db': -5, 'Gb': -6, 'Cb': -7 };
    var MODE_OFFSET = { maj: 0, ion: 0, mix: -1, dor: -2, aeo: -3, min: -3, m: -3, phr: -4, loc: -5, lyd: 1 };
    var MODE_NAMES = { 0: 'maj', 1: 'lyd', '-1': 'mix', '-2': 'dor', '-3': 'min', '-4': 'phr', '-5': 'loc' };
    var SHARP_ORDER = 'fcgdaeb', FLAT_ORDER = 'beadgcf';
    // TIAMAT scale= for a mode, where one exists
    var MODE_SCALE = { maj: 0, ion: 0, min: 1, aeo: 1, m: 1, dor: 2, phr: 3 };

    function sigAccidentals(count) {
        // letter -> semitone offset
        var acc = {};
        var i;
        if (count > 0) for (i = 0; i < Math.min(count, 7); i++) acc[SHARP_ORDER[i]] = 1;
        if (count < 0) for (i = 0; i < Math.min(-count, 7); i++) acc[FLAT_ORDER[i]] = -1;
        return acc;
    }

    // ================================================================ ABC parsing

    var DECORATION_ALIASES = {
        '<(': 'crescendo(', '<)': 'crescendo)', '>(': 'diminuendo(', '>)': 'diminuendo)',
        'emphasis': 'accent', '>': 'accent', 'plus': '+', 'mordent': 'lowermordent', 'pralltriller': 'uppermordent'
    };
    var DEFAULT_SYMBOLS = {
        '.': 'staccato', '~': 'roll', 'H': 'fermata', 'L': 'accent', 'M': 'lowermordent', 'O': 'coda',
        'P': 'uppermordent', 'S': 'segno', 'T': 'trill', 'u': 'upbow', 'v': 'downbow'
    };
    var DYNAMICS = { pppp: 4, ppp: 4, pp: 5, p: 7, mp: 9, mf: 11, f: 12, ff: 14, fff: 15, ffff: 15 };
    var NAVIGATION = { 'segno': 1, 'coda': 1, 'D.S.': 1, 'D.C.': 1, 'dacoda': 1, 'dacapo': 1, 'fine': 1,
        'D.S.alcoda': 1, 'D.S.alfine': 1, 'D.C.alcoda': 1, 'D.C.alfine': 1 };
    var ORNAMENTS = { 'roll': 1, 'trill': 1, 'lowermordent': 1, 'uppermordent': 1, 'turn': 1, 'turnx': 1, 'invertedturn': 1, 'invertedturnx': 1 };

    function parseFraction(s, fallback) {
        var m = /^\s*(\d+)\s*\/\s*(\d+)/.exec(s);
        if (m) return R(+m[1], +m[2]);
        m = /^\s*(\d+)/.exec(s);
        if (m) return R(+m[1]);
        return fallback;
    }

    // M: field -> {num, den, beats: [group sizes in 1/den], text} or null for free meter
    function parseMeter(text) {
        var t = text.trim();
        if (t === '' || /^none$/i.test(t)) return null;
        if (t === 'C') return { num: 4, den: 4, groups: null, text: t };
        if (t === 'C|') return { num: 2, den: 2, groups: null, text: t };
        var m = /^\(?([\d+ ]+)\)?\s*\/\s*(\d+)/.exec(t);
        if (!m) return null;
        var parts = m[1].split('+').map(function (x) { return +x.trim(); });
        var n = parts.reduce(function (a, b) { return a + b; }, 0);
        return { num: n, den: +m[2], groups: parts.length > 1 ? parts : null, text: t };
    }

    function meterBarLength(meter) { return meter ? R(meter.num, meter.den) : null; }

    // beat length in whole notes
    function meterBeat(meter) {
        if (!meter) return null;
        if (meter.den === 8 && meter.num % 3 === 0 && meter.num > 3) return R(3, 8);
        if (meter.num === 2 && meter.den === 2) return R(1, 2);
        return R(1, meter.den);
    }

    // K: field -> {tonic, acc (sig accidentals letter->semis), mode, sig, clef: {...}, text, none}
    function parseKey(text, warnings, src) {
        var t = text.trim();
        var res = { text: t, tonic: null, mode: 'maj', sig: 0, acc: {}, explicit: {}, none: false,
            clef: {}, tiamatKey: null, tiamatScale: null };
        // pull out clef/transpose/octave/etc parameters
        var words = t.split(/\s+/).filter(Boolean);
        var keyWords = [];
        words.forEach(function (w) {
            var kv = /^([a-z\-]+)=(.*)$/i.exec(w);
            if (kv) { res.clef[kv[1].toLowerCase()] = kv[2]; return; }
            if (/^(treble|bass|alto|tenor|perc|none|bass3|alto1|alto2|mezzo|soprano|baritone)([+\-]8)?$/.test(w) && keyWords.length > 0) {
                res.clef.clef = w; return;
            }
            keyWords.push(w);
        });
        if (keyWords.length === 0 && Object.keys(res.clef).length > 0) {
            res.tonic = 'C'; return finishKey(res);
        }
        var head = keyWords.join(' ');
        if (head === '' || /^none$/i.test(head)) { res.none = true; res.tonic = null; return finishKey(res); }
        if (head === 'HP' || head === 'Hp') {
            res.tonic = 'D'; res.mode = 'mix';
            if (head === 'Hp') { res.acc = { f: 1, c: 1 }; res.explicit = {}; }
            res.bagpipe = true;
            return finishKey(res, true);
        }
        if (/^(treble|bass|alto|tenor|perc)([+\-]8)?$/.test(keyWords[0])) {
            res.clef.clef = keyWords.shift();
            res.tonic = 'C';
            return finishKey(res);
        }
        var m = /^([A-G])([#b]?)\s*([A-Za-z]*)\s*(.*)$/.exec(head);
        if (!m) {
            warnings.add('error', 'cannot read key "' + t + '", using C', src);
            res.tonic = 'C';
            return finishKey(res);
        }
        res.tonic = m[1] + m[2];
        var modeWord = m[3].toLowerCase();
        var rest = m[4];
        if (modeWord === 'exp') {
            res.mode = 'maj'; res.explicitOnly = true;
        } else if (modeWord) {
            var mk = modeWord === 'm' ? 'm' : modeWord.slice(0, 3);
            if (MODE_OFFSET[mk] === undefined) {
                // not a mode: maybe the start of accidentals or clef we did not catch
                rest = m[3] + ' ' + rest;
            } else {
                res.mode = mk === 'm' ? 'min' : (mk === 'aeo' ? 'min' : (mk === 'ion' ? 'maj' : mk));
            }
        }
        // explicit accidentals ^f _b =c
        var accRe = /(\^\^|\^|__|_|=)([a-gA-G])/g, a;
        while ((a = accRe.exec(rest))) {
            var semis = { '^^': 2, '^': 1, '__': -2, '_': -1, '=': 0 }[a[1]];
            res.explicit[a[2].toLowerCase()] = semis;
        }
        return finishKey(res);
    }

    function finishKey(res, keepAcc) {
        if (res.tonic && !keepAcc) {
            var majTonic = res.tonic;
            var base = MAJOR_SIG[majTonic];
            if (base === undefined) {
                // e.g. G#, D#, A#, Fb: derive from the enharmonic count
                var alt = { 'G#': 8, 'D#': 9, 'A#': 10, 'E#': 11, 'B#': 12, 'Fb': -8 }[majTonic];
                base = alt === undefined ? 0 : alt;
            }
            res.sig = res.explicitOnly ? 0 : base + (MODE_OFFSET[res.mode] || 0);
            res.acc = res.explicitOnly ? {} : sigAccidentals(res.sig);
        }
        Object.keys(res.explicit).forEach(function (l) { res.acc[l] = res.explicit[l]; });
        if (!keepAcc) {
            Object.keys(res.acc).forEach(function (l) { if (res.acc[l] === 0) delete res.acc[l]; });
        }
        // TIAMAT key/scale
        if (res.none) {
            res.tiamatScale = 4;
        } else if (res.tonic) {
            var pc = LETTER_PC[res.tonic[0].toLowerCase()] + (res.tonic[1] === '#' ? 1 : res.tonic[1] === 'b' ? -1 : 0);
            pc = (pc + 12) % 12;
            res.tiamatKey = PC_NAMES[pc];
            res.tiamatScale = MODE_SCALE[res.mode] !== undefined ? MODE_SCALE[res.mode] : null;
        }
        // playback adjustments from clef parameters
        var c = res.clef;
        res.transpose = c.transpose !== undefined ? parseInt(c.transpose, 10) || 0 : undefined;
        res.octave = c.octave !== undefined ? parseInt(c.octave, 10) || 0 : undefined;
        var clefName = c.clef || '';
        res.clefOctave = /-8$/.test(clefName) ? -1 : /\+8$/.test(clefName) ? 1 : undefined;
        res.perc = /^perc/.test(clefName) ? true : (clefName ? false : undefined);
        return res;
    }

    // Split a file into tunes: [{x, title, line, text}]. With strict, every blank line ends a tune,
    // as the standard says; otherwise one is skipped when more of the same tune follows it.
    function splitTunes(text, strict) {
        var lines = text.replace(/\r\n?/g, '\n').split('\n');
        var tunes = [], cur = null, header = [];
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i];
            var m = /^X:\s*(\d*)/.exec(line);
            if (m) {
                cur = { x: m[1] === '' ? 1 : +m[1], title: '', line: i + 1, lines: [], lineOffset: i };
                tunes.push(cur);
            }
            if (cur) {
                if (cur.lines.length && /^\s*$/.test(line)) {
                    // A blank line ends the tune, but a stray one is common in hand-written or
                    // generated ABC: unless strict, keep going when what follows is more of this
                    // tune (a field other than X:, or a music line with a bar line) and say so.
                    var j = i + 1;
                    while (j < lines.length && /^\s*$/.test(lines[j])) j++;
                    var next = j < lines.length ? lines[j] : '';
                    if (!strict && next && !/^X:/.test(next) && (/^[A-WYZa-wyz+]:/.test(next) || /\|/.test(next))) {
                        (cur.blankLines = cur.blankLines || []).push(i + 1);
                        cur.lines.push('');
                        continue;
                    }
                    cur = null; continue;
                }
                cur.lines.push(line);
                var t = /^T:\s*(.*)$/.exec(line);
                if (t && !cur.title) cur.title = t[1].trim();
            } else if (!tunes.length) {
                header.push(line);
            }
        }
        if (!tunes.length) {
            // a fragment with no X: field is one tune
            tunes.push({ x: null, title: '', line: 1, lines: header, lineOffset: 0, fragment: true });
            header = [];
        }
        tunes.forEach(function (tu) { tu.fileHeader = header; });
        return tunes;
    }

    function listTunes(text, opts) {
        return splitTunes(text, !!(opts && opts.strict)).map(function (t) { return { x: t.x, title: t.title, line: t.line }; });
    }

    // ---------------------------------------------------------------- tokenizer for music lines

    // Token types: note, rest, mrest (Z/X), chord, bar, tuplet, broken, tie, grace, deco, gchord,
    // field (inline), slur, overlay, space
    function tokenizeMusic(line, lineNo, userSymbols, warnings) {
        var toks = [];
        var i = 0, n = line.length;
        function src() { return { line: lineNo, col: i + 1 }; }
        function peek(k) { return line[i + (k || 0)]; }

        function readLength() {
            var s = i;
            var numStr = '';
            while (i < n && /\d/.test(line[i])) numStr += line[i++];
            var numV = numStr ? +numStr : 1, den = 1;
            while (i < n && line[i] === '/') {
                i++;
                var d = '';
                while (i < n && /\d/.test(line[i])) d += line[i++];
                den *= d ? +d : 2;
            }
            return { len: R(numV, den), text: line.slice(s, i) };
        }

        function readPitch() {
            // accidentals, letter, octave marks; returns null if not at a pitch
            var s = i, acc = null, micro = false;
            if (line.substr(i, 2) === '^^') { acc = 2; i += 2; }
            else if (line.substr(i, 2) === '__') { acc = -2; i += 2; }
            else if (line[i] === '^') { acc = 1; i++; }
            else if (line[i] === '_') { acc = -1; i++; }
            else if (line[i] === '=') { acc = 0; i++; }
            if (acc !== null && (line[i] === '/' || /\d/.test(line[i] || ''))) {
                // microtone ^/ ^3/2 etc: round to a semitone
                micro = true;
                while (i < n && /[\d\/]/.test(line[i])) i++;
            }
            var L = line[i];
            if (!L || !/[A-Ga-g]/.test(L)) { i = s; return null; }
            i++;
            var oct = L === L.toUpperCase() ? 4 : 5;
            while (i < n && (line[i] === ',' || line[i] === "'")) { oct += line[i] === ',' ? -1 : 1; i++; }
            if (micro) warnings.add('approx', 'microtonal accidental rounded to a semitone', { line: lineNo, col: s + 1 });
            return { letter: L.toLowerCase(), octave: oct, acc: acc };
        }

        while (i < n) {
            var c = line[i];
            var start = i;
            if (c === '%') break; // comment to end of line
            if (c === ' ' || c === '\t') { i++; toks.push({ t: 'space' }); continue; }
            if (c === '`' || c === '$' || c === '\\') { i++; continue; }
            if (c === '"') {
                var e = line.indexOf('"', i + 1);
                if (e < 0) e = n;
                var txt = line.slice(i + 1, e);
                i = e + 1;
                if (/^[\^_<>@]/.test(txt)) toks.push({ t: 'annot', text: txt, src: { line: lineNo, col: start + 1 } });
                else toks.push({ t: 'gchord', text: txt, src: { line: lineNo, col: start + 1 } });
                continue;
            }
            if (c === '!' || c === '+') {
                var e2 = line.indexOf(c, i + 1);
                if (e2 > i) {
                    var name = line.slice(i + 1, e2);
                    i = e2 + 1;
                    toks.push({ t: 'deco', name: DECORATION_ALIASES[name] || name, src: { line: lineNo, col: start + 1 } });
                    continue;
                }
                i++;
                continue;
            }
            if (c === '{') {
                var e3 = line.indexOf('}', i);
                if (e3 < 0) e3 = n;
                var inner = line.slice(i + 1, e3);
                i = e3 + 1;
                var accia = inner[0] === '/';
                var gt = tokenizeMusic(accia ? inner.slice(1) : inner, lineNo, {}, warnings);
                toks.push({ t: 'grace', notes: gt.filter(function (x) { return x.t === 'note'; }), src: { line: lineNo, col: start + 1 } });
                continue;
            }
            if (c === '(') {
                var tm = /^\((\d+)(?::(\d*))?(?::(\d*))?/.exec(line.slice(i));
                if (tm) {
                    i += tm[0].length;
                    toks.push({ t: 'tuplet', p: +tm[1], q: tm[2] ? +tm[2] : null, r: tm[3] ? +tm[3] : null, src: { line: lineNo, col: start + 1 } });
                    continue;
                }
                i++;
                toks.push({ t: 'slur' });
                continue;
            }
            if (c === ')') { i++; continue; }
            if (c === '-') { i++; toks.push({ t: 'tie' }); continue; }
            if (c === '&') { i++; toks.push({ t: 'overlay', src: src() }); continue; }
            if (c === '>' || c === '<') {
                var k = 0;
                while (line[i] === c) { i++; k++; }
                toks.push({ t: 'broken', dir: c, n: Math.min(k, 3) });
                continue;
            }
            if (c === 'y') { i++; readLength(); continue; }
            // bar lines and endings
            if (c === '|' || c === ':' || (c === '[' && /[|\d]/.test(peek(1) || '')) || (c === '.' && peek(1) === '|')) {
                var bm = /^(\.?)(:*)(\[\||\|\]|\|\||\|)?(:*)(\[?)([\d][\d,\-]*)?/.exec(line.slice(i));
                if (c === '[' && /\d/.test(peek(1))) {
                    // [1 [2 ending without bar
                    var em = /^\[(\d[\d,\-]*)/.exec(line.slice(i));
                    i += em[0].length;
                    toks.push({ t: 'bar', kind: '', ending: em[1], src: { line: lineNo, col: start + 1 } });
                    continue;
                }
                var text = bm[2] + (bm[3] || '') + bm[4];
                if (!bm[3] && !bm[2] && !bm[4]) { i++; continue; }
                i += bm[0].length;
                var endStr = bm[6] || null;
                // "|[1" style: bm[5] is '[' followed by digits
                if (bm[5] && !endStr) { i--; }
                toks.push({ t: 'bar', kind: text, ending: endStr, src: { line: lineNo, col: start + 1 } });
                continue;
            }
            if (c === '[') {
                var fm = /^\[([A-Za-z]):([^\]]*)\]/.exec(line.slice(i));
                if (fm) {
                    i += fm[0].length;
                    toks.push({ t: 'field', key: fm[1], value: fm[2], src: { line: lineNo, col: start + 1 } });
                    continue;
                }
                // chord
                i++;
                var notes = [];
                var chordDecos = [];
                while (i < n && line[i] !== ']') {
                    if (line[i] === '!' || line[i] === '+') {
                        var e4 = line.indexOf(line[i], i + 1);
                        if (e4 > i) { chordDecos.push(line.slice(i + 1, e4)); i = e4 + 1; continue; }
                    }
                    if (line[i] === '"') { var e5 = line.indexOf('"', i + 1); i = e5 < 0 ? n : e5 + 1; continue; }
                    var p = readPitch();
                    if (p) {
                        var ln = readLength();
                        var tie = false;
                        if (line[i] === '-') { tie = true; i++; }
                        notes.push({ pitch: p, len: ln.len, tie: tie });
                        continue;
                    }
                    if (DEFAULT_SYMBOLS[line[i]] || userSymbols[line[i]]) { i++; continue; }
                    i++;
                }
                i++; // ]
                var cl = readLength();
                var ctie = false;
                if (line[i] === '-') { ctie = true; i++; }
                toks.push({ t: 'chord', notes: notes, len: cl.len, tie: ctie || (notes.length > 0 && notes.every(function (x) { return x.tie; })), src: { line: lineNo, col: start + 1 } });
                continue;
            }
            if (c === 'z' || c === 'x') {
                i++;
                var rl = readLength();
                toks.push({ t: 'rest', len: rl.len, invisible: c === 'x', src: { line: lineNo, col: start + 1 } });
                continue;
            }
            if (c === 'Z' || c === 'X') {
                i++;
                var cnt = '';
                while (i < n && /\d/.test(line[i])) cnt += line[i++];
                toks.push({ t: 'mrest', count: cnt ? +cnt : 1, src: { line: lineNo, col: start + 1 } });
                continue;
            }
            if (c === '.' && line[i + 1] === '(') { i++; continue; } // dotted slur
            if (c === '.' && line[i + 1] === '-') { i++; continue; } // dotted tie
            var pitch = readPitch();
            if (pitch) {
                var nl = readLength();
                var ntie = false;
                if (line[i] === '-') { ntie = true; i++; }
                toks.push({ t: 'note', pitch: pitch, len: nl.len, tie: ntie, src: { line: lineNo, col: start + 1 } });
                continue;
            }
            if (userSymbols[c]) { i++; toks.push({ t: 'deco', name: userSymbols[c], src: { line: lineNo, col: start + 1 } }); continue; }
            if (DEFAULT_SYMBOLS[c]) { i++; toks.push({ t: 'deco', name: DEFAULT_SYMBOLS[c], src: { line: lineNo, col: start + 1 } }); continue; }
            // unknown character
            warnings.add('info', 'ignored "' + c + '" in the tune body', { line: lineNo, col: i + 1 }, 'ignored-char:' + c);
            i++;
        }
        return toks;
    }

    // ---------------------------------------------------------------- tune parser

    // Parse one tune into a Score IR.
    function parseAbcTune(tune, opts, warnings) {
        opts = opts || {};
        var lines = tune.fileHeader.concat(tune.lines);
        var lineBase = tune.lineOffset - tune.fileHeader.length;
        var score = {
            fields: [],            // [{key, value}] header fields in order, plus `%` comments
            meter: undefined, meterText: null, unitLen: null, key: null, tempo: null, tempoText: null,
            parts: null, voices: [], fragment: !!tune.fragment, percmap: {}
        };
        var userSymbols = {};
        var macros = [];
        var inHeader = !tune.fragment;
        var voiceById = {};
        var cur = null; // current voice state
        var pendingComments = [];
        (tune.blankLines || []).forEach(function (ln) {
            warnings.add('info', 'blank line inside the tune ignored (a blank line ends a tune in ABC)', { line: ln, col: 1 }, 'blankline');
        });

        function newVoice(id, params) {
            var v = {
                id: id, name: params && params.name || null, clef: params && params.clef || null,
                bars: [], perc: false, transpose: 0, octave: 0,
                // parse state
                key: score.key, meter: score.meter, unitLen: score.unitLen,
                bar: null, barAcc: {}, pendingDecos: [], pendingGchord: null, pendingAnnots: [],
                pendingGraces: null, tuplet: null, brokenNext: null, lastEvent: null, part: null,
                pendingStart: false, pendingEnding: null, overlay: null, lyricTargets: []
            };
            applyKeyToVoice(v, score.key);
            if (params && params.key) applyKeyToVoice(v, params.key);
            voiceById[id] = v;
            score.voices.push(v);
            return v;
        }
        function applyKeyToVoice(v, key) {
            if (!key) return;
            v.key = key;
            if (key.transpose !== undefined) v.transpose = key.transpose;
            if (key.octave !== undefined || key.clefOctave !== undefined) v.octave = (key.octave || 0) + (key.clefOctave || 0);
            if (key.perc !== undefined) v.perc = key.perc;
        }
        function getVoice() {
            if (!cur) cur = newVoice('1', null);
            return cur;
        }

        function defaultUnit() {
            if (score.unitLen) return score.unitLen;
            var m = score.meter;
            if (m && num(R(m.num, m.den)) < 0.75) return R(1, 16);
            return R(1, 8);
        }

        function startBar(v) {
            var b = {
                events: [], nominal: v.meter ? meterBarLength(v.meter) : null, meter: v.meter,
                repStart: v.pendingStart, repEnd: 0, ending: v.pendingEnding, sectionEnd: false,
                comments: pendingComments.splice(0), annots: [], part: v.part, tieNext: false,
                nav: {}, src: null
            };
            v.pendingStart = false;
            v.pendingEnding = null;
            if (v.part !== null && v.partBarStarted !== v.part) { b.partStart = v.part; v.partBarStarted = v.part; }
            v.bar = b;
            v.barAcc = {};
            return b;
        }
        function curBar(v) { return v.bar || startBar(v); }
        function closeBar(v) {
            if (v.bar && (v.bar.events.length || v.bar.repStart || v.bar.ending)) {
                if (v.bar.events.length) {
                    v.bars.push(v.bar);
                } else {
                    // a bar with only structure marks: carry them to the next bar
                    v.pendingStart = v.pendingStart || v.bar.repStart;
                    v.pendingEnding = v.pendingEnding || v.bar.ending;
                    pendingComments = v.bar.comments.concat(pendingComments);
                }
            }
            v.bar = null;
            v.barAcc = {};
        }

        function pitchCode(v, p) {
            var bar = curBar(v);
            var accKey = p.letter + p.octave;
            var semis;
            if (p.acc !== null) {
                semis = p.acc;
                v.barAcc[accKey] = semis;
            } else if (v.barAcc[accKey] !== undefined) {
                semis = v.barAcc[accKey];
            } else {
                semis = (v.key && v.key.acc[p.letter]) || 0;
            }
            return noteCode(p.letter, p.octave + (v.octave || 0), semis) + (v.transpose || 0);
        }

        function takeDecorations(v, ev) {
            var decos = v.pendingDecos.splice(0);
            decos.forEach(function (d) {
                var name = d.name;
                if (name === 'nil' || name === '') return;
                if (DYNAMICS[name] !== undefined) { ev.dyn = DYNAMICS[name]; return; }
                if (NAVIGATION[name]) { ev.nav = ev.nav || {}; ev.nav[name] = true; return; }
                if (ORNAMENTS[name]) { ev.orn = name; return; }
                if (name === 'staccato') { ev.staccato = true; return; }
                if (name === 'fermata' || name === 'invertedfermata') { warnings.add('dropped', 'fermata dropped (it would break the bar grid)', d.src, 'fermata'); return; }
                if (/^(crescendo|diminuendo)[()]$/.test(name)) { warnings.add('dropped', 'crescendo and diminuendo marks dropped', d.src, 'cresc'); return; }
                if (name === 'arpeggio') { ev.arpeggioMark = true; return; }
                warnings.add('dropped', '!' + name + '! dropped (no articulation in TIAMAT)', d.src, 'deco:' + name);
            });
            if (v.pendingGchord) { ev.gchord = v.pendingGchord; v.pendingGchord = null; }
            if (v.pendingAnnots.length) { ev.annots = v.pendingAnnots.splice(0); }
            if (v.pendingGraces) { ev.graces = v.pendingGraces; v.pendingGraces = null; }
        }

        function addEvent(v, ev, tok) {
            var bar = curBar(v);
            // tuplets
            if (v.tuplet && v.tuplet.left > 0) {
                ev.dur = mul(ev.dur, R(v.tuplet.q, v.tuplet.p));
                v.tuplet.left--;
                if (v.tuplet.left === 0) v.tuplet = null;
            }
            // broken rhythm, second half
            if (v.brokenNext) {
                ev.dur = mul(ev.dur, v.brokenNext);
                v.brokenNext = null;
            }
            ev.src = tok.src;
            takeDecorations(v, ev);
            // tie from the previous event
            var last = v.lastEvent;
            if (last && last.tie && last.bar === bar && samePitch(last, ev) && !ev.graces) {
                last.dur = add(last.dur, ev.dur);
                last.tie = ev.tie;
                if (ev.dyn !== undefined && last.dyn === undefined) last.dyn = ev.dyn;
                return last;
            }
            if (last && last.tie && last.bar !== bar && samePitch(last, ev)) {
                ev.tiedFromPrev = true;
                last.bar.tieNext = true;
            }
            if (last && last.tie && !samePitch(last, ev)) last.tie = false;
            ev.bar = bar;
            bar.events.push(ev);
            if (!bar.src) bar.src = tok.src;
            v.lastEvent = ev;
            return ev;
        }

        function lastOverlayEvent(v) {
            var list = v.bar && v.bar.overlays && v.bar.overlays[v.bar.overlays.length - 1];
            return list && list.length ? list[list.length - 1] : null;
        }
        // an event after &: tuplets, broken rhythm and ties within the overlay, like addEvent
        function addOverlayEvent(v, ev, tok) {
            var list = curBar(v).overlays[v.bar.overlays.length - 1];
            if (v.tuplet && v.tuplet.left > 0) {
                ev.dur = mul(ev.dur, R(v.tuplet.q, v.tuplet.p));
                v.tuplet.left--;
                if (v.tuplet.left === 0) v.tuplet = null;
            }
            if (v.brokenNext) {
                ev.dur = mul(ev.dur, v.brokenNext);
                v.brokenNext = null;
            }
            ev.src = tok.src;
            takeDecorations(v, ev);
            var last = list[list.length - 1];
            if (last && last.tie && samePitch(last, ev)) {
                last.dur = add(last.dur, ev.dur);
                last.tie = ev.tie;
                return;
            }
            if (last) last.tie = false;
            list.push(ev);
        }

        function samePitch(a, b) {
            if (a.pitches.length !== b.pitches.length) return false;
            for (var k = 0; k < a.pitches.length; k++) if (a.pitches[k] !== b.pitches[k]) return false;
            return true;
        }

        function applyBroken(v, tok) {
            var last = v.inOverlay ? lastOverlayEvent(v) : v.lastEvent;
            if (!last || (!v.inOverlay && last.bar !== v.bar)) return;
            var f = { 1: [R(3, 2), R(1, 2)], 2: [R(7, 4), R(1, 4)], 3: [R(15, 8), R(1, 8)] }[tok.n];
            var first = tok.dir === '>' ? f[0] : f[1];
            var second = tok.dir === '>' ? f[1] : f[0];
            last.dur = mul(last.dur, first);
            v.brokenNext = second;
        }

        function barLine(v, tok) {
            var k = tok.kind;
            var bar = v.bar;
            var endColons = (/^(:+)/.exec(k) || [, ''])[1].length;
            var startColons = (/(:+)$/.exec(k) || [, ''])[1].length;
            if (k === '::' ) { endColons = 1; startColons = 1; }
            if (bar && bar.events.length) {
                if (endColons) bar.repEnd = endColons + 1;
                if (/\|\]|\|\||\[\|/.test(k)) bar.sectionEnd = true;
                if (tok.ending === null && endColons === 0 && startColons === 0 && /\|/.test(k)) {
                    // plain bar line
                }
                closeBar(v);
            } else if (endColons) {
                // :| right after another bar line: mark the last bar
                var lb = v.bars[v.bars.length - 1];
                if (lb) lb.repEnd = endColons + 1;
                closeBar(v);
            } else {
                if (/\|\]|\|\|/.test(k) && v.bars.length) v.bars[v.bars.length - 1].sectionEnd = true;
                closeBar(v);
            }
            if (startColons) v.pendingStart = true;
            if (tok.ending) v.pendingEnding = parseEnding(tok.ending);
        }

        function parseEnding(s) {
            var nums = [];
            s.split(',').forEach(function (part) {
                var r = /^(\d+)-(\d+)$/.exec(part);
                if (r) { for (var x = +r[1]; x <= +r[2]; x++) nums.push(x); }
                else if (/^\d+$/.test(part)) nums.push(+part);
            });
            return nums;
        }

        function handleField(key, value, src, inline) {
            var v;
            switch (key) {
                case 'K':
                    var k = parseKey(value, warnings, src);
                    if (inHeader || !score.key) {
                        if (!score.key) score.key = k;
                        score.fields.push({ key: 'K', value: value.trim() });
                        score.voices.forEach(function (vv) { if (!vv.bars.length) applyKeyToVoice(vv, k); });
                        inHeader = false;
                        if (cur) applyKeyToVoice(cur, k);
                    } else {
                        v = getVoice();
                        applyKeyToVoice(v, k);
                        if (k.perc !== undefined && k.perc !== v.perc) v.perc = k.perc;
                        if (!inline) pendingComments.push('K:' + value.trim());
                    }
                    return;
                case 'M':
                    var m = parseMeter(value);
                    // the first M: after some bars: those bars get the meter they show
                    if (!inHeader && score.meter === undefined && score.voices.some(function (vv) { return vv.bars.length; })) {
                        score.voices.forEach(function (vv) { if (vv.bar && vv.bar.events.length) closeBar(vv); });
                        defaultMeter();
                    }
                    if (inHeader || score.meter === undefined) {
                        score.meter = m; score.meterText = value.trim();
                        if (inHeader || !score.voices.some(function (vv) { return vv.bars.length; })) {
                            score.fields.push({ key: 'M', value: value.trim() });
                        }
                        score.voices.forEach(function (vv) { vv.meter = m; });
                    } else {
                        v = getVoice();
                        if (v.bar && v.bar.events.length) closeBar(v);
                        v.meter = m;
                        pendingComments.push('M:' + value.trim());
                    }
                    return;
                case 'L':
                    var l = parseFraction(value, R(1, 8));
                    if (inHeader) { score.unitLen = l; score.fields.push({ key: 'L', value: value.trim() }); }
                    else { v = getVoice(); v.unitLen = l; if (!score.unitLen && !score.voices.some(function (vv) { return vv.bars.length; })) { score.unitLen = l; } }
                    score.voices.forEach(function (vv) { if (inHeader) vv.unitLen = l; });
                    return;
                case 'Q':
                    if (inHeader || !score.tempoText) {
                        score.tempoText = value.trim();
                        score.tempo = parseTempo(value);
                        score.fields.push({ key: 'Q', value: value.trim() });
                    } else {
                        pendingComments.push('Q:' + value.trim());
                    }
                    return;
                case 'P':
                    if (inHeader) { score.parts = value.trim(); score.fields.push({ key: 'P', value: value.trim() }); }
                    else {
                        v = getVoice();
                        if (v.bar && v.bar.events.length) closeBar(v);
                        v.part = value.trim();
                        pendingComments.push('P:' + value.trim());
                    }
                    return;
                case 'V':
                    var vm = /^(\S+)\s*(.*)$/.exec(value.trim());
                    if (!vm) return;
                    var params = {};
                    var re = /(\w+)\s*=\s*("[^"]*"|\S+)/g, pm;
                    while ((pm = re.exec(vm[2]))) params[pm[1].toLowerCase()] = pm[2].replace(/^"|"$/g, '');
                    var bare = vm[2].replace(re, ' ').trim();
                    if (/^(treble|bass|alto|tenor|perc)([+\-]8)?/.test(bare)) params.clef = bare.split(/\s+/)[0];
                    var keyParams = Object.keys(params).filter(function (p) { return /^(clef|transpose|octave|middle|stafflines)$/.test(p); })
                        .map(function (p) { return p + '=' + params[p]; }).join(' ');
                    if (keyParams) params.key = parseKey(keyParams, warnings, src);
                    if (!voiceById[vm[1]]) {
                        newVoice(vm[1], params);
                        score.fields.push({ key: 'V', value: value.trim(), comment: true });
                    } else if (params.key) {
                        applyKeyToVoice(voiceById[vm[1]], params.key);
                    }
                    if (!inHeader) {
                        if (cur && cur.bar && cur.bar.events.length && cur !== voiceById[vm[1]]) {
                            // switching voice mid-bar: keep the bar open in that voice
                        }
                        cur = voiceById[vm[1]];
                    }
                    return;
                case 'U':
                    var um = /^\s*(\S)\s*=\s*(.*)$/.exec(value);
                    if (um) {
                        var target = um[2].trim().replace(/^[!+]|[!+]$/g, '');
                        userSymbols[um[1]] = DECORATION_ALIASES[target] || target;
                    }
                    score.fields.push({ key: 'U', value: value.trim() });
                    return;
                case 'm':
                    var mm = /^\s*(\S+)\s*=\s*(.*)$/.exec(value);
                    if (mm) {
                        if (/[n]/.test(mm[1].replace(/^~?[A-Za-z]?/, '')) || /^~[A-Za-z]n/.test(mm[1])) {
                            warnings.add('dropped', 'transposing macro ' + mm[1] + ' not supported', src);
                        } else {
                            macros.push({ from: mm[1], to: mm[2].trim() });
                        }
                    }
                    score.fields.push({ key: 'm', value: value.trim() });
                    return;
                case 'I':
                    if (/^percmap\s/.test(value.trim())) handleDirective(value.trim(), src);
                    score.fields.push({ key: 'I', value: value.trim() });
                    return;
                case 'r':
                    return; // remarks are ignored, as the standard says
                case 'w':
                    warnings.add('info', 'w: lyrics kept as comments; their alignment to notes is lost', src, 'lyrics');
                    pendingComments.push('w:' + value.trim());
                    return;
                case 's':
                    applySymbolLine(value, src);
                    return;
                case 'X':
                    score.fields.push({ key: 'X', value: value.trim() });
                    return;
                case 'T':
                    if (inHeader) score.fields.push({ key: 'T', value: value.trim() });
                    else pendingComments.push('T:' + value.trim());
                    return;
                default:
                    if (inHeader || !cur) score.fields.push({ key: key, value: value.trim() });
                    else pendingComments.push(key + ':' + value.trim());
            }
        }

        // s: symbol line, aligned to the notes of the previous music line
        var lastLineEvents = [];
        function applySymbolLine(value, src) {
            var syms = value.trim().split(/\s+/);
            var idx = 0;
            syms.forEach(function (s) {
                if (s === '|') return;
                if (s === '*') { idx++; return; }
                var ev = lastLineEvents[idx++];
                if (!ev) return;
                var name = s.replace(/^[!+]|[!+]$/g, '');
                if (/^"/.test(s)) return;
                name = DEFAULT_SYMBOLS[name] || DECORATION_ALIASES[name] || name;
                if (DYNAMICS[name] !== undefined) ev.dyn = DYNAMICS[name];
                else if (ORNAMENTS[name]) ev.orn = name;
                else if (name === 'staccato') ev.staccato = true;
                else warnings.add('dropped', '!' + name + '! dropped (no articulation in TIAMAT)', src, 'deco:' + name);
            });
        }

        function handleDirective(text, src) {
            var pm = /^percmap\s+(\S+)\s+(\S+)/.exec(text);
            if (pm) {
                var p = /^([_^=]*)([A-Ga-g])([,']*)$/.exec(pm[1]);
                if (p) {
                    var drum = gmToDrum(pm[2]);
                    if (drum) score.percmap[pm[1]] = drum;
                }
            }
        }

        function expandMacros(line) {
            macros.forEach(function (m) { line = line.split(m.from).join(m.to); });
            return line;
        }

        function handleMusicLine(line, lineNo) {
            line = expandMacros(line);
            var v = getVoice();
            var toks = tokenizeMusic(line, lineNo, userSymbols, warnings);
            var lineEvents = [];
            toks.forEach(function (tok) {
                switch (tok.t) {
                    case 'space': return;
                    case 'deco': v.pendingDecos.push(tok); return;
                    case 'gchord': v.pendingGchord = tok.text; return;
                    case 'annot': v.pendingAnnots.push(tok.text); return;
                    case 'grace': v.pendingGraces = tok.notes; return;
                    case 'slur':
                        warnings.add('info', 'slurs ignored (TIAMAT has no legato)', tok.src, 'slur');
                        return;
                    case 'tie':
                        var tied = v.inOverlay ? lastOverlayEvent(v) : v.lastEvent;
                        if (tied) tied.tie = true;
                        return;
                    case 'tuplet':
                        var p = tok.p;
                        var compound = v.meter && v.meter.den === 8 && v.meter.num % 3 === 0 && v.meter.num > 3;
                        var q = tok.q || ({ 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 }[p] || (compound ? 3 : 2));
                        v.tuplet = { p: p, q: q, left: tok.r || p };
                        return;
                    case 'broken': applyBroken(v, tok); return;
                    case 'overlay':
                        // the notes after & play with the bar's notes; they become channel 1 if it is free
                        var ob = curBar(v);
                        ob.overlays = ob.overlays || [];
                        ob.overlays.push([]);
                        if (ob.overlays.length === 2) warnings.add('dropped', 'a second & overlay in a bar dropped (there is one other channel)', tok.src, 'overlay2');
                        v.inOverlay = true;
                        return;
                    case 'field':
                        handleField(tok.key, tok.value, tok.src, true);
                        v = getVoice();
                        return;
                    case 'bar':
                        v.inOverlay = false;
                        barLine(v, tok);
                        return;
                }
                if (v.inOverlay && tok.t === 'mrest') return;
                var unit = v.unitLen || defaultUnit();
                var ev = null;
                if (tok.t === 'note') {
                    ev = { pitches: [pitchCode(v, tok.pitch)], dur: mul(unit, tok.len), tie: tok.tie };
                    if (v.perc) ev.pitches = [percDrum(tok.pitch, ev.pitches[0])];
                } else if (tok.t === 'chord') {
                    if (!tok.notes.length) return;
                    var codes = [];
                    tok.notes.forEach(function (nt) {
                        var c = pitchCode(v, nt.pitch);
                        if (v.perc) c = percDrum(nt.pitch, c);
                        if (codes.indexOf(c) < 0) codes.push(c);
                    });
                    codes.sort(function (a, b) { return a - b; });
                    ev = { pitches: codes, dur: mul(mul(unit, tok.notes[0].len), tok.len), tie: tok.tie };
                } else if (tok.t === 'rest') {
                    if (tok.invisible) warnings.add('info', 'invisible rests (x) play as rests', tok.src, 'x-rest');
                    ev = { pitches: [], dur: mul(unit, tok.len), tie: false };
                } else if (tok.t === 'mrest') {
                    var barLen = v.meter ? meterBarLength(v.meter) : ONE;
                    for (var r = 0; r < tok.count; r++) {
                        if (v.bar && v.bar.events.length) closeBar(v);
                        var e = addEvent(v, { pitches: [], dur: barLen, tie: false, mrest: true }, tok);
                        lineEvents.push(e);
                        closeBar(v);
                    }
                    return;
                }
                if (ev && v.inOverlay) addOverlayEvent(v, ev, tok);
                else if (ev) lineEvents.push(addEvent(v, ev, tok));
            });
            lastLineEvents = lineEvents;
        }

        // no M: field: the meter the bars show (inferAbcMeter), else 4/4, for every bar so far
        function defaultMeter() {
            var inferred = inferAbcMeter(score);
            score.meter = inferred || { num: 4, den: 4, groups: null, text: '4/4' };
            score.meterDefaulted = true;
            var mLen = meterBarLength(score.meter);
            score.voices.forEach(function (vv) {
                if (!vv.meter) vv.meter = score.meter;
                vv.bars.forEach(function (b) {
                    if (!b.meter) { b.meter = score.meter; b.nominal = mLen; }
                    b.events.forEach(function (e) { if (e.mrest) e.dur = mLen; });
                });
            });
            if (score.voices.some(function (vv) { return vv.bars.length; })) {
                warnings.add('info', inferred ? 'no M: field: read as ' + inferred.text + ', the length of most bars' : 'no M: field, read as 4/4', null);
            }
        }

        function percDrum(p, code) {
            var name = (p.acc === 1 ? '^' : p.acc === -1 ? '_' : p.acc === 0 ? '=' : '') +
                (p.octave >= 5 ? p.letter : p.letter.toUpperCase()) +
                (p.octave > 5 ? "'".repeat(p.octave - 5) : p.octave < 4 ? ','.repeat(4 - p.octave) : '');
            if (score.percmap[name]) return DRUMS[score.percmap[name]];
            var plain = name.replace(/^[_^=]+/, '');
            if (score.percmap[plain]) return DRUMS[score.percmap[plain]];
            var def = { 'F': 'kd', 'c': 'sn', 'g': 'hh', 'a': 'cr', 'f': 'rd' }[plain];
            if (def) return DRUMS[def];
            // nearest default by pitch
            var best = null, bestD = 1e9;
            [['F', 42], ['c', 49], ['g', 56], ['a', 58], ['f', 54]].forEach(function (d) {
                var dist = Math.abs(code - d[1]);
                if (dist < bestD) { bestD = dist; best = d[0]; }
            });
            var drum = { 'F': 'kd', 'c': 'sn', 'g': 'hh', 'a': 'cr', 'f': 'rd' }[best];
            warnings.add('approx', 'percussion note ' + name + ' has no mapping, played as ' + drum, null, 'perc:' + name);
            return DRUMS[drum];
        }

        // ---- main line loop
        for (var li = 0; li < lines.length; li++) {
            var raw = lines[li];
            var lineNo = lineBase + li + 1;
            var line = raw.replace(/\s+$/, '');
            var src = { line: lineNo, col: 1 };
            if (/^%%/.test(line)) {
                handleDirective(line.slice(2).trim(), src);
                if (inHeader || !cur) score.fields.push({ key: '%', value: line.slice(1) });
                else pendingComments.push(line.slice(1));
                continue;
            }
            if (/^%/.test(line)) {
                if (inHeader || !cur) score.fields.push({ key: '%', value: line.slice(1).trim() });
                else pendingComments.push(line.slice(1).trim());
                continue;
            }
            if (line === '') continue;
            var fm = /^([A-Za-z+]):(.*)$/.exec(line);
            if (fm && !(tune.fragment && /^[|:\[]/.test(line))) {
                var key = fm[1], value = fm[2];
                // a continuation joins the previous field
                if (key === '+') {
                    var last = score.fields[score.fields.length - 1];
                    if (last) last.value += ' ' + value.trim();
                    continue;
                }
                while (li + 1 < lines.length && /^\+:/.test(lines[li + 1])) {
                    value += ' ' + lines[++li].slice(2).trim();
                }
                value = value.replace(/%.*$/, '');
                handleField(key, value, src, false);
                continue;
            }
            if (inHeader && !tune.fragment) {
                // music before K: -- the standard requires K: last, but be lenient
                inHeader = false;
            }
            handleMusicLine(line, lineNo);
        }
        score.voices.forEach(function (v) { closeBar(v); v.lastEvent = null; });
        if (pendingComments.length && score.voices.length) {
            var lv = score.voices[0];
            if (lv.bars.length) lv.bars[lv.bars.length - 1].after = (lv.bars[lv.bars.length - 1].after || []).concat(pendingComments);
        }
        if (score.meter === undefined) defaultMeter();
        if (!score.key) score.key = finishKey({ text: '', tonic: 'C', mode: 'maj', sig: 0, acc: {}, explicit: {}, clef: {}, none: false, absent: true });
        score.voices = score.voices.filter(function (v) { return v.bars.length; });
        return score;
    }

    // A tune with no M: field: the meter its bars show, if most closed bars (not whole-bar rests) have
    // one length. Half a whole is 2/4, a whole 4/4, three quarters 6/8 when the bars split at 3/8
    // (else 3/4); others are written in eighths or quarters. Null if there is no such length.
    function inferAbcMeter(score) {
        var counts = {}, bars = {};
        score.voices.forEach(function (v) {
            v.bars.forEach(function (b, i) {
                if (i === v.bars.length - 1 && !b.sectionEnd && !b.repEnd) return; // no bar line after it
                if (!b.events.length || b.events.some(function (e) { return e.mrest; })) return;
                var len = b.events.reduce(function (t, e) { return add(t, e.dur); }, ZERO);
                var k = rstr(len);
                counts[k] = (counts[k] || 0) + 1;
                (bars[k] = bars[k] || []).push(b);
            });
        });
        var best = null, bc = 0;
        Object.keys(counts).forEach(function (k) { if (counts[k] > bc) { bc = counts[k]; best = k; } });
        if (!best) return null;
        var len = parseFraction(best);
        if (cmp(len, R(2)) > 0) return null; // no bar lines: leave it to the split at 4/4
        var text;
        if (eq(len, R(1, 2))) text = '2/4';
        else if (eq(len, ONE)) text = '4/4';
        else if (eq(len, R(3, 4))) {
            var splitsAt3 = bars[best].every(function (b) {
                var t = ZERO;
                return b.events.some(function (e) { t = add(t, e.dur); return eq(t, R(3, 8)); });
            });
            text = splitsAt3 ? '6/8' : '3/4';
        } else {
            var den = len.d < 4 ? 4 : len.d;
            text = mul(len, R(den)).n + '/' + den;
        }
        return parseMeter(text);
    }

    function parseTempo(value) {
        // Q:1/4=120, Q:"Allegro" 1/4=120, Q:120, Q:1/8 3/8=40
        var v = value.replace(/"[^"]*"/g, ' ').trim();
        var m = /((?:\d+\/\d+\s*)+)=\s*(\d+)/.exec(v);
        if (m) {
            var beat = m[1].trim().split(/\s+/).map(function (f) { return parseFraction(f, R(1, 4)); })
                .reduce(add, ZERO);
            return { beat: beat, bpm: +m[2] };
        }
        m = /^(\d+)$/.exec(v);
        if (m) return { beat: R(1, 4), bpm: +m[1] };
        return null;
    }

    // GM drum names or numbers -> TIAMAT drum
    function gmToDrum(s) {
        var nmb = parseInt(s, 10);
        if (!isNaN(nmb)) {
            if (nmb === 35 || nmb === 36) return 'kd';
            if (nmb === 37 || nmb === 38 || nmb === 39 || nmb === 40) return 'sn';
            if (nmb === 42 || nmb === 44 || nmb === 46) return 'hh';
            if (nmb === 49 || nmb === 52 || nmb === 55 || nmb === 57) return 'cr';
            if (nmb === 51 || nmb === 53 || nmb === 59) return 'rd';
            if (nmb >= 41 && nmb <= 50) return 'sn'; // toms
            return null;
        }
        s = s.toLowerCase();
        if (/kick|bass-drum|bass_drum|bd/.test(s)) return 'kd';
        if (/snare|stick|clap|tom/.test(s)) return 'sn';
        if (/hi-?hat|hh/.test(s)) return 'hh';
        if (/crash|splash|china/.test(s)) return 'cr';
        if (/ride|bell|cymbal/.test(s)) return 'rd';
        return DRUMS[s] ? s : null;
    }

    // ================================================================ structure

    // Fix bar lengths and out-of-range pitches, split over-long bars.
    function normalizeVoices(score, opts, warnings) {
        // & overlays become a voice of their own, bar for bar with the voice they are in
        var withOverlays = [];
        score.voices.forEach(function (v) {
            withOverlays.push(v);
            if (!v.isOverlay && v.bars.some(function (b) { return b.overlays && b.overlays.length; })) withOverlays.push(overlayVoice(v, warnings));
        });
        score.voices = withOverlays;
        score.voices.forEach(function (v, vi) {
            // Bars longer than their meter. A whole number of bars is missing its bar lines, and is
            // split at the bar length. Anything else (an ornamental run written into an air, a typo)
            // is played faster to fit the bar: a stretch that does not land on a whole step would
            // leave the rest of the tune off the step grid.
            var out = [];
            var splitCount = 0, fitCount = 0;
            v.bars.forEach(function (bar) {
                var len = bar.events.reduce(function (s, e) { return add(s, e.dur); }, ZERO);
                bar.len = len;
                if (bar.nominal && cmp(len, bar.nominal) > 0 && !bar.events.some(function (e) { return e.mrest; })) {
                    var times = div(len, bar.nominal);
                    if (isInt(times) || num(times) > 2) {
                        var pieces = splitBar(bar, bar.nominal);
                        splitCount += pieces.length - 1;
                        pieces.forEach(function (p) { out.push(p); });
                        return;
                    }
                    var k = div(bar.nominal, len);
                    bar.events.forEach(function (e) { e.dur = mul(e.dur, k); });
                    bar.len = bar.nominal;
                    fitCount++;
                    warnings.add('approx', 'bars longer than M: were played faster to fit the bar', bar.src, 'fit-bar');
                }
                out.push(bar);
            });
            if (splitCount) warnings.add('info', 'bars longer than M: were split at the bar length (' + splitCount + ' bar lines added)', null);
            v.bars = out;

            // range
            var lo = 1e9, hi = -1e9;
            v.bars.forEach(function (b) { b.events.forEach(function (e) { e.pitches.forEach(function (p) { if (p < 85) { lo = Math.min(lo, p); hi = Math.max(hi, p); } }); }); });
            var shift = 0;
            if (lo < NOTE_MIN) shift = Math.ceil((NOTE_MIN - lo) / 12) * 12;
            else if (hi > NOTE_MAX) shift = -Math.ceil((hi - NOTE_MAX) / 12) * 12;
            if (shift && lo + shift >= NOTE_MIN && hi + shift <= NOTE_MAX) {
                warnings.add('approx', 'voice ' + (vi + 1) + ' moved ' + (shift > 0 ? 'up ' : 'down ') + Math.abs(shift / 12) + ' octave(s) to fit c1-b7', null);
            } else if (shift) {
                warnings.add('approx', 'notes outside c1-b7 play as rests', null);
                shift = 0;
            }
            v.bars.forEach(function (b) {
                b.events.forEach(function (e) {
                    e.pitches = e.pitches.map(function (p) {
                        if (p >= 85) return p;
                        p += shift;
                        return p < NOTE_MIN || p > NOTE_MAX ? -1 : p;
                    }).filter(function (p) { return p !== -1; });
                });
            });
        });
    }

    function splitBar(bar, nominal) {
        var pieces = [];
        var curB = cloneBarShell(bar), pos = ZERO;
        curB.repEnd = 0; curB.sectionEnd = false;
        var first = curB;
        bar.events.forEach(function (e) {
            var remaining = e.dur;
            var piece = e;
            while (cmp(add(pos, remaining), nominal) > 0) {
                var room = sub(nominal, pos);
                if (cmp(room, ZERO) > 0) {
                    var head = Object.assign({}, piece, { dur: room, tie: piece.pitches.length > 0 });
                    curB.events.push(head);
                    curB.tieNext = curB.tieNext || piece.pitches.length > 0;
                    piece = Object.assign({}, piece, { tiedFromPrev: piece.pitches.length > 0, dyn: undefined });
                }
                curB.len = nominal;
                pieces.push(curB);
                curB = cloneBarShell(bar);
                curB.repStart = false; curB.ending = null; curB.comments = []; curB.repEnd = 0; curB.sectionEnd = false;
                pos = ZERO;
                remaining = sub(remaining, room);
            }
            curB.events.push(Object.assign(piece, { dur: remaining }));
            pos = add(pos, remaining);
        });
        if (curB.events.length) { curB.len = pos; pieces.push(curB); }
        var last = pieces[pieces.length - 1];
        last.repEnd = bar.repEnd; last.sectionEnd = bar.sectionEnd; last.tieNext = bar.tieNext; last.after = bar.after;
        first.repStart = bar.repStart; first.ending = bar.ending;
        pieces.forEach(function (p) { p.events.forEach(function (e) { e.bar = p; }); });
        return pieces;
    }

    // the first & overlay of each bar, cut or padded with a rest to the bar's length
    function overlayVoice(v, warnings) {
        var ov = { id: v.id + '&', name: '& overlay', bars: [], isOverlay: true, perc: v.perc };
        var cut = false;
        v.bars.forEach(function (b) {
            var nb = Object.assign(cloneBarShell(b), { comments: [] });
            var len = b.events.reduce(function (sum, e) { return add(sum, e.dur); }, ZERO);
            var pos = ZERO;
            ((b.overlays && b.overlays[0]) || []).forEach(function (e) {
                if (cmp(pos, len) >= 0) { cut = true; return; }
                var d = e.dur;
                if (cmp(add(pos, d), len) > 0) { d = sub(len, pos); cut = true; }
                nb.events.push(Object.assign({}, e, { dur: d, bar: nb, tie: false }));
                pos = add(pos, d);
            });
            if (cmp(pos, len) < 0) nb.events.push({ pitches: [], dur: sub(len, pos), tie: false, bar: nb });
            copyBarNav(b, nb);
            ov.bars.push(nb);
        });
        if (cut) warnings.add('approx', '& overlay longer than its bar: cut at the bar line', null);
        return ov;
    }
    // D.C., D.S., fine and coda marks are read per bar: a voice built alongside another needs them
    function copyBarNav(from, to) {
        var nav = null;
        from.events.forEach(function (e) { if (e.nav) nav = Object.assign(nav || {}, e.nav); });
        if (nav && to.events.length) to.events[0].nav = Object.assign({}, to.events[0].nav, nav);
    }
    function cloneBarShell(bar) {
        return { events: [], nominal: bar.nominal, meter: bar.meter, repStart: bar.repStart, repEnd: bar.repEnd,
            ending: bar.ending, sectionEnd: bar.sectionEnd, comments: bar.comments, annots: [], part: bar.part,
            tieNext: false, nav: {}, src: bar.src };
    }

    // Group bars into units: {type: 'bars', bars} | {type: 'repeat', body, endings: [{nums, bars}], count}
    function buildUnits(bars, warnings) {
        var units = [];
        var i = 0;
        var plain = [];
        function flushPlain() { if (plain.length) { units.push({ type: 'bars', bars: plain }); plain = []; } }
        // index of the last place a repeat can implicitly start
        while (i < bars.length) {
            // find the next repeat end from i
            var j = i, start = i, found = -1;
            for (; j < bars.length; j++) {
                if (j > i && bars[j].repStart) break;
                if (bars[j].repEnd) { found = j; break; }
            }
            if (found < 0) {
                // no repeat end before the next start: plain bars up to j
                for (var k = i; k < j; k++) {
                    plain.push(bars[k]);
                }
                if (j < bars.length && j === i) { plain.push(bars[j]); j++; }
                i = j;
                continue;
            }
            // repeat block: start is the last repStart in [i, found], else the last section end, else i
            start = i;
            for (var s = found; s >= i; s--) {
                if (bars[s].repStart) { start = s; break; }
                if (s < found && bars[s].sectionEnd) { start = s + 1; break; }
            }
            for (var p = i; p < start; p++) plain.push(bars[p]);
            flushPlain();
            var block = bars.slice(start, found + 1);
            var firstEnd = -1;
            for (var b = 0; b < block.length; b++) if (block[b].ending) { firstEnd = b; break; }
            var body = firstEnd < 0 ? block : block.slice(0, firstEnd);
            var endings = [];
            var count = bars[found].repEnd;
            var next = found + 1;
            if (firstEnd >= 0) {
                endings.push({ nums: block[firstEnd].ending, bars: block.slice(firstEnd) });
                // following endings
                while (next < bars.length && bars[next].ending) {
                    var e = { nums: bars[next].ending, bars: [bars[next]] };
                    var q = next;
                    var closed = !!(bars[q].repEnd || bars[q].sectionEnd);
                    while (!closed && q + 1 < bars.length && !bars[q + 1].ending && !bars[q + 1].repStart) {
                        q++;
                        e.bars.push(bars[q]);
                        closed = !!(bars[q].repEnd || bars[q].sectionEnd);
                    }
                    if (!closed && e.bars.length > endings[0].bars.length) {
                        // an open final ending: take as many bars as the first ending
                        e.bars = e.bars.slice(0, endings[0].bars.length);
                        q = next + e.bars.length - 1;
                    }
                    endings.push(e);
                    next = q + 1;
                    if (!bars[q].repEnd) break;
                }
                endings.forEach(function (en) { en.nums.forEach(function (nm) { count = Math.max(count, nm); }); });
            }
            units.push({ type: 'repeat', body: body, endings: endings, count: count });
            i = next;
        }
        flushPlain();
        return units;
    }

    // Expand units into play order (array of bars), following repeats and endings.
    function playOrder(units) {
        var out = [];
        units.forEach(function (u) {
            if (u.type === 'bars') { out.push.apply(out, u.bars); return; }
            for (var pass = 1; pass <= u.count; pass++) {
                out.push.apply(out, u.body);
                u.endings.forEach(function (e) { if (e.nums.indexOf(pass) >= 0) out.push.apply(out, e.bars); });
            }
        });
        return out;
    }

    // Parts: P:ABAC, P:A2B, P:(AB)2C
    function expandPartOrder(s) {
        s = s.replace(/[\s.]/g, '');
        var pos = 0;
        function seq() {
            var out = [];
            while (pos < s.length && s[pos] !== ')') {
                var item;
                if (s[pos] === '(') { pos++; item = seq(); pos++; }
                else { item = [s[pos++]]; }
                var nm = '';
                while (pos < s.length && /\d/.test(s[pos])) nm += s[pos++];
                var times = nm ? +nm : 1;
                for (var t = 0; t < times; t++) out = out.concat(item);
            }
            return out;
        }
        return seq();
    }

    // Voice structure: units in play order, with parts and D.C./D.S. unrolled.
    // literal: the bars in play order as written, the pickup not moved (for comparing with abcjs)
    function voiceStructure(score, voice, warnings, literal) {
        var bars = voice.bars;
        var units;
        if (score.parts && bars.some(function (b) { return b.part; })) {
            var order = expandPartOrder(score.parts);
            var byPart = {};
            var partOrder = [];
            var curPart = null;
            bars.forEach(function (b) {
                if (b.part) curPart = b.part;
                var key = curPart || '';
                if (!byPart[key]) { byPart[key] = []; partOrder.push(key); }
                byPart[key].push(b);
            });
            units = [];
            if (byPart['']) units = units.concat(buildUnits(byPart[''], warnings));
            var unitsByPart = {};
            Object.keys(byPart).forEach(function (k) { unitsByPart[k] = buildUnits(byPart[k], warnings); });
            order.forEach(function (p) {
                if (unitsByPart[p]) units = units.concat(unitsByPart[p]);
                else warnings.add('error', 'part ' + p + ' in P: has no music', null);
            });
            warnings.add('info', 'parts unrolled into play order (P:' + score.parts + ')', null);
        } else {
            units = buildUnits(bars, warnings);
        }
        units = unrollNavigation(units, warnings);
        return literal ? units : rotatePickup(units, warnings);
    }

    // A repeat of the whole tune, with no endings, is what the program's loop does anyway: play
    // the body once. Every voice must be one such repeat of the same length, since the program
    // loops only when every channel has finished.
    function loopWholeRepeat(voiceUnits, warnings) {
        var bodyLen = function (u) { return u.body.reduce(function (sum, b) { return add(sum, b.len); }, ZERO); };
        var whole = voiceUnits.length > 0 && voiceUnits.every(function (units) {
            return units.length === 1 && units[0].type === 'repeat' && !units[0].endings.length;
        });
        if (!whole || !voiceUnits.every(function (units) { return eq(bodyLen(units[0]), bodyLen(voiceUnits[0][0])); })) return voiceUnits;
        warnings.add('info', 'the repeat of the whole tune is left to the program\'s loop', null);
        return voiceUnits.map(function (units) { return [{ type: 'bars', bars: units[0].body }]; });
    }

    // A pickup that completes the tune's (or the repeat's) short last bar is moved to the end of
    // it, so every pass ends with the pickup and the bars fall on whole steps. The program loops,
    // so it plays the same; only the very first pickup comes one pass later.
    function rotatePickup(units, warnings) {
        if (!units.length) return units;
        var partial = function (b) { return b && b.nominal && cmp(b.len, b.nominal) < 0; };
        var pickup = function (b) { return partial(b) && cmp(mul(b.len, R(2)), b.nominal) <= 0; };
        var completes = function (last, p) { return partial(last) && eq(add(last.len, p.len), last.nominal); };
        var joined = function (last, p) {
            var nb = Object.assign({}, last, { events: last.events.concat(p.events.map(function (e) { return Object.assign({}, e); })), len: add(last.len, p.len), tieNext: p.tieNext });
            nb.events.forEach(function (e) { e.bar = nb; });
            return nb;
        };
        var u0 = units[0];
        function endBars(u) {
            if (u.type === 'bars') return [u.bars[u.bars.length - 1]];
            if (!u.endings.length) return [u.body[u.body.length - 1]];
            return u.endings.map(function (e) { return e.bars[e.bars.length - 1]; });
        }
        function setEnds(u, p) {
            if (u.type === 'bars') { u.bars[u.bars.length - 1] = joined(u.bars[u.bars.length - 1], p); return; }
            if (!u.endings.length) { u.body[u.body.length - 1] = joined(u.body[u.body.length - 1], p); return; }
            u.endings.forEach(function (e) { e.bars[e.bars.length - 1] = joined(e.bars[e.bars.length - 1], p); });
        }
        var done = false;
        if (u0.type === 'bars' && pickup(u0.bars[0])) {
            var p = u0.bars[0];
            var target = units.length === 1 ? u0 : (units.length === 2 && u0.bars.length === 1 ? units[1] : null);
            if (target && (target !== u0 || u0.bars.length > 1) && endBars(target).every(function (b) { return completes(b, p); })) {
                if (target === u0) u0.bars = u0.bars.slice(1);
                else units = units.slice(1);
                setEnds(target, p);
                done = true;
            }
        } else if (u0.type === 'repeat' && pickup(u0.body[0]) && u0.body.length > 1) {
            var p2 = u0.body[0];
            if (endBars(u0).every(function (b) { return completes(b, p2); })) {
                u0.body = u0.body.slice(1);
                setEnds(u0, p2);
                done = true;
            }
        }
        if (done) warnings.add('approx', 'the pickup was moved to the end of the last bar, so each pass ends with it', null);
        return units;
    }

    function unrollNavigation(units, warnings) {
        // find D.C. / D.S. on events
        var flat = [];
        units.forEach(function (u, ui) {
            var list = u.type === 'bars' ? u.bars : u.body.concat.apply(u.body, u.endings.map(function (e) { return e.bars; }));
            list.forEach(function (b) { flat.push({ bar: b, unit: ui }); });
        });
        function has(b, names) {
            return b.events.some(function (e) { return e.nav && names.some(function (nm) { return e.nav[nm]; }); });
        }
        var jumpIdx = -1;
        for (var i = 0; i < flat.length; i++) {
            if (has(flat[i].bar, ['D.C.', 'D.S.', 'dacapo', 'D.C.alfine', 'D.C.alcoda', 'D.S.alfine', 'D.S.alcoda'])) { jumpIdx = i; break; }
        }
        if (jumpIdx < 0) return units;
        var jb = flat[jumpIdx].bar;
        var fromSegno = has(jb, ['D.S.', 'D.S.alfine', 'D.S.alcoda']);
        var toCoda = has(jb, ['D.C.alcoda', 'D.S.alcoda']) || flat.some(function (f) { return has(f.bar, ['dacoda']); });
        var jumpUnit = flat[jumpIdx].unit;
        var before = units.slice(0, jumpUnit + 1);
        var ju = before[before.length - 1];
        if (ju.type === 'bars' && ju.bars.indexOf(jb) >= 0) {
            before[before.length - 1] = { type: 'bars', bars: ju.bars.slice(0, ju.bars.indexOf(jb) + 1) };
        }
        // the second pass: from start or segno, taking the last pass through repeats, to fine or "to coda"
        var second = [];
        var lastPass = [];
        units.slice(0, jumpUnit + 1).forEach(function (u) {
            if (u.type === 'bars') { lastPass.push.apply(lastPass, u.bars); return; }
            lastPass.push.apply(lastPass, u.body);
            u.endings.forEach(function (e) { if (e.nums.indexOf(u.count) >= 0) lastPass.push.apply(lastPass, e.bars); });
        });
        var startIdx = 0;
        if (fromSegno) {
            for (var s = 0; s < lastPass.length; s++) if (lastPass[s].events.some(function (e) { return e.nav && e.nav.segno; })) { startIdx = s; break; }
        }
        var codaBars = [];
        for (var k = startIdx; k < lastPass.length; k++) {
            var b = lastPass[k];
            second.push(b);
            if (has(b, ['fine'])) break;
            if (toCoda && has(b, ['dacoda', 'coda']) && k > startIdx) break;
            if (b === jb) break;
        }
        if (toCoda) {
            var codaStart = -1;
            for (var c = jumpIdx + 1; c < flat.length; c++) if (has(flat[c].bar, ['coda'])) { codaStart = c; break; }
            if (codaStart < 0) codaStart = jumpIdx + 1;
            for (var d = codaStart; d < flat.length; d++) codaBars.push(flat[d].bar);
        }
        warnings.add('info', 'D.C./D.S. unrolled into play order', null);
        return before.concat([{ type: 'bars', bars: second.concat(codaBars), unrolled: true }]);
    }

    // ================================================================ realize: events in play order

    // events: [{t, dur, pitches}] in whole notes, ties merged, rests merged
    // extraRests: [{bar, nth, dur}], rests the emitter wrote after the nth copy of a bar (emitPlain)
    function realizeUnits(units, extraRests) {
        var out = [];
        var t = ZERO;
        var seen = new Map();
        playOrder(units).forEach(function (bar) {
            bar.events.forEach(function (e) {
                if (e.render) {
                    var W = e.render.items.reduce(function (s, it) { return s + it.w; }, 0);
                    var each = div(e.dur, R(e.render.times));
                    var tt = t;
                    for (var k = 0; k < e.render.times; k++) {
                        e.render.items.forEach(function (it) {
                            var d = mul(each, R(it.w, W));
                            pushEvent(out, { t: tt, dur: d, pitches: it.p ? [it.p] : [] }, false);
                            tt = add(tt, d);
                        });
                    }
                } else {
                    pushEvent(out, { t: t, dur: e.dur, pitches: e.pitches.slice() }, e.tiedFromPrev);
                }
                t = add(t, e.dur);
            });
            var nth = seen.get(bar) || 0;
            seen.set(bar, nth + 1);
            (extraRests || []).forEach(function (x) {
                if (x.bar !== bar || x.nth !== nth) return;
                pushEvent(out, { t: t, dur: x.dur, pitches: [] }, false);
                t = add(t, x.dur);
            });
        });
        return out;
    }
    function pushEvent(out, ev, tied) {
        var last = out[out.length - 1];
        if (last && ((tied && samePitches(last.pitches, ev.pitches)) || (!last.pitches.length && !ev.pitches.length))) {
            last.dur = add(last.dur, ev.dur);
            return;
        }
        out.push(ev);
    }
    function samePitches(a, b) { return a.length === b.length && a.every(function (x, i) { return x === b[i]; }); }

    // ================================================================ ABC -> TIAMAT

    var PROGRAM_LIMIT = 512; // MAX_PROGRAM_SIZE: the compiler can fill the whole buffer

    var DEFAULT_OPTS = { tune: 0, tempo: 'setting', chords: 'arp', chordSymbols: 'drop', ornaments: 'drop',
        graces: 'drop', staccato: 'drop', repeats: 'compress', comments: 'keep', width: 40,
        strict: false }; // strict: a blank line always ends a tune, as the standard says

    function abcToTiamat(abcText, opts) {
        opts = Object.assign({}, DEFAULT_OPTS, opts || {});
        var warnings = new Warnings();
        var tunes = splitTunes(abcText, opts.strict);
        var tune = tunes[Math.min(opts.tune || 0, tunes.length - 1)];
        var score = parseAbcTune(tune, opts, warnings);
        normalizeVoices(score, opts, warnings);
        var result = emitTiamat(score, opts, warnings);
        return { tiamat: result.text, warnings: warnings.list, stats: result.stats, score: score, events: result.events, stepsPerWhole: result.stepsPerWhole, tempo: result.tempo };
    }

    // Parse an ABC tune to the IR and its realized events (for tests): {score, voices: [{events}]}.
    // opts.literal keeps the pickup where it is written.
    function abcEvents(abcText, opts) {
        opts = Object.assign({}, DEFAULT_OPTS, opts || {});
        var warnings = new Warnings();
        var tunes = splitTunes(abcText, opts.strict);
        var score = parseAbcTune(tunes[Math.min(opts.tune || 0, tunes.length - 1)], opts, warnings);
        normalizeVoices(score, opts, warnings);
        return { score: score, voices: score.voices.map(function (v) { return realizeUnits(voiceStructure(score, v, new Warnings(), opts.literal)); }), warnings: warnings.list };
    }

    // split text at spaces into lines of at most `width`
    function wrapText(text, width) {
        var out = [], line = '';
        text.split(' ').forEach(function (w) {
            if (line && (line + ' ' + w).length > width) { out.push(line); line = w; }
            else line = line ? line + ' ' + w : w;
        });
        out.push(line);
        return out;
    }

    function asciiComment(s, mode) {
        if (mode === 'ascii' || mode === 'keep') {
            // the cartridge font is ASCII: transliterate
            s = s.normalize ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : s;
            s = s.replace(/[^\x20-\x7e]/g, '?');
        }
        return s;
    }

    function emitTiamat(score, opts, warnings) {
        var lines = [];
        var comments = opts.comments !== 'strip';
        // a field comment that wraps goes on with +: lines, which ABC joins back onto the field
        function comment(text, isField) {
            if (!comments) return;
            wrapText(asciiComment(text, opts.comments), opts.width - 2 - (isField ? 2 : 0)).forEach(function (l, i) {
                lines.push('; ' + (isField && i > 0 ? '+:' : '') + l);
            });
        }

        score.fields.forEach(function (f) {
            // a commented-out field (%Q:60) keeps its %, so the way back does not bring it to life
            if (f.key === '%') comment(/^\s*[A-Za-z+]:/.test(f.value) ? '%' + f.value.trim() : f.value);
            else comment(f.key + ':' + f.value, true);
        });
        // key and scale
        var k = score.key;
        if (k) {
            var settings = [];
        var keyLine = '';
            if (k.tiamatKey) settings.push('key=' + k.tiamatKey);
            if (k.tiamatScale !== null && k.tiamatScale !== undefined) settings.push('scale=' + k.tiamatScale);
            var keyLine = settings.join(' ');
            if (k.tonic && k.tiamatScale === null && !k.absent) warnings.add('info', 'mode "' + k.mode + '" has no TIAMAT scale: key= only', null);
        }

        // time scale: steps per whole note
        var barLen = score.meter ? meterBarLength(score.meter) : null;
        var voices = score.voices.slice();
        if (!barLen) {
            // free meter: use the first bar's length
            var fb = voices[0] && voices[0].bars[0];
            barLen = fb ? fb.len : ONE;
        }
        var stepsPerWhole = div(ONE, barLen);
        var tempoSetting = TEMPO_DEFAULT;
        if (opts.tempo === 'setting' && score.tempo) {
            // a step lasts 8 / tempo seconds: the nearest tempo= to the written seconds per bar
            var sBar = num(barLen) / num(score.tempo.beat) * 60 / score.tempo.bpm;
            tempoSetting = Math.max(1, Math.min(15, Math.round(TEMPO_DEFAULT / sBar)));
            var pct = Math.round(1000 * sBar * tempoSetting / TEMPO_DEFAULT) / 10;
            if (Math.abs(pct - 100) > 2) warnings.add('approx', 'tempo Q:' + score.tempoText + ' set as tempo=' + tempoSetting + ' (' + pct + '% of the written tempo)', null, 'tempo');
        } else if (opts.tempo === 'match' && score.tempo) {
            var secPerBar = num(barLen) / num(score.tempo.beat) * 60 / score.tempo.bpm;
            if (Math.abs(secPerBar - 1) > 0.1) {
                var best = null;
                for (var g = 1; g <= 15; g++) for (var a = 1; a <= 15; a++) {
                    var err = Math.abs(a / g - secPerBar);
                    if (!best || err < best.err - 1e-9) best = { a: a, g: g, err: err };
                }
                var ag = R(best.a, best.g);
                stepsPerWhole = mul(ag, stepsPerWhole);
                warnings.add('approx', 'tempo ' + score.tempoText + ' matched as ' + rstr(ag) + ' steps per bar (' + (Math.round(1000 * best.a / best.g / secPerBar) / 10) + '% of the written tempo)', null);
            }
        } else if (score.tempo && opts.tempo === 'bar') {
            var spb = num(barLen) / num(score.tempo.beat) * 60 / score.tempo.bpm;
            if (Math.abs(spb - 1) > 0.02) warnings.add('approx', 'one bar per second: Q:' + score.tempoText + ' plays at ' + Math.round(100 * spb) + '% speed', null, 'tempo');
        }

        // & overlays take channel 1 when the tune has one voice; written notes come before the
        // chord symbol bass and split chords
        if (voices.some(function (v) { return v.isOverlay; })) {
            var plain = voices.filter(function (v) { return !v.isOverlay; });
            if (plain.length === 1) warnings.add('info', '& overlays play on channel 1', null);
            else {
                warnings.add('dropped', '& voice overlays dropped: both channels have a voice', null);
                voices = plain;
            }
        }
        // chord symbols as a bass voice
        if (opts.chordSymbols === 'bass') {
            if (voices.length >= 2) warnings.add('dropped', 'chord symbols dropped: no free channel for the bass', null);
            else if (voices.length === 1) voices.push(bassVoice(voices[0], warnings));
        } else {
            var nsym = 0;
            voices.forEach(function (v) { v.bars.forEach(function (b) { b.events.forEach(function (e) { if (e.gchord) nsym++; }); }); });
            if (nsym) warnings.add('dropped', nsym + ' chord symbol(s) dropped', null);
        }
        // chords split across channels
        if (opts.chords === 'split' && voices.length === 1 && voices[0].bars.some(function (b) { return b.events.some(function (e) { return e.pitches.length > 1; }); })) {
            voices.push(splitVoice(voices[0]));
        }
        if (voices.length > 2) {
            warnings.add('dropped', (voices.length - 2) + ' voice(s) past the second dropped', null);
            voices = voices.slice(0, 2);
        }

        if (opts.tempo === 'match' && !eq(mul(stepsPerWhole, barLen), ONE)) comment('Q matched: ' + rstr(mul(stepsPerWhole, barLen)) + ' steps per bar');
        // tempo is global: it goes with channel 0's settings
        var tempoText = tempoSetting !== TEMPO_DEFAULT ? 'tempo=' + tempoSetting : '';
        var firstLine = [tempoText, keyLine].filter(Boolean).join(' ');
        if (voices.length <= 1 && firstLine) lines.push(firstLine);
        var ctx = { opts: opts, warnings: warnings, stepsPerWhole: stepsPerWhole,
            framesPerWhole: num(stepsPerWhole) * framesPerStep(tempoSetting), score: score };
        var allEvents = [];
        var voiceUnits = voices.map(function (v) { return voiceStructure(score, v, warnings); });
        if (opts.repeats !== 'unroll') voiceUnits = loopWholeRepeat(voiceUnits, warnings);
        voices.forEach(function (v, vi) {
            if (voices.length > 1) {
                lines.push('ch' + vi + ':');
                if (v.isOverlay) comment('& overlay');
                else if (v.name || v.id) comment('V:' + v.id + (v.name ? ' ' + v.name : ''));
                // settings belong to their channel, and nothing may come before ch0:
                var chLine = vi === 0 ? firstLine : keyLine;
                if (chLine) lines.push(chLine);
            }
            var units = voiceUnits[vi];
            prepareEvents(units, ctx);
            ctx.extraRests = [];
            ctx.barSeen = new Map();
            var items = emitUnits(units, ctx);
            items.forEach(splitRests);
            allEvents.push(realizeUnits(units, ctx.extraRests));
            var scope = { vol: null };
            items.forEach(function (node) { printTop(node, lines, opts.width, comments, scope); });
        });

        var text = lines.join('\n') + '\n';
        var parsed = parseTiamat(text);
        var stats = { bytes: estimateSize(parsed), chars: text.length, rows: lines.length,
            cols: lines.reduce(function (m, l) { return Math.max(m, l.length); }, 0) };
        if (stats.bytes > PROGRAM_LIMIT) warnings.add('error', 'about ' + stats.bytes + ' bytes compiled: over the ' + PROGRAM_LIMIT + ' bytes the compiler accepts', null);
        // the 7800 editor has 24 rows, but the compiler stops before the last one (read_token in tiamat.c)
        if (stats.rows > 24) warnings.add('info', stats.rows + ' rows: more than the 7800 editor\'s 24', null, 'rows');
        if (stats.cols > 40) warnings.add('info', 'lines of ' + stats.cols + ' columns: wider than the 7800 editor\'s 40', null, 'cols');
        return { text: text, stats: stats, events: allEvents, stepsPerWhole: stepsPerWhole, tempo: tempoSetting };
    }

    function bassVoice(v, warnings) {
        var bv = { id: 'bass', name: 'chord symbols', bars: [] };
        var held = null;
        v.bars.forEach(function (b) {
            var nb = Object.assign(cloneBarShell(b), { len: b.len, repStart: b.repStart, repEnd: b.repEnd, ending: b.ending, sectionEnd: b.sectionEnd, comments: [], part: b.part });
            b.events.forEach(function (e) {
                if (e.gchord) {
                    var root = chordSymbolBass(e.gchord);
                    if (root !== null) held = root;
                    else warnings.add('dropped', 'chord symbol "' + e.gchord + '" not understood', e.src);
                }
                var ev = { pitches: held === null ? [] : [held], dur: e.dur };
                var last = nb.events[nb.events.length - 1];
                if (last && (e.gchord === undefined) && samePitches(last.pitches, ev.pitches)) last.dur = add(last.dur, e.dur);
                else nb.events.push(ev);
            });
            copyBarNav(b, nb);
            bv.bars.push(nb);
        });
        return bv;
    }
    function chordSymbolBass(s) {
        var m = /^([A-G])([#b]?)[^\/]*(?:\/([A-G])([#b]?))?/.exec(s.trim());
        if (!m) return null;
        var L = m[3] || m[1], acc = m[3] ? m[4] : m[2];
        return noteCode(L.toLowerCase(), 2, acc === '#' ? 1 : acc === 'b' ? -1 : 0);
    }
    function splitVoice(v) {
        var sv = { id: 'split', name: 'chord bass', bars: [] };
        v.bars.forEach(function (b) {
            var nb = Object.assign(cloneBarShell(b), { len: b.len, repStart: b.repStart, repEnd: b.repEnd, ending: b.ending, sectionEnd: b.sectionEnd, comments: [], part: b.part, tieNext: b.tieNext });
            b.events.forEach(function (e) {
                var low = e.pitches.length > 1 ? [e.pitches[0]] : [];
                var last = nb.events[nb.events.length - 1];
                if (last && !low.length && !last.pitches.length) last.dur = add(last.dur, e.dur);
                else nb.events.push({ pitches: low, dur: e.dur, tie: e.tie && low.length > 0, tiedFromPrev: e.tiedFromPrev && low.length > 0 });
            });
            copyBarNav(b, nb);
            sv.bars.push(nb);
        });
        // the top voice keeps the top note
        v.bars.forEach(function (b) { b.events.forEach(function (e) { if (e.pitches.length > 1) e.pitches = [e.pitches[e.pitches.length - 1]]; }); });
        v.chordsSplit = true;
        return sv;
    }

    // Apply options that change events: chords, graces, ornaments, staccato. Marks `render`.
    function prepareEvents(units, ctx) {
        var opts = ctx.opts, warnings = ctx.warnings;
        var seen = [];
        function eachBar(f) {
            units.forEach(function (u) {
                var list = u.type === 'bars' ? u.bars : u.body.concat.apply(u.body, u.endings.map(function (e) { return e.bars; }));
                list.forEach(function (b) { if (seen.indexOf(b) < 0) { seen.push(b); f(b); } });
            });
        }
        eachBar(function (bar) {
            var out = [];
            bar.events.forEach(function (e) {
                var frames = num(e.dur) * ctx.framesPerWhole;
                // graces
                if (e.graces && e.graces.length) {
                    if (opts.graces === 'steal' && e.pitches.length) {
                        var gdur = div(e.dur, R(8));
                        var each = div(gdur, R(e.graces.length));
                        e.graces.forEach(function (g) {
                            var code = noteCode(g.pitch.letter, g.pitch.octave, g.pitch.acc !== null ? g.pitch.acc : ((ctx.score.key && ctx.score.key.acc[g.pitch.letter]) || 0));
                            out.push({ pitches: [code], dur: each, grace: true });
                        });
                        e = Object.assign({}, e, { dur: sub(e.dur, gdur) });
                        e.graceGroup = true;
                    } else {
                        warnings.add('dropped', 'grace notes dropped', e.src, 'graces');
                    }
                }
                // ornaments
                if (e.orn) {
                    if (opts.ornaments === 'expand' && e.pitches.length === 1) {
                        e = Object.assign({}, e, { render: ornament(e, ctx) });
                    } else {
                        warnings.add('dropped', 'ornaments (' + e.orn + ') dropped', e.src, 'orn:' + e.orn);
                    }
                }
                if (e.staccato) {
                    if (opts.staccato === 'half' && e.pitches.length) {
                        e = Object.assign({}, e, { render: { items: [{ p: e.pitches[e.pitches.length - 1], w: 1 }, { p: 0, w: 1 }], times: 1 } });
                    } else {
                        warnings.add('dropped', 'staccato dropped (notes already decay with env=0)', e.src, 'staccato');
                    }
                }
                if (e.pitches.length > 1 && !e.render) {
                    if (opts.chords === 'top' || opts.chords === 'split') {
                        e = Object.assign({}, e, { pitches: [e.pitches[e.pitches.length - 1]] });
                        if (opts.chords === 'top') warnings.add('approx', 'chords play their top note', e.src, 'chord-top');
                    } else {
                        var times = Math.max(1, Math.min(15, Math.round(frames / (3 * e.pitches.length))));
                        e = Object.assign({}, e, { render: { items: e.pitches.map(function (p) { return { p: p, w: 1 }; }), times: times } });
                        warnings.add('approx', 'chords played as fast arpeggios', e.src, 'chord-arp');
                    }
                }
                out.push(e);
            });
            var merged = [];
            out.forEach(function (e) {
                var last = merged[merged.length - 1];
                if (last && !last.pitches.length && !e.pitches.length && !last.render && !e.render && e.dyn === undefined) {
                    merged[merged.length - 1] = Object.assign({}, last, { dur: add(last.dur, e.dur), annots: (last.annots || []).concat(e.annots || []) });
                } else merged.push(e);
            });
            bar.events = merged;
            bar.events.forEach(function (e) { e.bar = bar; });
        });
    }

    // scale neighbors for ornaments, in the key
    function scaleNeighbor(code, dir, key) {
        var acc = key ? key.acc : {};
        for (var c = code + dir; c >= 1 && c <= 84; c += dir) {
            var pc = (c - 1) % 12;
            // a scale note: natural letter with the key's accidental
            for (var L in LETTER_PC) {
                var want = (LETTER_PC[L] + (acc[L] || 0) + 12) % 12;
                if (want === pc) return c;
            }
        }
        return code;
    }
    function ornament(e, ctx) {
        var p = e.pitches[0], key = ctx.score.key;
        var up = scaleNeighbor(p, 1, key), down = scaleNeighbor(p, -1, key);
        var frames = num(e.dur) * ctx.framesPerWhole;
        switch (e.orn) {
            case 'roll': return { items: [p, up, p, down, p].map(function (x) { return { p: x, w: 1 }; }), times: 1 };
            case 'trill': return { items: [{ p: p, w: 1 }, { p: up, w: 1 }], times: Math.max(1, Math.min(15, Math.round(frames / 8))) };
            case 'lowermordent': return { items: [{ p: p, w: 1 }, { p: down, w: 1 }, { p: p, w: 6 }], times: 1 };
            case 'uppermordent': return { items: [{ p: p, w: 1 }, { p: up, w: 1 }, { p: p, w: 6 }], times: 1 };
            default: return { items: [{ p: up, w: 1 }, { p: p, w: 1 }, { p: down, w: 1 }, { p: p, w: 1 }], times: 1 };
        }
    }

    // ---------------------------------------------------------------- emitter nodes
    // node: {k: 'cycle', ch: [...], w, rep, mul} | {k: 'alt', ch, w, rep} | {k: 'atom', text, w, rep}
    //       | {k: 'set', text} | {k: 'comment', text}
    function atom(text) { return { k: 'atom', text: text, w: 1, rep: 1, mul: 1 }; }

    // The player's speeds are Q8.8, exact only when a child's weight divides its cycle's total by a
    // power of two: [~@6 d5 c5] starts d5 a frame late. In a cycle whose weights total a power of
    // two, a rest is split into power-of-two parts ([~@4 ~@2 d5 c5]); rests do not retrigger.
    function splitRests(node) {
        if (!node || !node.ch) return;
        node.ch.forEach(splitRests);
        if (node.k !== 'cycle') return;
        var wOf = function (c) { return typeof c.w === 'number' ? c.w : (c.w && c.w.d === 1 ? c.w.n : null); };
        var pow2 = function (x) { return x > 0 && (x & (x - 1)) === 0; };
        var plainRest = function (c) {
            return c.k === 'atom' && c.text === '~' && c.mul === 1 && c.rep === 1 &&
                Object.keys(c).every(function (key) { return /^(k|text|w|rep|mul)$/.test(key); });
        };
        var total = 0;
        for (var i = 0; i < node.ch.length; i++) {
            var w = wOf(node.ch[i]);
            if (w === null || node.ch[i].rep !== 1) return;
            total += w;
        }
        if (!pow2(total) || !node.ch.some(function (c) { return plainRest(c) && !pow2(wOf(c)); })) return;
        var out = [];
        node.ch.forEach(function (c) {
            var w = wOf(c);
            if (!plainRest(c) || pow2(w)) { out.push(c); return; }
            for (var b = 1 << Math.floor(Math.log2(w)); w > 0; b >>= 1) {
                if (w >= b) { var r = atom('~'); r.w = b; out.push(r); w -= b; }
            }
        });
        node.ch = out;
    }
    function cyc(ch) { return { k: 'cycle', ch: ch, w: 1, rep: 1, mul: 1 }; }

    function suffix(node) {
        var s = '';
        if (node.mul && node.mul > 1) s += '*' + node.mul;
        if (node.w && !(node.w.n === 1 && node.w.d === 1) && node.w !== 1) s += '@' + (typeof node.w === 'number' ? node.w : rstr(node.w));
        if (node.rep && node.rep > 1) s += '!' + node.rep;
        return s;
    }

    function emitUnits(units, ctx) {
        var items = [];
        var plainRun = [];
        var vol = { cur: null };
        ctx.vol = vol;
        function flush() {
            if (!plainRun.length) return;
            emitPlain(plainRun, ctx).forEach(function (n) { items.push(n); });
            plainRun = [];
        }
        units.forEach(function (u) {
            if (u.type === 'bars') { plainRun = plainRun.concat(u.bars); return; }
            var node = ctx.opts.repeats === 'unroll' ? null : emitRepeat(u, ctx);
            if (!node || node.unroll) {
                // unroll
                if (node) ctx.warnings.add('info', 'a repeat was unrolled (' + node.unroll + ')', u.body[0] && u.body[0].src);
                for (var pass = 1; pass <= u.count; pass++) {
                    plainRun = plainRun.concat(u.body);
                    u.endings.forEach(function (e) { if (e.nums.indexOf(pass) >= 0) plainRun = plainRun.concat(e.bars); });
                }
                return;
            }
            flush();
            items.push(node);
        });
        flush();
        return items;
    }

    function barSteps(bar, ctx) { return mul(bar.len, ctx.stepsPerWhole); }

    // Group bars (merged by ties) into spans: [{bars, len (steps)}]
    function spansOf(bars, ctx) {
        var spans = [];
        var curS = null;
        bars.forEach(function (b, i) {
            if (!curS) { curS = { bars: [], len: ZERO }; spans.push(curS); }
            curS.bars.push(b);
            curS.len = add(curS.len, barSteps(b, ctx));
            var tiedOn = b.tieNext && bars[i + 1] && bars[i + 1].events[0] && bars[i + 1].events[0].tiedFromPrev;
            if (!tiedOn) curS = null;
        });
        return spans;
    }

    // plain bars: groups of whole steps at the top level
    function emitPlain(bars, ctx) {
        var out = [];
        var spans = spansOf(bars, ctx);
        // which copy of each bar a span holds, counted in play order, for rests outside any bar
        spans.forEach(function (sp) {
            sp.nths = sp.bars.map(function (b) {
                var n = ctx.barSeen ? ctx.barSeen.get(b) || 0 : 0;
                if (ctx.barSeen) ctx.barSeen.set(b, n + 1);
                return n;
            });
        });
        var group = [], acc = ZERO;
        // An unrolled repeat lists the same bar objects once per pass, so padding a bar pads every
        // copy: never pad one that is already written out, and keep the lengths of its spans current.
        var flushedBars = new Set();
        function copiesIn(list, bar) {
            return list.filter(function (sp) { return sp.bars && sp.bars.indexOf(bar) >= 0; }).length;
        }
        function refreshLens(bar) {
            spans.forEach(function (sp) {
                if (sp.bars && sp.bars.indexOf(bar) >= 0) {
                    sp.len = sp.bars.reduce(function (t, b) { return add(t, barSteps(b, ctx)); }, ZERO);
                }
            });
        }
        function flushGroup(pad) {
            if (!group.length) return;
            if (pad) {
                var missing = sub(R(Math.ceil(num(acc))), acc);
                if (cmp(missing, ZERO) > 0) {
                    ctx.warnings.add('approx', 'a partial bar was padded with a rest to a whole step', group[0].bars[0].src);
                    // a pickup at the start gets a leading rest, anything else a trailing one
                    var lead = !out.length && group[0].bars && group[0].bars.length === 1 && partialBar(group[0].bars[0]);
                    if (lead) {
                        var pb = group[0].bars[0];
                        var restEv = { pitches: [], dur: div(missing, ctx.stepsPerWhole), bar: pb };
                        pb.events.unshift(restEv);
                        pb.len = add(pb.len, restEv.dur);
                        pb.padded = true;
                        refreshLens(pb);
                        regroup();
                        return;
                    }
                    // the rest goes into the last bar, where the round trip's ABC puts it
                    var lastSpan = group[group.length - 1];
                    var lb = !lastSpan.rest && lastSpan.bars[lastSpan.bars.length - 1];
                    if (lb && !lb.padded && !flushedBars.has(lb)) {
                        // every copy of the bar in the group gets the rest
                        var each = div(div(missing, R(copiesIn(group, lb))), ctx.stepsPerWhole);
                        lb.events.push({ pitches: [], dur: each, bar: lb });
                        lb.len = add(lb.len, each);
                        lb.padded = true;
                        refreshLens(lb);
                        regroup();
                        return;
                    }
                    // no bar can take the rest: it follows the group, and the realized events need it
                    var tailSpan = null;
                    for (var ti = group.length - 1; ti >= 0 && !tailSpan; ti--) if (!group[ti].rest) tailSpan = group[ti];
                    if (tailSpan && ctx.extraRests) {
                        ctx.extraRests.push({ bar: tailSpan.bars[tailSpan.bars.length - 1], nth: tailSpan.nths[tailSpan.nths.length - 1],
                            dur: div(missing, ctx.stepsPerWhole) });
                    }
                    group.push({ rest: true, len: missing });
                    acc = add(acc, missing);
                }
            }
            out.push.apply(out, groupNodes(group, acc, ctx));
            group.forEach(function (sp) { (sp.bars || []).forEach(function (b) { flushedBars.add(b); }); });
            group = []; acc = ZERO;
        }
        // A group with a short bar in it (a pickup into a later part, a bar cut short by a typo) that
        // never lands on a whole step would pass 15 steps. Pad its first short bar with the rest that
        // puts the group back on the step grid: before a pickup that starts the group, else after.
        function padPartial() {
            var idx = -1;
            for (var i = 0; i < group.length && idx < 0; i++) {
                var gs = group[i];
                if (!gs.rest && gs.bars.length === 1 && partialBar(gs.bars[0]) && !gs.bars[0].padded && !flushedBars.has(gs.bars[0])) idx = i;
            }
            if (idx < 0) return false;
            var pb = group[idx].bars[0];
            // every copy of the bar in the group gets the rest, so they share what is missing
            var missing = div(sub(R(Math.ceil(num(acc))), acc), R(copiesIn(group, pb)));
            ctx.warnings.add('approx', 'a partial bar was padded with a rest to a whole step', pb.src);
            var restEv = { pitches: [], dur: div(missing, ctx.stepsPerWhole), bar: pb };
            if (idx === 0) pb.events.unshift(restEv);
            else pb.events.push(restEv);
            pb.len = add(pb.len, restEv.dur);
            pb.padded = true;
            refreshLens(pb);
            regroup(true);
            return true;
        }
        // after a bar was padded: group again from the start, now that the bars land on whole steps.
        // `open` leaves what does not end on a whole step in the group, for more bars to join.
        function regroup(open) {
            var g = group;
            group = []; acc = ZERO;
            g.forEach(function (sp) {
                group.push(sp);
                acc = add(acc, sp.len);
                if (isInt(acc)) flushGroup(false);
            });
            if (!open && group.length) flushGroup(true);
        }
        spans.forEach(function (sp) {
            if (group.length && !isInt(acc) && num(add(acc, sp.len)) > 15) padPartial();
            group.push(sp);
            acc = add(acc, sp.len);
            if (isInt(acc)) flushGroup(false);
        });
        flushGroup(true);
        // full-bar rests in a row: ~!n
        var merged = [];
        out.forEach(function (n) {
            var last = merged[merged.length - 1];
            if (n.k === 'atom' && n.text === '~' && n.w === 1 && last && last.k === 'atom' && last.text === '~' && last.w === 1 && last.rep < 15 && !n.pre && !n.post) {
                last.rep++;
            } else merged.push(n);
        });
        return merged;
    }

    function partialBar(b) { return b.nominal && cmp(b.len, b.nominal) < 0; }

    // spans totalling `total` whole steps -> top level nodes (one per group)
    function groupNodes(spans, total, ctx) {
        if (spans.length === 1 && !spans[0].rest) {
            var node = spanNode(spans[0], ctx);
            setWeight(node, spans[0].len);
            return [node];
        }
        if (num(total) > 15) {
            // too long for one group: split at whole steps where possible
            var out = [], g = [], acc = ZERO;
            spans.forEach(function (sp) {
                g.push(sp); acc = add(acc, sp.len);
                if (isInt(acc) && num(acc) > 0 && g.length < spans.length) { out.push.apply(out, groupNodes(g, acc, ctx)); g = []; acc = ZERO; }
            });
            if (g.length === spans.length) {
                // no whole step to split at, and a stretch above 15 does not compile
                ctx.warnings.add('error', 'bars tied over more than 15 steps', spans[0].bars && spans[0].bars[0].src);
                var c = weightedCycle(spans.map(function (sp) { return { node: sp.rest ? atom('~') : spanNode(sp, ctx), len: sp.len }; }), ctx, true);
                return [c || cyc([])];
            }
            if (g.length) out.push.apply(out, groupNodes(g, acc, ctx));
            return out;
        }
        var node2 = weightedCycle(spans.map(function (sp) { return { node: sp.rest ? atom('~') : spanNode(sp, ctx), len: sp.len }; }), ctx, true);
        if (!node2) {
            ctx.warnings.add('error', 'bar lengths need weights above 15', spans[0].bars && spans[0].bars[0].src);
            node2 = cyc(spans.map(function (sp) { return sp.rest ? atom('~') : spanNode(sp, ctx); }));
        }
        setWeight(node2, total);
        return [node2];
    }

    function setWeight(node, steps) {
        if (!isInt(steps)) return;
        node.w = steps.n;
    }

    // children [{node, len}] -> cycle with @ weights, or null if a weight would pass 15
    function weightedCycle(children, ctx, wrapBars) {
        var unit = children.reduce(function (g, c) { return g ? rgcd(g, c.len) : c.len; }, null);
        var ch = [];
        for (var i = 0; i < children.length; i++) {
            var w = div(children[i].len, unit);
            if (!isInt(w) || w.n > 15) return null;
            var node = children[i].node;
            if (node.k === 'atom' && (node.w !== 1 || wrapBars)) node = cyc([node]);
            node.w = w.n;
            ch.push(node);
        }
        return cyc(ch);
    }

    // A span: one bar, or bars joined by ties -> a node (cycle or bare atom)
    function spanNode(span, ctx) {
        var events = [];
        span.bars.forEach(function (b) {
            b.events.forEach(function (e) {
                var last = events[events.length - 1];
                if (e.tiedFromPrev && last && samePitches(last.pitches, e.pitches) && !last.render && !e.render) {
                    events[events.length - 1] = Object.assign({}, last, { dur: add(last.dur, e.dur) });
                } else events.push(e);
            });
        });
        var bar = span.bars[0];
        var total = span.bars.reduce(function (s, b) { return add(s, b.len); }, ZERO);
        var node;
        if (events.length === 1 && !events[0].render) {
            node = eventNode(events[0], ctx);
        } else {
            var full = span.bars.length === 1 && bar.nominal && eq(bar.len, bar.nominal);
            var meter = full ? bar.meter : null;
            // a bar padded past its meter is grouped by the meter the ABC side writes for it ([M:7/8])
            if (span.bars.length === 1 && bar.nominal && bar.meter && cmp(bar.len, bar.nominal) > 0) {
                var den = bar.meter.den;
                if (!isInt(mul(bar.len, R(den)))) den = lcm(den, bar.len.d);
                meter = parseMeter(mul(bar.len, R(den)).n + '/' + den);
            }
            node = seqNode(events, total, meter, ctx);
        }
        // comments and annotations
        var pre = [];
        span.bars.forEach(function (b) { (b.comments || []).forEach(function (c) { pre.push(c); }); });
        if (pre.length) node.pre = pre;
        var post = [];
        span.bars.forEach(function (b) {
            b.events.forEach(function (e) { (e.annots || []).forEach(function (a) { post.push(a); }); });
            (b.after || []).forEach(function (a) { post.push(a); });
        });
        if (post.length) node.post = post;
        return node;
    }

    function eventNode(e, ctx) {
        var n;
        if (e.render) {
            var items = e.render.items.map(function (it) { var a = atom(it.p ? noteName(it.p) : '~'); a.w = it.w; return a; });
            n = cyc(items);
            n.mul = e.render.times;
        } else {
            n = atom(e.pitches.length ? noteName(e.pitches[e.pitches.length - 1]) : '~');
        }
        if (e.dyn !== undefined) n.dyn = e.dyn;
        return n;
    }

    // a sequence of events lasting `total` whole notes -> cycle node
    function seqNode(events, total, meter, ctx) {
        // all equal: flat
        var allEqual = events.every(function (e) { return eq(e.dur, events[0].dur); });
        if (!allEqual && meter) {
            var beat = meterBeat(meter);
            var levels = [beat];
            var barLen = meterBarLength(meter);
            var beats = div(barLen, beat);
            if (isInt(beats) && beats.n >= 4 && beats.n % 2 === 0) levels.push(mul(beat, R(beats.n / 2)));
            if (meter.groups) levels = [null].concat(levels); // complex meter: group by its parts
            for (var li = 0; li < levels.length; li++) {
                var bounds = levels[li] ? uniformBounds(total, levels[li]) : groupBounds(meter);
                var g = tryGroup(events, bounds, ctx);
                if (g) return g;
            }
        }
        return flatNode(events, ctx);
    }

    function uniformBounds(total, step) {
        var b = [];
        for (var t = ZERO; cmp(t, total) < 0; t = add(t, step)) b.push(t);
        b.push(total);
        return b;
    }
    function groupBounds(meter) {
        var b = [ZERO], t = ZERO;
        meter.groups.forEach(function (g) { t = add(t, R(g, meter.den)); b.push(t); });
        return b;
    }

    // try to group events by boundaries; each event inside one segment or spanning whole segments
    function tryGroup(events, bounds, ctx) {
        var t = ZERO;
        var segs = []; // {start, end, events}
        for (var i = 0; i + 1 < bounds.length; i++) segs.push({ start: bounds[i], end: bounds[i + 1], events: [] });
        var children = [];
        var si = 0;
        for (var ei = 0; ei < events.length; ei++) {
            var e = events[ei];
            var end = add(t, e.dur);
            while (si < segs.length && cmp(segs[si].end, t) <= 0) si++;
            if (si >= segs.length) return null;
            var seg = segs[si];
            if (cmp(end, seg.end) <= 0) {
                seg.events.push(e);
            } else {
                // spans segments: must start on a boundary and end on one
                if (!eq(t, seg.start) || seg.events.length) return null;
                var sj = si;
                while (sj < segs.length && cmp(segs[sj].end, end) < 0) sj++;
                if (sj >= segs.length || !eq(segs[sj].end, end)) return null;
                seg.events.push(e);
                seg.span = sj - si + 1;
                seg.end = segs[sj].end;
                segs.splice(si + 1, sj - si);
            }
            t = end;
        }
        segs.forEach(function (s) {
            if (!s.events.length) return;
            var len = sub(s.end, s.start);
            var node;
            if (s.events.length === 1) node = eventNode(s.events[0], ctx);
            else node = flatNode(s.events, ctx);
            children.push({ node: node, len: len });
        });
        var c = weightedCycle(children, ctx);
        if (!c) return null;
        if (c.ch.length === 1) return null;
        return c;
    }

    // events with weights by duration; merges runs of short notes when a weight passes 15
    function flatNode(events, ctx) {
        var g = events.reduce(function (acc, e) { return acc ? rgcd(acc, e.dur) : e.dur; }, null);
        var total = events.reduce(function (s, e) { return add(s, e.dur); }, ZERO);
        var maxSteps = num(div(total, g));
        for (var m = 1; m <= maxSteps; m++) {
            var u = mul(g, R(m));
            var res = partition(events, u, ctx);
            if (res) return res;
        }
        ctx.warnings.add('error', 'a bar needs weights above 15', events[0].src);
        return cyc(events.map(function (e) { return eventNode(e, ctx); }));
    }

    function partition(events, u, ctx) {
        var ch = [];
        var t = ZERO;
        var run = [], runStart = null;
        for (var i = 0; i < events.length; i++) {
            var e = events[i];
            var aligned = isInt(div(t, u));
            var w = div(e.dur, u);
            if (!run.length && aligned && isInt(w)) {
                if (w.n > 15) return null;
                var n = eventNode(e, ctx);
                n.w = w.n;
                ch.push(n);
            } else {
                if (!run.length) {
                    if (!aligned) return null;
                    runStart = t;
                }
                run.push(e);
                var rlen = sub(add(t, e.dur), runStart);
                if (isInt(div(add(t, e.dur), u)) && isInt(div(rlen, u))) {
                    var rw = div(rlen, u);
                    if (rw.n > 15) return null;
                    if (run.length === events.length) return null; // no progress
                    var sub1 = flatNode(run, ctx);
                    sub1.w = rw.n;
                    ch.push(sub1);
                    run = [];
                }
            }
            t = add(t, e.dur);
        }
        if (run.length) return null;
        return cyc(ch);
    }

    // repeat unit -> node, or null to unroll
    function emitRepeat(u, ctx) {
        var bodySteps = u.body.reduce(function (s, b) { return add(s, barSteps(b, ctx)); }, ZERO);
        var count = u.count;
        if (count > 15) { return { unroll: 'more than 15 passes' }; }
        if (!u.endings.length) {
            if (!isInt(bodySteps)) { return { unroll: 'the repeated section is not a whole number of bars' }; }
            var steps = bodySteps.n;
            if (steps <= 15) {
                var spans = spansOf(u.body, ctx);
                var node;
                if (spans.length === 1) {
                    node = spanNode(spans[0], ctx);
                    if (node.k === 'atom') node = cyc([node]);
                    if (steps > 1) node.w = steps;
                } else {
                    node = weightedCycle(spans.map(function (sp) { return { node: spanNode(sp, ctx), len: sp.len }; }), ctx, true);
                    if (!node) { return { unroll: 'bar weights above 15' }; }
                    node.w = steps;
                }
                node.rep = count;
                return node;
            }
            // alternator trick: split into m equal chunks
            for (var m = 2; m <= 15; m++) {
                if (steps % m !== 0 || steps / m > 15 || m * count > 15) continue;
                var chunkLen = steps / m;
                var chunks = [], curC = [], acc = ZERO, ok = true;
                spansOf(u.body, ctx).forEach(function (sp) {
                    curC.push(sp); acc = add(acc, sp.len);
                    if (isInt(acc) && acc.n === chunkLen) { chunks.push(curC); curC = []; acc = ZERO; }
                    else if (num(acc) > chunkLen) ok = false;
                });
                if (!ok || curC.length || chunks.length !== m) continue;
                var choices = chunks.map(function (c) {
                    return weightedCycle(c.map(function (sp) { return { node: spanNode(sp, ctx), len: sp.len }; }), ctx, true);
                });
                if (choices.some(function (c) { return !c; })) continue;
                var alt = { k: 'alt', ch: choices, w: chunkLen, rep: m * count, mul: 1 };
                return alt;
            }
            return { unroll: 'more than 15 bars and no even split' };
        }
        // endings: all passes' endings must have equal length
        var passEndings = [];
        for (var p = 1; p <= count; p++) {
            var e = null;
            u.endings.forEach(function (en) { if (en.nums.indexOf(p) >= 0) e = en; });
            passEndings.push(e);
        }
        if (passEndings.some(function (e) { return !e; })) { return { unroll: 'a pass has no ending' }; }
        var eLen = passEndings.map(function (e) { return e.bars.reduce(function (s, b) { return add(s, barSteps(b, ctx)); }, ZERO); });
        if (eLen.some(function (l) { return !eq(l, eLen[0]); })) { return { unroll: 'endings of unequal length' }; }
        var total = add(bodySteps, eLen[0]);
        if (!isInt(total) || total.n > 15) { return { unroll: 'more than 15 bars with endings' }; }
        // ending choices, one period of the pass order
        var period = count;
        for (var pp = 1; pp <= count; pp++) {
            if (count % pp) continue;
            var okP = true;
            for (var x = 0; x < count; x++) if (passEndings[x] !== passEndings[x % pp]) okP = false;
            if (okP) { period = pp; break; }
        }
        var endNodes = passEndings.slice(0, period).map(function (en) {
            var sps = spansOf(en.bars, ctx);
            if (sps.length === 1) { var nn = spanNode(sps[0], ctx); return nn.k === 'atom' ? cyc([nn]) : nn; }
            return weightedCycle(sps.map(function (sp) { return { node: spanNode(sp, ctx), len: sp.len }; }), ctx, true);
        });
        if (endNodes.some(function (n) { return !n; })) { return { unroll: 'bar weights above 15' }; }
        var altNode = { k: 'alt', ch: endNodes, w: 1, rep: 1, mul: 1 };
        var children = spansOf(u.body, ctx).map(function (sp) { return { node: spanNode(sp, ctx), len: sp.len }; });
        children.push({ node: altNode, len: eLen[0] });
        var outer = weightedCycle(children, ctx, true);
        if (!outer) { return { unroll: 'bar weights above 15' }; }
        if (total.n > 1) outer.w = total.n;
        outer.rep = count;
        return outer;
    }

    // ---------------------------------------------------------------- printing

    // dynamics: emit vol= where a mark is; hoist marks on a first event before its cycle
    function hoistDyn(node) {
        if (node.dyn !== undefined && node.k !== 'atom') { var d = node.dyn; delete node.dyn; return d; }
        if (node.k === 'cycle' && node.ch.length) {
            var d2 = hoistDyn(node.ch[0]);
            return d2;
        }
        if (node.k === 'atom' && node.dyn !== undefined) { var d3 = node.dyn; delete node.dyn; return d3; }
        return undefined;
    }

    // Build a doc tree from a node: {open, close, items: [doc | {text} | {comment}]} or {text}.
    // Dynamics: vol= goes where a mark is; a mark on a cycle's first event is hoisted before it, and
    // the volume is restored after a cycle that changed it, since vol is scoped to its cycle.
    function hoistPre(node) {
        var pre = node.pre || [];
        delete node.pre;
        if ((node.k === 'cycle' || node.k === 'alt') && node.ch.length) pre = pre.concat(hoistPre(node.ch[0]));
        return pre;
    }
    function toDoc(node, scope, out) {
        hoistPre(node).forEach(function (c) { out.push({ comment: c }); });
        var d = hoistDyn(node);
        if (d !== undefined && d !== scope.vol) { out.push({ text: 'vol=' + d }); scope.vol = d; }
        if (node.k === 'atom') {
            out.push({ text: node.text + suffix(node) });
        } else {
            var isAlt = node.k === 'alt';
            var inner = isAlt ? scope : { vol: scope.vol };
            var items = [];
            node.ch.forEach(function (c) { toDoc(c, inner, items); });
            out.push({ open: isAlt ? '<' : '[', close: (isAlt ? '>' : ']') + suffix(node), items: items });
            if (!isAlt && inner.vol !== scope.vol) { out.push({ text: 'vol=' + inner.vol }); scope.vol = inner.vol; }
        }
        if (node.post) node.post.forEach(function (c) { out.push({ comment: c, trailing: true }); });
    }

    function docInline(doc) {
        if (doc.comment !== undefined) return null;
        if (doc.text !== undefined) return doc.text;
        var parts = [];
        for (var i = 0; i < doc.items.length; i++) {
            var p = docInline(doc.items[i]);
            if (p === null) return null;
            parts.push(p);
        }
        return doc.open + parts.join(' ') + doc.close;
    }

    // lay out a doc starting at column `indent`; returns lines (the first without indent).
    // `tail` is the number of characters the enclosing docs append after its last line (their closers).
    function layoutDoc(doc, indent, width, tail) {
        tail = tail || 0;
        var flat = docInline(doc);
        if (flat !== null && indent + flat.length + tail <= width) return [flat];
        if (doc.text !== undefined) return [doc.text];
        if (doc.comment !== undefined) return ['; ' + doc.comment];
        var pad = ' '.repeat(indent + doc.open.length);
        var lines = [];
        var compound = doc.items.some(function (it) { return it.items || it.comment !== undefined; });
        if (compound) {
            // one child per line
            doc.items.forEach(function (it, i) {
                var lastItem = i === doc.items.length - 1;
                var sub = layoutDoc(it, indent + doc.open.length, width, lastItem ? doc.close.length + tail : 0);
                if (it.comment !== undefined && it.trailing && lines.length) {
                    lines[lines.length - 1] += ' ; ' + it.comment;
                    return;
                }
                sub.forEach(function (l, j) {
                    if (j > 0) lines.push(l);
                    else lines.push(i === 0 ? doc.open + l : pad + l);
                });
            });
            if (!lines.length) lines.push(doc.open);
            var last = lines[lines.length - 1];
            if (/;/.test(last.replace(/^ */, '').slice(0, 1)) || /\s;\s/.test(last) && doc.items[doc.items.length - 1].comment !== undefined) {
                lines.push(pad.slice(0, -1) + doc.close);
            } else {
                lines[lines.length - 1] = last + doc.close;
            }
            return lines;
        }
        // atoms: fill lines
        var line = doc.open;
        doc.items.forEach(function (it, i) {
            var t = it.text;
            var sep = i === 0 ? '' : ' ';
            var after = i === doc.items.length - 1 ? doc.close.length + tail : 0;
            if (i > 0 && (line.length + 1 + t.length + after + (lines.length ? 0 : indent)) > width) {
                lines.push(line);
                line = pad + t;
            } else line += sep + t;
        });
        lines.push(line + doc.close);
        // first line carries no indent; following lines are absolute
        return lines.map(function (l, i) { return i === 0 ? l : l; });
    }

    function printTop(node, lines, width, comments, scope) {
        var docs = [];
        toDoc(node, scope, docs);
        docs.forEach(function (doc) {
            if (doc.comment !== undefined) {
                if (!comments) return;
                if (doc.trailing && lines.length && !/;/.test(lines[lines.length - 1])) lines[lines.length - 1] += ' ; ' + doc.comment;
                else lines.push('; ' + doc.comment);
                return;
            }
            var d = comments ? doc : stripComments(doc);
            layoutDoc(d, 0, width).forEach(function (l) { lines.push(l); });
        });
    }
    function stripComments(doc) {
        if (!doc.items) return doc;
        return { open: doc.open, close: doc.close, items: doc.items.filter(function (i) { return i.comment === undefined; }).map(stripComments) };
    }

    // ================================================================ TIAMAT parser

    // AST: {k:'seq', items} items: {k:'cycle'|'alt'|'event'|'set'|'chan'|'comment', ...}
    function parseTiamat(text) {
        var errors = [];
        var pos = 0, line = 1, col = 1;
        var n = text.length;
        var comments = [];
        function err(msg) { errors.push({ message: msg, line: line, col: col }); }
        function adv() { var c = text[pos++]; if (c === '\n') { line++; col = 1; } else col++; return c; }
        function skipWs() {
            while (pos < n) {
                var c = text[pos];
                if (c === ';') {
                    var s = pos, l = line;
                    while (pos < n && text[pos] !== '\n') adv();
                    var trailing = text.slice(text.lastIndexOf('\n', s - 1) + 1, s).trim() !== '';
                    comments.push({ text: text.slice(s + 1, pos).replace(/^ /, ''), line: l, depth: stack.length, trailing: trailing });
                    if (stack.length === 0) top.items.push({ k: 'comment', text: text.slice(s + 1, pos).replace(/^ /, ''), line: l });
                } else if (/\s/.test(c)) adv();
                else break;
            }
        }
        function readSuffixes(node) {
            while (pos < n) {
                var c = text[pos];
                if (c === '*' || c === '!' || c === '@') {
                    var s = pos; adv();
                    var d = '';
                    while (pos < n && /\d/.test(text[pos])) d += adv();
                    var v = d === '' ? NaN : +d;
                    if (isNaN(v) || v < 1 || v > 15) err('number out of range: ' + text.slice(s, pos));
                    if (c === '*') node.mul = (node.mul || 1) * (v || 1);
                    if (c === '!') node.rep = (node.rep || 1) * (v || 1);
                    if (c === '@') node.w = v || 1;
                } else if (c === '?') { adv(); node.skip = (node.skip || 0) + 1; }
                else break;
            }
        }
        var top = { k: 'seq', items: [] };
        var stack = [];
        var curList = top.items;
        while (true) {
            skipWs();
            if (pos >= n) break;
            var c = text[pos];
            var start = { line: line, col: col };
            if (c === '[' || c === '<') {
                adv();
                var node = { k: c === '[' ? 'cycle' : 'alt', items: [], src: start };
                if (c === '<' && text[pos] === '?') { adv(); node.random = true; }
                curList.push(node);
                stack.push({ node: node, list: curList });
                curList = node.items;
                continue;
            }
            if (c === ']' || c === '>') {
                adv();
                var fr = stack.pop();
                if (!fr) { err('unmatched close'); continue; }
                if ((c === ']') !== (fr.node.k === 'cycle')) err('mismatched close');
                curList = fr.list;
                readSuffixes(fr.node);
                continue;
            }
            // word
            var s = pos;
            while (pos < n && !/[\s\[\]<>;]/.test(text[pos])) adv();
            var word = text.slice(s, pos);
            var item = parseWord(word, start, err);
            if (item) curList.push(item);
        }
        if (stack.length) err('unsupported operator: a cycle left open');
        // split channels
        var channels = [];
        var ch = 0;
        function walkTop(items) {
            items.forEach(function (it) {
                if (it.k === 'chan') { ch = it.ch; return; }
                if (!channels[ch]) channels[ch] = [];
                channels[ch].push(it);
            });
        }
        walkTop(top.items);
        return { items: top.items, channels: channels, comments: comments, errors: errors };
    }

    var SETTING_NAMES = { key: 1, scale: 1, tuning: 1, vol: 1, bend: 1, freq: 1, env: 1, adsr: 1, n: 1, tempo: 1 };

    function parseWord(word, src, err) {
        var m = /^ch(\d):$/.exec(word);
        if (m) return { k: 'chan', ch: +m[1], src: src };
        m = /^([a-z]+)=(.*)$/.exec(word);
        if (m && (SETTING_NAMES[m[1]] || m[1].length > 1)) {
            var name = m[1];
            // the compiler matches settings by their first two letters
            var canon = { ke: 'key', sc: 'scale', tu: 'tuning', vo: 'vol', be: 'bend', fr: 'freq', en: 'env', ad: 'env', te: 'tempo', ra: 'tempo' }[name.slice(0, 2)] || (name === 'n' ? 'n' : null);
            if (!canon) { err('unknown setting ' + name); return null; }
            var val = parseValue(m[2]);
            if (!val) err('bad value ' + m[2]);
            return { k: 'set', name: canon, value: val, src: src, text: word };
        }
        // event with arithmetic, bend and suffixes
        var ev = { k: 'event', src: src, text: word };
        var rest = word;
        var core = rest, suf = '';
        // the suffix: * ! @ with digits, or ?, at the end of the word
        var sufm = /((?:[*!@]\d+|\?)+)$/.exec(rest);
        if (sufm) { core = rest.slice(0, rest.length - sufm[1].length); suf = sufm[1]; }
        var opm = /^(.+?)(\|\|~|\|~|%\+|%-|\|\+|\|-|\^\+|\^-|\^|\+|-)(.+)$/.exec(core);
        if (opm) {
            ev.term = parseValue(opm[1]);
            ev.op = opm[2];
            ev.arg = parseValue(opm[3]);
            if (!ev.term || !ev.arg) err('unexpected operator in ' + word);
        } else {
            ev.term = parseValue(core);
            if (!ev.term) ev.term = { k: 'rest', unknown: core };
        }
        var re = /([*!@])(\d+)|(\?)/g, x;
        while ((x = re.exec(suf))) {
            if (x[3]) { ev.skip = (ev.skip || 0) + 1; continue; }
            var v = +x[2];
            if (v < 1 || v > 15) err('number out of range: ' + x[0]);
            if (x[1] === '*') ev.mul = (ev.mul || 1) * v;
            if (x[1] === '!') ev.rep = (ev.rep || 1) * v;
            if (x[1] === '@') ev.w = v;
        }
        return ev;
    }

    // a value: note, number, drum, ~, n, ra, ch0/ch1, p0/p1
    function parseValue(s) {
        if (s === '~') return { k: 'rest' };
        if (/^\d+$/.test(s)) { var v = +s; return v <= 15 ? { k: 'num', v: v } : null; }
        if (s === 'n') return { k: 'var', name: 'n' };
        // tempo shares ra's code: read as a value it is a random note
        if (/^(ra|te)/.test(s)) return { k: 'var', name: 'ra' };
        if (/^p[01]/.test(s)) return { k: 'input', ch: +s[1] };
        var m = /^ch(\d)/.exec(s);
        if (m) return { k: 'chan', ch: +m[1] };
        if (/^(kd|bd|hh|sn|sd|cr|rd)/.test(s)) return { k: 'note', code: DRUMS[s.slice(0, 2)] };
        m = /^([a-g])(#|s)?(\d)?/.exec(s);
        if (m) {
            if (m[3] === '0') return { k: 'note', code: 0 };
            var oct = m[3] ? +m[3] : 4;
            var code = noteCode(m[1], oct, m[2] ? 1 : 0);
            if (oct > 8 || code > 84) return { k: 'note', code: 0 };
            return { k: 'note', code: code };
        }
        return null;
    }

    // Compiled size, from the byte costs of the compiler's IL
    function estimateSize(parsed) {
        var bytes = 0;
        var channelsUsed = 0;
        parsed.channels.forEach(function (items) { if (items && items.length) channelsUsed++; });
        bytes += Math.max(1, channelsUsed);
        function walk(it) {
            switch (it.k) {
                case 'event':
                    bytes += it.op ? 3 : 1;
                    if (it.mul > 1 || it.rep > 1 || (it.w && it.w !== 1) || it.skip) bytes += 8;
                    return;
                case 'set': bytes += 3; return;
                case 'cycle': bytes += 8; it.items.forEach(walk); return;
                case 'alt': bytes += 14 + 5 * it.items.length; it.items.forEach(walk); return;
                default: return;
            }
        }
        parsed.items.forEach(walk);
        return bytes;
    }

    // ================================================================ TIAMAT evaluator

    // A port of the player's runtime, in exact rational time (steps). Returns per channel
    // [{t, dur, code, vol}] with t and dur in steps, plus structure for the ABC emitter.

    var SCALES = [
        [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 26],
        [0, 2, 3, 5, 7, 8, 10, 12, 14, 15, 17, 19, 20, 22, 24, 26],
        [0, 2, 3, 5, 7, 9, 10, 12, 14, 15, 17, 19, 21, 22, 24, 26],
        [0, 1, 3, 5, 7, 8, 10, 12, 13, 15, 17, 19, 20, 22, 24, 25],
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 26]
    ];
    var INV_SCALES = [
        [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 46, 47, 48, 49],
        [0, 1, 2, 4, 5, 6, 7, 8, 10, 11, 12, 13, 46, 47, 48, 50],
        [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 12, 13, 46, 47, 48, 50],
        [0, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 46, 48, 49, 50],
        [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 56, 58, 60, 62],
        [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 46, 47, 48, 49]
    ];
    var SCALE_MODULUS = [7, 7, 7, 7, 12, 8];
    var SCALE_MAX = [0xec, 0xec, 0xec, 0xec, 0xf6, 0xec];
    function u8(x) { return ((x % 256) + 256) % 256; }
    function smod(idx, m) { idx = u8(idx); var s = idx >= 128 ? idx - 256 : idx; return ((s % m) + m) % m; }
    function sdiv12(idx) { idx = u8(idx); var s = idx >= 128 ? idx - 256 : idx; return u8(Math.floor(s / 12)); }
    var MUL_12 = [0, 12, 24, 36, 48, 60, 72, 84, u8(-96), u8(-84), u8(-72), u8(-60), u8(-48), u8(-36), u8(-24), u8(-12)];
    function getOctave(v) { return v >> 5; }
    function getDegree(v) { return (v >> 1) & 0xf; }
    function getSharp(v) { return v & 1; }

    function scaleAdd(a, b, scale) {
        var value = u8((a | b) & 0xe1);
        var x = getDegree(a) + getDegree(b);
        var modulus = SCALE_MODULUS[scale];
        while (x >= modulus) {
            value = value + 0x20;
            if (value > 255) return SCALE_MAX[scale];
            x -= modulus;
        }
        return u8(value + (x << 1));
    }
    function scaleSub(a, b, scale) {
        var value = (a | b) & 0xe1;
        var x = getDegree(a), y = getDegree(b);
        var modulus = SCALE_MODULUS[scale];
        while (x < y) {
            value = value - 0x20;
            if (value < 0x20) return 0x20;
            x += modulus;
        }
        return u8(value + ((x - y) << 1));
    }
    function modScale(x, scale) {
        var m = SCALE_MODULUS[scale];
        if (m === 8) return x & 7;
        return smod(x, m);
    }
    function scaleAddMod(a, b, scale) {
        var x = modScale(u8(getDegree(a) + getDegree(b)), scale);
        return u8(((a | b) & 0xe1) + (x << 1));
    }
    function scaleSubMod(a, b, scale) {
        var x = modScale(u8(getDegree(a) - getDegree(b)), scale);
        return u8(((a | b) & 0xe1) + u8(x << 1));
    }
    function scaleAddOctave(a, b) {
        var o = getOctave(a) + getDegree(b);
        if (o > 7) o = 7;
        return (a & 0x1f) | (o << 5);
    }
    function scaleSubOctave(a, b) {
        var o = u8(getOctave(a) - getDegree(b));
        if (o === 0 || o > 7) o = 1;
        return (a & 0x1f) | (o << 5);
    }
    function scaleSetOctave(a, b) {
        b = getDegree(b);
        if (b === 0) b = 1; else if (b > 7) b = 7;
        return (a & 0x1f) | (b << 5);
    }
    function pitchIntervalFromEvent(event, scale, key) {
        if (event >= 0x60 && event < 0x70) return (event & 0x0f) << 1;
        event = u8(event - key - 1);
        var octave = u8(sdiv12(event) + 1);
        event = smod(event, 12);
        if (scale === 5 && octave === 5 && event === 0) return 0x9e;
        event = INV_SCALES[scale][event];
        return u8(event | (octave << 5));
    }
    function eventFromPitchInterval(val, scale, key) {
        var octave = getOctave(val), degree = getDegree(val);
        if (octave === 0) return 0x60 + degree;
        var sharp = getSharp(val);
        var event = SCALES[scale][degree];
        event = u8(event + MUL_12[octave - 1]);
        event = u8(event + 1 + sharp + key);
        if (event >= 0x55) event = 0x54;
        return event;
    }

    // the runtime's mod(): table lookups that read the byte as signed, except for 2, 4, 8, 10, 16+
    function cMod(x, m) {
        if (m === 2 || m === 4 || m === 8) return x & (m - 1);
        if (m === 10 || m >= 16) return x % m;
        return smod(x, m);
    }

    // the cartridge's 16-bit Galois LFSR with tiamat_test's fixed seed
    function makeRng(seed) {
        var state = seed === undefined ? 0xace1 : seed;
        return function () {
            if (state & 1) state = (state >> 1) ^ 0xb400; else state >>= 1;
            return state & 0xff;
        };
    }

    // Evaluate a parsed program. Returns {channels: [{events, top: [{node, start, end, copy}]}], warnings}
    function evaluate(parsed, opts) {
        opts = opts || {};
        var rng = makeRng(opts.seed);
        var maxSteps = opts.maxSteps || 4096;
        var nch = Math.max(2, parsed.channels.length);
        var chans = [];
        var usage = { random: false, paddle: false, bend: false, env: false, tuning: false, arith: false };
        var altState = new Map();
        // tempo= is global: [{t (steps), tempo}] in time order, from the default at 0
        var tempoMap = [{ t: ZERO, tempo: TEMPO_DEFAULT }];
        for (var c = 0; c < nch; c++) {
            chans.push({
                id: c, items: parsed.channels[c] || [], events: [], top: [],
                key: 37, scale: 0, last: 37, vol: 15, needLast: false, note: 0, done: !(parsed.channels[c] && parsed.channels[c].some(playsSomething)),
                bars: []
            });
        }
        // the player copies the playing note to n when a channel's timer runs out, before settings
        function tick(ch) {
            if (ch.needLast) { if (ch.note !== 0) ch.last = ch.note; ch.needLast = false; }
        }
        function playsSomething(it) { return it.k === 'event' || it.k === 'cycle' || it.k === 'alt'; }

        // runtime value of a term
        function evalVar(ch, v) {
            switch (v.k) {
                case 'rest': return 0;
                case 'note': return v.code;
                case 'num': return 0x60 + v.v;
                case 'var':
                    if (v.name === 'n') return ch.last;
                    if (v.name === 'ra') { usage.random = true; return rng() % 0x55; }
                    return 0;
                case 'chan': return chans[v.ch] ? chans[v.ch].note : 0;
                case 'input': usage.paddle = true; return 16;
            }
            return 0;
        }
        function relPitch(ch, ev) {
            if (ev >= 0x60 && ev < 0x70) {
                var d = ev & 0x0f;
                var m = SCALE_MODULUS[ch.scale];
                d = m === 8 ? d & 7 : smod(d, m);
                return u8(SCALES[ch.scale][d] + ch.key);
            }
            return ev;
        }
        function evalEvent(ch, it) {
            var term = it.term;
            if (!it.op) return evalVar(ch, term);
            usage.arith = true;
            var prior = evalVar(ch, term), arg;
            var key = smod(ch.key - 1, 12);
            switch (it.op) {
                case '+': case '-': case '%+': case '%-': case '^': case '^+': case '^-':
                    var a = pitchIntervalFromEvent(prior, ch.scale, key);
                    var b = pitchIntervalFromEvent(evalVar(ch, it.arg), ch.scale, key);
                    var r;
                    if (it.op === '^+') r = scaleAddOctave(a, b);
                    else if (it.op === '^-') r = scaleSubOctave(a, b);
                    else if (it.op === '^') r = scaleSetOctave(a, b);
                    else if (it.op === '%+') r = scaleAddMod(a, b, ch.scale);
                    else if (it.op === '%-') r = scaleSubMod(a, b, ch.scale);
                    else {
                        if (((a | b) & 0xe0) === 0) a = a | (u8(sdiv12(ch.key - 1) + 1) << 5);
                        r = it.op === '+' ? scaleAdd(a, b, ch.scale) : scaleSub(a, b, ch.scale);
                    }
                    return eventFromPitchInterval(r, ch.scale, key);
                case '|+':
                    arg = it.arg.k === 'num' ? it.arg.v : evalVar(ch, it.arg) & 0x0f;
                    return Math.min(0x54, prior + arg);
                case '|-':
                    arg = it.arg.k === 'num' ? it.arg.v : evalVar(ch, it.arg) & 0x0f;
                    var res = u8(prior - arg);
                    return res >= 0x55 ? 0x54 : res;
                case '|~': case '||~':
                    usage.bend = true;
                    return prior;
            }
            return prior;
        }
        function applySetting(ch, it, scope, t) {
            var v = it.value;
            switch (it.name) {
                case 'tempo':
                    var tv = evalVar(ch, v) & 0x0f;
                    var last = tempoMap[tempoMap.length - 1];
                    if (eq(last.t, t)) tempoMap.pop();
                    tempoMap.push({ t: t, tempo: tv || 1 });
                    usage.tempo = true;
                    return;
                case 'vol':
                    if (v.k === 'input') { usage.paddle = true; scope.vol = 'p' + v.ch; }
                    else scope.vol = (v.k === 'num' ? v.v : evalVar(ch, v) & 0x0f);
                    ch.vol = scope.vol;
                    if (scope.top) ch.topVol = scope.vol;
                    return;
                case 'bend': case 'freq':
                    usage.bend = true; return;
                case 'env': usage.env = true; return;
                case 'tuning': usage.tuning = true; return;
            }
            var val = evalVar(ch, v);
            if (val >= 0x60 && val < 0x70) val = val & 0x0f;
            if (it.name === 'n') ch.last = val;
            if (it.name === 'key') ch.key = val;
            if (it.name === 'scale') ch.scale = val;
        }

        // generator: yields {wait: t} before any action that reads state at time t
        // marks: when set, the start time of each child is recorded there (bar lines of a group)
        function* playList(ch, items, slot, t, scope, skip, topLevel, marks) {
            // items in a cycle share `slot`; returns time consumed
            var entries = [];
            items.forEach(function (it) {
                if (it.k === 'comment' || it.k === 'chan') return;
                var reps = it.rep || 1;
                for (var r = 0; r < reps; r++) entries.push({ it: it, copy: r, reps: reps });
            });
            var W = 0;
            entries.forEach(function (e) { if (e.it.k !== 'set') W += e.it.w || 1; });
            var used = ZERO;
            for (var i = 0; i < entries.length; i++) {
                var it = entries[i].it;
                if (it.k === 'set') {
                    yield { wait: add(t, used) };
                    tick(ch);
                    applySetting(ch, it, scope, add(t, used));
                    continue;
                }
                var share = topLevel ? R(it.w || 1) : mul(slot, R(it.w || 1, W));
                var start = add(t, used);
                var childMarks = null;
                if (topLevel) childMarks = [];
                else if (marks) {
                    if (it.k === 'alt' && (it.w || 1) > 1) childMarks = marks; // multi-bar endings
                    else marks.push(start);
                }
                var consumed = yield* playNode(ch, it, share, start, scope, skip, childMarks);
                if (topLevel) ch.top.push({ node: it, start: start, end: add(start, consumed), copy: entries[i].copy, reps: entries[i].reps, marks: childMarks });
                used = add(used, consumed);
                if (cmp(add(t, used), R(maxSteps)) > 0) return used;
            }
            return used;
        }
        function* playNode(ch, it, slot, t, scope, skip, marks) {
            var times = it.mul || 1;
            if (times > 1) marks = null;
            var each = div(slot, R(times));
            var sk = skip + (it.skip || 0);
            var used = ZERO;
            var arp = opts.chords && it.k === 'cycle' && arpNotes(it);
            var firstEvent = ch.events.length;
            for (var m = 0; m < times; m++) {
                var start = add(t, used);
                var c;
                if (it.k === 'event') c = yield* playEvent(ch, it, each, start, sk);
                else if (it.k === 'cycle') {
                    var inner = { vol: scope.vol };
                    var savedVol = ch.vol;
                    c = yield* playList(ch, it.items, each, start, inner, sk, false, marks);
                    ch.vol = savedVol;
                    scope.vol = savedVol;
                } else if (it.k === 'alt') c = yield* playAlt(ch, it, each, start, scope, sk, marks);
                used = add(used, c);
            }
            // a fast arpeggio of two to four rising notes is a chord (two notes at least a third apart)
            // played once ([c4 e4 g4 c5], a short chord), only notes too fast for a run (2.5 frames)
            if (arp && num(div(each, R(arp.length))) * 60 <= (times > 1 ? 6 : 2.5)) {
                var evs = ch.events.splice(firstEvent);
                ch.events.push({ t: t, dur: used, code: arp[arp.length - 1], chord: arp, vol: evs[0] ? evs[0].vol : ch.vol, src: it.src });
            }
            return used;
        }
        function arpNotes(it) {
            var codes = [];
            for (var i = 0; i < it.items.length; i++) {
                var x = it.items[i];
                if (x.k === 'comment') continue;
                if (x.k !== 'event' || x.op || x.mul || x.rep || x.skip || (x.w && x.w !== 1) || x.term.k !== 'note' || !x.term.code || x.term.code > 84) return null;
                codes.push(x.term.code);
            }
            if (codes.length < 2 || codes.length > 4) return null;
            for (var j = 1; j < codes.length; j++) if (codes[j] <= codes[j - 1]) return null;
            // two notes a step apart are a trill, not a chord
            if (codes.length === 2 && codes[1] - codes[0] < 3) return null;
            return codes;
        }
        function* playAlt(ch, it, slot, t, scope, skip, marks) {
            var choices = [];
            it.items.forEach(function (x) { if (x.k !== 'comment') choices.push(x); });
            if (!choices.length) return ZERO;
            yield { wait: t };
            tick(ch);
            var idx;
            if (it.random) { usage.random = true; idx = cMod(rng(), choices.length); }
            else {
                var st = altState.get(it) || 0;
                idx = st % choices.length;
                altState.set(it, idx + 1);
            }
            var choice = choices[idx];
            if (choice.k === 'set') { applySetting(ch, choice, scope, t); return ZERO; }
            // a choice's @ stretches it past the alternator's slot, and its ! plays it again
            var cslot = mul(slot, R(choice.w || 1));
            var used = ZERO;
            for (var r = 0; r < (choice.rep || 1); r++) {
                used = add(used, yield* playNode(ch, choice, cslot, add(t, used), scope, skip, (choice.rep || 1) > 1 ? null : marks));
            }
            return used;
        }
        function* playEvent(ch, it, slot, t, skip) {
            yield { wait: t };
            tick(ch);
            var code = evalEvent(ch, it);
            if (code !== 0 && skip > 0) {
                usage.random = true;
                if (rng() % (skip + 1) !== 0) code = 0;
            }
            if (code === 0 || code === undefined) code = 0;
            else code = relPitch(ch, code);
            if (code >= 0x55 && code < 0x60 && code > 0x59) code = 0;
            ch.note = code;
            ch.needLast = true;
            ch.events.push({ t: t, dur: slot, code: code, vol: ch.vol, src: it.src });
            return slot;
        }

        // run the channels interleaved by time, one pass of the program at a time. The program loops
        // when every channel has finished; passes: a number, or 'period' to play until every
        // alternator is back on its first choice (at most 16 passes or 64 steps).
        var period = opts.passes === 'period';
        var passes = period ? 16 : (opts.passes || 1);
        var passStart = ZERO;
        var passesPlayed = 0;
        for (var pass = 0; pass < passes; pass++) {
            runPass(passStart);
            passesPlayed++;
            var passEnd = passStart;
            chans.forEach(function (ch) { if (ch.passEnd && cmp(ch.passEnd, passEnd) > 0) passEnd = ch.passEnd; });
            if (eq(passEnd, passStart)) break;
            passStart = passEnd;
            if (!period) continue;
            var home = true;
            altState.forEach(function (v, node) { if (!node.random && v % altLength(node) !== 0) home = false; });
            if (home) break;
            if (num(passStart) >= 64) { usage.periodCapped = true; break; }
        }
        if (period && passesPlayed === passes) usage.periodCapped = true;
        usage.passes = passesPlayed;
        chans.forEach(function (ch) { ch.end = passStart; });

        function altLength(node) { return node.items.filter(function (x) { return x.k !== 'comment'; }).length; }

        function runPass(t0) {
            var gens = chans.map(function (ch) {
                ch.passEnd = null;
                var g = (function* () {
                    var used = yield* playList(ch, ch.items, ONE, t0, { vol: ch.topVol === undefined ? 15 : ch.topVol, top: true }, 0, true);
                    ch.passEnd = add(t0, used);
                    yield { wait: ch.passEnd };
                })();
                return { ch: ch, g: g, next: null, done: ch.done };
            });
            gens.forEach(function (s) { if (!s.done) { var r = s.g.next(); if (r.done) s.done = true; else s.next = r.value; } });
            while (true) {
                var pick = null;
                gens.forEach(function (s) {
                    if (s.done) return;
                    if (!pick || cmp(s.next.wait, pick.next.wait) < 0) pick = s;
                });
                if (!pick) break;
                if (num(pick.next.wait) > maxSteps) { pick.done = true; continue; }
                var r = pick.g.next();
                if (r.done) {
                    pick.done = true;
                    // a channel that stops goes silent
                    pick.ch.note = 0;
                } else pick.next = r.value;
            }
        }
        // drop entries that do not change the tempo
        var tm = [tempoMap[0]];
        tempoMap.slice(1).forEach(function (e) { if (e.tempo !== tm[tm.length - 1].tempo) tm.push(e); });
        return { channels: chans, usage: usage, tempoMap: tm };
    }

    var TEMPO_DEFAULT = 8;
    // frames in one top-level step at tempo= n
    function framesPerStep(tempo) { return 60 * TEMPO_DEFAULT / tempo; }
    // frames from 0 to step t (a number) under a tempo map from evaluate()
    function stepsToFrames(t, tempoMap) {
        var frames = 0, map = tempoMap || [{ t: ZERO, tempo: TEMPO_DEFAULT }];
        for (var i = 0; i < map.length; i++) {
            var from = num(map[i].t);
            if (t <= from) break;
            var to = i + 1 < map.length ? Math.min(t, num(map[i + 1].t)) : t;
            frames += (to - from) * framesPerStep(map[i].tempo);
        }
        return frames;
    }

    // events for comparison: [{t, dur, pitches}] with rests merged, in steps
    function tiamatEvents(text, opts) {
        var parsed = parseTiamat(text);
        var res = evaluate(parsed, opts);
        var result = res.channels.map(function (ch) {
            var out = [], end = ZERO;
            ch.events.forEach(function (e) {
                // silence while the other channel finishes a pass
                if (cmp(e.t, end) > 0) pushEvent(out, { t: end, dur: sub(e.t, end), pitches: [] }, false);
                pushEvent(out, { t: e.t, dur: e.dur, pitches: e.code ? [e.code] : [] }, false);
                end = add(e.t, e.dur);
            });
            return out;
        });
        result.tempoMap = res.tempoMap; // steps to frames, with stepsToFrames()
        return result;
    }

    // ================================================================ TIAMAT -> ABC

    // Q: for a tempo= setting, exact: a beat that divides the bar so the count is a whole number
    function qFromTempo(meter, barLen, stepsPerBar, tempo) {
        var barsPerMinute = 60 / num(stepsPerBar) * tempo / TEMPO_DEFAULT;
        for (var k = 1; k <= 64; k++) {
            var bpm = barsPerMinute * k;
            if (Math.abs(bpm - Math.round(bpm)) < 1e-9) {
                return (k === 1 ? meter.num + '/' + meter.den : rstr(div(barLen, R(k)))) + '=' + Math.round(bpm);
            }
        }
        return meter.num + '/' + meter.den + '=' + Math.round(barsPerMinute);
    }

    var VOL_MARKS = [[4, 'ppp'], [5, 'pp'], [7, 'p'], [9, 'mp'], [11, 'mf'], [12, 'f'], [14, 'ff'], [15, 'fff']];
    function volMark(v) {
        var best = VOL_MARKS[0], bd = 99;
        VOL_MARKS.forEach(function (m) { var d = Math.abs(m[0] - v); if (d < bd) { bd = d; best = m; } });
        return best[1];
    }

    function tiamatToAbc(text, opts) {
        opts = opts || {};
        var warnings = new Warnings();
        var parsed = parseTiamat(text);
        parsed.errors.forEach(function (e) { warnings.add('error', e.message, { line: e.line, col: e.col }); });
        var res = evaluate(parsed, Object.assign({ chords: true, passes: 'period' }, opts));
        var usage = res.usage;
        if (usage.random) warnings.add('approx', 'the program is random: the ABC is one seeded take', null);
        if (usage.paddle) warnings.add('dropped', 'paddle input (p0, p1) has no ABC equivalent', null);
        if (usage.bend) warnings.add('dropped', 'bends (bend=, freq=, |~) have no ABC equivalent', null);
        if (usage.env) warnings.add('dropped', 'env= has no ABC equivalent', null);
        if (usage.tuning) warnings.add('dropped', 'tuning= has no ABC equivalent', null);
        if (usage.arith) warnings.add('info', 'note arithmetic evaluated to plain notes', null);
        if (usage.passes > 1) warnings.add('info', 'alternators: the ABC plays the program ' + usage.passes + ' times, until it repeats', null);
        if (usage.periodCapped) warnings.add('approx', 'the program does not repeat within ' + usage.passes + ' passes: the ABC stops there', null);

        // header from comments
        var fields = [];
        var otherComments = [];
        var topComments = parsed.items.filter(function (it) { return it.k === 'comment'; });
        var firstMusicLine = Infinity;
        parsed.items.forEach(function (it) { if (it.k !== 'comment' && it.src && it.src.line < firstMusicLine) firstMusicLine = it.src.line; });
        var headerComments = topComments.filter(function (c) { return c.line < firstMusicLine; });
        headerComments.filter(function (c) { return !/^Q matched: /.test(c.text); }).forEach(function (c) {
            var m = /^([A-Za-z+]):(.*)$/.exec(c.text);
            if (m) fields.push({ key: m[1], value: m[2] });
            else otherComments.push(c.text);
        });
        function field(k) { for (var i = 0; i < fields.length; i++) if (fields[i].key === k) return fields[i].value; return null; }

        var stepsPerBar = ONE;
        headerComments.forEach(function (c) {
            var m = /^Q matched: (\d+(?:\/\d+)?) steps per bar$/.exec(c.text);
            if (m) stepsPerBar = parseFraction(m[1]);
        });
        headerComments = headerComments.filter(function (c) { return !/^Q matched: /.test(c.text); });
        var channels = res.channels.filter(function (ch) { return ch.events.some(function (e) { return e.code; }); });
        if (!channels.length) channels = [res.channels[0]];

        // meter
        var meter = null;
        var mText = field('M');
        if (mText) meter = parseMeter(mText);
        if (!meter) meter = inferMeter(channels);
        var barLen = meterBarLength(meter);
        // key
        var keyInfo = abcKeyFor(channels, field('K'), parsed);
        // unit length
        var L = field('L') ? parseFraction(field('L'), R(1, 8)) : chooseUnit(channels, barLen);

        var out = [];
        out.push('X:' + (field('X') || '1'));
        var titles = fields.filter(function (f) { return f.key === 'T'; }).map(function (f) { return f.value; });
        if (!titles.length) titles = [otherComments.length ? otherComments.shift() : 'Untitled'];
        titles.forEach(function (t) { out.push('T:' + t); });
        fields.forEach(function (f) {
            if (/^[XTMLKQV]$/.test(f.key)) return;
            if (f.key === 'P') { out.push('% P:' + f.value + ' (parts unrolled)'); return; }
            out.push(f.key === '%' ? '%' + f.value : f.key + ':' + f.value);
        });
        otherComments.forEach(function (c) { out.push(/^%/.test(c) ? c : '% ' + c); });
        out.push('M:' + meter.text);
        out.push('L:' + rstr(L));
        out.push('Q:' + (field('Q') || qFromTempo(meter, barLen, stepsPerBar, res.tempoMap[0].tempo)));
        if (res.tempoMap.length > 1) warnings.add('dropped', 'tempo changes dropped: Q: is the starting tempo=' + res.tempoMap[0].tempo, null);
        if (usage.env || usage.bend || usage.tuning || usage.paddle) {
            parsed.items.forEach(function (it) {
                if (it.k === 'set' && /^(env|bend|freq|tuning)$/.test(it.name)) out.push('% tiamat: ' + it.text);
            });
        }
        var perc = channels.map(function (ch) {
            var notes = ch.events.filter(function (e) { return e.code; });
            return notes.length > 0 && notes.every(function (e) { return e.code >= 85; });
        });
        if (perc.some(Boolean)) PERC_MAP.forEach(function (p) { out.push('%%percmap ' + p[0] + ' ' + p[2]); });
        out.push('K:' + keyInfo.text + (channels.length === 1 && perc[0] ? ' clef=perc' : ''));

        // comments in the music, with the channel they are in
        var labels = parsed.items.filter(function (it) { return it.k === 'chan'; });
        var bodyComments = parsed.comments.filter(function (c) {
            return c.line >= firstMusicLine && !/^(V:|Q matched: )/.test(c.text);
        }).map(function (c) {
            var chId = 0;
            labels.forEach(function (lb) { if (lb.src.line <= c.line) chId = lb.ch; });
            return Object.assign({ ch: chId }, c);
        });
        var ctx = { meter: meter, barLen: barLen, L: L, key: keyInfo, warnings: warnings, wholePerStep: div(barLen, stepsPerBar), stepsPerBar: stepsPerBar, bodyComments: bodyComments };
        channels.forEach(function (ch, ci) {
            if (channels.length > 1) out.push('V:' + (ci + 1) + (perc[ci] ? ' clef=perc' : ''));
            emitAbcChannel(ch, ctx, out, parsed);
        });
        return { abc: out.join('\n') + '\n', warnings: warnings.list };
    }

    var PERC_MAP = [['F', 'kd', 36], ['c', 'sn', 87 - 49], ['g', 'hh', 42], ['a', 'cr', 49], ['f', 'rd', 51]];
    PERC_MAP[1][2] = 38;
    var DRUM_ABC = { 85: 'F', 87: 'c', 86: 'g', 88: 'a', 89: 'f' };

    function inferMeter(channels) {
        var counts = {};
        function note(k) { counts[k] = (counts[k] || 0) + 1; }
        function weights(items) { var w = 0; items.forEach(function (x) { if (x.k !== 'set' && x.k !== 'comment') w += (x.w || 1) * (x.rep || 1); }); return w; }
        function barCycle(node) {
            if (node.k !== 'cycle') return;
            var W = weights(node.items);
            var kids = node.items.filter(function (x) { return x.k !== 'set' && x.k !== 'comment'; });
            if (W === 2 && kids.every(function (x) { return x.k === 'cycle' && weights(x.items) === 3 && (x.w || 1) === 1; })) { note('6/8'); return; }
            if (W === 6 && kids.length === 6) { note('6/8'); return; }
            note({ 2: '2/4', 3: '3/4', 4: '4/4', 6: '6/8', 8: '4/4', 9: '9/8', 12: '12/8', 16: '4/4' }[W] || 'other');
        }
        channels.forEach(function (ch) {
            var seen = new Set();
            ch.top.forEach(function (tp) {
                if (seen.has(tp.node)) return;
                seen.add(tp.node);
                barsOfNode(tp.node, Math.round(num(sub(tp.end, tp.start)) / (tp.reps ? 1 : 1))).forEach(barCycle);
            });
        });
        var best = '4/4', bc = 0;
        Object.keys(counts).forEach(function (k) { if (k !== 'other' && counts[k] > bc) { bc = counts[k]; best = k; } });
        return parseMeter(best);
    }

    // the bar-level cycles inside a top-level node spanning `steps`
    function barsOfNode(node, steps) {
        if (steps <= 1 || !node.items) return [node];
        var kids = node.items.filter(function (x) { return x.k !== 'set' && x.k !== 'comment'; });
        var out = [];
        if (node.k === 'alt') { kids.forEach(function (k) { out = out.concat(barsOfNode(k, steps)); }); return out; }
        if (kids.every(function (x) { return x.k === 'cycle' || x.k === 'alt' || x.k === 'event'; }) && kids.length > 1) {
            kids.forEach(function (k) { if (k.k === 'cycle') out.push(k); else if (k.k === 'alt') out = out.concat(barsOfNode(k, k.w || 1)); });
            return out;
        }
        return [node];
    }

    function chooseUnit(channels, barLen) {
        var counts = {};
        channels.forEach(function (ch) {
            ch.events.forEach(function (e) {
                if (!e.code) return;
                var d = mul(e.dur, barLen);
                if (!isDyadic(d)) return;
                var k = rstr(d);
                counts[k] = (counts[k] || 0) + 1;
            });
        });
        var best = '1/8', bc = 0;
        ['1/8', '1/4', '1/16'].forEach(function (k) { if ((counts[k] || 0) > bc) { bc = counts[k]; best = k; } });
        return parseFraction(best);
    }

    // key for ABC output: {text, acc (letter -> semis), flats}
    function abcKeyFor(channels, comment, parsed) {
        if (comment) {
            var text = comment.trim().split(/\s+/).filter(function (w) { return !/^(transpose|octave)=/.test(w); })
                .map(function (w) { return w.replace(/^((?:clef=)?(?:treble|bass|alto|tenor))[+\-]8$/, '$1'); }).join(' ');
            var k = parseKey(text, new Warnings(), null);
            return { text: text, acc: k.acc, flats: k.sig < 0 || /b/.test(k.tonic || '') };
        }
        // key= and scale= settings at the start of channel 0
        var keyCode = null, scale = 0;
        parsed.items.forEach(function (it) {
            if (it.k === 'set' && it.name === 'key' && keyCode === null && it.value.k === 'note') keyCode = it.value.code;
            if (it.k === 'set' && it.name === 'scale' && it.value.k === 'num') scale = it.value.v;
        });
        if (keyCode !== null) {
            if (scale === 4) return { text: 'none', acc: {}, flats: false };
            var mode = { 0: '', 1: 'm', 2: 'Dor', 3: 'Phr', 5: '' }[scale] || '';
            var modeOff = { 0: 0, 1: -3, 2: -2, 3: -4, 5: 0 }[scale] || 0;
            return keyFromPc((keyCode - 1) % 12, mode, modeOff);
        }
        // infer: the major key needing the fewest accidentals
        var pcs = new Array(12).fill(0);
        channels.forEach(function (ch) { ch.events.forEach(function (e) { if (e.code && e.code < 85) pcs[(e.code - 1) % 12]++; }); });
        var best = null;
        Object.keys(MAJOR_SIG).forEach(function (t) {
            var sig = MAJOR_SIG[t];
            if (Math.abs(sig) > 6) return;
            var acc = sigAccidentals(sig);
            var inKey = {};
            Object.keys(LETTER_PC).forEach(function (L) { inKey[(LETTER_PC[L] + (acc[L] || 0) + 12) % 12] = true; });
            var cost = 0;
            pcs.forEach(function (c, pc) { if (!inKey[pc]) cost += c; });
            if (!best || cost < best.cost || (cost === best.cost && Math.abs(sig) < Math.abs(best.sig))) best = { t: t, sig: sig, cost: cost };
        });
        return { text: best.t, acc: sigAccidentals(best.sig), flats: best.sig < 0 };
    }
    function keyFromPc(pc, mode, modeOff) {
        // choose the spelling of the tonic with the smaller signature
        var best = null;
        Object.keys(MAJOR_SIG).forEach(function (t) {
            var tpc = (LETTER_PC[t[0].toLowerCase()] + (t[1] === '#' ? 1 : t[1] === 'b' ? -1 : 0) + 12) % 12;
            if (tpc !== pc) return;
            var sig = MAJOR_SIG[t] + modeOff;
            if (!best || Math.abs(sig) < Math.abs(best.sig)) best = { t: t, sig: sig };
        });
        if (!best || Math.abs(best.sig) > 7) {
            return { text: 'C', acc: {}, flats: false };
        }
        return { text: best.t + mode, acc: sigAccidentals(best.sig), flats: best.sig < 0 };
    }

    // spell a note code in ABC, given bar accidental state
    function abcPitch(code, ctx, barAcc) {
        if (code >= 85) return DRUM_ABC[code] || 'c';
        var pc = (code - 1) % 12;
        var oct = Math.floor((code - 1) / 12) + 1;
        // candidate spellings: natural letter, sharp of letter below, flat of letter above
        var spellings = [];
        Object.keys(LETTER_PC).forEach(function (L) {
            for (var a = -1; a <= 1; a++) {
                if ((LETTER_PC[L] + a + 12) % 12 === pc) {
                    var o = oct;
                    if (LETTER_PC[L] + a < 0) o = oct + 1; // c flat is b
                    if (LETTER_PC[L] + a > 11) o = oct - 1; // b sharp is c
                    spellings.push({ L: L, a: a, o: o });
                }
            }
        });
        // prefer a spelling that needs no accidental in this bar
        function current(sp) {
            var k = sp.L + sp.o;
            if (barAcc[k] !== undefined) return barAcc[k];
            return ctx.key.acc[sp.L] || 0;
        }
        var pick = null;
        spellings.forEach(function (sp) { if (current(sp) === sp.a && !pick) pick = sp; });
        if (!pick) {
            spellings.forEach(function (sp) {
                if (sp.a === 0 && !pick) pick = sp;
            });
            if (!pick) {
                spellings.forEach(function (sp) { if (!pick && ((ctx.key.flats && sp.a === -1) || (!ctx.key.flats && sp.a === 1))) pick = sp; });
            }
            if (!pick) pick = spellings[0];
        }
        var accText = '';
        if (current(pick) !== pick.a) {
            accText = pick.a === 1 ? '^' : pick.a === -1 ? '_' : '=';
            barAcc[pick.L + pick.o] = pick.a;
        }
        var letter = pick.o >= 5 ? pick.L : pick.L.toUpperCase();
        var marks = pick.o > 5 ? "'".repeat(pick.o - 5) : pick.o < 4 ? ','.repeat(4 - pick.o) : '';
        return accText + letter + marks;
    }

    function abcLength(d, L) {
        var m = div(d, L);
        if (m.n === 1 && m.d === 1) return '';
        if (m.d === 1) return String(m.n);
        if (m.n === 1 && m.d === 2) return '/';
        if (m.n === 1) return '/' + m.d;
        return m.n + '/' + m.d;
    }

    // bars for one channel: [{events: [{t, dur, code, tieIn, tieOut}], start, end}] using the program structure
    function channelBars(ch, stepsPerBar) {
        stepsPerBar = stepsPerBar || ONE;
        var bounds = new Set();
        var end = ch.end || ZERO;
        ch.top.forEach(function (tp) {
            var steps = num(sub(tp.end, tp.start));
            bounds.add(rstr(tp.start));
            var node = tp.node;
            var kids = node.items ? node.items.filter(function (x) { return x.k !== 'set' && x.k !== 'comment'; }) : [];
            var span = sub(tp.end, tp.start);
            // a group of bars: a node over more than one bar whose children are all cycles
            var compound = function (x) { return x.k === 'cycle' || x.k === 'alt'; };
            var isGroup = (node.k === 'cycle' && kids.length > 1 && kids.every(compound)) ||
                (node.k === 'alt' && kids.every(function (x) { return x.k === 'cycle' && x.items.filter(function (y) { return y.k !== 'set' && y.k !== 'comment'; }).every(compound); }));
            // a bar of one note is bracketed only in a group of bars ([[d5]@2 [d5 e5]]: a short bar and
            // a pickup); a beat of one note is written d5@2
            var oneNoteBar = isGroup && node.k === 'cycle' && kids.some(function (x) {
                var inner = x.items ? x.items.filter(function (y) { return y.k !== 'set' && y.k !== 'comment'; }) : [];
                return x.k === 'cycle' && inner.length === 1 && inner[0].k === 'event';
            });
            // and beats are equal, so children of unequal weight in one step are bars too (a short
            // second ending and the next part's pickup: [[a4 d5 d5 c#5 d5@2]@3 [d5 e5]])
            var unequal = isGroup && node.k === 'cycle' && kids.some(function (x) { return String(x.w || 1) !== String(kids[0].w || 1); });
            if (isGroup && (cmp(span, stepsPerBar) > 0 || oneNoteBar || unequal) && tp.marks && tp.marks.length) {
                tp.marks.forEach(function (m) { bounds.add(rstr(m)); });
            } else {
                for (var s = stepsPerBar; cmp(s, span) < 0; s = add(s, stepsPerBar)) bounds.add(rstr(add(tp.start, s)));
            }
        });
        bounds.add(rstr(end));
        // silence while the other channel finishes a pass: bars of the usual length
        var covered = ch.top.map(function (tp) { return [tp.start, tp.end]; }).sort(function (a, b) { return cmp(a[0], b[0]); });
        var gapStart = ZERO;
        covered.concat([[end, end]]).forEach(function (c) {
            for (var g = gapStart; cmp(g, c[0]) < 0; g = add(g, stepsPerBar)) bounds.add(rstr(g));
            if (cmp(c[1], gapStart) > 0) gapStart = c[1];
        });
        var list = Array.from(bounds).map(function (s) { return parseFraction(s); }).sort(cmp);
        var uniq = [];
        list.forEach(function (b) { if (!uniq.length || !eq(uniq[uniq.length - 1], b)) uniq.push(b); });
        var bars = [];
        for (var i = 0; i + 1 < uniq.length; i++) bars.push({ start: uniq[i], end: uniq[i + 1], events: [] });
        // place events, splitting at bar lines
        var evs = [];
        ch.events.forEach(function (e) {
            var last = evs[evs.length - 1];
            if (last && !last.code && !e.code) { last.dur = add(last.dur, e.dur); return; }
            evs.push({ t: e.t, dur: e.dur, code: e.code, chord: e.chord, vol: e.vol });
        });
        var bi = 0;
        evs.forEach(function (e) {
            var t = e.t, remaining = e.dur, first = true;
            while (cmp(remaining, ZERO) > 0) {
                while (bi < bars.length && cmp(bars[bi].end, t) <= 0) bi++;
                if (bi >= bars.length) break;
                var bar = bars[bi];
                var room = sub(bar.end, t);
                var d = cmp(remaining, room) > 0 ? room : remaining;
                bar.events.push({ t: t, dur: d, code: e.code, chord: e.chord, vol: e.vol, tieIn: !first && e.code !== 0, tieOut: cmp(remaining, d) > 0 && e.code !== 0 });
                first = false;
                t = add(t, d);
                remaining = sub(remaining, d);
            }
        });
        // fill silence with rests
        bars.forEach(function (bar) {
            var out = [], t = bar.start;
            bar.events.forEach(function (e) {
                if (cmp(e.t, t) > 0) out.push({ t: t, dur: sub(e.t, t), code: 0 });
                out.push(e);
                t = add(e.t, e.dur);
            });
            if (cmp(bar.end, t) > 0) out.push({ t: t, dur: sub(bar.end, t), code: 0 });
            bar.events = out;
        });
        return bars;
    }

    function barKey(bar) {
        return bar.events.map(function (e) { return rstr(sub(e.t, bar.start)) + ':' + rstr(e.dur) + ':' + (e.chord ? e.chord.join('+') : e.code) + ':' + (e.tieIn ? 1 : 0) + (e.tieOut ? 1 : 0); }).join(' ') + '|' + rstr(sub(bar.end, bar.start));
    }

    function emitAbcChannel(ch, ctx, out, parsed) {
        var bars = channelBars(ch, ctx.stepsPerBar);
        // comments in the music go before (or, after code on their line, after) their bar
        var notes = new Map();
        (ctx.bodyComments || []).forEach(function (c) {
            if (c.ch !== ch.id) return;
            var ev = null;
            ch.events.forEach(function (e) {
                if (!e.src) return;
                if (c.trailing ? e.src.line <= c.line : (e.src.line > c.line && !ev)) ev = c.trailing ? e : (ev || e);
            });
            var bar = null;
            if (ev) bars.forEach(function (b) { if (!bar && cmp(b.start, ev.t) <= 0 && cmp(ev.t, b.end) < 0) bar = b; });
            if (!bar) bar = c.trailing ? bars[bars.length - 1] : bars[0];
            if (!bar) return;
            if (!notes.has(bar)) notes.set(bar, { before: [], after: [] });
            notes.get(bar)[c.trailing ? 'after' : 'before'].push(c.text);
        });
        function commentLines(list) {
            if (!list || !list.length) return;
            if (curLine.trim()) { lines.push(curLine.trim()); curLine = ''; barsOnLine = 0; }
            list.forEach(function (t) {
                if (/^[MLKQV]:/.test(t)) return; // structure the ABC already carries
                lines.push(/^[A-Za-z]:|^%/.test(t) ? t : '%' + t);
            });
        }
        // repeat structure from top-level copies
        var segments = []; // {type: 'plain', bars} | {type: 'repeat', passes: [[bars]]}
        var byStart = {};
        bars.forEach(function (b, i) { byStart[rstr(b.start)] = i; });
        var ti = 0;
        var tops = ch.top;
        var nextBar = 0;
        function gapTo(index) {
            if (index > nextBar) segments.push({ type: 'plain', bars: bars.slice(nextBar, index) });
        }
        while (ti < tops.length) {
            var tp = tops[ti];
            gapTo(byStart[rstr(tp.start)]);
            var j = ti;
            while (j + 1 < tops.length && tops[j + 1].node === tp.node && tops[j + 1].copy === tops[j].copy + 1) j++;
            var passes = [];
            for (var k = ti; k <= j; k++) {
                var a = byStart[rstr(tops[k].start)], z = byStart[rstr(tops[k].end)];
                if (z === undefined) z = bars.length;
                passes.push(bars.slice(a, z));
            }
            // alternator trick: one node played as copies that cycle a period
            if (passes.length > 1) segments.push({ type: 'repeat', passes: passes, node: tp.node });
            else segments.push({ type: 'plain', bars: passes[0] });
            nextBar = byStart[rstr(tops[j].end)];
            if (nextBar === undefined) nextBar = bars.length;
            ti = j + 1;
        }
        gapTo(bars.length);
        // whole-bar rests run: Zn
        var lines = [];
        var curLine = '';
        var barsOnLine = 0;
        var state = { vol: 15 };
        function pushBarText(text, sep) {
            curLine += text + sep;
            barsOnLine++;
            if (barsOnLine >= 4) { lines.push(curLine.trim()); curLine = ''; barsOnLine = 0; }
        }
        // runs of two or more bars of another length are meter changes, and so is any bar longer than
        // the meter (read back without one, it would be played faster to fit the bar)
        var nominal = ctx.barLen;
        var barMeter = new Map();
        var lens = bars.map(function (b) { return mul(sub(b.end, b.start), ctx.wholePerStep); });
        bars.forEach(function (b, i) {
            var l = lens[i];
            if (eq(l, nominal)) return;
            if (cmp(l, nominal) > 0 || (i > 0 && eq(lens[i - 1], l)) || (i + 1 < bars.length && eq(lens[i + 1], l))) {
                var den = ctx.meter.den;
                if (!isInt(mul(l, R(den)))) den = lcm(den, l.d);
                barMeter.set(b, mul(l, R(den)).n + '/' + den);
            }
        });
        var curMeter = ctx.meter.text;
        function meterPrefix(bar) {
            var want = barMeter.get(bar) || ctx.meter.text;
            if (want === curMeter) return '';
            curMeter = want;
            return '[M:' + want + '] ';
        }
        function emitBars(list, opts2) {
            list.forEach(function (bar, i) {
                var sep = ' |';
                if (opts2 && i === list.length - 1 && opts2.lastSep) sep = opts2.lastSep;
                var pre = (opts2 && i === 0 && opts2.firstPre) || '';
                pre = pre + meterPrefix(bar);
                var nt = notes.get(bar);
                if (nt) { commentLines(nt.before); nt.before = []; }
                pushBarText(pre + barText(bar, ctx, state), sep + ' ');
                if (nt) { commentLines(nt.after); nt.after = []; }
            });
        }
        segments.forEach(function (seg) {
            if (seg.type === 'plain') {
                // rests: a run of whole rest bars
                var list = seg.bars;
                var i = 0;
                while (i < list.length) {
                    var b = list[i];
                    if (isRestBar(b)) {
                        var n = 1;
                        while (i + n < list.length && isRestBar(list[i + n])) n++;
                        if (n > 1 || eq(sub(b.end, b.start), ONE)) {
                            pushBarText('Z' + (n > 1 ? n : ''), ' | ');
                            i += n;
                            continue;
                        }
                    }
                    emitBars([b]);
                    i++;
                }
                return;
            }
            var passes = seg.passes;
            // period
            var c = passes.length, period = c;
            var nb0 = passes[0].length;
            var sameLen = passes.every(function (ps) { return ps.length === nb0; });
            var shared = 0;
            while (sameLen && shared < nb0 && passes.every(function (ps) { return barKey(ps[shared]) === barKey(passes[0][shared]); })) shared++;
            var endsInAlt = seg.node && seg.node.k === 'cycle' && seg.node.items.length && seg.node.items[seg.node.items.length - 1].k === 'alt';
            var preferEndings = sameLen && shared > 0 && shared < nb0 && endsInAlt;
            for (var p = 1; p < c && !preferEndings; p++) {
                if (c % p) continue;
                var ok = true;
                for (var x = 0; x < c; x++) if (passKey(passes[x]) !== passKey(passes[x % p])) ok = false;
                if (ok) { period = p; break; }
            }
            if (period < c) {
                var body = [];
                for (var q = 0; q < period; q++) body = body.concat(passes[q]);
                var count = c / period;
                if (period === 1 && passes[0].length === 1 && isRestBar(passes[0][0]) && eq(sub(passes[0][0].end, passes[0][0].start), ONE)) {
                    pushBarText('Z' + c, ' | ');
                    return;
                }
                emitBars(body, { firstPre: '|: ', lastSep: ' ' + ':'.repeat(count - 1) + '|' });
                return;
            }
            // endings: common prefix of bars
            var nb = passes[0].length;
            if (passes.every(function (ps) { return ps.length === nb; })) {
                var prefix = 0;
                while (prefix < nb && passes.every(function (ps) { return barKey(ps[prefix]) === barKey(passes[0][prefix]); })) prefix++;
                if (prefix > 0 && prefix < nb) {
                    emitBars(passes[0].slice(0, prefix), { firstPre: '|: ' });
                    // distinct endings, in order of the first pass that plays each
                    var ends = [];
                    passes.forEach(function (ps, pi) {
                        var key = passKey(ps.slice(prefix));
                        var found = null;
                        ends.forEach(function (e) { if (e.key === key) found = e; });
                        if (found) found.nums.push(pi + 1);
                        else ends.push({ key: key, nums: [pi + 1], bars: ps.slice(prefix) });
                    });
                    ends.forEach(function (e) {
                        var last = e.nums.indexOf(c) >= 0;
                        emitBars(e.bars, { firstPre: '[' + endingLabel(e.nums) + ' ', lastSep: last ? ' |]' : ' :|' });
                    });
                    return;
                }
            }
            ctx.warnings.add('info', 'a repeat with differing passes was written out in full', null);
            passes.forEach(function (ps) { emitBars(ps); });
        });
        if (curLine.trim()) lines.push(curLine.trim());
        // final bar line
        if (lines.length) {
            var last = lines[lines.length - 1];
            if (/ \|$/.test(last)) lines[lines.length - 1] = last.replace(/ \|$/, ' |]');
        }
        lines.forEach(function (l) { out.push(l); });
    }

    function endingLabel(nums) {
        var parts = [];
        for (var i = 0; i < nums.length; i++) {
            var j = i;
            while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
            parts.push(j > i + 1 ? nums[i] + '-' + nums[j] : (j === i + 1 ? nums[i] + ',' + nums[j] : String(nums[i])));
            i = j;
        }
        return parts.join(',');
    }
    function passKey(bars) { return bars.map(barKey).join('/'); }
    function isRestBar(b) { return b.events.every(function (e) { return !e.code; }); }

    function barText(bar, ctx, state) {
        var barAcc = {};
        var L = ctx.L;
        var beat = meterBeat(ctx.meter) || R(1, 4);
        var s = '';
        var evs = bar.events;
        var i = 0;
        while (i < evs.length) {
            var e = evs[i];
            var d = mul(e.dur, ctx.wholePerStep);
            var pos = mul(sub(e.t, bar.start), ctx.wholePerStep);
            // beam break at beat boundaries
            if (i > 0 && isInt(div(pos, beat))) s += ' ';
            if (!isDyadic(d)) {
                // tuplet run: events until the run's total is dyadic
                var run = [e], tot = d, j = i + 1;
                while (j < evs.length && !isDyadic(tot)) { run.push(evs[j]); tot = add(tot, mul(evs[j].dur, ctx.wholePerStep)); j++; }
                if (isDyadic(tot)) {
                    var odd = 1;
                    run.forEach(function (r) { var dd = mul(r.dur, ctx.wholePerStep).d; while (dd % 2 === 0) dd /= 2; odd = lcm(odd, dd); });
                    var qd = 1; while (qd * 2 < odd) qd *= 2;
                    var p = odd, q = qd, r = run.length;
                    var head = (p === 3 && q === 2 && r === 3) ? '(3' : '(' + p + ':' + q + ':' + r;
                    s += head;
                    run.forEach(function (re) {
                        var written = mul(mul(re.dur, ctx.wholePerStep), R(p, q));
                        s += noteText(re, written, ctx, barAcc, state);
                    });
                    i = j;
                    continue;
                }
                ctx.warnings.add('approx', 'a duration with no ABC tuplet was rounded', null);
            }
            s += noteText(e, d, ctx, barAcc, state);
            i++;
        }
        return s;
    }

    function noteText(e, d, ctx, barAcc, state) {
        var s = '';
        if (e.code && typeof e.vol === 'number' && e.vol !== state.vol) {
            s += '!' + volMark(e.vol) + '!';
            if (e.vol === 0) ctx.warnings.add('approx', 'vol=0 written as !pppp!', null);
            state.vol = e.vol;
        }
        if (!e.code) return s + 'z' + abcLength(d, ctx.L);
        if (e.chord) s += '[' + e.chord.map(function (c) { return abcPitch(c, ctx, barAcc); }).join('') + ']' + abcLength(d, ctx.L);
        else s += abcPitch(e.code, ctx, barAcc) + abcLength(d, ctx.L);
        if (e.tieOut) s += '-';
        return s;
    }

    // ================================================================ public API

    return {
        VERSION: VERSION,
        PROGRAM_LIMIT: PROGRAM_LIMIT,
        listTunes: listTunes,
        abcToTiamat: abcToTiamat,
        tiamatToAbc: tiamatToAbc,
        // for tests and tools
        abcEvents: abcEvents,
        tiamatEvents: tiamatEvents,
        parseTiamat: parseTiamat,
        evaluate: evaluate,
        stepsToFrames: stepsToFrames,
        framesPerStep: framesPerStep,
        estimateSize: estimateSize,
        formatWarnings: formatWarnings,
        noteName: noteName,
        R: R, rstr: rstr, add: add, sub: sub, mul: mul, div: div, cmp: cmp, eq: eq
    };
}));

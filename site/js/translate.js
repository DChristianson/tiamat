// The ABC translator on the Tools page (tools.html): ABC on the left, TIAMAT on the right, through tiamat-abc.js.
//
// The pane last edited is the source; the other is rewritten from it after a short pause.
// Options and the source text are kept in localStorage. The target (7800 or Enkidu) sets the width ABC is
// wrapped to and the meters; "Play on ..." leaves the program under the target's handoff key for its page
// (tiamat78.js or enkidu.js, through tank.js), which plays it when it opens and offers to add it to the macro tank.
(function () {
    'use strict';

    var STATE_KEY = 'tiamat-translate';
    var OPTIONS_KEY = 'tiamat-translate-options';
    var STAFF_KEY = 'tiamat-translate-staff';
    var TARGET_KEY = 'tiamat-translate-target';
    var TARGETS = {
        '7800': { name: '7800', page: 'tiamat78.html', handoff: 'tiamat7800-import', cols: 40 },
        enkidu: { name: 'Enkidu', page: 'enkidu.html', handoff: 'enkidu-import', cols: 32 }
    };
    var DELAY_MS = 350;
    var LIMITS = { bytes: (typeof TiamatAbc !== 'undefined' && TiamatAbc.PROGRAM_LIMIT) || 512, rows: 24, cols: 40 };

    // Served from build/site/examples/ (`make site` copies them from test/).
    var EXAMPLES = [
        { file: 'lantern_street.abc', title: 'Lantern Street (ABC, a jig)' },
        { file: 'karri.abc', title: 'Karri\'s melody (ABC, no bar lines)' },
        // O'Neill's Music of Ireland (1903), O'Neill's Project transcriptions, GPLv2 or later
        { file: '1262_green_linnet_to.abc', title: 'The Green Linnet (ABC, reel, O\'Neill\'s 1262)' },
        { file: '0625_angels_whisper_jw.abc', title: 'The Angel\'s Whisper (ABC, air, O\'Neill\'s 625)' },
        { file: '1160_up_and_down_again_sf.abc', title: 'Up and Down Again (ABC, slip jig, O\'Neill\'s 1160)' },
        { file: 'example_00_korobeiniki.tmt', title: 'Korobeiniki (TIAMAT)' },
        { file: 'example_07_korobeiniki_2ch.tmt', title: 'Korobeiniki, two channels (TIAMAT)' },
        { file: 'example_02_entertainer.tmt', title: 'The Entertainer (TIAMAT)' },
        { file: 'example_06_amen_break.tmt', title: 'Amen break (TIAMAT)' }
    ];

    var DEFAULTS = { tempo: 'setting', chords: 'arp', chordSymbols: 'drop', ornaments: 'drop',
        graces: 'drop', staccato: 'drop', repeats: 'compress', comments: 'keep' };

    var $ = function (id) { return document.getElementById(id); };
    var abcEl = $('abc'), tmtEl = $('tmt');

    var state = { source: 'abc', tune: 0 };
    var options = loadOptions();
    var target = loadTarget();
    var timer = null;
    var lastNotes = { side: 'abc', list: [] };

    // ------------------------------------------------------------------ storage

    function loadOptions() {
        var o = Object.assign({}, DEFAULTS);
        try {
            var saved = JSON.parse(localStorage.getItem(OPTIONS_KEY));
            if (saved && typeof saved === 'object') {
                Object.keys(DEFAULTS).forEach(function (k) { if (typeof saved[k] === 'string') o[k] = saved[k]; });
            }
        } catch (e) { /* defaults */ }
        return o;
    }

    function loadTarget() {
        var t = null;
        try { t = localStorage.getItem(TARGET_KEY); } catch (e) { /* default */ }
        return TARGETS[t] ? t : '7800';
    }

    function saveOptions() {
        try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(options)); } catch (e) { /* private mode */ }
    }

    function saveState() {
        var text = state.source === 'abc' ? abcEl.value : tmtEl.value;
        try { localStorage.setItem(STATE_KEY, JSON.stringify({ source: state.source, text: text, tune: state.tune })); } catch (e) { /* private mode */ }
    }

    function loadState() {
        try {
            var saved = JSON.parse(localStorage.getItem(STATE_KEY));
            if (saved && typeof saved.text === 'string' && (saved.source === 'abc' || saved.source === 'tmt')) return saved;
        } catch (e) { /* none */ }
        return null;
    }

    // ------------------------------------------------------------------ converting

    function setSource(side) {
        state.source = side;
        $('pane-abc').classList.toggle('output', side !== 'abc');
        $('pane-tmt').classList.toggle('output', side !== 'tmt');
        [['abc-role', 'abc'], ['tmt-role', 'tmt']].forEach(function (r) {
            $(r[0]).textContent = side === r[1] ? 'source' : 'output';
            $(r[0]).title = side === r[1] ? 'The side you are editing' : 'Written from the other side. Edit it to make it the source.';
        });
    }

    function updateTunes() {
        var tunes = TiamatAbc.listTunes(abcEl.value);
        var select = $('tune');
        var many = tunes.length > 1 && tunes[0].x !== null;
        $('tune-label').hidden = !many;
        if (!many) { state.tune = 0; return; }
        if (state.tune >= tunes.length) state.tune = 0;
        select.textContent = '';
        tunes.forEach(function (t, i) {
            var option = document.createElement('option');
            option.value = String(i);
            option.textContent = t.x + ' · ' + (t.title || 'Untitled');
            select.appendChild(option);
        });
        select.value = String(state.tune);
    }

    function measure(text) {
        var lines = text.replace(/\n+$/, '').split('\n');
        var cols = 0;
        lines.forEach(function (l) { cols = Math.max(cols, l.length); });
        var bytes = null;
        try { bytes = TiamatAbc.estimateSize(TiamatAbc.parseTiamat(text)); } catch (e) { /* unparseable */ }
        return { bytes: bytes, rows: text.trim() ? lines.length : 0, cols: cols };
    }

    function convert() {
        clearTimeout(timer);
        timer = null;
        var notes = [];
        var stats = null;
        if (state.source === 'abc') {
            updateTunes();
            if (!abcEl.value.trim()) {
                tmtEl.value = '';
            } else {
                try {
                    var r = TiamatAbc.abcToTiamat(abcEl.value, Object.assign({ tune: state.tune, width: TARGETS[target].cols }, options));
                    tmtEl.value = r.tiamat;
                    notes = r.warnings;
                    stats = r.stats;
                } catch (e) {
                    console.error(e);
                    notes = [{ severity: 'error', message: 'the translator failed: ' + e.message, src: null, count: 1 }];
                }
            }
        } else {
            $('tune-label').hidden = true;
            if (!tmtEl.value.trim()) {
                abcEl.value = '';
            } else {
                try {
                    var back = TiamatAbc.tiamatToAbc(tmtEl.value, {});
                    abcEl.value = back.abc;
                    notes = back.warnings;
                } catch (e) {
                    console.error(e);
                    notes = [{ severity: 'error', message: 'the translator failed: ' + e.message, src: null, count: 1 }];
                }
            }
        }
        if (!stats || state.source === 'tmt') stats = measure(tmtEl.value);
        else stats = Object.assign(measure(tmtEl.value), { bytes: stats.bytes });
        showMeters(stats);
        showNotes(notes, state.source);
        drawStaff();
        saveState();
    }

    // ------------------------------------------------------------------ staff (abcjs, loaded deferred)

    function drawStaff() {
        var body = $('staff-body');
        if (!$('staff').open) return;
        if (typeof ABCJS === 'undefined') { body.textContent = 'Loading abcjs…'; return; }
        body.textContent = '';
        if (!abcEl.value.trim()) return;
        // a fragment with no X: field is one tune to us; abcjs wants the header
        var text = /^X:/m.test(abcEl.value) ? abcEl.value : 'X:1\n' + abcEl.value;
        try {
            ABCJS.renderAbc(body, text, {
                startingTune: state.source === 'abc' ? state.tune : 0,
                responsive: 'resize',
                foregroundColor: getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#000',
                add_classes: false
            });
        } catch (e) {
            console.error(e);
            body.textContent = 'abcjs could not draw this tune.';
        }
    }

    function schedule(side) {
        if (state.source !== side) setSource(side);
        clearTimeout(timer);
        timer = setTimeout(convert, DELAY_MS);
    }

    // ------------------------------------------------------------------ meters

    function meter(id, value, limit) {
        var over = value != null && value > limit;
        $(id).classList.toggle('over', over);
        var fill = $(id).querySelector('.fill');
        if (fill) fill.style.width = value == null ? '0' : Math.min(100, Math.round(100 * value / limit)) + '%';
        return over;
    }

    function setTarget(t) {
        target = TARGETS[t] ? t : '7800';
        LIMITS.cols = TARGETS[target].cols;
        $('to-machine').textContent = 'Play on ' + TARGETS[target].name + ' ▸';
    }

    function showMeters(s) {
        $('bytes-text').textContent = (s.bytes == null ? '?' : '≈' + s.bytes) + ' / ' + LIMITS.bytes + ' bytes';
        $('rows-text').textContent = s.rows + ' / ' + LIMITS.rows + ' rows';
        $('cols-text').textContent = s.cols + ' / ' + LIMITS.cols + ' cols';
        var big = meter('meter-bytes', s.bytes, LIMITS.bytes);
        var tall = meter('meter-rows', s.rows, LIMITS.rows);
        var wide = meter('meter-cols', s.cols, LIMITS.cols);
        var hint = '';
        if (big) hint = options.repeats === 'unroll' ? 'Too big: try Repeats: Compress.' : 'Too big for the cartridge.';
        else if (tall || wide) hint = options.comments !== 'strip' && /^\s*;/m.test(tmtEl.value)
            ? 'Too long for the ' + TARGETS[target].name + ' editor: try Comments: Strip.' : 'Too long for the ' + TARGETS[target].name + ' editor.';
        $('over-hint').textContent = hint;
    }

    // ------------------------------------------------------------------ notes

    var SEVERITY_ORDER = { error: 0, approx: 1, dropped: 2, info: 3 };

    function showNotes(list, side) {
        lastNotes = { side: side, list: list };
        var ul = $('notes');
        ul.textContent = '';
        var sorted = list.slice().sort(function (a, b) {
            return (SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]) ||
                ((a.src ? a.src.line : 0) - (b.src ? b.src.line : 0));
        });
        $('notes-count').textContent = list.length ? '(' + list.length + ')' : '';
        if (!sorted.length) {
            var li = document.createElement('li');
            li.className = 'empty';
            li.textContent = (state.source === 'abc' ? abcEl.value : tmtEl.value).trim()
                ? 'Nothing was dropped or approximated.' : 'Type or drop a tune to translate it.';
            ul.appendChild(li);
            return;
        }
        sorted.forEach(function (w) {
            var li = document.createElement('li');
            var parts = [];
            var sev = document.createElement('span');
            sev.className = 'sev ' + w.severity;
            sev.textContent = w.severity.toUpperCase();
            parts.push(sev);
            var msg = document.createElement('span');
            msg.className = 'msg';
            msg.textContent = w.message;
            parts.push(msg);
            if (w.count > 1) {
                var times = document.createElement('span');
                times.className = 'times';
                times.textContent = '×' + w.count;
                parts.push(times);
            }
            if (w.src && w.src.line) {
                var where = document.createElement('span');
                where.className = 'where';
                where.textContent = (side === 'abc' ? 'ABC' : 'TIAMAT') + ' line ' + w.src.line;
                parts.push(where);
                var button = document.createElement('button');
                button.type = 'button';
                button.title = 'Show the line';
                parts.forEach(function (p) { button.appendChild(p); });
                button.addEventListener('click', function () { showLine(side === 'abc' ? abcEl : tmtEl, w.src.line); });
                li.appendChild(button);
            } else {
                parts.forEach(function (p) { li.appendChild(p); });
            }
            ul.appendChild(li);
        });
    }

    function showLine(textarea, line) {
        var lines = textarea.value.split('\n');
        if (line < 1 || line > lines.length) return;
        var start = 0;
        for (var i = 0; i < line - 1; i++) start += lines[i].length + 1;
        textarea.focus();
        textarea.setSelectionRange(start, start + lines[line - 1].length);
        var lh = parseFloat(getComputedStyle(textarea).lineHeight) || 20;
        textarea.scrollTop = Math.max(0, (line - 1) * lh - textarea.clientHeight / 3);
    }

    // ------------------------------------------------------------------ files

    function looksLikeAbc(name, text) {
        if (/\.abc$/i.test(name)) return true;
        if (/\.tmt$/i.test(name)) return false;
        return /^X:\s*\d/m.test(text) || (/^K:/m.test(text) && /^[A-Za-z]:/m.test(text));
    }

    function load(name, text) {
        state.tune = 0;
        if (looksLikeAbc(name, text)) {
            abcEl.value = text;
            setSource('abc');
        } else {
            tmtEl.value = text;
            setSource('tmt');
        }
        convert();
        toast('Loaded ' + name + '.');
    }

    function readFile(file) {
        if (!file) return;
        file.text().then(function (text) { load(file.name, text); })
            .catch(function () { toast('Could not read ' + file.name + '.'); });
    }

    function title() {
        var m = /^T:\s*(.+)$/m.exec(abcEl.value) || /^;\s*T:\s*(.+)$/m.exec(tmtEl.value) || /^;\s*(.+)$/m.exec(tmtEl.value);
        return m ? m[1].trim() : '';
    }

    function fileName(ext) {
        var slug = title().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
        return (slug || 'tune') + ext;
    }

    function download(text, name) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }

    function copy(text, what) {
        if (!navigator.clipboard) { toast('This browser cannot copy from the page.'); return; }
        navigator.clipboard.writeText(text).then(function () { toast('Copied the ' + what + '.'); },
            function () { toast('Could not copy.'); });
    }

    function loadExample(file) {
        fetch('examples/' + file).then(function (r) {
            if (!r.ok) throw new Error(r.status);
            return r.text();
        }).then(function (text) { load(file, text); })
            .catch(function () { toast('Could not load the example ' + file + '.'); });
    }

    // ------------------------------------------------------------------ toast

    var toastTimer = null;
    function toast(message) {
        $('toast').textContent = message;
        $('toast').hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { $('toast').hidden = true; }, 3500);
    }

    // ------------------------------------------------------------------ wiring

    function showOptionsChanged() {
        var n = Object.keys(DEFAULTS).filter(function (k) { return options[k] !== DEFAULTS[k]; }).length;
        $('options-changed').textContent = n ? n + ' changed from the defaults' : 'defaults';
    }

    function initOptions() {
        Array.prototype.forEach.call(document.querySelectorAll('[data-opt]'), function (select) {
            var key = select.getAttribute('data-opt');
            select.value = options[key];
            if (select.value !== options[key]) { options[key] = DEFAULTS[key]; select.value = options[key]; }
            select.addEventListener('change', function () {
                options[key] = select.value;
                saveOptions();
                showOptionsChanged();
                if (state.source === 'abc') convert();
            });
        });
        showOptionsChanged();
    }

    function initDrop(pane) {
        var depth = 0;
        pane.addEventListener('dragenter', function (e) { e.preventDefault(); depth++; pane.classList.add('dragging'); });
        pane.addEventListener('dragover', function (e) { e.preventDefault(); });
        pane.addEventListener('dragleave', function () { if (--depth <= 0) { depth = 0; pane.classList.remove('dragging'); } });
        pane.addEventListener('drop', function (e) {
            e.preventDefault();
            depth = 0;
            pane.classList.remove('dragging');
            var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
            if (file) readFile(file);
        });
    }

    function init() {
        EXAMPLES.forEach(function (ex) {
            var option = document.createElement('option');
            option.value = ex.file;
            option.textContent = ex.title;
            $('examples').appendChild(option);
        });
        $('examples').addEventListener('change', function (e) {
            var file = e.target.value;
            e.target.value = '';
            if (file) loadExample(file);
        });
        $('tune').addEventListener('change', function (e) {
            state.tune = Number(e.target.value) || 0;
            setSource('abc');
            convert();
        });

        abcEl.addEventListener('input', function () { schedule('abc'); });
        tmtEl.addEventListener('input', function () { schedule('tmt'); });
        initDrop($('pane-abc'));
        initDrop($('pane-tmt'));

        $('abc-open').addEventListener('click', function () { $('file').click(); });
        $('tmt-open').addEventListener('click', function () { $('file').click(); });
        $('file').addEventListener('change', function (e) {
            var file = e.target.files[0];
            e.target.value = '';
            readFile(file);
        });
        $('abc-download').addEventListener('click', function () { download(abcEl.value, fileName('.abc')); });
        $('tmt-download').addEventListener('click', function () { download(tmtEl.value, fileName('.tmt')); });
        $('abc-copy').addEventListener('click', function () { copy(abcEl.value, 'ABC'); });
        $('tmt-copy').addEventListener('click', function () { copy(tmtEl.value, 'TIAMAT program'); });
        $('to-machine').addEventListener('click', function () {
            if (timer) convert();
            var t = TARGETS[target];
            if (!tmtEl.value.trim()) { toast('There is no TIAMAT program to play yet.'); return; }
            try {
                localStorage.setItem(t.handoff, JSON.stringify({ title: title() || 'Translated tune', code: tmtEl.value.replace(/\n+$/, '') }));
            } catch (e) { toast('This browser will not keep the program for the ' + t.name + ' page.'); return; }
            location.href = t.page;
        });
        // Enkidu stays out of sight until the word has been given on its page (js/gate.js)
        if (document.documentElement.classList.contains('enkidu-hidden')) {
            $('target').querySelector('option[value="enkidu"]').remove();
            if (target === 'enkidu') target = '7800';
        }
        $('target').value = target;
        $('target').addEventListener('change', function (e) {
            setTarget(e.target.value);
            try { localStorage.setItem(TARGET_KEY, target); } catch (err) { /* private mode */ }
            if (state.source === 'abc') convert(); else showMeters(measure(tmtEl.value));
        });
        setTarget(target);

        initOptions();
        var staff = $('staff');
        try { staff.open = localStorage.getItem(STAFF_KEY) === 'open'; } catch (e) { /* closed */ }
        staff.addEventListener('toggle', function () {
            try { localStorage.setItem(STAFF_KEY, staff.open ? 'open' : 'closed'); } catch (e) { /* private mode */ }
            drawStaff();
        });
        // abcjs loads after this script (defer): draw once it is there
        window.addEventListener('load', drawStaff);
        // a new theme: redraw in its ink, after theme.js has applied it
        Array.prototype.forEach.call(document.querySelectorAll('select[data-theme-select]'), function (sel) {
            sel.addEventListener('change', function () { setTimeout(drawStaff, 0); });
        });
        var saved = loadState();
        if (saved) {
            state.tune = saved.tune || 0;
            (saved.source === 'abc' ? abcEl : tmtEl).value = saved.text;
            setSource(saved.source);
            convert();
        } else {
            setSource('abc');
            convert();
            loadExample(EXAMPLES[0].file);
        }
    }

    if (typeof TiamatAbc === 'undefined') {
        $('notes').textContent = 'Unable to load the translator (js/tiamat-abc.js).';
        return;
    }
    init();
}());

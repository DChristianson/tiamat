// The macro tank, shared by the 7800 page (tiamat78.js) and the Enkidu page (enkidu.js).
//
// Snippets are kept in localStorage. The play button types a snippet into the emulated editor key
// by key, or, with "Flash to memory", writes it straight into the editor buffer; "Capture editor"
// reads the buffer back into a new snippet. The page supplies the machine through an adapter:
//
//   TiamatTank.create({
//       storageKey, handoffKey,      // localStorage keys: the tank, and a program left by the translator
//       seed, retired,               // example snippets, and withdrawn ones ({ id: { code, why } })
//       machine,                     // name in messages: '7800', 'Enkidu'
//       exportName,                  // file name for Export
//       layout: function () { return { cols, rows }; },   // the editor buffer, read when used
//       ready: function () { ... },  // true once the emulator runs
//       read: function (offset, length) { ... },  // bytes of the editor buffer, an array
//       write: function (offset, bytes) { ... },  // into the editor buffer
//       press: async function (keys, onKey, job) { ... },  // press logical keys one after another:
//               // characters, 'Enter', 'Escape'. onKey(done, key) after each; stop and return false
//               // once job.canceled; true when all were pressed
//       timing: { key, enter, compileSettle },  // ms a key takes, extra after Enter, wait after Esc U
//       showStatus: function (message) { ... }
//   })
//
// It wires the page's elements by id: tank-list, tank-count, capture, new-snippet, mode-replace,
// mode-cursor, compile-after, flash-load, export, import, import-file, reset, toast, toast-text,
// toast-undo, last-keys, handoff, handoff-name, and, where the page has them, flash-clear, compile,
// play-pause and library. Tabs are the [role=tab] buttons in .tabs, panel ids panel-<name>.
// Where the page has them: each article[data-code] in #panel-guide gets its code and a Type it
// button, and the Keys button (keys-toggle) opens and closes its popup (keys-pop, keys-close).
// It returns { command, typeSnippet, toast, selectTab, onReady, COMPILE, CLEAR }. Call onReady()
// once the emulator runs: a program from the translator plays then.
(function () {
    'use strict';

    var CLEAR = ['Escape', 'c', 'c'];
    var COMPILE = ['Escape', 'u'];
    var BOOT_SETTLE_MS = 1500; // the ROM clears and fills the editor as it starts

    var ICON_PLAY = '<svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path d="M1 1v14l12-7z" fill="currentColor"/></svg>';
    var ICON_EDIT = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 14l1-4 8-8 3 3-8 8zM9 4l3 3" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
    var ICON_DELETE = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

    var sleep = function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };
    var $ = function (id) { return document.getElementById(id); };

    function el(tag, attrs, children) {
        var node = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (key) {
            if (attrs[key] == null) return;
            if (key === 'text') node.textContent = attrs[key];
            else if (key === 'html') node.innerHTML = attrs[key]; // only for our own static SVG
            else if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), attrs[key]);
            else node.setAttribute(key, attrs[key]);
        });
        (children || []).forEach(function (child) { if (child) node.appendChild(child); });
        return node;
    }

    function keyLabel(key) {
        if (key === 'Escape') return 'Esc';
        if (key === ' ') return 'Space';
        return key.length === 1 ? key.toUpperCase() : key;
    }

    // Turn text into logical keys: newline is Enter; anything the editors cannot type is dropped.
    function textToKeys(text) {
        var keys = [];
        for (var i = 0; i < text.length; i++) {
            var ch = text[i];
            if (ch === '\n') keys.push('Enter');
            else if (ch === '\t') keys.push(' ');
            else if (ch >= ' ' && ch <= '~') keys.push(ch);
        }
        return keys;
    }

    function endsWithCompile(keys) {
        return keys.length >= 2 && keys[keys.length - 2] === 'Escape' && keys[keys.length - 1] === 'u';
    }

    function create(m) {
        var retired = m.retired || {};
        var timing = m.timing;
        var job = null; // what is typing now: { id, canceled, done, total }
        var state = { tank: loadTank(), editingId: null, mode: 'replace', compileAfter: true, flash: false };
        var handoff = null;
        var started = false;

        function retiredReason(snippet) {
            var r = retired[snippet.id];
            return r && r.code === snippet.code ? r.why : '';
        }

        // -------------------------------------------------------------- keys

        function showKeys(labels) {
            var lastKeysEl = $('last-keys');
            if (!lastKeysEl) return;
            lastKeysEl.textContent = '';
            labels.forEach(function (label) {
                lastKeysEl.appendChild(el('kbd', { text: label }));
                lastKeysEl.appendChild(document.createTextNode(' '));
            });
        }

        // A short command such as Esc U: shown whole in the key line.
        async function command(keys) {
            if (job) return false;
            job = { id: 'command', canceled: false };
            renderTank();
            showKeys(keys.map(keyLabel));
            var ok = await m.press(keys, null, job);
            // The ROM does not read keys while it compiles, so hold off the next macro for a moment.
            if (ok && endsWithCompile(keys)) await sleep(timing.compileSettle);
            job = null;
            renderTank();
            return ok;
        }

        // Type a snippet into the editor. Progress goes to the snippet's card.
        async function typeSnippet(id, code) {
            if (job) return;
            var replace = state.mode === 'replace';
            if (replace && state.flash) return flashSnippet(id, code);
            var body = textToKeys(code);
            var keys = (replace ? CLEAR : []).concat(body).concat(state.compileAfter ? COMPILE : []);
            job = { id: id, canceled: false, done: 0, total: keys.length };
            renderTank();
            var mine = job;
            var ok = await m.press(keys, function (done, key) {
                mine.done = done;
                showKeys([keyLabel(key)]);
                updateProgress();
            }, mine);
            if (ok && state.compileAfter) await sleep(timing.compileSettle);
            job = null;
            renderTank();
            if (!ok) toast('Stopped typing.');
            else if (state.compileAfter) toast('Typed and updated. Swaps in at the end of the cycle.');
            else toast('Typed. Press Esc then U to update.');
            return mine;
        }

        // "Flash to memory": write the snippet into the editor at once instead of typing it.
        async function flashSnippet(id, code) {
            job = { id: id, canceled: false, done: 0, total: 1 };
            renderTank();
            showKeys(['flash']);
            var result = await flashEditor(code);
            job.done = 1;
            updateProgress();
            var finished = job;
            job = null;
            var ok = result.ok && (!state.compileAfter || await command(COMPILE));
            renderTank();
            var left = cutText(result);
            if (!ok) toast('The editor did not take the snippet. Try again once the emulator has started.');
            else if (state.compileAfter) toast('Flashed and updated. Swaps in at the end of the cycle.' + left);
            else toast('Flashed. Press Esc then U to update.' + left);
            return finished;
        }

        function cutText(result) {
            var parts = [];
            if (result.dropped) parts.push(result.dropped + ' rows past the editor');
            if (result.clipped) parts.push(result.clipped + ' lines past column ' + m.layout().cols);
            return parts.length ? ' ' + parts.join(' and ') + ' were cut.' : '';
        }

        // -------------------------------------------------------------- the editor buffer

        // The snippet as the editor will hold it: rows of at most cols printable ASCII.
        function fitted(code) {
            var layout = m.layout();
            var lines = code.replace(/\r/g, '').split('\n');
            while (lines.length && lines[lines.length - 1] === '') lines.pop();
            var clipped = 0;
            var rows = lines.slice(0, layout.rows).map(function (l) {
                l = l.replace(/[^ -~]/g, ' ');
                if (l.replace(/\s+$/, '').length > layout.cols) clipped++;
                return l.slice(0, layout.cols);
            });
            return { rows: rows, dropped: Math.max(0, lines.length - layout.rows), clipped: clipped };
        }

        // Put text straight into the editor buffer and let Esc U compile it. Much faster than typing
        // it key by key. The byte after the buffer (the end of source) is left alone.
        function writeEditor(rows) {
            var layout = m.layout();
            var bytes = new Array(layout.rows * layout.cols);
            for (var r = 0; r < layout.rows; r++) {
                var line = rows[r] || '';
                for (var c = 0; c < layout.cols; c++) bytes[r * layout.cols + c] = c < line.length ? line.charCodeAt(c) : 32;
            }
            m.write(0, bytes);
        }

        // writeEditor, then check the text reads back (the ROM may still be setting up its editor
        // as it boots) and write again if not. Resolves to { ok, dropped, clipped }.
        async function flashEditor(code) {
            var fit = fitted(code);
            var want = fit.rows.map(function (l) { return l.replace(/\s+$/, ''); }).join('\n').replace(/\n+$/, '');
            for (var tries = 0; tries < 4; tries++) {
                writeEditor(fit.rows);
                await sleep(300);
                if (readEditor() === want) return { ok: true, dropped: fit.dropped, clipped: fit.clipped };
            }
            return { ok: false, dropped: fit.dropped, clipped: fit.clipped };
        }

        function readEditor() {
            var layout = m.layout();
            var bytes = m.read(0, layout.rows * layout.cols);
            var lines = [];
            for (var r = 0; r < layout.rows; r++) {
                var line = '';
                for (var c = 0; c < layout.cols; c++) {
                    var b = bytes[r * layout.cols + c];
                    line += (b >= 32 && b < 127) ? String.fromCharCode(b) : ' ';
                }
                lines.push(line.replace(/\s+$/, ''));
            }
            while (lines.length && lines[lines.length - 1] === '') lines.pop();
            return lines.join('\n');
        }

        // -------------------------------------------------------------- toast

        var toastTimer = null;
        var undoText = null;

        function toast(message, undo) {
            $('toast-text').textContent = message;
            $('toast').hidden = false;
            undoText = undo || null;
            $('toast-undo').hidden = !undo;
            clearTimeout(toastTimer);
            toastTimer = setTimeout(function () { $('toast').hidden = true; undoText = null; }, undo ? 8000 : 5000);
        }

        // -------------------------------------------------------------- tank

        function loadTank() {
            try {
                var saved = JSON.parse(localStorage.getItem(m.storageKey));
                if (Array.isArray(saved)) return saved;
            } catch (e) { /* fall through */ }
            return m.seed.slice();
        }

        function saveTank() {
            try { localStorage.setItem(m.storageKey, JSON.stringify(state.tank)); } catch (e) { /* private mode */ }
            $('tank-count').textContent = state.tank.length;
        }

        function addSnippet(title, code, source) {
            var snippet = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: title, code: code, source: source };
            state.tank.unshift(snippet);
            saveTank();
            return snippet;
        }

        function tagFor(snippet) {
            var keys = textToKeys(snippet.code).length + 5;
            var enters = snippet.code.split('\n').length - 1;
            var secs = Math.max(1, Math.round((keys * timing.key + enters * timing.enter) / 1000));
            var kind = snippet.source === 'capture' ? 'CAPTURE' : (snippet.source === 'example' ? 'EXAMPLE' : 'MINE');
            var wide = fitted(snippet.code);
            var fit = wide.clipped || wide.dropped ? ' · TOO BIG' : '';
            if (state.flash && state.mode === 'replace') return kind + ' · INSTANT' + fit;
            return kind + ' · ' + keys + ' KEYS · ~' + secs + 'S' + fit;
        }

        function snippetView(snippet) {
            var sending = job && job.id === snippet.id;
            var card = el('article', { class: 'snippet' + (sending ? ' sending' : ''), 'data-id': snippet.id });
            var why = retiredReason(snippet);
            var layout = m.layout();
            var fit = fitted(snippet.code);
            var tooBig = fit.clipped || fit.dropped
                ? 'Bigger than the ' + m.machine + ' editor (' + layout.cols + ' columns, ' + layout.rows + ' rows): the rest is cut.' : '';

            card.appendChild(el('div', { class: 'row' }, [
                el('button', { class: 'play px', html: ICON_PLAY, 'aria-label': 'Type ' + snippet.title + ' into the emulator',
                    onclick: function () { typeSnippet(snippet.id, snippet.code); } }),
                el('div', { class: 'name' }, [
                    el('span', { class: 'title', text: snippet.title }),
                    el('span', { class: 'tag' + (snippet.source === 'capture' ? ' capture' : '') + (why || tooBig ? ' retired' : ''),
                        text: (why ? 'RETIRED · ' : '') + tagFor(snippet), title: why || tooBig || null })
                ]),
                el('button', { class: 'iconbtn', html: ICON_EDIT, 'aria-label': 'Edit ' + snippet.title,
                    onclick: function () { state.editingId = snippet.id; renderTank(); } }),
                el('button', { class: 'iconbtn', html: ICON_DELETE, 'aria-label': 'Delete ' + snippet.title,
                    onclick: function () {
                        state.tank = state.tank.filter(function (s) { return s.id !== snippet.id; });
                        saveTank();
                        renderTank();
                        toast('Deleted "' + snippet.title + '".');
                    } })
            ]));
            card.appendChild(el('pre', { class: 'code', text: snippet.code }));

            if (sending) {
                card.appendChild(el('div', { class: 'progress' }, [
                    el('div', { class: 'bar' }, [el('div', { id: 'progress-fill' })]),
                    el('button', { class: 'btn ghost', text: 'Stop', onclick: function () { if (job) job.canceled = true; } })
                ]));
            }
            return card;
        }

        function editorView(snippet) {
            var title = el('input', { value: snippet.title });
            var code = el('textarea', { rows: '8', spellcheck: 'false' });
            code.value = snippet.code;
            var save = function () {
                snippet.title = title.value.trim() || 'Untitled pattern';
                snippet.code = code.value;
                if (snippet.source === 'example') snippet.source = 'mine';
                state.editingId = null;
                saveTank();
                renderTank();
            };
            var card = el('article', { class: 'snippet' }, [
                el('label', {}, [document.createTextNode('Name'), title]),
                el('label', {}, [document.createTextNode('Pattern · ' + m.layout().cols + ' columns'), code]),
                el('div', { class: 'actions' }, [
                    el('button', { class: 'btn ghost', text: 'Cancel', onclick: function () { state.editingId = null; renderTank(); } }),
                    el('button', { class: 'btn primary px', text: 'Save', onclick: save })
                ])
            ]);
            setTimeout(function () { title.focus(); }, 0);
            return card;
        }

        function renderTank() {
            var list = $('tank-list');
            list.textContent = '';
            state.tank.forEach(function (snippet) {
                list.appendChild(state.editingId === snippet.id ? editorView(snippet) : snippetView(snippet));
            });
            if (!state.tank.length) {
                list.appendChild(el('p', { class: 'muted', text: 'The tank is empty. Capture the editor, or make a new snippet.' }));
            }
            Array.prototype.forEach.call(list.querySelectorAll('.play'), function (b) { b.disabled = !!job; });
            $('tank-count').textContent = state.tank.length;
            updateProgress();
        }

        function updateProgress() {
            var fill = $('progress-fill');
            if (fill && job) fill.style.width = Math.round(100 * job.done / Math.max(1, job.total)) + '%';
        }

        // -------------------------------------------------------------- wiring

        function setMode(mode) {
            state.mode = mode;
            $('mode-replace').setAttribute('aria-pressed', String(mode === 'replace'));
            $('mode-cursor').setAttribute('aria-pressed', String(mode === 'cursor'));
            $('flash-load').disabled = mode !== 'replace'; // a flash replaces the whole editor
            renderTank();
        }

        var tabs = Array.prototype.slice.call(document.querySelectorAll('.tabs [role=tab]'));
        function selectTab(name) {
            tabs.forEach(function (tab) {
                var on = tab.id === 'tab-' + name;
                tab.setAttribute('aria-selected', String(on));
                tab.tabIndex = on ? 0 : -1;
                $(tab.getAttribute('aria-controls')).hidden = !on;
            });
        }

        function on(id, type, fn) {
            var node = $(id);
            if (node) node.addEventListener(type, fn);
        }

        function initControls() {
            tabs.forEach(function (tab) {
                tab.addEventListener('click', function () { selectTab(tab.id.replace(/^tab-/, '')); });
            });
            on('flash-clear', 'click', function () {
                if (job) return;
                var before = m.ready() ? readEditor() : '';
                command(CLEAR).then(function (ok) {
                    if (!ok) return;
                    toast('Editor cleared.', before || null);
                    var screen = document.querySelector('.screen');
                    if (screen && screen.animate) screen.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 220 });
                });
            });
            on('toast-undo', 'click', function () {
                var text = undoText;
                $('toast').hidden = true;
                if (text) {
                    var mode = state.mode, compile = state.compileAfter;
                    state.mode = 'cursor';
                    state.compileAfter = false;
                    typeSnippet('undo', text).then(function () { state.mode = mode; state.compileAfter = compile; });
                }
            });
            on('compile', 'click', function () {
                command(COMPILE).then(function (ok) { if (ok) toast('Updating. Swaps in at the end of the cycle.'); });
            });
            on('play-pause', 'click', function () { command(['Escape', 'p']); });
            on('library', 'change', function (e) {
                var n = e.target.value;
                e.target.value = '';
                if (n !== '') command(['Escape', 'l', n]);
            });

            on('capture', 'click', function () {
                if (!m.ready()) { toast('The emulator is still starting.'); return; }
                var text = readEditor();
                var lines = text ? text.split('\n') : [];
                var first = (lines[0] || '').replace(/^;\s*/, '').slice(0, 24);
                var d = new Date();
                var stamp = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + d.toTimeString().slice(0, 5);
                addSnippet('Capture · ' + (first || stamp), text, 'capture');
                selectTab('tank');
                renderTank();
                toast('Captured ' + lines.length + ' lines from the editor.');
            });
            on('new-snippet', 'click', function () {
                var s = addSnippet('Untitled pattern', '', 'mine');
                state.editingId = s.id;
                renderTank();
            });
            on('mode-replace', 'click', function () { setMode('replace'); });
            on('mode-cursor', 'click', function () { setMode('cursor'); });
            on('compile-after', 'change', function (e) { state.compileAfter = e.target.checked; });
            on('flash-load', 'change', function (e) { state.flash = e.target.checked; renderTank(); });

            on('export', 'click', function () {
                var blob = new Blob([JSON.stringify(state.tank, null, 2)], { type: 'application/json' });
                var a = el('a', { href: URL.createObjectURL(blob), download: m.exportName });
                a.click();
                setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
            });
            on('import', 'click', function () { $('import-file').click(); });
            on('import-file', 'change', function (e) {
                var file = e.target.files[0];
                e.target.value = '';
                if (!file) return;
                file.text().then(function (text) {
                    var items = JSON.parse(text);
                    if (!Array.isArray(items)) throw new Error('not a list');
                    var added = 0;
                    items.forEach(function (item) {
                        if (item && typeof item.code === 'string') {
                            addSnippet(String(item.title || 'Imported pattern'), item.code, item.source === 'capture' ? 'capture' : 'mine');
                            added++;
                        }
                    });
                    renderTank();
                    toast('Imported ' + added + ' snippets.');
                }).catch(function () { toast('That file is not a macro tank export.'); });
            });
            on('reset', 'click', function () {
                state.tank = m.seed.slice();
                saveTank();
                renderTank();
                toast('Tank reset to the examples.');
            });

            // An emulator may listen for keys on the whole document. Typing into the tank's own
            // fields must not also type into the emulator.
            var guard = function (e) {
                var t = e.target;
                if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && t.type !== 'checkbox' && t.type !== 'range') {
                    e.stopPropagation();
                }
            };
            var sidebar = document.querySelector('.sidebar');
            sidebar.addEventListener('keydown', guard);
            sidebar.addEventListener('keyup', guard);
        }

        // -------------------------------------------------------------- translator handoff

        // The translator's "Play on ..." leaves {title, code} under handoffKey, and a song link names
        // a file (takeSong). Once the cartridge has booted, write it into the editor and update, so
        // it plays. Meanwhile ask whether to keep a copy in the tank.

        // The title, or the title with the lowest number after it that no snippet in the tank has.
        function freeTitle(title) {
            var taken = {};
            state.tank.forEach(function (s) { taken[s.title.trim().toLowerCase()] = true; });
            if (!taken[title.toLowerCase()]) return title;
            var base = title.replace(/\s+\d+$/, '');
            for (var n = 2; ; n++) if (!taken[(base + ' ' + n).toLowerCase()]) return base + ' ' + n;
        }

        function takeHandoff() {
            var item = null;
            try {
                item = JSON.parse(localStorage.getItem(m.handoffKey));
                localStorage.removeItem(m.handoffKey);
            } catch (e) { /* no handoff */ }
            if (item && typeof item.code === 'string') {
                receive({ title: String(item.title || 'Translated tune').trim() || 'Translated tune', code: item.code });
                return;
            }
            var song = null;
            try { song = new URLSearchParams(location.search).get('song'); } catch (e) { /* old browser */ }
            if (song) takeSong(song);
        }

        function receive(item) {
            handoff = item;
            m.showStatus('Starting the emulator, then loading "' + handoff.title + '"…');
            askToKeep(handoff);
            if (started) setTimeout(playHandoff, BOOT_SETTLE_MS); // the song arrived after the boot
        }

        // A song link: the page's URL with ?song=<address> of a TIAMAT program or an ABC tune (a path
        // relative to the page, such as examples/frost_on_the_windowpane.abc, or another site's
        // address if it allows the fetch), and &title= to name it. ABC is translated by tiamat-abc.js
        // with the translator's defaults, wrapped to the editor's width. It plays as a program from
        // the translator does.
        var SONG_MAX_BYTES = 65536;

        function isAbc(address, text) {
            var path = address.split(/[?#]/)[0].toLowerCase();
            if (/\.abc$/.test(path)) return true;
            if (/\.tmt$/.test(path)) return false;
            return /^X:\s*\d/m.test(text) && /^K:/m.test(text);
        }

        function takeSong(address) {
            var url;
            try { url = new URL(address, location.href); } catch (e) { url = null; }
            if (!url || !/^https?:$/.test(url.protocol)) { toast('The song link is not a web address: ' + address); return; }
            var name = decodeURIComponent(url.pathname.split('/').pop() || 'song').replace(/\.[^.]*$/, '');
            m.showStatus('Fetching the song "' + name + '"…');
            fetch(url.href).then(function (r) {
                if (!r.ok) throw new Error('the server answered ' + r.status);
                return r.text();
            }).then(function (text) {
                if (text.length > SONG_MAX_BYTES) throw new Error('it is over ' + (SONG_MAX_BYTES >> 10) + ' KB');
                var title = null;
                try { title = new URLSearchParams(location.search).get('title'); } catch (e) { /* old browser */ }
                var code = text;
                if (isAbc(url.pathname, text)) {
                    if (typeof TiamatAbc === 'undefined') throw new Error('the ABC translator did not load');
                    var r = TiamatAbc.abcToTiamat(text, { width: m.layout().cols });
                    var errors = r.warnings.filter(function (w) { return w.severity === 'error'; });
                    if (errors.length) throw new Error(errors[0].message);
                    code = r.tiamat;
                    var t = /^T:\s*(.+)$/m.exec(text);
                    if (!title && t) title = t[1].trim();
                }
                receive({ title: (title || name).trim() || 'Song', code: code.replace(/\r\n?/g, '\n').replace(/\n+$/, '') });
            }).catch(function (e) {
                m.showStatus('Could not load the song.');
                toast('Could not load the song from ' + url.href + ': ' + e.message);
            });
        }

        function askToKeep(item) {
            var dialog = $('handoff'), name = $('handoff-name');
            if (!dialog.showModal) return; // no <dialog>: play only, as "No" would
            name.value = freeTitle(item.title);
            // an emulator may read keys from the whole document: typing a name must not type into the editor
            var guard = function (e) {
                e.stopPropagation();
                // Enter in the name means add (the form alone would take its first button, "No")
                if (e.type === 'keydown' && e.key === 'Enter' && e.target === name) { e.preventDefault(); dialog.close('add'); }
            };
            dialog.addEventListener('keydown', guard);
            dialog.addEventListener('keyup', guard);
            dialog.addEventListener('close', function () {
                if (dialog.returnValue !== 'add') return; // "No", Esc
                var title = name.value.trim() || freeTitle(item.title);
                addSnippet(title, item.code, 'mine');
                renderTank();
                selectTab('tank'); // the new snippet at the top of the list says it was added
            }, { once: true });
            dialog.returnValue = '';
            dialog.showModal();
            name.select();
        }

        function playHandoff() {
            if (!handoff || job) return;
            var item = handoff;
            handoff = null;
            flashEditor(item.code).then(function (result) {
                command(COMPILE).then(function (ok) {
                    if (!ok) return;
                    toast('Loaded "' + item.title + '" and updated. It swaps in at the end of the cycle.' + cutText(result));
                });
            });
        }

        function onReady() {
            if (started) return;
            started = true;
            if (handoff) setTimeout(playHandoff, BOOT_SETTLE_MS);
        }

        function initGuide() {
            Array.prototype.forEach.call(document.querySelectorAll('#panel-guide article[data-code]'), function (article) {
                var code = article.getAttribute('data-code');
                var row = el('div', { class: 'row' }, [
                    el('button', { class: 'btn primary px', text: 'Type it ▸', onclick: function () { typeSnippet('guide', code); } })
                ]);
                article.appendChild(el('pre', { class: 'code', text: code }));
                article.appendChild(row);
            });
        }

        function initKeysPopup() {
            var pop = $('keys-pop');
            var toggle = $('keys-toggle');
            if (!pop || !toggle) return;
            var set = function (open) {
                pop.hidden = !open;
                toggle.setAttribute('aria-expanded', String(open));
                toggle.classList.toggle('primary', open);
            };
            toggle.addEventListener('click', function () { set(pop.hidden); });
            on('keys-close', 'click', function () { set(false); toggle.focus(); });
        }

        initControls();
        initGuide();
        initKeysPopup();
        // a program from the translator is read once the page has set up the tank
        Promise.resolve().then(takeHandoff);
        renderTank();

        return { command: command, typeSnippet: typeSnippet, toast: toast, selectTab: selectTab, onReady: onReady,
            COMPILE: COMPILE, CLEAR: CLEAR };
    }

    window.TiamatTank = { create: create };
}());

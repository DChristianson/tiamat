// Tiamat 7800 page: boots the ROM in JS7800, then drives the cartridge's
// editor the way a person would, through KeyPortari keystrokes.
//
// - Macros: js7800 reads KeyPortari keys from document.onkeydown/onkeyup
//   (event.key -> ASCII). The ROM's get_key() only accepts a new key after a
//   key-up, so each key is held for a couple of frames and then released.
// - Capture: reads the editor buffer (repl_storage, cols x rows of ASCII) out
//   of emulated RAM with js7800.Memory.Read. Its address comes from
//   roms/tiamat.a78.json, which `make site` writes from the link map.
// - Macro tank: snippets kept in localStorage.
// - Translator handoff: a program from the translator on tools.html is written straight into
//   repl_storage with js7800.Memory.Write once the ROM has booted (the display
//   list draws from that buffer), then Esc U compiles it.
(function () {
    'use strict';

    var ROM_URL = './roms/tiamat.a78';
    var LAYOUT_URL = './roms/tiamat.a78.json';
    var TANK_KEY = 'tiamat7800-macro-tank';
    var HANDOFF_KEY = 'tiamat7800-import'; // a program left by the ABC translator (translate.js)
    var KEY_HOLD_MS = 40;   // > 2 frames at 60 Hz, so the ROM polls it at least once
    var KEY_GAP_MS = 40;    // key-up long enough for get_key() to re-arm
    // Enter splits the line, which shifts the rest of the buffer down and
    // redraws it: several frames on the 6502, during which keys go unread.
    var ENTER_SETTLE_MS = 400;

    var layout = { repl_storage: 0x1BFC, cols: 40, rows: 24 };

    var SEED = [
        { id: 's1', title: 'Simple beat', code: '[kd <hh sn>]*4', source: 'example' },
        { id: 's2', title: 'Quick arpeggiation', code: '[d4 <fs3 gs3> b3 <fs3 gs3>]*2\n[g4 b3 e4 b3 e4 a3 cs4 a3]', source: 'example' },
        { id: 's3', title: 'Amen break, two channels', code: '; Amen break\nch0:\n[\n <[bd bd]!3 [~ sd bd!2]>\n [sd@3 sd] <[~ sd bd!2]!2 [~ sd bd@2]!2>\n <[sd@3 sd] [sd@3 sd] [~ sd] [~ sd]>\n]\nch1:\n[rd!5 <rd@3 cr> rd!2]', source: 'example' },
        { id: 's4', title: 'Ring tone', code: '; "Ring Tone"\n[a3 e3 e3 a3 e3 c4 c4 e3]\n[c4 g3 g3 c4 g3 d3 d3 g3]\n[d3 b3 b3 d3 b3 f3 f3 b3]\n[f3 c3 c3 f3 c3 a3 a3 c3]', source: 'example' }
    ];
    // Seeds that were shipped and later withdrawn. Saved tanks keep them (someone
    // may still use one), but an unedited copy is labeled RETIRED with the reason.
    var RETIRED = {
        s5: { code: 'ch0:\nvol=p1\np0', why: 'Uses vol=, which the core does not implement yet.' }
    };
    function retiredReason(snippet) {
        var r = RETIRED[snippet.id];
        return r && r.code === snippet.code ? r.why : '';
    }

    var $ = function (id) { return document.getElementById(id); };
    var statusEl = $('status');

    // ------------------------------------------------------------------ emulator

    var emulatorReady = false;

    function showStatus(message) { statusEl.textContent = message; }

    function startEmulation(blob) {
        var reader = new FileReader();
        reader.onloadend = function () {
            var result = reader.result;
            var cart = new Array(result.length);
            for (var i = 0; i < result.length; i++) cart[i] = result.charCodeAt(i);
            js7800.Main.startEmulation(cart);
        };
        reader.readAsBinaryString(blob);
    }

    function loadRom() {
        js7800.Events.addListener(new js7800.Events.Listener('onEmulationStarted', function () {
            emulatorReady = true;
            if (handoff) setTimeout(playHandoff, BOOT_SETTLE_MS);
            showStatus('Running');
        }));
        var xhr = new XMLHttpRequest();
        xhr.open('GET', ROM_URL);
        xhr.responseType = 'blob';
        xhr.onload = function () {
            try { startEmulation(xhr.response); } catch (e) { console.error(e); showStatus('Could not start the ROM.'); }
        };
        xhr.onerror = function () { showStatus('Could not load ' + ROM_URL); };
        xhr.send();
    }

    // Sliders drive port 0 paddles A/B. Positions persist across ROM reloads
    // because js7800 keeps them in ProSystem state, not per cartridge.
    function initPaddles() {
        js7800.Mouse.setPaddleEnabled(false); // sliders own the paddles
        [0, 1].forEach(function (index) {
            var slider = $('paddle' + index);
            var output = $('paddle' + index + '-value');
            var update = function () {
                output.textContent = slider.value;
                js7800.ProSystem.SetPaddlePosition(index, slider.value / 1000);
            };
            slider.addEventListener('input', update);
            update();

            // Spring: like a pitch-bend wheel, glide back to the center on release.
            var spring = $('paddle' + index + '-spring');
            var glide = 0;
            spring.addEventListener('click', function () {
                spring.setAttribute('aria-pressed', spring.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
            });
            var dragging = false;
            slider.addEventListener('pointerdown', function () { dragging = true; cancelAnimationFrame(glide); });
            // Range inputs don't reliably get pointerup themselves (and the
            // emulator listens on the document), so watch the window.
            var release = function () {
                if (!dragging) return;
                dragging = false;
                if (spring.getAttribute('aria-pressed') !== 'true') return;
                var from = Number(slider.value), start = performance.now(), ms = 180;
                cancelAnimationFrame(glide);
                (function step(now) {
                    var t = Math.min(1, (now - start) / ms);
                    slider.value = Math.round(from + (500 - from) * (1 - Math.pow(1 - t, 3)));
                    update();
                    if (t < 1) glide = requestAnimationFrame(step);
                })(start);
            };
            window.addEventListener('pointerup', release, true);
            window.addEventListener('pointercancel', release, true);
            window.addEventListener('mouseup', release, true);
            window.addEventListener('touchend', release, true);
            slider.addEventListener('change', release);
        });
    }

    function initEmulator() {
        if (typeof js7800 === 'undefined') {
            showStatus('Unable to load the JS7800 emulator.');
            return;
        }
        js7800.Main.setErrorHandler(function (error) { console.error(error); });
        js7800.Main.init('js7800__target', { debug: false, showControls: false });
        js7800.Events.addListener(new js7800.Events.Listener('showError', function (m) { console.error(m); }));
        initPaddles();
        loadRom();
    }

    fetch(LAYOUT_URL).then(function (r) { return r.ok ? r.json() : null; }).then(function (l) {
        if (l && l.repl_storage) {
            layout = { repl_storage: parseInt(l.repl_storage, 16), cols: l.cols, rows: l.rows };
        }
    }).catch(function () { /* keep the built-in layout */ });

    // ------------------------------------------------------------------ keystrokes

    var sleep = function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };
    var lastKeysEl = $('last-keys');
    var job = null; // the macro currently typing: { canceled, id }

    function showKeys(labels) {
        lastKeysEl.textContent = '';
        labels.forEach(function (label) {
            var k = document.createElement('kbd');
            k.textContent = label;
            lastKeysEl.appendChild(k);
            lastKeysEl.appendChild(document.createTextNode(' '));
        });
    }

    function keyLabel(key) {
        if (key === 'Escape') return 'Esc';
        if (key === ' ') return 'Space';
        return key.length === 1 ? key.toUpperCase() : key;
    }

    function dispatch(type, key) {
        document.dispatchEvent(new KeyboardEvent(type, { key: key, bubbles: true, cancelable: true }));
    }

    // Turn text into KeyPortari key names: newline is Enter; anything the
    // cartridge cannot type is dropped.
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

    // Press keys one after another. onKey(i) reports progress; returns false if canceled.
    async function pressKeys(keys, onKey) {
        var mine = job;
        for (var i = 0; i < keys.length; i++) {
            if (mine && mine.canceled) return false;
            dispatch('keydown', keys[i]);
            await sleep(KEY_HOLD_MS);
            dispatch('keyup', keys[i]);
            await sleep(KEY_GAP_MS + (keys[i] === 'Enter' ? ENTER_SETTLE_MS : 0));
            if (onKey) onKey(i + 1, keys[i]);
        }
        return true;
    }

    var CLEAR = ['Escape', 'c', 'c'];
    var COMPILE = ['Escape', 'u'];
    // The ROM does not read keys while it compiles (main.c skips get_key in
    // MF_UPDATE), so hold off the next macro for a moment after Esc U.
    var COMPILE_SETTLE_MS = 1500;

    function endsWithCompile(keys) {
        return keys.length >= 2 && keys[keys.length - 2] === 'Escape' && keys[keys.length - 1] === 'u';
    }

    // A short command such as Esc U: shown whole in the key line.
    async function command(keys) {
        if (job) return false;
        job = { id: 'command', canceled: false };
        renderTank();
        showKeys(keys.map(keyLabel));
        var ok = await pressKeys(keys);
        if (ok && endsWithCompile(keys)) await sleep(COMPILE_SETTLE_MS);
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
        var ok = await pressKeys(keys, function (done, key) {
            job.done = done;
            showKeys([keyLabel(key)]);
            updateProgress();
        });
        if (ok && state.compileAfter) await sleep(COMPILE_SETTLE_MS);
        var finished = job;
        job = null;
        renderTank();
        if (!ok) toast('Stopped typing.');
        else if (state.compileAfter) toast('Typed and updated. Swaps in at the end of the cycle.');
        else toast('Typed. Press Esc then U to update.');
        return finished;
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
        var left = result.dropped ? ' ' + result.dropped + ' rows past the editor were left out.' : '';
        if (!ok) toast('The editor did not take the snippet. Try again once the emulator has started.');
        else if (state.compileAfter) toast('Flashed and updated. Swaps in at the end of the cycle.' + left);
        else toast('Flashed. Press Esc then U to update.' + left);
        return finished;
    }

    // ------------------------------------------------------------------ capture

    // Put text straight into the editor buffer: the display list draws from it, so it shows at
    // once, and Esc U compiles it. Much faster than typing it key by key. Rows past the editor's
    // are dropped (returns how many); the byte after the buffer (the end of source) is left alone.
    function writeEditor(text) {
        var lines = text.replace(/\r/g, '').split('\n');
        for (var r = 0; r < layout.rows; r++) {
            var line = (lines[r] || '').replace(/[^ -~]/g, ' ');
            for (var c = 0; c < layout.cols; c++) {
                js7800.Memory.Write(layout.repl_storage + r * layout.cols + c, c < line.length ? line.charCodeAt(c) : 32);
            }
        }
        while (lines.length && lines[lines.length - 1] === '') lines.pop();
        return Math.max(0, lines.length - layout.rows);
    }

    // writeEditor, then check the text reads back (the ROM may still be setting up its editor
    // as it boots) and write again if not. Resolves to { ok, dropped }.
    async function flashEditor(code) {
        var want = code.replace(/\r/g, '').split('\n').slice(0, layout.rows)
            .map(function (l) { return l.replace(/[^ -~]/g, ' ').slice(0, layout.cols).replace(/\s+$/, ''); })
            .join('\n').replace(/\n+$/, '');
        var dropped = 0;
        for (var tries = 0; tries < 4; tries++) {
            dropped = writeEditor(code);
            await sleep(300);
            if (readEditor() === want) return { ok: true, dropped: dropped };
        }
        return { ok: false, dropped: dropped };
    }

    function readEditor() {
        var lines = [];
        for (var r = 0; r < layout.rows; r++) {
            var line = '';
            for (var c = 0; c < layout.cols; c++) {
                var b = js7800.Memory.Read(layout.repl_storage + r * layout.cols + c);
                line += (b >= 32 && b < 127) ? String.fromCharCode(b) : ' ';
            }
            lines.push(line.replace(/\s+$/, ''));
        }
        while (lines.length && lines[lines.length - 1] === '') lines.pop();
        return lines.join('\n');
    }

    // ------------------------------------------------------------------ toast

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

    // ------------------------------------------------------------------ tank

    var state = { tank: loadTank(), editingId: null, mode: 'replace', compileAfter: true, flash: false };

    function loadTank() {
        try {
            var saved = JSON.parse(localStorage.getItem(TANK_KEY));
            if (Array.isArray(saved)) {
                return saved;
            }
        } catch (e) { /* fall through */ }
        return SEED.slice();
    }

    function saveTank() {
        try { localStorage.setItem(TANK_KEY, JSON.stringify(state.tank)); } catch (e) { /* private mode */ }
        $('tank-count').textContent = state.tank.length;
    }

    function addSnippet(title, code, source) {
        var snippet = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: title, code: code, source: source };
        state.tank.unshift(snippet);
        saveTank();
        return snippet;
    }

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

    var ICON_PLAY = '<svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path d="M1 1v14l12-7z" fill="currentColor"/></svg>';
    var ICON_EDIT = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 14l1-4 8-8 3 3-8 8zM9 4l3 3" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
    var ICON_DELETE = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

    function tagFor(snippet) {
        var keys = textToKeys(snippet.code).length + 5;
        var enters = snippet.code.split('\n').length - 1;
        var secs = Math.max(1, Math.round((keys * (KEY_HOLD_MS + KEY_GAP_MS) + enters * ENTER_SETTLE_MS) / 1000));
        var kind = snippet.source === 'capture' ? 'CAPTURE' : (snippet.source === 'example' ? 'EXAMPLE' : 'MINE');
        if (state.flash && state.mode === 'replace') return kind + ' · INSTANT';
        return kind + ' · ' + keys + ' KEYS · ~' + secs + 'S';
    }

    function snippetView(snippet) {
        var sending = job && job.id === snippet.id;
        var card = el('article', { class: 'snippet' + (sending ? ' sending' : ''), 'data-id': snippet.id });

        card.appendChild(el('div', { class: 'row' }, [
            el('button', { class: 'play px', html: ICON_PLAY, 'aria-label': 'Type ' + snippet.title + ' into the emulator',
                onclick: function () { typeSnippet(snippet.id, snippet.code); } }),
            el('div', { class: 'name' }, [
                el('span', { class: 'title', text: snippet.title }),
                el('span', { class: 'tag' + (snippet.source === 'capture' ? ' capture' : '') + (retiredReason(snippet) ? ' retired' : ''),
                    text: (retiredReason(snippet) ? 'RETIRED · ' : '') + tagFor(snippet), title: retiredReason(snippet) || null })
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
            el('label', {}, [document.createTextNode('Pattern · ' + layout.cols + ' columns'), code]),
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
            list.appendChild(el('p', { class: 'muted', text: 'The tank is empty. Capture the editor, or add a snippet from the Guide tab.' }));
        }
        Array.prototype.forEach.call(list.querySelectorAll('.play'), function (b) { b.disabled = !!job; });
        $('tank-count').textContent = state.tank.length;
        updateProgress();
    }

    function updateProgress() {
        var fill = $('progress-fill');
        if (fill && job) fill.style.width = Math.round(100 * job.done / Math.max(1, job.total)) + '%';
    }

    // ------------------------------------------------------------------ wiring

    function setMode(mode) {
        state.mode = mode;
        $('mode-replace').setAttribute('aria-pressed', String(mode === 'replace'));
        $('mode-cursor').setAttribute('aria-pressed', String(mode === 'cursor'));
        $('flash-load').disabled = mode !== 'replace'; // a flash replaces the whole editor
        renderTank();
    }

    function selectTab(name) {
        ['tank', 'guide'].forEach(function (tab) {
            var on = tab === name;
            $('tab-' + tab).setAttribute('aria-selected', String(on));
            $('tab-' + tab).tabIndex = on ? 0 : -1;
            $('panel-' + tab).hidden = !on;
        });
    }

    function initGuide() {
        Array.prototype.forEach.call(document.querySelectorAll('#panel-guide article[data-code]'), function (article) {
            var code = article.getAttribute('data-code');
            article.appendChild(el('pre', { class: 'code', text: code }));
            article.appendChild(el('div', { class: 'row' }, [
                el('button', { class: 'btn primary px', text: 'Type it ▸', onclick: function () { typeSnippet('guide', code); } })
            ]));
        });
    }

    function initKeysPopup() {
        var pop = $('keys-pop');
        var toggle = $('keys-toggle');
        var set = function (open) {
            pop.hidden = !open;
            toggle.setAttribute('aria-expanded', String(open));
            toggle.classList.toggle('primary', open);
        };
        toggle.addEventListener('click', function () { set(pop.hidden); });
        $('keys-close').addEventListener('click', function () { set(false); toggle.focus(); });
    }

    function initControls() {
        $('flash-clear').addEventListener('click', function () {
            if (job) return;
            var before = emulatorReady ? readEditor() : '';
            command(CLEAR).then(function (ok) {
                if (!ok) return;
                toast('Editor cleared.', before || null);
                var screen = document.querySelector('.screen');
                if (screen.animate) screen.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 220 });
            });
        });
        $('toast-undo').addEventListener('click', function () {
            var text = undoText;
            $('toast').hidden = true;
            if (text) {
                var mode = state.mode, compile = state.compileAfter;
                state.mode = 'cursor';
                state.compileAfter = false;
                typeSnippet('undo', text).then(function () { state.mode = mode; state.compileAfter = compile; });
            }
        });
        $('compile').addEventListener('click', function () {
            command(COMPILE).then(function (ok) { if (ok) toast('Updating. Swaps in at the end of the cycle.'); });
        });
        $('play-pause').addEventListener('click', function () { command(['Escape', 'p']); });
        $('library').addEventListener('change', function (e) {
            var n = e.target.value;
            e.target.value = '';
            if (n !== '') command(['Escape', 'l', n]);
        });

        $('capture').addEventListener('click', function () {
            if (!emulatorReady) { toast('The emulator is still starting.'); return; }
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
        $('new-snippet').addEventListener('click', function () {
            var s = addSnippet('Untitled pattern', '', 'mine');
            state.editingId = s.id;
            renderTank();
        });
        $('mode-replace').addEventListener('click', function () { setMode('replace'); });
        $('mode-cursor').addEventListener('click', function () { setMode('cursor'); });
        $('compile-after').addEventListener('change', function (e) { state.compileAfter = e.target.checked; });
        $('flash-load').addEventListener('change', function (e) { state.flash = e.target.checked; renderTank(); });
        $('tab-tank').addEventListener('click', function () { selectTab('tank'); });
        $('tab-guide').addEventListener('click', function () { selectTab('guide'); });

        $('export').addEventListener('click', function () {
            var blob = new Blob([JSON.stringify(state.tank, null, 2)], { type: 'application/json' });
            var a = el('a', { href: URL.createObjectURL(blob), download: 'tiamat-macro-tank.json' });
            a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
        });
        $('import').addEventListener('click', function () { $('import-file').click(); });
        $('import-file').addEventListener('change', function (e) {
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
        $('reset').addEventListener('click', function () {
            state.tank = SEED.slice();
            saveTank();
            renderTank();
            toast('Tank reset to the examples.');
        });

        // js7800 listens for keys on the whole document. Typing into the tank's
        // own fields must not also type into the emulator.
        var guard = function (e) {
            var t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && t.type !== 'checkbox' && t.type !== 'range') {
                e.stopPropagation();
            }
        };
        document.querySelector('.sidebar').addEventListener('keydown', guard);
        document.querySelector('.sidebar').addEventListener('keyup', guard);
    }

    // The translator's "Play on 7800" leaves {title, code} here. Once the cartridge has booted, write
    // it into the editor and update, so it plays. Meanwhile ask whether to keep a copy in the tank.
    var BOOT_SETTLE_MS = 1500; // the ROM clears and fills the editor as it starts
    var handoff = null;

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
            item = JSON.parse(localStorage.getItem(HANDOFF_KEY));
            localStorage.removeItem(HANDOFF_KEY);
        } catch (e) { return; }
        if (!item || typeof item.code !== 'string') return;
        handoff = { title: String(item.title || 'Translated tune').trim() || 'Translated tune', code: item.code };
        showStatus('Starting the emulator, then loading "' + handoff.title + '"…');
        askToKeep(handoff);
    }

    function askToKeep(item) {
        var dialog = $('handoff'), name = $('handoff-name');
        if (!dialog.showModal) return; // no <dialog>: play only, as "No" would
        name.value = freeTitle(item.title);
        // js7800 reads keys from the whole document: typing a name must not type into the editor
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
                toast('Loaded "' + item.title + '" and updated. It swaps in at the end of the cycle.' +
                    (result.dropped ? ' ' + result.dropped + ' rows past the editor were left out.' : ''));
            });
        });
    }

    initKeysPopup();
    initGuide();
    initControls();
    takeHandoff();
    renderTank();
    initEmulator();
}());

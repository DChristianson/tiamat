// Tiamat 7800 page: boots the ROM in JS7800, then drives the cartridge's
// editor the way a person would, through KeyPortari keystrokes.
//
// - Macros: js7800 reads KeyPortari keys from document.onkeydown/onkeyup
//   (event.key -> ASCII). The ROM's get_key() only accepts a new key after a
//   key-up, so each key is held for a couple of frames and then released.
// - Capture: reads the editor buffer (repl_storage, cols x rows of ASCII) out
//   of emulated RAM with js7800.Memory.Read. Its address comes from
//   roms/tiamat.a78.json, which `make site` writes from the link map.
// - Macro tank (tank.js, shared with the Enkidu page): snippets kept in localStorage, typed with
//   pressKeys or written straight into repl_storage with js7800.Memory.Write (the display list
//   draws from that buffer). A program from the translator on tools.html is written in the same
//   way once the ROM has booted, then Esc U compiles it.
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
        { id: 's4', title: 'Ring tone', code: '; "Ring Tone"\n[a3 e3 e3 a3 e3 c4 c4 e3]\n[c4 g3 g3 c4 g3 d3 d3 g3]\n[d3 b3 b3 d3 b3 f3 f3 b3]\n[f3 c3 c3 f3 c3 a3 a3 c3]', source: 'example' },
        { id: 's6', title: 'Harp', code: '; harp: env=4 rings on\nch0: env=4\n[c4 e4 g4 c5]\n[a3 c4 e4 a4]\n[f3 a3 c4 f4]\n[g3 b3 d4 g4]\nch1: env=5\nc2 a1 f1 g1', source: 'example' },
        { id: 's7', title: 'Strings', code: '; strings: env=10 swells\nch0: env=10\ne4@2 c4@2 a3@2 [b3 d4]@2 ~\nch1: env=10\nc3@2 a2@2 f2@2 g2@2 ~', source: 'example' }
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
    var gateReady = window.TiamatGate ? TiamatGate.ready : Promise.resolve(); // js/gate.js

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
            tank.onReady();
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

    // js7800 loads only once past the gate (js/gate.js)
    function loadEmulatorScript() {
        return new Promise(function (resolve) {
            var script = document.createElement('script');
            script.src = 'js/js7800.min.js';
            script.onload = script.onerror = resolve; // initEmulator reports a failure
            document.body.appendChild(script);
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

    gateReady.then(function () { return fetch(LAYOUT_URL); }).then(function (r) { return r.ok ? r.json() : null; }).then(function (l) {
        if (l && l.repl_storage) {
            layout = { repl_storage: parseInt(l.repl_storage, 16), cols: l.cols, rows: l.rows };
        }
    }).catch(function () { /* keep the built-in layout */ });

    // ------------------------------------------------------------------ keystrokes

    var sleep = function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };

    function dispatch(type, key) {
        document.dispatchEvent(new KeyboardEvent(type, { key: key, bubbles: true, cancelable: true }));
    }

    // Press keys one after another (KeyPortari key names: characters, Enter, Escape).
    async function pressKeys(keys, onKey, job) {
        for (var i = 0; i < keys.length; i++) {
            if (job && job.canceled) return false;
            dispatch('keydown', keys[i]);
            await sleep(KEY_HOLD_MS);
            dispatch('keyup', keys[i]);
            await sleep(KEY_GAP_MS + (keys[i] === 'Enter' ? ENTER_SETTLE_MS : 0));
            if (onKey) onKey(i + 1, keys[i]);
        }
        return true;
    }

    // ------------------------------------------------------------------ tank

    var tank = TiamatTank.create({
        storageKey: TANK_KEY,
        handoffKey: HANDOFF_KEY,
        seed: SEED,
        retired: RETIRED,
        machine: '7800',
        exportName: 'tiamat-macro-tank.json',
        layout: function () { return layout; },
        ready: function () { return emulatorReady; },
        read: function (offset, length) {
            var bytes = [];
            for (var i = 0; i < length; i++) bytes.push(js7800.Memory.Read(layout.repl_storage + offset + i));
            return bytes;
        },
        write: function (offset, bytes) {
            for (var i = 0; i < bytes.length; i++) js7800.Memory.Write(layout.repl_storage + offset + i, bytes[i]);
        },
        press: pressKeys,
        // The ROM does not read keys while it compiles (main.c skips get_key in MF_UPDATE)
        timing: { key: KEY_HOLD_MS + KEY_GAP_MS, enter: ENTER_SETTLE_MS, compileSettle: 1500 },
        showStatus: showStatus
    });

    // ------------------------------------------------------------------ guide and keys

    function initGuide() {
        Array.prototype.forEach.call(document.querySelectorAll('#panel-guide article[data-code]'), function (article) {
            var code = article.getAttribute('data-code');
            var pre = document.createElement('pre');
            pre.className = 'code';
            pre.textContent = code;
            var button = document.createElement('button');
            button.className = 'btn primary px';
            button.textContent = 'Type it ▸';
            button.addEventListener('click', function () { tank.typeSnippet('guide', code); });
            var row = document.createElement('div');
            row.className = 'row';
            row.appendChild(button);
            article.appendChild(pre);
            article.appendChild(row);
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

    initKeysPopup();
    initGuide();
    // the translator handoff waits for the gate in tank.js
    gateReady.then(loadEmulatorScript).then(initEmulator);
}());

// Enkidu page: boots the Enkidu TIAMAT editor (build/nes/enkidu.nes) in EmulatorJS (FCEUmm core).
//
// - Ports (libretro numbering): 0 and 1 are the NES controller ports, 4 the Famicom expansion port.
//   Port 4 has the Family BASIC keyboard (RETRO_DEVICE_FC_FKB = 1283), the editor's keyboard
//   (src/nes/keyboard.c). Ports 0 and 1 have Arkanoid Vaus controllers (RETRO_DEVICE_ARKANOID =
//   514), the paddles p0 and p1. The NES port 1 setting swaps port 0 for a joypad
//   (RETRO_DEVICE_JOYPAD = 1), driven by the page's buttons through simulateInput (retropad
//   indices: 0 = B, 2 = Select, 4-7 = Up Down Left Right, 8 = A); the editor then steers p0 with
//   the d-pad. The core takes devices by number: its port menu lists neither the keyboard nor a
//   Vaus on port 0.
// - Paddles: in FCEUmm's "stelladaptor" Arkanoid mode each Vaus reads the analog X of its own
//   port (simulateInput index 16 = X+, 17 = X-, each 0..0x7fff), so each slider drives its own.
// - Keyboard: with "Direct Keyboard Input" on, EmulatorJS passes key events on its player element
//   to the core as a libretro keyboard instead of mapping them to joypad buttons. Synthetic
//   events dispatched on that element take the same path. FCEUmm maps PC keys to the Family BASIC
//   keys by position, which doesn't fit a PC keyboard (Backspace is STOP, and no browser key
//   presses @ or _), so the page catches typing on the player and sends, for each character, the
//   Family BASIC keys that type it (see FBK and CHARS below).
// - Query options, for testing: ?rom=inputtest boots the input test ROM (inputtest.nes) instead
//   of the editor; ?keyboard=subor plugs in the Subor keyboard (RETRO_DEVICE_FC_SUBORKB = 1539)
//   instead of the Family BASIC one (the Keyboard setting does the same).
// - Keyboards: the page plugs in the one chosen and writes its layout into the editor's battery
//   RAM (kbd_layout, from roms/enkidu.nes.json), so the editor doesn't ask for RETURN. Typing on
//   the player and the macro tank tap that keyboard's keys for each character: FBK/CHARS for the
//   Family BASIC keyboard, SBK/SB_CHARS for the Subor, whose keys FCEUmm takes from a US PC
//   keyboard by position.
// - Macro tank (tank.js, shared with the 7800 page): snippets kept in localStorage, typed through
//   those taps or written straight into the editor buffer in the battery RAM (repl_storage, from
//   roms/enkidu.nes.json). A program from the translator on tools.html (handoff key enkidu-import)
//   is written in once the ROM has booted, then Esc U compiles it.
(function () {
    'use strict';

    var params = new URLSearchParams(location.search);
    var ROM_URL = params.get('rom') === 'inputtest' ? 'roms/inputtest.nes' : 'roms/enkidu.nes';
    var KEYBOARDS = {
        family: { device: 1283, name: 'Family BASIC keyboard', layout: 'F' },   // RETRO_DEVICE_FC_FKB
        subor: { device: 1539, name: 'Subor keyboard', layout: 'S' }            // RETRO_DEVICE_FC_SUBORKB
    };
    var keyboard = params.get('keyboard') === 'subor' ? 'subor' : 'family';
    var romInfo = {};       // roms/enkidu.nes.json
    var DEVICE_JOYPAD = 1;
    var DEVICE_ARKANOID = 514;
    var PORTS = [
        { port: 0, device: DEVICE_ARKANOID, name: 'Vaus' },
        { port: 1, device: DEVICE_ARKANOID, name: 'Vaus' },
        { port: 4, device: KEYBOARDS[keyboard].device, name: 'keyboard' }
    ];
    var KEY_HOLD_MS = 50;   // 3 frames: the ROM scans the keyboard once a frame
    var KEY_GAP_MS = 34;    // 2 frames up, so a repeated key reads as a new press
    var ENTER_SETTLE_MS = 100;    // Enter splits the line and marks the rows below it to redraw
    var COMPILE_SETTLE_MS = 1500; // keys wait while the ROM compiles

    // the macro tank's examples (all five channels: ch0-1 pulse, ch2 triangle, ch3 noise, ch4 DMC)
    var SEED = [
        { id: 's1', title: 'Simple beat', code: '[kd <hh sn>]*4', source: 'example' },
        { id: 's2', title: 'Five channels', code: 'ch0:\n[e5 [b4 c5] d5 [c5 b4]]\nch1:\n[[e2 e3]*4]\nch2:\n[e3 b2]*4\nch3:\n[hh hh sn hh]*2\nch4:\n[kd ~ ~ kd sn ~ kd ~]', source: 'example' },
        { id: 's3', title: 'Quick arpeggiation', code: '[d4 <fs3 gs3> b3 <fs3 gs3>]*2\n[g4 b3 e4 b3 e4 a3 cs4 a3]', source: 'example' },
        { id: 's4', title: 'Amen break on the DMC', code: '; Amen break on the DMC\nch4:\n[\n <[bd bd]!3 [~ sd bd!2]>\n [sd@3 sd] <[~ sd bd!2]!2 [~ sd bd@2]!2>\n <[sd@3 sd] [sd@3 sd] [~ sd] [~ sd]>\n]\nch3:\n[rd!5 <rd@3 cr> rd!2]', source: 'example' },
        { id: 's5', title: 'Triangle bass', code: 'ch2:\n[[e2 e3]*4]', source: 'example' },
        { id: 's6', title: 'Harp', code: '; harp: env=4 rings on\nch0: env=4\n[c4 e4 g4 c5]\n[a3 c4 e4 a4]\n[f3 a3 c4 f4]\n[g3 b3 d4 g4]\nch1: env=5\nc2 a1 f1 g1', source: 'example' },
        { id: 's7', title: 'Strings', code: '; strings: env=10 swells\nch0: env=10\ne4@2 c4@2 a3@2 [b3 d4]@2 ~\nch1: env=10\nc3@2 a2@2 f2@2 g2@2 ~', source: 'example' }
    ];

    var $ = function (id) { return document.getElementById(id); };
    var statusEl = $('status');
    function showStatus(message) { statusEl.textContent = message; }

    var emulator = null; // EJS_emulator once the game has started

    // ------------------------------------------------------------------ emulator

    // Libretro options the page needs. Local storage is off so settings saved from EmulatorJS's own
    // menu can't override them, and the page sets them again once the game starts.
    var options = {
        fceumm_arkanoid_mode: 'stelladaptor',
        keyboardInput: 'enabled',
        // EmulatorJS's own touch joypad covers most of a phone's screen, and the editor needs a
        // keyboard, not a joypad: the page's joypad buttons stand in for it. Settings turns it back on.
        'virtual-gamepad': 'disabled'
    };
    PORTS.forEach(function (p) { options['controller-port-device-p' + (p.port + 1)] = String(p.device); });

    window.EJS_player = '#game';
    window.EJS_core = 'fceumm';
    window.EJS_gameUrl = ROM_URL;
    window.EJS_gameName = 'enkidu-tiamat';
    // absolute: the loader resolves a relative path against its own folder, not the page
    window.EJS_pathtodata = new URL('js/emulatorjs/', location.href).href;
    window.EJS_startOnLoaded = true;
    window.EJS_disableLocalStorage = true;
    window.EJS_defaultOptions = options;
    // Only the buttons that make sense here: the page has its own play/pause, the battery RAM is
    // the save, and save states would bring back an old editor buffer
    window.EJS_Buttons = {
        playPause: false, restart: false, saveState: false, loadState: false, quickSave: false,
        quickLoad: false, screenRecord: false, screenshot: false, gamepad: false, cheat: false,
        cacheManager: false, netplay: false, diskButton: false, saveSavFiles: false,
        loadSavFiles: false, exitEmulation: false, contextMenu: false
    };
    window.EJS_color = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || undefined;
    window.EJS_onGameStart = function () {
        emulator = window.EJS_emulator;
        try {
            var gm = emulator.gameManager;
            // after a touch on its Start button EmulatorJS shows its touch joypad as the game
            // starts, whatever the setting says
            if (emulator.toggleVirtualGamepad) emulator.toggleVirtualGamepad(false);
            gm.setVariable('fceumm_arkanoid_mode', options.fceumm_arkanoid_mode);
            gm.setKeyboardEnabled(true);
            PORTS.forEach(function (p) {
                gm.setControllerPortDevice(p.port, p.device);
                $('port-' + p.port).textContent = p.name + ' (' + p.device + ')';
            });
            showPort0();
            setLayout();
            sendPaddles();
            showStatus('Running');
            setInterval(saveRam, SAVE_RAM_MS);
            tank.onReady();
        } catch (e) {
            console.error(e);
            showStatus('Started, but could not set up the inputs: ' + e.message);
        }
    };

    // EmulatorJS writes the battery RAM (the save file in /data/saves, kept in IndexedDB) every
    // five minutes and when it exits; the ROM keeps the editor buffer at power-on (src/nes/main.c).
    // Save more often, so a reload or a closed tab keeps the editor.
    var SAVE_RAM_MS = 5000;
    function saveRam() {
        try { if (emulator && emulator.started) emulator.gameManager.saveSaveFiles(); } catch (e) { /* not running */ }
    }
    document.addEventListener('visibilitychange', function () { if (document.hidden) saveRam(); });
    // EmulatorJS's own beforeunload handler ("exit") saves, restarts the core and unmounts the save
    // folder, which leaves its IndexedDB copy empty: the battery RAM would be lost on every reload.
    // This listener is added before the loader's, so it saves and keeps the event from reaching it.
    window.addEventListener('beforeunload', function (e) {
        saveRam();
        e.stopImmediatePropagation();
    });

    // EmulatorJS keeps a downloaded ROM in IndexedDB and reuses it without asking the server, so
    // the ROM's URL carries its version (roms/enkidu.nes.json, written by make site)
    function loadEmulator() {
        fetch(ROM_URL + '.json', { cache: 'no-store' })
            .then(function (r) { return r.ok ? r.json() : {}; })
            .catch(function () { return {}; })
            .then(function (info) {
                romInfo = info;
                window.EJS_gameUrl = ROM_URL + '?v=' + (info.version || Date.now());
                startEmulator();
            });
    }

    function startEmulator() {
        var script = document.createElement('script');
        script.src = window.EJS_pathtodata + 'loader.js';
        script.onerror = function () { showStatus('Unable to load EmulatorJS.'); };
        document.body.appendChild(script);
        showStatus('Loading the FCEUmm core…');
    }

    // ------------------------------------------------------------------ audio

    // audio-unlock.js resumes the core's AudioContext on a gesture and shows a sound button
    // while the browser holds it back (always at first on a phone)
    TiamatAudio.attach(document.querySelector('.screen'));

    // ------------------------------------------------------------------ paddles

    var paddleValues = [500, 500];

    // slider 0..1000 -> analog X -32767..32767, split into the stick's X+ and X- directions
    function sendPaddle(index) {
        if (!emulator || PORTS[index].device !== DEVICE_ARKANOID) return;
        var x = Math.round((paddleValues[index] - 500) / 500 * 0x7fff);
        emulator.gameManager.simulateInput(index, 16, Math.max(x, 0));
        emulator.gameManager.simulateInput(index, 17, Math.max(-x, 0));
    }
    function sendPaddles() { sendPaddle(0); sendPaddle(1); }

    function initPaddles() {
        [0, 1].forEach(function (index) {
            var slider = $('paddle' + index);
            var output = $('paddle' + index + '-value');
            var update = function () {
                output.textContent = slider.value;
                paddleValues[index] = Number(slider.value);
                sendPaddle(index);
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

    // ------------------------------------------------------------------ NES port 1

    // Port 0 holds a Vaus (slider p0) or a joypad (the buttons); the page shows the one plugged in.
    function showPort0() {
        var vaus = PORTS[0].device === DEVICE_ARKANOID;
        $('paddle0-wheel').hidden = !vaus;
        $('joypad').hidden = vaus;
        $('port0-device').value = String(PORTS[0].device);
    }

    function initPort0() {
        $('port0-device').addEventListener('change', function (e) {
            var device = Number(e.target.value);
            PORTS[0].device = device;
            PORTS[0].name = device === DEVICE_ARKANOID ? 'Vaus' : 'joypad';
            options['controller-port-device-p1'] = String(device);
            showPort0();
            if (!emulator) return;
            emulator.gameManager.setControllerPortDevice(0, device);
            $('port-0').textContent = PORTS[0].name + ' (' + device + ')';
            sendPaddle(0);
        });
        showPort0();
    }

    // ------------------------------------------------------------------ joypad

    // Each button holds its retropad button down while pressed, so the d-pad auto-repeats as on a pad.
    function initJoypad() {
        document.querySelectorAll('[data-pad]').forEach(function (button) {
            var index = Number(button.getAttribute('data-pad'));
            var held = false;
            var set = function (down) {
                if (!emulator || held === down) return;
                held = down;
                button.setAttribute('aria-pressed', down ? 'true' : 'false');
                emulator.gameManager.simulateInput(0, index, down ? 1 : 0);
            };
            button.addEventListener('pointerdown', function (e) { e.preventDefault(); set(true); });
            ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (type) {
                button.addEventListener(type, function () { set(false); });
            });
            // keyboard users: Space/Enter on a focused button taps it
            button.addEventListener('click', function (e) {
                if (e.detail !== 0) return; // a pointer click, already handled
                set(true);
                setTimeout(function () { set(false); }, 100);
            });
        });
    }

    // ------------------------------------------------------------------ keyboard

    var sleep = function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };

    // The browser key that presses each Family BASIC key, through FCEUmm's positional map (checked
    // in the core: Backspace presses STOP, PageDown DEL, End INS; nothing presses @, _ or GRPH)
    function k(code, key, keyCode) { return { code: code, key: key, keyCode: keyCode }; }
    var FBK = {
        SHIFT: k('ShiftLeft', 'Shift', 16), CTR: k('ControlLeft', 'Control', 17),
        RETURN: k('Enter', 'Enter', 13), SPACE: k('Space', ' ', 32), ESC: k('Escape', 'Escape', 27),
        DEL: k('PageDown', 'PageDown', 34), INS: k('End', 'End', 35), STOP: k('Backspace', 'Backspace', 8),
        UP: k('ArrowUp', 'ArrowUp', 38), DOWN: k('ArrowDown', 'ArrowDown', 40),
        LEFT: k('ArrowLeft', 'ArrowLeft', 37), RIGHT: k('ArrowRight', 'ArrowRight', 39),
        '-': k('Minus', '-', 189), '^': k('Equal', '=', 187), YEN: k('Backslash', '\\', 220),
        '[': k('BracketLeft', '[', 219), ']': k('BracketRight', ']', 221), ';': k('Semicolon', ';', 186),
        ':': k('Quote', "'", 222), ',': k('Comma', ',', 188), '.': k('Period', '.', 190), '/': k('Slash', '/', 191)
    };
    for (var f = 1; f <= 8; f++) FBK['F' + f] = k('F' + f, 'F' + f, 111 + f);
    'abcdefghijklmnopqrstuvwxyz'.split('').forEach(function (c) {
        FBK[c] = k('Key' + c.toUpperCase(), c, c.toUpperCase().charCodeAt(0));
    });
    '0123456789'.split('').forEach(function (c) { FBK[c] = k('Digit' + c, c, c.charCodeAt(0)); });

    // The Subor's keys: a US PC keyboard's, which FCEUmm passes through by position
    var SBK = {
        SHIFT: FBK.SHIFT, RETURN: FBK.RETURN, SPACE: FBK.SPACE, ESC: FBK.ESC,
        BKSP: k('Backspace', 'Backspace', 8), DEL: k('Delete', 'Delete', 46), INS: k('Insert', 'Insert', 45),
        UP: FBK.UP, DOWN: FBK.DOWN, LEFT: FBK.LEFT, RIGHT: FBK.RIGHT, PAUSE: k('Pause', 'Pause', 19),
        '-': FBK['-'], '=': k('Equal', '=', 187), '[': FBK['['], ']': FBK[']'], '\\': k('Backslash', '\\', 220),
        ';': FBK[';'], "'": k('Quote', "'", 222), ',': FBK[','], '.': FBK['.'], '/': FBK['/'],
        '`': k('Backquote', '`', 192)
    };
    for (var g = 1; g <= 8; g++) SBK['F' + g] = FBK['F' + g];
    'abcdefghijklmnopqrstuvwxyz0123456789'.split('').forEach(function (c) { SBK[c] = FBK[c]; });

    // What to press for each character (or browser key name): the keyboard's JIS legends, and the
    // ROM's CTR+2 = @ and CTR+- = _ (src/nes/keyboard.c)
    var CHARS = {
        '\n': ['RETURN'], Enter: ['RETURN'], ' ': ['SPACE'], Escape: ['ESC'],
        Backspace: ['DEL'], Delete: ['SHIFT', 'DEL'], Insert: ['INS'],
        ArrowUp: ['UP'], ArrowDown: ['DOWN'], ArrowLeft: ['LEFT'], ArrowRight: ['RIGHT'],
        '-': ['-'], '=': ['SHIFT', '-'], '^': ['^'], '~': ['SHIFT', '^'], '\\': ['YEN'], '|': ['SHIFT', 'YEN'],
        '[': ['['], '{': ['SHIFT', '['], ']': [']'], '}': ['SHIFT', ']'], ';': [';'], '+': ['SHIFT', ';'],
        ':': [':'], '*': ['SHIFT', ':'], ',': [','], '<': ['SHIFT', ','], '.': ['.'], '>': ['SHIFT', '.'],
        '/': ['/'], '?': ['SHIFT', '/'], '@': ['CTR', '2'], '_': ['CTR', '-'],
        '!': ['SHIFT', '1'], '"': ['SHIFT', '2'], '#': ['SHIFT', '3'], '$': ['SHIFT', '4'], '%': ['SHIFT', '5'],
        '&': ['SHIFT', '6'], "'": ['SHIFT', '7'], '(': ['SHIFT', '8'], ')': ['SHIFT', '9']
    };
    for (f = 1; f <= 8; f++) CHARS['F' + f] = ['F' + f];

    // What to press on the Subor: a US keyboard's symbols (src/nes/keyboard.c)
    var SB_CHARS = {
        '\n': ['RETURN'], Enter: ['RETURN'], ' ': ['SPACE'], Escape: ['ESC'],
        Backspace: ['BKSP'], Delete: ['DEL'], Insert: ['INS'], Pause: ['PAUSE'],
        ArrowUp: ['UP'], ArrowDown: ['DOWN'], ArrowLeft: ['LEFT'], ArrowRight: ['RIGHT'],
        '!': ['SHIFT', '1'], '@': ['SHIFT', '2'], '#': ['SHIFT', '3'], '$': ['SHIFT', '4'], '%': ['SHIFT', '5'],
        '^': ['SHIFT', '6'], '&': ['SHIFT', '7'], '*': ['SHIFT', '8'], '(': ['SHIFT', '9'], ')': ['SHIFT', '0'],
        '_': ['SHIFT', '-'], '+': ['SHIFT', '='], '{': ['SHIFT', '['], '}': ['SHIFT', ']'], '|': ['SHIFT', '\\'],
        ':': ['SHIFT', ';'], '"': ['SHIFT', "'"], '<': ['SHIFT', ','], '>': ['SHIFT', '.'], '?': ['SHIFT', '/'],
        '~': ['SHIFT', '`']
    };
    '-=[]\\;\',./`'.split('').forEach(function (c) { SB_CHARS[c] = [c]; });
    for (f = 1; f <= 8; f++) SB_CHARS['F' + f] = ['F' + f];

    // the keys of the plugged-in keyboard for a character or key name, or null
    function combo(ch) {
        var keys = keyboard === 'subor' ? SBK : FBK;
        var chars = keyboard === 'subor' ? SB_CHARS : CHARS;
        if (chars[ch]) return chars[ch].map(function (name) { return keys[name]; });
        if (/^[a-z0-9]$/.test(ch)) return [keys[ch]];
        if (/^[A-Z]$/.test(ch)) return [keys.SHIFT, keys[ch.toLowerCase()]];
        return null;
    }

    function dispatch(type, key) {
        var event = new KeyboardEvent(type, { key: key.key, code: key.code, bubbles: true, cancelable: true });
        // keyCode/which aren't settable through the constructor, and some listeners still read them
        Object.defineProperty(event, 'keyCode', { get: function () { return key.keyCode; } });
        Object.defineProperty(event, 'which', { get: function () { return key.keyCode; } });
        emulator.elements.parent.dispatchEvent(event);
    }

    // Taps play one at a time: modifiers down, the key down, hold, then all up and a gap
    var taps = [];
    var tapping = false;
    async function playTaps() {
        if (tapping) return;
        tapping = true;
        while (taps.length && emulator) {
            var keys = taps.shift();
            keys.forEach(function (key) { dispatch('keydown', key); });
            await sleep(KEY_HOLD_MS);
            keys.slice().reverse().forEach(function (key) { dispatch('keyup', key); });
            await sleep(KEY_GAP_MS);
        }
        tapping = false;
    }
    function tap(keys) { taps.push(keys); playTaps(); }

    // Typing on the player: each key press (and the browser's own repeats) becomes a tap of the
    // Family BASIC keys for the character it types. The real events never reach the core.
    // Shortcuts with Cmd, Ctrl or Alt are left to the browser.
    function onPlayer(e) {
        return emulator && emulator.elements.parent.contains(e.target);
    }
    window.addEventListener('keydown', function (e) {
        if (!e.isTrusted || !onPlayer(e)) return;
        e.stopImmediatePropagation();
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        var keys = combo(e.key);
        if (!keys) return;
        e.preventDefault();
        tap(keys);
    }, true);
    window.addEventListener('keyup', function (e) {
        if (e.isTrusted && onPlayer(e)) e.stopImmediatePropagation();
    }, true);

    // The macro tank presses logical keys (characters, Enter, Escape) through the same taps, one at
    // a time once any typing on the player has played out, so it can report progress and stop.
    async function pressKeys(keys, onKey, job) {
        while (tapping) await sleep(20);
        for (var i = 0; i < keys.length; i++) {
            if (job && job.canceled) return false;
            if (!emulator) return false;
            var combo_ = combo(keys[i]);
            if (combo_) {
                combo_.forEach(function (key) { dispatch('keydown', key); });
                await sleep(KEY_HOLD_MS);
                combo_.slice().reverse().forEach(function (key) { dispatch('keyup', key); });
                await sleep(KEY_GAP_MS + (keys[i] === 'Enter' ? ENTER_SETTLE_MS : 0));
            }
            if (onKey) onKey(i + 1, keys[i]);
        }
        return true;
    }

    // ------------------------------------------------------------------ macro tank

    // The editor buffer is in the battery PRG-RAM at $6000 (the CART segment, src/nes/mmc3.cfg),
    // which the core exports as SAVE_RAM, a live view. main.c redraws two rows a frame in turn
    // when no row is marked changed, so a direct write shows within about 12 frames.
    function editorRam() {
        if (!emulator || !romInfo.repl_storage) return null;
        var ram = emulator.Module.EmulatorJSGetMemoryData('RETRO_MEMORY_SAVE_RAM');
        var base = parseInt(romInfo.repl_storage, 16) - 0x6000;
        return ram && base >= 0 ? { ram: ram, base: base } : null;
    }

    var tank = TiamatTank.create({
        storageKey: 'enkidu-macro-tank',
        handoffKey: 'enkidu-import', // a program left by the ABC translator (translate.js)
        seed: SEED,
        machine: 'Enkidu',
        exportName: 'enkidu-macro-tank.json',
        layout: function () { return { cols: romInfo.cols || 32, rows: romInfo.rows || 24 }; },
        ready: function () { return !!editorRam(); },
        read: function (offset, length) {
            var e = editorRam();
            var bytes = [];
            for (var i = 0; i < length; i++) bytes.push(e ? e.ram[e.base + offset + i] : 32);
            return bytes;
        },
        write: function (offset, bytes) {
            var e = editorRam();
            if (!e) return;
            for (var i = 0; i < bytes.length; i++) e.ram[e.base + offset + i] = bytes[i];
            saveRam();
        },
        press: pressKeys,
        timing: { key: KEY_HOLD_MS + KEY_GAP_MS, enter: ENTER_SETTLE_MS, compileSettle: COMPILE_SETTLE_MS },
        showStatus: showStatus
    });

    // ------------------------------------------------------------------ keyboard choice

    // The editor's battery RAM keeps which keyboard it has (src/nes/keyboard.c); the page sets it
    // for the one it plugs in, so the editor doesn't ask for RETURN.
    function setLayout() {
        if (!emulator || !romInfo.kbd_layout) return;
        var ram = emulator.Module.EmulatorJSGetMemoryData('RETRO_MEMORY_SAVE_RAM');
        var offset = parseInt(romInfo.kbd_layout, 16) - 0x6000;
        if (ram && offset >= 0 && offset < ram.length) ram[offset] = KEYBOARDS[keyboard].layout.charCodeAt(0);
    }

    function initKeyboard() {
        var select = $('keyboard-device');
        select.value = keyboard;
        select.addEventListener('change', function () {
            keyboard = select.value;
            PORTS[2].device = KEYBOARDS[keyboard].device;
            options['controller-port-device-p5'] = String(PORTS[2].device);
            taps.length = 0;
            if (!emulator) return;
            emulator.gameManager.setControllerPortDevice(4, PORTS[2].device);
            $('port-4').textContent = PORTS[2].name + ' (' + PORTS[2].device + ')';
            setLayout();
        });
    }

    initPaddles();
    initPort0();
    initKeyboard();
    initJoypad();
    // the phone's keyboard, on touch screens (soft-keys.js): each character taps the keys that type
    // it on the plugged-in keyboard, as typing on the player does
    TiamatSoftKeys.create({
        screen: document.querySelector('.screen'),
        button: document.querySelector('.controls'),
        press: function (keys) { return pressKeys(keys); }
    });
    loadEmulator();
})();

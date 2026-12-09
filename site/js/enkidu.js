// Enkidu page: boots the Enkidu TIAMAT editor (build/nes/enkidu.nes) in EmulatorJS (FCEUmm core).
//
// - Ports (libretro numbering): 0 and 1 are the NES controller ports, 4 the Famicom expansion port.
//   The editor reads only a joypad for now (src/nes/main.c), so port 0 has one
//   (RETRO_DEVICE_JOYPAD = 1), driven by the page's buttons through simulateInput (retropad
//   indices: 0 = B, 2 = Select, 4-7 = Up Down Left Right, 8 = A). Port 1 has an Arkanoid Vaus
//   (RETRO_DEVICE_ARKANOID = 514) and port 4 the Family BASIC keyboard (RETRO_DEVICE_FC_FKB = 1283),
//   which the input phase of the port will read. The core takes devices by number: its port menu
//   lists neither the keyboard nor a Vaus on port 0.
// - Paddles: in FCEUmm's "stelladaptor" Arkanoid mode each Vaus reads the analog X of its own
//   port (simulateInput index 16 = X+, 17 = X-, each 0..0x7fff). The sliders are hidden until the
//   editor reads the Vaus; slider p1 drives port 1, and p0 will need port 0 back as a Vaus.
// - Keyboard: with "Direct Keyboard Input" on, EmulatorJS passes key events on its player element
//   to the core as a libretro keyboard instead of mapping them to joypad buttons. Synthetic
//   events dispatched on that element take the same path.
(function () {
    'use strict';

    var ROM_URL = 'roms/enkidu.nes';
    var DEVICE_JOYPAD = 1;
    var DEVICE_ARKANOID = 514;
    var DEVICE_FC_FKB = 1283;
    var PORTS = [
        { port: 0, device: DEVICE_JOYPAD, name: 'joypad' },
        { port: 1, device: DEVICE_ARKANOID, name: 'Vaus' },
        { port: 4, device: DEVICE_FC_FKB, name: 'keyboard' }
    ];
    var KEY_HOLD_MS = 50;   // 3 frames: the ROM scans the keyboard once a frame
    var KEY_GAP_MS = 50;

    var $ = function (id) { return document.getElementById(id); };
    var statusEl = $('status');
    function showStatus(message) { statusEl.textContent = message; }

    var emulator = null; // EJS_emulator once the game has started

    // ------------------------------------------------------------------ emulator

    // Libretro options the page needs. Local storage is off so settings saved from EmulatorJS's own
    // menu can't override them, and the page sets them again once the game starts.
    var options = {
        fceumm_arkanoid_mode: 'stelladaptor',
        keyboardInput: 'enabled'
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
    window.EJS_color = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || undefined;
    window.EJS_onGameStart = function () {
        emulator = window.EJS_emulator;
        try {
            var gm = emulator.gameManager;
            gm.setVariable('fceumm_arkanoid_mode', options.fceumm_arkanoid_mode);
            gm.setKeyboardEnabled(true);
            PORTS.forEach(function (p) {
                gm.setControllerPortDevice(p.port, p.device);
                $('port-' + p.port).textContent = p.name + ' (' + p.device + ')';
            });
            sendPaddles();
            showStatus('Running');
        } catch (e) {
            console.error(e);
            showStatus('Started, but could not set up the inputs: ' + e.message);
        }
    };

    // EmulatorJS keeps a downloaded ROM in IndexedDB and reuses it without asking the server, so
    // the ROM's URL carries its version (roms/enkidu.nes.json, written by make site)
    function loadEmulator() {
        fetch(ROM_URL + '.json', { cache: 'no-store' })
            .then(function (r) { return r.ok ? r.json() : {}; })
            .catch(function () { return {}; })
            .then(function (info) {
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

    // The game starts without a click, so the browser may create its audio suspended and keep it
    // that way until the user does something on the page; EmulatorJS only resumes it for netplay
    // and mobile, and where it keeps the context depends on the core's audio driver. So note every
    // AudioContext made on this page and resume them on each click or key press.
    var audioContexts = [];
    ['AudioContext', 'webkitAudioContext'].forEach(function (name) {
        var Native = window[name];
        if (!Native) return;
        var Tracked = function (options) {
            var ctx = new Native(options);
            audioContexts.push(ctx);
            return ctx;
        };
        Tracked.prototype = Native.prototype;
        window[name] = Tracked;
    });
    function resumeAudio() {
        audioContexts.forEach(function (ctx) {
            if (ctx.state === 'suspended') ctx.resume().catch(function () {});
        });
    }
    ['pointerdown', 'keydown'].forEach(function (type) {
        document.addEventListener(type, resumeAudio, true);
    });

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

    // ------------------------------------------------------------------ synthetic keys

    var sleep = function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };

    // A character as the key event a PC keyboard would send. The core maps keys by position
    // (letters to letters, Enter to RETURN), so only unshifted letters, digits, space and Enter.
    function keyFor(ch) {
        if (ch === '\n') return { key: 'Enter', code: 'Enter', keyCode: 13 };
        if (ch === ' ') return { key: ' ', code: 'Space', keyCode: 32 };
        var c = ch.toLowerCase();
        if (c >= 'a' && c <= 'z') return { key: c, code: 'Key' + c.toUpperCase(), keyCode: c.toUpperCase().charCodeAt(0) };
        if (c >= '0' && c <= '9') return { key: c, code: 'Digit' + c, keyCode: c.charCodeAt(0) };
        return null;
    }

    function dispatch(type, k) {
        var event = new KeyboardEvent(type, { key: k.key, code: k.code, bubbles: true, cancelable: true });
        // keyCode/which aren't settable through the constructor, and some listeners still read them
        Object.defineProperty(event, 'keyCode', { get: function () { return k.keyCode; } });
        Object.defineProperty(event, 'which', { get: function () { return k.keyCode; } });
        emulator.elements.parent.dispatchEvent(event);
    }

    var typing = false;
    async function typeText(text) {
        if (!emulator || typing) return;
        typing = true;
        var keys = Array.from(text).map(keyFor).filter(Boolean);
        var lastKeys = $('last-keys');
        for (var i = 0; i < keys.length; i++) {
            lastKeys.textContent = 'Sending ' + (i + 1) + ' of ' + keys.length + ': ' + keys[i].code;
            dispatch('keydown', keys[i]);
            await sleep(KEY_HOLD_MS);
            dispatch('keyup', keys[i]);
            await sleep(KEY_GAP_MS);
        }
        lastKeys.textContent = keys.length ? 'Sent ' + keys.length + ' keys.' : 'Nothing to send.';
        typing = false;
    }

    $('type-send').addEventListener('click', function () { typeText($('type-text').value); });
    $('type-text').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); typeText($('type-text').value); }
    });

    initPaddles();
    initJoypad();
    loadEmulator();
})();

// 2600 demos page: runs the demo and test ROMs in Stellerator (6502.ts) and
// drives its controllers from page buttons and sliders.
//
// What the embedded Stellerator API gives us (js/stellerator-embedded.js.map):
// - Joystick: no direct API, but triggerKeydownAction/triggerKeyupAction(name)
//   fire the keyboard driver's actions ('up0', 'left0', 'fire0', ... and the
//   same with 1 for the right joystick), which toggle the joystick switches.
//   Those actions only do something while a ROM is running.
// - Console: getControlPanel().reset() / .select() are switches with toggle().
// - Paddles: no public API. The only built-in driver moves paddle 0 with the
//   mouse, anywhere on the page (paddleViaMouse), so that is turned off and a
//   small driver of our own is registered on the instance's driver manager; it
//   gets the emulation context on every start and sets getPaddle(0..3).
//   Paddle value 0..1 is the pot's resistance: 0 charges fastest.
// - Paddle buttons: the worker keeps a paddle "fire" switch but never reads
//   it. On the console a paddle button is a joystick direction pin of the same
//   port (SWCHA bits 7, 6, 3, 2), so the page presses those directions instead.
// - Joystick and paddles coexist. With the default emulatePaddles = true the
//   TIA reads INPT0-3 as paddles even on a port set to joystick, and SWCHA and
//   INPT4/5 always read the joysticks. The controller type only matters for
//   keypads, so every ROM runs with joysticks and no restart is needed to
//   switch between joystick and paddle screens.
// Stellerator loads only once past the gate (js/gate.js).
(window.TiamatGate ? TiamatGate.ready : Promise.resolve()).then(function () {
    return new Promise(function (resolve) {
        var script = document.createElement('script');
        script.src = 'js/stellerator-embedded.js';
        script.onload = script.onerror = resolve; // the check below reports a failure
        document.body.appendChild(script);
    });
}).then(function () {
    'use strict';

    // The program list. `controls` decides which controls the page offers;
    // `select` marks ROMs that use Game Select.
    var PROGRAMS = [
        {
            name: 'tiamat',
            title: 'TIAMAT',
            what: 'The original 2600 player, with eight built-in songs drawn on screen as they play. Push left or right to pick SONG or TONE, then press fire for the next song or tuning.',
            controls: ['joystick']
        },
        {
            name: 'portamento',
            title: 'Portamento',
            what: 'Sweeps one tone smoothly up in pitch and back down, using the 7800 build\'s fine-tuning interrupt. The arrow and bar follow the pitch along a scale of AUDF values, red while it rises and yellow while it falls. Listen for a glide with no steps.',
            controls: []
        },
        {
            name: 'keytest',
            title: 'Key tester',
            what: 'Shows what the console reads from each controller: KeyPortari key codes, two joysticks, and four paddles with their buttons. Press Game Select to step through the screens.',
            controls: ['paddles'],
            select: true
        },
        {
            name: 'notetest',
            title: 'Note test',
            what: 'Plays C4 (red) and G4 (yellow) in turn, one on each TIA channel, through the 7800 build\'s audio driver. Both notes should sound steady and in tune.',
            controls: []
        },
        {
            name: 'freqsync',
            title: 'Frequency sync',
            what: 'Switches a tone between F1 and F2 every PERIOD scanlines, to see how the TIA\'s divider reacts to timed writes. Up and down pick a setting, left and right change it, fire re-syncs and Game Select restores the defaults. The strip shows which frequency is on each line.',
            controls: ['joystick'],
            select: true
        },
        {
            name: 'calibrate',
            title: 'Calibration',
            what: 'Plays a staircase of every TIA volume level, test tones and a probe of where in the scanline the emulator samples the audio, for the sample editor. Press Measure to run it at full speed, record its raw audio and check it against a model of the ROM (js/tia-calibrate.js).',
            controls: [],
            measure: true
        }
    ];
    var DEFAULT_PROGRAM = 'tiamat';
    var PADDLE_COUNT = 4;
    // a paddle's button is a joystick direction on the same port
    var PADDLE_FIRE_ACTIONS = ['right0', 'left0', 'right1', 'left1'];

    var $ = function (id) { return document.getElementById(id); };
    var statusEl = $('status');
    function showStatus(message) { statusEl.textContent = message; }

    function romUrl(program) { return 'roms/' + program.name + '_NTSC.a26'; }

    function findProgram(name) {
        for (var i = 0; i < PROGRAMS.length; i++) {
            if (PROGRAMS[i].name === name) return PROGRAMS[i];
        }
        return null;
    }

    if (typeof $6502 === 'undefined' || !$6502.Stellerator) {
        showStatus('Unable to load the Stellerator emulator.');
        return;
    }
    var Stellerator = $6502.Stellerator;
    var canvas = $('stellerator-canvas');

    var stellerator = new Stellerator(canvas, 'js/stellerator.js', {
        gamma: 1,
        scalingMode: Stellerator.ScalingMode.qis,
        tvEmulation: Stellerator.TvEmulation.none,
        phosphorLevel: 0.5,
        scanlineLevel: 0,
        keyboardTarget: canvas,
        paddleViaMouse: false, // the sliders own the paddles
        enableTouch: false,    // the page has its own joystick buttons
        fullscreenViaKeyboard: true,
        pauseViaKeyboard: true
    });
    window.stellerator = stellerator; // for tinkering in the console

    // Stellerator sizes its canvas buffer from the canvas' CSS box.
    if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(function () { stellerator.isFullscreen() || stellerator.resize(); }).observe(canvas);
    } else {
        window.addEventListener('resize', function () { stellerator.isFullscreen() || stellerator.resize(); });
    }

    // ------------------------------------------------------------------ paddles

    var paddleValues = [];
    var paddleContext = null;
    for (var p = 0; p < PADDLE_COUNT; p++) paddleValues.push(0.5);

    function pushPaddle(index) {
        if (paddleContext) paddleContext.getPaddle(index).setValue(paddleValues[index]);
    }

    var paddleDriver = {
        bind: function (context) {
            paddleContext = context;
            for (var i = 0; i < PADDLE_COUNT; i++) pushPaddle(i);
        },
        unbind: function () { paddleContext = null; }
    };
    if (stellerator._driverManager && stellerator._driverManager.addDriver) {
        stellerator._driverManager.addDriver(paddleDriver, function (context, driver) { driver.bind(context); });
    } else {
        console.warn('Stellerator has no driver manager; the paddle sliders will not work.');
    }

    function setPaddle(index, value) {
        paddleValues[index] = value;
        pushPaddle(index);
    }

    var SPRING_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M11.5 7A4.5 4.5 0 1 1 7 2.5h3M8 0l2.5 2.5L8 5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';

    function buildWheels() {
        var wheels = $('wheels');
        for (var i = 0; i < PADDLE_COUNT; i++) {
            var wheel = document.createElement('div');
            wheel.className = 'wheel';
            wheel.innerHTML =
                '<label for="paddle' + i + '">p' + i + '</label>' +
                '<input type="range" id="paddle' + i + '" min="0" max="1000" value="500">' +
                '<output id="paddle' + i + '-value" for="paddle' + i + '">500</output>' +
                '<button class="spring" id="paddle' + i + '-spring" aria-pressed="false" title="Spring back to the center when let go">' +
                SPRING_ICON + '<span class="sr">Spring back</span></button>' +
                '<button class="pfire px press" id="paddle' + i + '-fire" data-action="' + PADDLE_FIRE_ACTIONS[i] + '" title="Paddle ' + i + ' button">FIRE<span class="sr"> paddle ' + i + '</span></button>';
            wheels.appendChild(wheel);
            initWheel(i);
        }
    }

    // Same behavior as the 7800 page's wheels.
    function initWheel(index) {
        var slider = $('paddle' + index);
        var output = $('paddle' + index + '-value');
        var update = function () {
            output.textContent = slider.value;
            setPaddle(index, slider.value / 1000);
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
        // Range inputs don't reliably get pointerup themselves, so watch the window.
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
    }

    // ------------------------------------------------------------------ buttons

    // A hold-down button: pressed while the pointer, Space or Enter is down.
    function bindPress(button, down, up) {
        var held = false;
        function press(e) {
            if (held) return;
            held = true;
            button.classList.add('down');
            down();
            if (e && e.pointerId !== undefined && button.setPointerCapture) {
                try { button.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            }
        }
        function release() {
            if (!held) return;
            held = false;
            button.classList.remove('down');
            up();
        }
        button.addEventListener('pointerdown', function (e) {
            if (e.button !== undefined && e.button !== 0) return;
            e.preventDefault(); // no focus steal, text selection or touch callout
            press(e);
        });
        button.addEventListener('pointerup', release);
        button.addEventListener('pointercancel', release);
        button.addEventListener('lostpointercapture', release);
        button.addEventListener('keydown', function (e) {
            if (e.key !== ' ' && e.key !== 'Enter') return;
            e.preventDefault();
            if (!e.repeat) press();
        });
        button.addEventListener('keyup', function (e) {
            if (e.key !== ' ' && e.key !== 'Enter') return;
            e.preventDefault();
            release();
        });
        button.addEventListener('blur', release);
        button.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }

    function bindActionButtons() {
        var buttons = document.querySelectorAll('[data-action]');
        Array.prototype.forEach.call(buttons, function (button) {
            var action = button.getAttribute('data-action');
            bindPress(button,
                function () { stellerator.triggerKeydownAction(action); },
                function () { stellerator.triggerKeyupAction(action); });
        });
        var panel = stellerator.getControlPanel();
        bindPress($('console-reset'),
            function () { panel.reset().toggle(true); },
            function () { panel.reset().toggle(false); });
        bindPress($('console-select'),
            function () { panel.select().toggle(true); },
            function () { panel.select().toggle(false); });
    }

    // ------------------------------------------------------------------ audio capture

    // Records the emulator's raw TIA samples (js/tia-capture.js): Record saves what plays as a
    // WAV, and Measure runs the calibration ROM fast and checks its capture (js/tia-calibrate.js).
    var capture = null;
    try {
        capture = TiaCapture.attach(stellerator);
    } catch (e) {
        console.warn(e);
    }
    var lastCapture = null; // { samples, sampleRate, name }

    function saveWav(samples, rate, filename) {
        var blob = new Blob([TiaCalibrate.wavFloat32(samples, rate)], { type: 'audio/wav' });
        var link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    }

    function toggleRecord() {
        var button = $('record');
        if (!capture.isRecording()) {
            capture.start();
            button.setAttribute('aria-pressed', 'true');
            button.textContent = 'Stop';
            return;
        }
        var samples = capture.stop();
        button.setAttribute('aria-pressed', 'false');
        button.textContent = 'Record';
        var rate = capture.sampleRate();
        if (!samples.length || !rate) {
            showStatus('Nothing recorded: start a program first.');
            return;
        }
        showStatus('Recorded ' + (samples.length / rate).toFixed(1) + ' s of raw TIA audio at ' + rate + ' Hz.');
        saveWav(samples, rate, current.name + '_capture.wav');
    }

    var measuring = false;
    function measure() {
        if (measuring || !capture) return;
        if (capture.isRecording()) toggleRecord();
        var program = current;
        measuring = true;
        started = true;
        $('start').hidden = true;
        $('measure').disabled = $('record').disabled = true;
        var token = ++loadToken;
        showStatus('Measuring ' + program.name + '…');
        fetch(romUrl(program)).then(function (response) {
            if (!response.ok) throw new Error(response.status + ' ' + response.statusText);
            return response.arrayBuffer();
        }).then(function (buffer) {
            var rom = new Uint8Array(buffer);
            var parsed = TiaCalibrate.parseRom(rom);
            // the whole stream, and half a second for the reset code before it
            var samples = TiaCalibrate.expand(parsed).length * TiaCalibrate.SAMPLES_PER_STEP + 15720;
            return TiaCapture.captureRom(stellerator, capture, rom, { samples: samples, config: RUN_CONFIG }).then(function (result) {
                var report = TiaCalibrate.analyze(result.samples, parsed, { sampleRate: result.sampleRate });
                lastCapture = { samples: result.samples, sampleRate: result.sampleRate, name: program.name };
                if (token !== loadToken) return;
                $('report').textContent = TiaCalibrate.formatReport(report).join('\n');
                $('report').hidden = false;
                $('save-capture').hidden = false;
                showStatus(report.ok ? 'Measured: the capture matches the model. Press Start to listen.' : 'Measured: the capture does not match the model (see below).');
            });
        }).catch(function (e) {
            console.error(e);
            if (token === loadToken) showStatus('Could not measure: ' + (e && e.message || e));
        }).then(function () {
            measuring = false;
            $('measure').disabled = $('record').disabled = false;
            if (token === loadToken) $('start').hidden = false;
        });
    }

    function bindCaptureButtons() {
        if (!capture) {
            $('record').hidden = true;
            return;
        }
        $('record').addEventListener('click', toggleRecord);
        $('measure').addEventListener('click', measure);
        $('save-capture').addEventListener('click', function () {
            if (lastCapture) saveWav(lastCapture.samples, lastCapture.sampleRate, lastCapture.name + '_measured.wav');
        });
    }

    // ------------------------------------------------------------------ programs

    // Paddles are read on both ports anyway (emulatePaddles), so joysticks on both
    // ports serve every ROM here.
    var RUN_CONFIG = {
        controllerPort0: Stellerator.ControllerType.joystick,
        controllerPort1: Stellerator.ControllerType.joystick,
        emulatePaddles: true
    };
    var current = null;
    var started = false; // nothing runs until the visitor starts a program
    var loadToken = 0;

    function describeControls(program) {
        var uses = [];
        if (program.controls.indexOf('joystick') >= 0) uses.push('the joystick');
        if (program.controls.indexOf('paddles') >= 0) uses.push('the four paddles');
        if (program.select) uses.push('Game Select');
        if (!uses.length) return '<b>' + program.name + '</b> takes no input. Just listen.';
        var list = uses.length > 1 ? uses.slice(0, -1).join(', ') + ' and ' + uses[uses.length - 1] : uses[0];
        return '<b>' + program.name + '</b> uses ' + list + '.';
    }

    function renderCurrent() {
        $('now-what').textContent = current.what;
        $('uses').innerHTML = describeControls(current);
        var download = $('download');
        download.href = romUrl(current);
        download.setAttribute('download', current.name + '_NTSC.a26');
        $('pad').classList.toggle('paddles', current.controls.indexOf('paddles') >= 0); // instead of the joystick
        $('measure').hidden = !(current.measure && capture);
        if (!current.measure) $('report').hidden = $('save-capture').hidden = true;
        Array.prototype.forEach.call($('programs').children, function (button) {
            button.setAttribute('aria-pressed', button.getAttribute('data-name') === current.name ? 'true' : 'false');
        });
    }

    // Picking a program only shows it until the visitor presses Start; after
    // that it runs right away.
    function choose(name) {
        current = findProgram(name) || findProgram(DEFAULT_PROGRAM);
        renderCurrent();
        try {
            var url = new URL(window.location.href);
            url.searchParams.set('rom', current.name);
            window.history.replaceState(null, '', url);
        } catch (e) { /* ignore */ }
        if (started) run();
    }

    function run() {
        var program = current;
        started = true;
        $('start').hidden = true;
        canvas.focus({ preventScroll: true });
        var token = ++loadToken;
        showStatus('Loading ' + program.name + '…');
        fetch(romUrl(program)).then(function (response) {
            if (!response.ok) throw new Error(response.status + ' ' + response.statusText);
            return response.arrayBuffer();
        }).then(function (buffer) {
            if (token !== loadToken) return null;
            return stellerator.run(new Uint8Array(buffer), Stellerator.TvMode.ntsc, RUN_CONFIG).then(function (state) {
                if (token !== loadToken) return;
                if (state === Stellerator.State.error) {
                    var err = stellerator.lastError();
                    console.error(err);
                    showStatus('The emulator stopped with an error.');
                } else {
                    showStatus('Running');
                }
            });
        }).catch(function (e) {
            if (token !== loadToken) return;
            console.error(e);
            if (stellerator.getState() !== Stellerator.State.stopped) stellerator.stop();
            showStatus('Could not load ' + romUrl(program) + '. It may not be built yet.');
        });
    }

    function buildProgramPicker() {
        PROGRAMS.forEach(function (program) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'px';
            button.textContent = program.name;
            button.setAttribute('data-name', program.name);
            button.addEventListener('click', function () { choose(program.name); });
            $('programs').appendChild(button);
        });
    }

    stellerator.stateChange.addHandler(function (state) {
        if (state === Stellerator.State.paused) showStatus('Paused (press P on the screen to resume)');
        else if (state === Stellerator.State.running && /^Paused/.test(statusEl.textContent)) showStatus('Running');
    });

    buildWheels();
    bindActionButtons();
    bindCaptureButtons();
    buildProgramPicker();

    var requested = new URLSearchParams(window.location.search).get('rom');
    current = findProgram(requested) || findProgram(DEFAULT_PROGRAM);
    renderCurrent();
    $('start').addEventListener('click', run);
    $('start').hidden = false;
    showStatus('Press Start to play');
});

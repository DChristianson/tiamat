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
(function () {
    'use strict';

    // The program list. `controls` decides which controls the page offers;
    // `select` marks ROMs that use Game Select.
    var PROGRAMS = [
        {
            name: 'tiamat',
            title: 'TIAMAT',
            what: 'The original 2600 TIAMAT player, with eight built-in songs, such as Korobeiniki and The Entertainer, drawn on screen as they play. Push the joystick left or right to pick SONG or TONE, then press fire for the next song or the next tuning.',
            controls: ['joystick']
        },
        {
            name: 'portamento',
            title: 'Portamento',
            what: 'Sweeps one tone smoothly down and back up through the AUDF values, using the 7800 build\'s fine-tuning interrupt. White hex labels list every AUDF value ($1E at the top to $00), and an arrow and a bar glide to the current pitch, red while it sweeps down and yellow while it sweeps up; listen for a glide with no steps.',
            controls: []
        },
        {
            name: 'keytest',
            title: 'Key tester',
            what: 'Shows what the console reads from each controller: KeyPortari key codes, two joysticks, and four paddles with their buttons. Press Game Select to step through the key, joystick and paddle screens.',
            controls: ['joystick', 'paddles'],
            select: true
        },
        {
            name: 'notetest',
            title: 'Note test',
            what: 'Plays C4 and G4 in turn, one on each TIA channel, through the 7800 build\'s audio driver and fine-tuning interrupt. A red shape marks channel 0\'s note and a yellow one channel 1\'s; both notes should sound steady and in tune.',
            controls: []
        },
        {
            name: 'freqsync',
            title: 'Frequency sync',
            what: 'Plays a tone that switches between two frequencies, F1 and F2, every PERIOD scanlines, to test whether well-timed AUDF writes make the TIA\'s divider hit or miss a cycle. Move left and right to pick AUDC, F1, F2 or PERIOD and up and down to change it; fire re-syncs and Game Select restores the defaults. Listen for whether the tone follows either frequency or turns into something else; the strip at the bottom shows which one is playing on each line.',
            controls: ['joystick']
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

    // ------------------------------------------------------------------ programs

    var current = null;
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
        $('now-name').textContent = current.name;
        $('now-what').textContent = current.what;
        $('uses').innerHTML = describeControls(current);
        $('rom-select').value = current.name;
        var download = $('download');
        download.href = romUrl(current);
        download.setAttribute('download', current.name + '_NTSC.a26');
        $('stage').classList.toggle('no-paddles', current.controls.indexOf('paddles') < 0);
        Array.prototype.forEach.call(document.querySelectorAll('.program'), function (row) {
            var isCurrent = row.getAttribute('data-name') === current.name;
            row.classList.toggle('current', isCurrent);
            var button = row.querySelector('button');
            button.textContent = isCurrent ? 'Restart' : 'Load ▸';
            if (isCurrent) row.setAttribute('aria-current', 'true'); else row.removeAttribute('aria-current');
        });
    }

    function load(name, options) {
        var program = findProgram(name) || findProgram(DEFAULT_PROGRAM);
        current = program;
        renderCurrent();
        if (options && options.updateUrl) {
            try {
                var url = new URL(window.location.href);
                url.searchParams.set('rom', program.name);
                window.history.replaceState(null, '', url);
            } catch (e) { /* ignore */ }
        }
        var token = ++loadToken;
        showStatus('Loading ' + program.name + '…');
        fetch(romUrl(program)).then(function (response) {
            if (!response.ok) throw new Error(response.status + ' ' + response.statusText);
            return response.arrayBuffer();
        }).then(function (buffer) {
            if (token !== loadToken) return null;
            return stellerator.run(new Uint8Array(buffer), Stellerator.TvMode.ntsc, {
                // Paddles are read on both ports anyway (emulatePaddles), so
                // joysticks on both ports serve every ROM here.
                controllerPort0: Stellerator.ControllerType.joystick,
                controllerPort1: Stellerator.ControllerType.joystick,
                emulatePaddles: true
            }).then(function (state) {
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

    function buildProgramList() {
        var list = $('programs');
        var select = $('rom-select');
        PROGRAMS.forEach(function (program) {
            var option = document.createElement('option');
            option.value = program.name;
            option.textContent = program.name + '_NTSC.a26';
            select.appendChild(option);

            var row = document.createElement('div');
            row.className = 'program';
            row.setAttribute('data-name', program.name);
            var name = document.createElement('span');
            name.className = 'name';
            name.textContent = program.name;
            var what = document.createElement('p');
            what.className = 'what';
            what.textContent = program.what;
            var button = document.createElement('button');
            button.className = 'btn alt px';
            button.textContent = 'Load ▸';
            button.setAttribute('aria-label', 'Load ' + program.name);
            button.addEventListener('click', function () {
                load(program.name, { updateUrl: true });
                $('stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
                canvas.focus({ preventScroll: true });
            });
            row.appendChild(name);
            row.appendChild(what);
            row.appendChild(button);
            list.appendChild(row);
        });
        select.addEventListener('change', function () {
            load(select.value, { updateUrl: true });
        });
    }

    stellerator.stateChange.addHandler(function (state) {
        if (state === Stellerator.State.paused) showStatus('Paused (press P on the screen to resume)');
        else if (state === Stellerator.State.running && /^Paused/.test(statusEl.textContent)) showStatus('Running');
    });

    buildWheels();
    bindActionButtons();
    buildProgramList();

    var requested = new URLSearchParams(window.location.search).get('rom');
    load(findProgram(requested) ? requested : DEFAULT_PROGRAM);
})();

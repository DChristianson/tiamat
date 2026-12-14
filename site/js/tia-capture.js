// tia-capture.js: records the raw TIA audio of a Stellerator (6502.ts) instance in the page.
//
// Stellerator's worker sends its audio to the page in frames of raw TIA samples (two per scanline:
// 31,440 Hz NTSC, 1,048 samples a frame), which getPCMChannel() of the emulation context hands to
// the Web Audio driver. A capture driver registered on the instance's driver manager sees the same
// frames and copies them as they arrive, before any resampling. Running a ROM with the rate limit off
// renders it faster than real time.
//
// These hooks are private parts of 6502.ts (_driverManager, _emulationService.setRateLimit), so they
// are kept here, in one place, and checked when attaching. The vendored build is pinned (js/).
// scripts/stellerator_node.mjs does the same capture headless, for the tests.
//
//   var capture = TiaCapture.attach(stellerator);
//   capture.start(); ... var samples = capture.stop();           // record what is playing
//   TiaCapture.captureRom(stellerator, capture, romBytes, { samples: 70000 }).then(...)
//
// MIT licensed, like the rest of TIAMAT.
(function (root) {
    'use strict';

    function attach(stellerator) {
        var manager = stellerator._driverManager;
        if (!manager || typeof manager.addDriver !== 'function') {
            throw new Error('this Stellerator build has no driver manager to capture audio from');
        }
        var channel = null;       // the PCM channel of the running emulation
        var recording = false;
        var chunks = [], total = 0;
        var target = 0, onTarget = null;
        var listeners = [];

        function onFrame(frame) {
            if (recording) {
                var data = frame.get();
                chunks.push(data.slice());
                total += data.length;
                listeners.forEach(function (listener) { listener(total); });
                if (onTarget && total >= target) {
                    var done = onTarget;
                    onTarget = null;
                    done();
                }
            }
            // with no audio driver, nothing else gives the frame back to the worker's pool
            if (!stellerator.audioEnabled()) frame.release();
        }

        var driver = {
            bind: function (context) {
                channel = context.getPCMChannel();
                channel.newFrame.addHandler(onFrame);
            },
            unbind: function () {
                if (channel) channel.newFrame.removeHandler(onFrame);
                channel = null;
            }
        };
        manager.addDriver(driver, function (context, d) { d.bind(context); });

        function collect() {
            var out = new Float32Array(total), at = 0;
            chunks.forEach(function (chunk) { out.set(chunk, at); at += chunk.length; });
            return out;
        }

        return {
            // Start recording from the next frame, dropping anything recorded before. With
            // `samples`, `reached` resolves once that many have arrived.
            start: function (samples) {
                chunks = []; total = 0;
                recording = true;
                target = samples || 0;
                var self = this;
                this.reached = new Promise(function (resolve) { onTarget = target ? resolve : null; });
                return self;
            },
            // Stop recording; returns the samples.
            stop: function () {
                recording = false;
                onTarget = null;
                var out = collect();
                chunks = [out]; // keep them, for samples() after stop
                return out;
            },
            samples: collect,
            isRecording: function () { return recording; },
            length: function () { return total; },
            // the emulator's audio sample rate (Hz), once a ROM has run
            sampleRate: function () { return channel ? channel.getSampleRate() : 0; },
            onProgress: function (listener) { listeners.push(listener); },
            detach: function () { manager.removeDriver(driver); }
        };
    }

    // Turn the emulator's rate limit on or off (off: as fast as it can)
    function setRateLimit(stellerator, on) {
        var service = stellerator._emulationService;
        if (!service || typeof service.setRateLimit !== 'function') {
            return Promise.reject(new Error('this Stellerator build cannot switch its rate limit'));
        }
        return service.setRateLimit(on);
    }

    // Run `rom` from power-on and record its first `options.samples` samples. With options.fast
    // (the default) it runs with the rate limit off and the volume down, then puts both back and
    // leaves the emulator paused. options.tvMode and options.config go to stellerator.run().
    function captureRom(stellerator, capture, rom, options) {
        options = options || {};
        var Stellerator = root.$6502.Stellerator;
        var fast = options.fast !== false;
        var volume = stellerator.getVolume();
        var n = options.samples;
        return stellerator.stop().then(function () {
            capture.start(n);
            if (!fast) return null;
            stellerator.setVolume(0);
            return setRateLimit(stellerator, false);
        }).then(function () {
            return stellerator.run(rom, options.tvMode === undefined ? Stellerator.TvMode.ntsc : options.tvMode, options.config || {});
        }).then(function (state) {
            if (state === Stellerator.State.error) throw stellerator.lastError() || new Error('the emulator stopped with an error');
            return capture.reached;
        }).then(function () {
            return stellerator.pause();
        }).then(function () {
            return { samples: capture.stop().subarray(0, n), sampleRate: capture.sampleRate() };
        }, function (e) {
            capture.stop();
            throw e;
        }).finally(function () {
            if (!fast) return null;
            stellerator.setVolume(volume);
            return setRateLimit(stellerator, true);
        });
    }

    root.TiaCapture = { attach: attach, setRateLimit: setRateLimit, captureRom: captureRom };
}(typeof self !== 'undefined' ? self : this));

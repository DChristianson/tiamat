// Sound for the emulator pages (tiamat78.html, enkidu.html).
//
// Both emulators make their AudioContext as the ROM starts, with no tap or key press yet, so the
// browser creates it suspended. js7800 resumes it only on a click or key press on <html>, and
// EmulatorJS only in some cases. On a phone neither happens: there is no key press, iOS fires no
// click for a tap on a canvas or div, and a touch pointerdown doesn't count as a user gesture
// (only pointerup, touchend, click and keydown do), so resume() there is refused. And on iOS, Web
// Audio follows the ring/silent switch unless the page asks for playback audio.
//
// So this script, loaded before the page's own script (which loads the emulator), notes every
// AudioContext made on the page, resumes them on every gesture, asks iOS for playback audio, and
// shows a sound button over the screen while a context is still not running (suspended, or
// "interrupted" on iOS after a call or a switch of app).
(function () {
    'use strict';

    var contexts = [];
    var button = null;

    function waiting(ctx) { return ctx.state !== 'running' && ctx.state !== 'closed'; }
    function anyWaiting() { return contexts.some(waiting); }

    function update() {
        if (button) button.hidden = !anyWaiting();
    }

    // iOS 16.4+: play through the silent switch, like a media player
    function askForPlayback() {
        try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* older browser */ }
    }

    function resume() {
        askForPlayback();
        contexts.forEach(function (ctx) {
            if (waiting(ctx)) ctx.resume().then(update, update);
        });
        update();
    }

    ['AudioContext', 'webkitAudioContext'].forEach(function (name) {
        var Native = window[name];
        if (!Native) return;
        var Tracked = function (options) {
            var ctx = options === undefined ? new Native() : new Native(options);
            contexts.push(ctx);
            ctx.addEventListener('statechange', update);
            update();
            return ctx;
        };
        Tracked.prototype = Native.prototype;
        window[name] = Tracked;
    });

    askForPlayback();
    ['touchend', 'pointerup', 'click', 'keydown'].forEach(function (type) {
        window.addEventListener(type, resume, { capture: true, passive: true });
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) update(); });

    // A button over the screen while the sound is off; tapping it (or anything else) turns it on.
    function attach(container) {
        if (!container || button) return;
        var touch = matchMedia('(pointer: coarse)').matches;
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn px sound-unlock';
        button.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">' +
            '<path d="M2 6h3l4-3v10l-4-3H2z" fill="currentColor"/>' +
            '<path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6 6 0 0 1 0 9" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>' +
            (touch ? 'Tap for sound' : 'Click for sound');
        button.hidden = true;
        button.addEventListener('click', resume);
        container.appendChild(button);
        update();
    }

    window.TiamatAudio = { attach: attach, resume: resume };
}());

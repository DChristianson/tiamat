// Typing on a phone, for the emulator pages (tiamat78.html, enkidu.html).
//
// A phone has no keys to press on the emulator, and its own keyboard only opens for a text field.
// So a Keyboard button (shown on touch screens) focuses a hidden text field over the top of the
// screen, which opens the phone's keyboard; what it types is taken from the field's beforeinput
// events (a phone keyboard's keydown events often carry no key) and sent to the emulator through
// the page's own key presser, one key at a time. A strip of the keys a phone keyboard lacks (Esc,
// the arrows) and the two commands (Esc U, Esc P) sits just above the keyboard, and the page
// scrolls the screen to the top, so the keyboard covers the controls below it, not the screen.
//
//   TiamatSoftKeys.create({
//       screen: element,            // the screen; the field sits over its top edge
//       button: element,            // where the Keyboard button goes (it is appended)
//       press: function (keys) {}   // the page's key presser: keys are characters, 'Enter',
//   });                             // 'Escape', 'Backspace', 'ArrowUp', ...; returns a promise
(function () {
    'use strict';

    // iOS "smart punctuation" can't be turned off for a field; the editors want ASCII
    var SMART = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '--', '…': '...', ' ': ' ' };
    // a field that is never empty, so Backspace always fires an event
    var SENTINEL = '..';

    var STRIP = [
        { label: 'Esc', keys: ['Escape'] },
        { label: '←', keys: ['ArrowLeft'], title: 'Left' },
        { label: '↑', keys: ['ArrowUp'], title: 'Up' },
        { label: '↓', keys: ['ArrowDown'], title: 'Down' },
        { label: '→', keys: ['ArrowRight'], title: 'Right' },
        { label: 'Update', keys: ['Escape', 'u'], title: 'Esc U' },
        { label: 'Play', keys: ['Escape', 'p'], title: 'Esc P: play or pause' }
    ];

    function create(options) {
        var touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
        if (!touch || !options.screen || !options.button) return null;

        // keys play one after another through the page's presser
        var queue = [];
        var busy = false;
        function send(keys) {
            queue.push(keys);
            if (busy) return;
            busy = true;
            (function next() {
                if (!queue.length) { busy = false; return; }
                Promise.resolve(options.press(queue.shift())).catch(function () {}).then(next);
            })();
        }
        function typeText(text) {
            text = text.replace(/[‘’“”–—… ]/g, function (c) { return SMART[c]; });
            text.split('').forEach(function (c) { send([c === '\n' ? 'Enter' : c]); });
        }

        var field = document.createElement('textarea');
        field.className = 'soft-keys-field';
        field.setAttribute('aria-label', 'Type into the editor');
        field.setAttribute('autocapitalize', 'none');
        field.setAttribute('autocomplete', 'off');
        field.setAttribute('autocorrect', 'off');
        field.setAttribute('spellcheck', 'false');
        field.setAttribute('enterkeyhint', 'enter');
        options.screen.appendChild(field);

        function reset() {
            field.value = SENTINEL;
            field.setSelectionRange(SENTINEL.length, SENTINEL.length);
        }

        field.addEventListener('beforeinput', function (e) {
            switch (e.inputType) {
            case 'insertText':
                if (e.data) typeText(e.data);
                break;
            case 'insertLineBreak':
            case 'insertParagraph':
                send(['Enter']);
                break;
            case 'deleteContentBackward':
                send(['Backspace']);
                break;
            case 'insertReplacementText': // autocorrect, which is off, or a suggestion
                var text = e.dataTransfer ? e.dataTransfer.getData('text/plain') : e.data;
                if (text) typeText(text);
                break;
            default:
                return; // composition and the like: picked up by 'input'
            }
            e.preventDefault();
        });
        // what beforeinput couldn't stop (IME composition) arrives here: type it and start over
        field.addEventListener('input', function (e) {
            if (field.value === SENTINEL) return;
            if (e.inputType === 'insertCompositionText' && e.isComposing) return;
            var typed = field.value.indexOf(SENTINEL) === 0 ? field.value.slice(SENTINEL.length) : '';
            if (typed) typeText(typed);
            reset();
        });
        field.addEventListener('compositionend', function () { setTimeout(function () { if (field.value !== SENTINEL) { var t = field.value.slice(SENTINEL.length); if (t) typeText(t); reset(); } }, 0); });

        // a hardware keyboard on a tablet: keys with no text, and nothing reaches the emulator's
        // own key listeners (js7800 listens on the document), or every key would type twice
        var KEYS = { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Escape: 1, Delete: 1, Tab: 1 };
        field.addEventListener('keydown', function (e) {
            e.stopPropagation();
            if (KEYS[e.key] && !e.metaKey && !e.ctrlKey && !e.altKey) {
                e.preventDefault();
                send([e.key]);
            }
        });
        field.addEventListener('keyup', function (e) { e.stopPropagation(); });

        // the strip above the phone's keyboard
        var strip = document.createElement('div');
        strip.className = 'soft-keys-strip';
        strip.setAttribute('role', 'toolbar');
        strip.setAttribute('aria-label', 'Editor keys');
        strip.hidden = true;
        STRIP.forEach(function (k) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn px';
            b.textContent = k.label;
            if (k.title) b.title = k.title;
            b.addEventListener('click', function () { send(k.keys); });
            strip.appendChild(b);
        });
        var done = document.createElement('button');
        done.type = 'button';
        done.className = 'btn px soft-keys-done';
        done.textContent = 'Done';
        done.addEventListener('click', function () { field.blur(); });
        strip.appendChild(done);
        // A tap on the strip mustn't take the focus from the field, which would close the keyboard,
        // so its touches are canceled, which also cancels their click: a touch presses the button
        // itself. A mouse click (a tablet's trackpad) still clicks.
        strip.addEventListener('touchstart', function (e) {
            e.preventDefault();
            var b = e.target.closest && e.target.closest('button');
            if (b) b.click();
        }, { passive: false });
        strip.addEventListener('mousedown', function (e) { e.preventDefault(); });
        document.body.appendChild(strip);

        // keep the strip on the keyboard's top edge, wherever the visual viewport is
        var vv = window.visualViewport;
        function place() {
            if (strip.hidden) return;
            var bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
            strip.style.top = (bottom - strip.offsetHeight) + 'px';
        }
        if (vv) { vv.addEventListener('resize', place); vv.addEventListener('scroll', place); }
        window.addEventListener('scroll', place, { passive: true });

        // the screen to the top, so the keyboard covers what is under it
        function showScreen() {
            var top = options.screen.getBoundingClientRect().top + window.scrollY - 4;
            window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        }

        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn px soft-keys-button';
        button.setAttribute('aria-pressed', 'false');
        button.innerHTML = '<svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><rect x="1" y="1" width="16" height="12" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4 5h2M8 5h2M12 5h2M5 9h8" stroke="currentColor" stroke-width="1.6"/></svg>Keyboard';
        // focus() has to happen inside the tap for the phone to open its keyboard
        button.addEventListener('click', function () {
            if (document.activeElement === field) { field.blur(); return; }
            reset();
            field.focus({ preventScroll: true });
        });
        options.button.appendChild(button);

        field.addEventListener('focus', function () {
            reset();
            strip.hidden = false;
            button.setAttribute('aria-pressed', 'true');
            document.documentElement.classList.add('soft-keys-open');
            place();
            // after the keyboard has slid up and the browser has done its own scrolling
            setTimeout(function () { showScreen(); place(); }, 350);
        });
        field.addEventListener('blur', function () {
            strip.hidden = true;
            button.setAttribute('aria-pressed', 'false');
            document.documentElement.classList.remove('soft-keys-open');
        });

        return { send: send };
    }

    window.TiamatSoftKeys = { create: create };
}());

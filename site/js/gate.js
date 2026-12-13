// Challenge gate. Load this in <head> (not deferred), right after js/theme.js, on every page.
// - The Enkidu page (<html data-theme-set="enkidu">): until the visitor gives the word, <html> has
//   the `locked` class (site.css hides everything under <body> but the gate) and a modal <dialog>
//   asks for it.
// - Every other page opens at once, but until the word has been given on the Enkidu page <html>
//   has the `enkidu-hidden` class: site.css hides the links to enkidu.html, and the translator
//   leaves out its Enkidu target.
// The answer is kept in localStorage, so it holds across the site and across visits. It is not a
// secret: it only keeps Enkidu quiet until it opens.
//
// window.TiamatGate = { ready: Promise, passed: bool }. Page scripts wait on `ready` before they
// load an emulator or a ROM; it resolves at once on the pages without a gate. `?lock` in the URL
// forgets the answer, for testing.
(function () {
    'use strict';

    var STORAGE_KEY = 'tiamat-hanapai';
    var ANSWER = 'hanapai';
    var root = document.documentElement;

    var resolveReady;
    var gate = window.TiamatGate = {
        passed: false,
        ready: new Promise(function (resolve) { resolveReady = resolve; })
    };

    function pass() {
        gate.passed = true;
        root.classList.remove('locked');
        resolveReady();
    }

    var relock = false;
    try { relock = new URLSearchParams(location.search).has('lock'); } catch (e) { /* old browser */ }
    var known = false;
    try {
        if (relock) localStorage.removeItem(STORAGE_KEY);
        else known = localStorage.getItem(STORAGE_KEY) === ANSWER;
    } catch (e) { /* private mode: ask on every page */ }

    if (known) {
        pass();
        return;
    }
    if (root.getAttribute('data-theme-set') !== 'enkidu') {
        root.classList.add('enkidu-hidden');
        resolveReady(); // no gate here: load as usual
        return;
    }
    root.classList.add('locked');

    // The gate wears an Enkidu theme on every page (the one last chosen on the Enkidu page, else
    // Cartridge): css/enkidu.css, keyed on the dialog's data-ek, draws its ENKIDU band.
    function enkiduLook(dialog) {
        if (!document.querySelector('link[href$="css/enkidu.css"]')) {
            var link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = 'css/enkidu.css';
            document.head.appendChild(link);
        }
        if (window.TiamatTheme) window.TiamatTheme.enkidu(dialog, document.documentElement.getAttribute('data-ek'));
    }

    function build() {
        var dialog = document.createElement('dialog');
        dialog.className = 'gate';
        dialog.setAttribute('aria-labelledby', 'gate-title');
        dialog.setAttribute('aria-describedby', 'gate-text');
        enkiduLook(dialog);
        dialog.innerHTML =
            '<div class="gate-band site-header">' +
                '<h2 id="gate-title" class="brand ek-brand" aria-label="Enkidu">' +
                    '<span class="ek-caption" aria-hidden="true">MUSIC PROGRAMMING CARTRIDGE · OPERATING MANUAL</span>' +
                    '<span class="ek-wordmark" aria-hidden="true">ENKI<span class="ek-kern">DU</span><span class="ek-cursor" aria-hidden="true">_</span></span>' +
                    '<span class="ek-stripe" aria-hidden="true"></span>' +
                    '<span class="ek-badge" aria-hidden="true">8-BIT</span>' +
                    '<span class="ek-cn" lang="zh" aria-hidden="true">恩奇都 <small>家用电视游戏机</small></span>' +
                    '<span class="ek-burst" aria-hidden="true"><b>5</b><small>IN 1</small><span lang="zh">郑重推荐</span></span>' +
                '</h2>' +
            '</div>' +
            '<form class="gate-form" novalidate>' +
                '<p id="gate-text">This site isn\'t open yet. Give the word to come in.</p>' +
                '<label for="gate-answer">The word</label>' +
                '<div class="gate-row">' +
                    '<input id="gate-answer" name="answer" type="text" autocomplete="off"' +
                    ' autocapitalize="off" autocorrect="off" spellcheck="false" required>' +
                    '<button class="btn primary" type="submit">Enter</button>' +
                '</div>' +
                '<p class="gate-status" role="status" aria-live="polite"></p>' +
            '</form>';
        document.body.appendChild(dialog);

        var form = dialog.querySelector('form');
        var input = dialog.querySelector('input');
        var status = dialog.querySelector('.gate-status');
        var wrongTimer = 0;

        form.addEventListener('submit', function (e) {
            e.preventDefault();
            if (input.value.trim().toLowerCase() === ANSWER) {
                try { localStorage.setItem(STORAGE_KEY, ANSWER); } catch (err) { /* this page load only */ }
                pass();
                dialog.close();
                dialog.remove();
                return;
            }
            // wrong: shake the field (site.css drops the motion for reduced motion), no hint
            input.setAttribute('aria-invalid', 'true');
            input.classList.remove('wrong');
            void input.offsetWidth; // restart the animation
            input.classList.add('wrong');
            clearTimeout(wrongTimer);
            wrongTimer = setTimeout(function () { input.classList.remove('wrong'); }, 600);
            status.textContent = '';
            setTimeout(function () { status.textContent = 'That isn\'t it.'; }, 50);
            input.select();
        });
        input.addEventListener('input', function () { input.removeAttribute('aria-invalid'); });

        // no way out but the word: Esc does nothing, and a close (Chrome lets a
        // second Esc through) reopens it
        dialog.addEventListener('cancel', function (e) { e.preventDefault(); });
        dialog.addEventListener('close', function () {
            if (!gate.passed) { dialog.showModal(); input.focus(); }
        });

        if (dialog.showModal) dialog.showModal();
        else dialog.setAttribute('open', '');
        input.focus();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', build);
    } else {
        build();
    }
}());

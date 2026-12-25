// Themes. Load this in <head> (not deferred) so the saved theme is applied before the page paints.
// A page with a <select data-theme-select> gets it filled and wired up.
//
// - The TIAMAT pages (the TIA chip's 2600 and 7800) share six color themes (TIA_THEMES).
// - The Enkidu page (<html data-theme-set="enkidu">) has its own three, from the Enkidu design
//   canvas: Cartridge, Multicart and Manual (ENKIDU_THEMES), saved apart from the others. Each sets
//   the color variables, the role variables (--card, --line, --code, --head, --font-*) and
//   data-ek="<id>", which css/enkidu.css keys the header, wordmark, background, buttons and bezel
//   on, and loads its Google Fonts. TiamatTheme.enkidu(element) styles any element that way.
(function () {
    var STORAGE_KEY = 'tiamat-theme';
    var OLD_KEY = 'tiamat7800-theme'; // the 7800 page's key before the site redesign
    var DEFAULT_ID = 'slate-neon';

    var ENKIDU_KEY = 'enkidu-theme';
    var ENKIDU_DEFAULT = 'cartridge';
    var FONT_LINK_ID = 'enkidu-fonts';
    var FONTS = 'https://fonts.googleapis.com/css2?';

    var TIA_THEMES = [
        { id: 'slate-neon', name: 'Slate Neon', scheme: 'dark', vars: {
            bg: '#101219', surface: '#1c2130', raised: '#2a3350', ink: '#e8ecff', muted: '#aab4d6',
            accent: '#22d3ee', 'accent-ink': '#071429', 'accent-text': '#67e8f9', border: '#3a4668',
            alt: '#fbbf24', 'alt-ink': '#1f1300', 'alt-text': '#fcd34d' } },
        { id: 'graphite-ink', name: 'Graphite Ink', scheme: 'dark', vars: {
            bg: '#111827', surface: '#1f2937', raised: '#374151', ink: '#f9fafb', muted: '#d1d5db',
            accent: '#60a5fa', 'accent-ink': '#0f172a', 'accent-text': '#93c5fd', border: '#4b5563',
            alt: '#fbbf24', 'alt-ink': '#1f1300', 'alt-text': '#fcd34d' } },
        { id: 'amber-crt', name: 'Amber CRT', scheme: 'dark', vars: {
            bg: '#1a1408', surface: '#241a0a', raised: '#3b2a0d', ink: '#ffe8b3', muted: '#d6b87b',
            accent: '#f59e0b', 'accent-ink': '#2b1400', 'accent-text': '#fbbf24', border: '#6b4a0e',
            alt: '#fb7185', 'alt-ink': '#2a0710', 'alt-text': '#fda4af' } },
        { id: 'mono-green', name: 'Mono Green', scheme: 'dark', vars: {
            bg: '#0b0f0c', surface: '#101a12', raised: '#1d3424', ink: '#d1ffd7', muted: '#84c88d',
            accent: '#4ade80', 'accent-ink': '#041106', 'accent-text': '#86efac', border: '#2f5a36',
            alt: '#facc15', 'alt-ink': '#1f1a00', 'alt-text': '#fde047' } },
        { id: 'grape-soda', name: 'Grape Soda', scheme: 'dark', vars: {
            bg: '#1b1330', surface: '#281d42', raised: '#3b2d61', ink: '#f3ebff', muted: '#c7b3e9',
            accent: '#a78bfa', 'accent-ink': '#180f2b', 'accent-text': '#c4b5fd', border: '#574083',
            alt: '#f59e0b', 'alt-ink': '#231300', 'alt-text': '#fcd34d' } },
        { id: 'polar', name: 'Polar Paper', scheme: 'light', vars: {
            bg: '#f4f5f7', surface: '#ffffff', raised: '#e5e7eb', ink: '#111827', muted: '#4b5563',
            accent: '#60a5fa', 'accent-ink': '#08111f', 'accent-text': '#1d4ed8', border: '#d1d5db',
            alt: '#b45309', 'alt-ink': '#ffffff', 'alt-text': '#92400e' } }
    ];

    // Roles beyond the TIA themes': card items inside a panel, line table rules, code code text,
    // head headings, screen the emulator's background, font-display/font-body/font-pixel.
    var ENKIDU_THEMES = [
        { id: 'cartridge', name: 'Cartridge', scheme: 'light',
          fonts: 'family=Dela+Gothic+One&family=Zen+Kaku+Gothic+New:wght@400;500;700',
          vars: {
            bg: '#F3E6CC', surface: '#FFF8EA', raised: '#E6D3B0', card: '#F3E6CC',
            ink: '#2A1712', muted: '#4B3427',
            accent: '#7A1E1E', 'accent-ink': '#F2B33D', 'accent-text': '#7A1E1E',
            alt: '#C8261E', 'alt-ink': '#FFFFFF', 'alt-text': '#A3201A',
            border: '#C9A97A', line: '#C9A97A', code: '#7A1E1E', head: '#7A1E1E', screen: '#000000',
            'font-display': '"Dela Gothic One", "Zen Kaku Gothic New", sans-serif',
            'font-body': '"Zen Kaku Gothic New", system-ui, sans-serif',
            'font-pixel': '"Enkidu Bold", Silkscreen, monospace' } },
        { id: 'multicart', name: 'Multicart', scheme: 'light',
          fonts: 'family=DotGothic16&family=Noto+Sans+SC:wght@700;900',
          vars: {
            bg: '#E3E7EA', surface: '#FFFFFF', raised: '#D5DCF5', card: '#FFFFFF',
            ink: '#14142B', muted: '#3C4060',
            accent: '#E0141E', 'accent-ink': '#FFFFFF', 'accent-text': '#B3101A',
            alt: '#F2B600', 'alt-ink': '#14142B', 'alt-text': '#7A5900',
            border: '#14142B', line: '#9AA3B5', code: '#1F3FA0', head: '#0B1A5E', screen: '#000000',
            'font-display': '"Enkidu Bold", "DotGothic16", monospace',
            'font-body': '"DotGothic16", "Noto Sans SC", system-ui, sans-serif',
            'font-pixel': '"Enkidu Bold", Silkscreen, monospace' } },
        { id: 'manual', name: 'Manual', scheme: 'light',
          fonts: 'family=Zen+Maru+Gothic:wght@400;500;700',
          vars: {
            bg: '#F2EFE6', surface: '#FBF9F3', raised: '#E9E1CC', card: '#FFFFFF',
            ink: '#1D1D1B', muted: '#5A5445',
            accent: '#D8352A', 'accent-ink': '#FFFFFF', 'accent-text': '#1F4E9C',
            alt: '#1F4E9C', 'alt-ink': '#FFFFFF', 'alt-text': '#B02A20',
            border: '#8C826C', line: '#8C826C', code: '#1F4E9C', head: '#1F4E9C', screen: '#000000',
            'font-display': '"Zen Maru Gothic", system-ui, sans-serif',
            'font-body': '"Zen Maru Gothic", system-ui, sans-serif',
            'font-pixel': '"Enkidu Bold", Silkscreen, monospace' } }
    ];

    function find(list, id) {
        for (var i = 0; i < list.length; i++) {
            if (list[i].id === id) return list[i];
        }
        return null;
    }

    function load(key, old) {
        try {
            return localStorage.getItem(key) || (old ? localStorage.getItem(old) : null);
        } catch (e) {
            return null;
        }
    }

    function store(key, id) {
        try { localStorage.setItem(key, id); } catch (e) { /* private mode */ }
    }

    function setVars(el, theme) {
        el.style.colorScheme = theme.scheme;
        Object.keys(theme.vars).forEach(function (key) {
            el.style.setProperty('--' + key, theme.vars[key]);
        });
    }

    function loadFonts(theme) {
        var href = FONTS + theme.fonts + '&display=swap';
        var link = document.getElementById(FONT_LINK_ID);
        if (link && link.getAttribute('href') === href) return;
        if (!link) {
            link = document.createElement('link');
            link.id = FONT_LINK_ID;
            link.rel = 'stylesheet';
            document.head.appendChild(link);
        }
        link.href = href;
    }

    // An Enkidu theme on one element (and what's inside it): its variables, data-ek and fonts.
    // The id defaults to the one saved on the Enkidu page. Returns the id used.
    function enkidu(el, id) {
        var theme = find(ENKIDU_THEMES, id || load(ENKIDU_KEY)) || find(ENKIDU_THEMES, ENKIDU_DEFAULT);
        setVars(el, theme);
        el.setAttribute('data-ek', theme.id);
        loadFonts(theme);
        return theme.id;
    }

    var root = document.documentElement;
    var isEnkidu = root.getAttribute('data-theme-set') === 'enkidu';
    var THEMES = isEnkidu ? ENKIDU_THEMES : TIA_THEMES;

    function apply(id) {
        if (isEnkidu) {
            id = enkidu(root, id);
            store(ENKIDU_KEY, id);
            return id;
        }
        var theme = find(TIA_THEMES, id) || find(TIA_THEMES, DEFAULT_ID);
        setVars(root, theme);
        store(STORAGE_KEY, theme.id);
        return theme.id;
    }

    var current = apply(isEnkidu ? load(ENKIDU_KEY) : load(STORAGE_KEY, OLD_KEY));

    window.TiamatTheme = { enkidu: enkidu };

    function wireSelects() {
        var selects = document.querySelectorAll('select[data-theme-select]');
        Array.prototype.forEach.call(selects, function (select) {
            THEMES.forEach(function (theme) {
                var option = document.createElement('option');
                option.value = theme.id;
                option.textContent = theme.name;
                select.appendChild(option);
            });
            select.value = current;
            select.addEventListener('change', function () {
                current = apply(select.value);
            });
        });
    }

    // --header-h on <html>: how far down the page <main> starts (the header, and the TIA stripe),
    // which the emulator pages take from the viewport's height to size the screen. A theme can
    // change the header's height, and so can the fonts arriving or the nav wrapping.
    function trackHeader() {
        var main = document.querySelector('main');
        if (!main) return;
        var update = function () {
            var top = Math.round(main.getBoundingClientRect().top + window.scrollY);
            document.documentElement.style.setProperty('--header-h', top + 'px');
        };
        update();
        window.addEventListener('resize', update);
        if (window.ResizeObserver) {
            var header = document.querySelector('.site-header');
            if (header) new ResizeObserver(update).observe(header);
        }
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(update);
    }

    function ready() {
        wireSelects();
        trackHeader();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ready);
    } else {
        ready();
    }
}());

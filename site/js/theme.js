// Themes shared by every page. Load this in <head> (not deferred) so
// the saved scheme is applied before the page paints. A page with a
// <select data-theme-select> gets it filled and wired up.
(function () {
    var STORAGE_KEY = 'tiamat-theme';
    var OLD_KEY = 'tiamat7800-theme'; // the 7800 page's key before the site redesign
    var DEFAULT_ID = 'slate-neon';

    var THEMES = [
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

    function find(id) {
        for (var i = 0; i < THEMES.length; i++) {
            if (THEMES[i].id === id) return THEMES[i];
        }
        return null;
    }

    function saved() {
        try {
            return localStorage.getItem(STORAGE_KEY) || localStorage.getItem(OLD_KEY);
        } catch (e) {
            return null;
        }
    }

    function apply(id) {
        var theme = find(id) || find(DEFAULT_ID);
        var root = document.documentElement;
        root.style.colorScheme = theme.scheme;
        Object.keys(theme.vars).forEach(function (key) {
            root.style.setProperty('--' + key, theme.vars[key]);
        });
        try { localStorage.setItem(STORAGE_KEY, theme.id); } catch (e) { /* private mode */ }
        return theme.id;
    }

    var current = apply(saved());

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

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', wireSelects);
    } else {
        wireSelects();
    }
}());

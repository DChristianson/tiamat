// The sample editor on the Tools page (tools.html): load audio, edit it, convert it to 4-bit PCM for the TIA
// through tia-sample.js, and compare the two by eye and by ear. See plans/tia_sample_editor_plan.md.
//
// Each workspace is kept in IndexedDB (`tiamat-samples`): the record in `workspaces` holds the source's
// description, the edit list and the converter settings; `blobs` holds the original file (`<id>/original`) and
// its decoded mono samples (`<id>/pcm`); `conversions` holds the conversions kept from it, each with its data
// bytes and the converter version and edits it was made with. The edited audio, the conversion on screen and its
// preview are recomputed from these, never stored. The last workspace open is in localStorage.
//
// The view draws the edited source (A), what Stellerator would play from the conversion (B, mapped back to
// the source's scale) and their difference, on one timeline in seconds. Drag selects; edits apply to the
// selection, or to everything when nothing is selected. Space plays, A and B switch at the same place.
//
// The Stellerator panel puts the conversion into the player ROM (src/a26_demos/samplay.s, served as
// roms/samplay_NTSC.a26, or for the compressed codecs as roms/samcodec_NTSC.a26, for resynthesis roms/samsynth_NTSC.a26 and
// for the mixed method roms/sammix_NTSC.a26) with TiaSample.buildRom, runs it in Stellerator (loaded on first use) faster than
// real time through tia-capture.js, and checks the capture against B sample for sample; the capture is
// drawn as trace C. Listen plays the ROM looping, with sound.
(function () {
    'use strict';

    var S = window.TiaSample;
    var $ = function (id) { return document.getElementById(id); };
    if (!S || !window.TiaProjects || !$('sample-editor')) return;

    var DB_NAME = 'tiamat-samples';
    var LAST_KEY = 'tiamat-samples-last';
    var DECODE_RATE = 48000;          // the rate the browser decodes compressed files to
    var AUTO_CONVERT_SECONDS = 30;    // longer sources convert on request
    var AUTO_RESYNTH_SECONDS = 10;    // and longer ones resynthesize on request, as that is slower
    var PEAK_BLOCK = 64;
    var RULER = 18;

    var UI_DEFAULTS = {
        lines: 2, channels: 1, tv: 'ntsc', clock: 'stellerator', table: 'mix', packing: 'nibble',
        dither: 'none', gainMode: 'fit', gainDb: 0, drive: 0, filter: true, boost: false, codec: 'pcm',
        // resynthesis (tia-resynth.js): an update every `units` pairs of lines
        method: 'sample', units: 131, synthChannels: 2, change: 1,
        style: 'sound', wave: 'square', second: 'off', octave: 0, compress: 2, voice: 'strongest', tracker: 'notes',
        // mixed (TiaResynth.mix): the clips whose edited sounds go to each channel ('' for this clip), and the sample's
        // balance (dB) and error feedback
        mixTones: '', mixSample: '', balance: 0, mixDither: 'none'
    };
    var R = window.TiaResynth;
    var P = window.TiaProjects;
    // resynthesis runs in a worker (tia-resynth-worker.js, beside this script), or here if workers fail
    var WORKER_URL = document.currentScript ? new URL('tia-resynth-worker.js', document.currentScript.src).href : 'js/tia-resynth-worker.js';
    var resynth = { worker: null, broken: false, job: null, next: 0 };   // job: { id, force, progress }
    // separation runs in its own worker (tia-separate-worker.js), or here (tia-separate.js) if workers fail
    var SEPARATE_URL = document.currentScript ? new URL('tia-separate-worker.js', document.currentScript.src).href : 'js/tia-separate-worker.js';
    var separating = false;
    // the model's separation keeps its worker, so the runtime and the model load once a visit
    var ML_URL = document.currentScript ? new URL('tia-separate-ml-worker.js', document.currentScript.src).href : 'js/tia-separate-ml-worker.js';
    var mlWorker = null, mlJobs = 0;
    // the mixed method's parts: another clip's edited sound, by clip id, with the edits and source it was made from
    var partCache = {};

    var canvas = $('se-canvas');
    var store = null;
    var project = null;     // the open project's record: its recording, sources and name
    var clip = null;        // the open clip's record: its source, edit list and settings
    var pcm = null;         // its decoded source, { rate, data }
    var edited = null;      // pcm with the edit list applied
    var conv = null;        // the current conversion
    var tia = null;         // its preview: what Stellerator plays, at the source's scale
    var diff = null;        // tia minus the source, at tia's rate
    var kept = [];          // the workspace's kept conversions
    var view = { t0: 0, spp: 0.001 };   // seconds at the left edge, seconds per CSS pixel
    var sel = null;         // { a, b } in seconds; a === b is a cursor
    var drag = null;
    var player = { ctx: null, node: null, which: 'a', from: 0, to: 0, startedAt: 0, loop: false, raf: 0 };
    var cap = null;         // Stellerator's capture of the current conversion, at the source's scale
    var capRaw = null;      // the same, as captured: { rate, data }
    // templates: the player ROMs by name (TiaSample.playerFor), each fetched when first needed
    var emu = { loading: null, stellerator: null, capture: null, templates: {}, templateLoading: {}, busy: false, listening: false };
    var bufferCache = new WeakMap();
    var peakCache = new WeakMap();

    // ------------------------------------------------------------------ storage

    function req(r) {
        return new Promise(function (resolve, reject) {
            r.onsuccess = function () { resolve(r.result); };
            r.onerror = function () { reject(r.error); };
        });
    }

    // Version 2: projects, clips (index project), blobs, conversions (index clip). Version 1 had a workspace per
    // recording: the upgrade turns each into a project of one source and one clip (TiaProjects.migrate), in the
    // upgrade's own transaction, and drops the old store.
    function openIdb() {
        return new Promise(function (resolve, reject) {
            if (!window.indexedDB) { reject(new Error('no IndexedDB')); return; }
            var open = indexedDB.open(DB_NAME, 2);
            open.onupgradeneeded = function (ev) {
                var db = open.result, tx = open.transaction;
                if (ev.oldVersion < 1) {
                    db.createObjectStore('blobs');
                    db.createObjectStore('conversions', { keyPath: 'id' });
                }
                db.createObjectStore('projects', { keyPath: 'id' });
                db.createObjectStore('clips', { keyPath: 'id' }).createIndex('project', 'project');
                var convs = tx.objectStore('conversions');
                if (convs.indexNames.contains('ws')) convs.deleteIndex('ws');
                convs.createIndex('clip', 'clip');
                if (ev.oldVersion !== 1) return;
                var old = tx.objectStore('workspaces');
                old.getAll().onsuccess = function (a) {
                    convs.getAll().onsuccess = function (b) {
                        var m = P.migrate(a.target.result, b.target.result);
                        m.projects.forEach(function (x) { tx.objectStore('projects').put(x); });
                        m.clips.forEach(function (x) { tx.objectStore('clips').put(x); });
                        m.conversions.forEach(function (x) { convs.put(x); });
                        db.deleteObjectStore('workspaces');
                    };
                };
            };
            open.onsuccess = function () { resolve(open.result); };
            open.onerror = function () { reject(open.error); };
        });
    }

    function idbStore(db) {
        function tx(name, mode) { return db.transaction(name, mode).objectStore(name); }
        return {
            kept: true,
            get: function (name, key) { return req(tx(name, 'readonly').get(key)); },
            put: function (name, value, key) { return req(key === undefined ? tx(name, 'readwrite').put(value) : tx(name, 'readwrite').put(value, key)); },
            del: function (name, key) { return req(tx(name, 'readwrite').delete(key)); },
            all: function (name) { return req(tx(name, 'readonly').getAll()); },
            byIndex: function (name, index, id) { return req(tx(name, 'readonly').index(index).getAll(id)); }
        };
    }

    // when IndexedDB is unavailable (some private windows): the same calls, kept until the page closes
    function memoryStore() {
        var maps = { projects: new Map(), clips: new Map(), blobs: new Map(), conversions: new Map() };
        var keyOf = function (name, value, key) { return key !== undefined ? key : value.id; };
        return {
            kept: false,
            get: function (name, key) { return Promise.resolve(maps[name].get(key)); },
            put: function (name, value, key) { maps[name].set(keyOf(name, value, key), value); return Promise.resolve(); },
            del: function (name, key) { maps[name].delete(key); return Promise.resolve(); },
            all: function (name) { return Promise.resolve(Array.from(maps[name].values())); },
            byIndex: function (name, index, id) {
                return Promise.resolve(Array.from(maps[name].values()).filter(function (c) { return c[index] === id; }));
            }
        };
    }

    function newId() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    function showStorage() {
        var el = $('se-storage');
        if (!store.kept) { el.textContent = 'Not saved: this browser has no IndexedDB here'; return; }
        if (!navigator.storage || !navigator.storage.estimate) { el.textContent = ''; return; }
        Promise.all([navigator.storage.estimate(), navigator.storage.persisted ? navigator.storage.persisted() : false])
            .then(function (r) {
                el.textContent = 'Storage: ' + bytesText(r[0].usage || 0) + ' of ' + bytesText(r[0].quota || 0) +
                    (r[1] ? ', kept' : ', may be cleared: export to keep');
                el.title = r[1] ? 'The browser has agreed not to clear this site\'s storage.'
                    : 'The browser may clear this site\'s storage when space runs low, or (Safari) after 7 days without a visit.';
            }).catch(function () { el.textContent = ''; });
    }

    function askPersist() {
        if (store.kept && navigator.storage && navigator.storage.persist) {
            navigator.storage.persist().then(showStorage, showStorage);
        }
    }

    // ------------------------------------------------------------------ formatting

    function bytesText(n) {
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
        if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
        return (n / 1024 / 1024 / 1024).toFixed(1) + ' GB';
    }

    function sec(t) { return t.toFixed(t < 10 ? 3 : 2); }
    function hz(f) { return Math.round(f).toLocaleString('en-US') + ' Hz'; }
    function dbText(x) { return Number.isFinite(x) ? x.toFixed(1) + ' dB' : (x > 0 ? 'exact' : '—'); }

    var toastTimer = null;
    function toast(message) {
        var t = $('toast');
        if (!t) return;
        t.textContent = message;
        t.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { t.hidden = true; }, 4500);
    }

    function download(bytes, name, type) {
        var url = URL.createObjectURL(new Blob([bytes], { type: type || 'application/octet-stream' }));
        var a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    function stem() {
        return (clip ? clip.name : 'sample').replace(/\.[a-z0-9]+$/i, '').replace(/[^A-Za-z0-9_-]+/g, '_') || 'sample';
    }

    // ------------------------------------------------------------------ decoding

    function isWav(b) {
        return b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
            b[8] === 0x57 && b[9] === 0x41 && b[10] === 0x56 && b[11] === 0x45;
    }

    // WAV is read here at its own rate, so conversions are the same in every browser. Anything else goes
    // through the browser's decoder at DECODE_RATE.
    function decodeAudio(bytes) {
        if (isWav(bytes)) {
            try {
                var w = S.parseWav(bytes);
                return Promise.resolve({ rate: w.sampleRate, data: S.mono(w.channels), how: 'WAV, ' + w.bits + '-bit' });
            } catch (e) { /* an encoding the browser may know */ }
        }
        var Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        if (!Ctx) return Promise.reject(new Error('this browser cannot decode audio'));
        var ctx = new Ctx(1, 1, DECODE_RATE);
        return new Promise(function (resolve, reject) {
            ctx.decodeAudioData(bytes.slice().buffer, resolve, reject);
        }).then(function (buf) {
            var chans = [];
            for (var c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
            return { rate: buf.sampleRate, data: S.mono(chans), how: 'decoded by the browser' };
        }, function (e) {
            throw new Error('this browser could not decode it' + (e && e.message ? ' (' + e.message + ')' : ''));
        });
    }

    // ------------------------------------------------------------------ projects and clips

    // The project picker (most recent first) and the open project's clips (oldest first)
    function refreshList() {
        return Promise.all([store.all('projects'), project ? store.byIndex('clips', 'project', project.id) : Promise.resolve([])])
            .then(function (r) {
                var list = r[0].sort(function (a, b) { return b.modified - a.modified; });
                var select = $('se-project');
                select.textContent = '';
                if (!list.length) select.appendChild(new Option('None yet: open some audio', ''));
                list.forEach(function (x) { select.appendChild(new Option(x.name, x.id)); });
                select.value = project ? project.id : '';
                var clips = r[1].sort(function (a, b) { return a.created - b.created; });
                mixClipOptions(clips);
                var cs = $('se-clip');
                cs.textContent = '';
                if (!clips.length) cs.appendChild(new Option('—', ''));
                clips.forEach(function (c) { cs.appendChild(new Option(c.name, c.id)); });
                cs.value = clip ? clip.id : '';
                ['se-project-rename', 'se-project-delete', 'se-export', 'se-clip', 'se-clip-new', 'se-clip-rename'].forEach(function (id) {
                    $(id).disabled = !project;
                });
                // a project keeps at least one clip: delete the project instead
                $('se-clip-delete').disabled = !project || clips.length < 2;
                return list;
            });
    }

    // The mixed method's two pickers: this clip, or another of the project's
    function mixClipOptions(clips) {
        ['mixTones', 'mixSample'].forEach(function (k) {
            var select = document.querySelector('#se-params [data-param="' + k + '"]');
            var want = clip && clip.params && clip.params[k] || select.value;
            select.textContent = '';
            select.appendChild(new Option('This clip', ''));
            clips.forEach(function (c) { if (!clip || c.id !== clip.id) select.appendChild(new Option(c.name, c.id)); });
            select.value = clips.some(function (c) { return c.id === want && (!clip || c.id !== clip.id); }) ? want : '';
        });
    }

    // For the mixed method, when neither picker is set: the parts of this clip's latest separation that suit each
    // channel, the hits (drums) on the tones' and what holds (the rest) on the sample's, if there are both
    function mixDefaults(ui) {
        if (ui.mixTones || ui.mixSample || !project || !clip) return Promise.resolve(ui);
        return store.byIndex('clips', 'project', project.id).then(function (clips) {
            var made = {};
            clips.forEach(function (c) {
                var src = P.sourceOf(project, c.source), from = src && src.from;
                if (from && from.clip === clip.id) made[from.part] = c;
            });
            var tones = made.drums || made.hits, sample = made.rest || made.sustained;
            if (tones && sample) { ui.mixTones = tones.id; ui.mixSample = sample.id; }
            return ui;
        });
    }

    // A part of a mixed conversion: this clip's edited sound, or another clip's (its source with its edits)
    function partSound(id) {
        if (!id || (clip && id === clip.id)) return Promise.resolve(edited);
        return store.get('clips', id).then(function (c) {
            if (!c) throw new Error('a clip it uses is gone');
            var src = P.sourceOf(project, c.source);
            if (!src) throw new Error('the source of the clip ' + c.name + ' is gone');
            var key = src.pcm + '|' + editsKey(c.edits), hit = partCache[id];
            if (hit && hit.key === key) return hit.sound;
            return store.get('blobs', src.pcm).then(function (data) {
                if (!data) throw new Error('the audio of the clip ' + c.name + ' is gone');
                var sound = S.applyEdits({ rate: src.rate, data: new Float32Array(data) }, c.edits);
                partCache[id] = { key: key, sound: sound };
                return sound;
            });
        });
    }

    function saveClip() {
        if (!clip) return Promise.resolve();
        var now = Date.now();
        clip.modified = project.modified = now;
        project.lastClip = clip.id;
        return Promise.all([store.put('clips', clip), store.put('projects', project)])
            .catch(function (e) { toast('Could not save the clip: ' + e.message); });
    }

    // A new project from loaded audio: the file and its samples stored once, and a first clip on it
    function createProject(bytes, name, source, decoded) {
        var id = newId(), now = Date.now();
        var p = P.newProject(id, name, now, { kind: source.kind, name: name, url: source.url, bytes: bytes.length, how: decoded.how },
            decoded.rate, decoded.data.length);
        var c = P.newClip(newId(), p, 'original', name, now, source.edits || [], source.params || readUi());
        p.lastClip = c.id;
        return Promise.all([
            store.put('blobs', bytes.slice().buffer, P.originalKey(id)),
            store.put('blobs', decoded.data.slice().buffer, P.pcmKey(id, 'original'))
        ]).then(function () { return Promise.all([store.put('projects', p), store.put('clips', c)]); })
            .then(function () { askPersist(); return c; });
    }

    function loadAudio(bytes, name, source) {
        stop();
        return decodeAudio(bytes).then(function (decoded) {
            if (!decoded.data.length) throw new Error('it holds no audio');
            return createProject(bytes, name, source, decoded);
        }).then(function (c) {
            return openClip(c.id);
        }).then(function () {
            toast('Loaded ' + name + ': ' + sec(pcm.data.length / pcm.rate) + ' s at ' + hz(pcm.rate) + '.');
        }).catch(function (e) {
            toast('Could not load ' + name + ': ' + e.message + '.');
        });
    }

    function openClip(id) {
        stop();
        return store.get('clips', id).then(function (c) {
            if (!c) throw new Error('the clip is gone');
            return Promise.all([store.get('projects', c.project), store.byIndex('conversions', 'clip', id),
                store.byIndex('clips', 'project', c.project)]).then(function (r) {
                var p = r[0], src = p && P.sourceOf(p, c.source);
                if (!src) throw new Error('its project or source is gone');
                return store.get('blobs', src.pcm).then(function (data) {
                    if (!data) throw new Error('its audio is gone');
                    project = p;
                    clip = c;
                    pcm = { rate: src.rate, data: new Float32Array(data) };
                    kept = r[1].sort(function (a, b) { return a.created - b.created; });
                    // (the mixed method's pickers need their clips before the settings go in)
                    mixClipOptions(r[2].sort(function (a, b) { return a.created - b.created; }));
                    writeUi(Object.assign({}, UI_DEFAULTS, clip.params));
                    sel = null;
                    try { localStorage.setItem(LAST_KEY, id); } catch (e) { /* not kept */ }
                    if (project.lastClip !== id) {
                        project.lastClip = id;
                        store.put('projects', project);
                    }
                    recompute(true);
                    fit();
                    return refreshList();
                });
            });
        }).then(function () { showStorage(); });
    }

    // A project at the clip last open in it (or its first)
    function openProject(id) {
        return Promise.all([store.get('projects', id), store.byIndex('clips', 'project', id)]).then(function (r) {
            if (!r[0] || !r[1].length) throw new Error('the project is gone');
            var ids = r[1].map(function (c) { return c.id; });
            return openClip(ids.indexOf(r[0].lastClip) >= 0 ? r[0].lastClip : r[1].sort(function (a, b) { return a.created - b.created; })[0].id);
        }).catch(function (e) { toast('Could not open it: ' + e.message + '.'); });
    }

    function closeProject() {
        stop();
        cancelResynth();
        project = clip = pcm = edited = conv = tia = diff = null;
        kept = [];
        sel = null;
        renderEdits();
        renderMetrics();
        renderCards();
        draw();
    }

    function renameProject() {
        if (!project) return;
        var name = prompt('Name this project', project.name);
        if (!name || !name.trim()) return;
        project.name = name.trim();
        saveClip().then(refreshList);
    }

    function renameClip() {
        if (!clip) return;
        var name = prompt('Name this clip', clip.name);
        if (!name || !name.trim()) return;
        clip.name = name.trim();
        saveClip().then(refreshList);
    }

    // A new clip on the same source, starting from this one's edits and settings (a second crop is a new clip
    // and another selection)
    function newClip() {
        if (!clip) return;
        var name = prompt('Name the new clip', clip.name + ' 2');
        if (!name || !name.trim()) return;
        var c = P.newClip(newId(), project, clip.source, name.trim(), Date.now(), clip.edits, readUi());
        store.put('clips', c).then(function () { return openClip(c.id); })
            .catch(function (e) { toast('Could not make the clip: ' + e.message + '.'); });
    }

    function deleteClip() {
        if (!clip) return;
        if (!confirm('Delete the clip "' + clip.name + '" and its ' + kept.length + ' kept conversions? The project\'s recording stays.')) return;
        var id = clip.id, p = project, sid = clip.source;
        Promise.all([store.del('clips', id)].concat(kept.map(function (c) { return store.del('conversions', c.id); })))
            .then(function () { return store.byIndex('clips', 'project', p.id); })
            .then(function (left) {
                // a separated part no clip uses any more goes too (the original always stays)
                if (sid === 'original' || left.some(function (c) { return c.source === sid; })) return null;
                var src = P.sourceOf(p, sid);
                p.sources = p.sources.filter(function (x) { return x.id !== sid; });
                return Promise.all([store.put('projects', p), src ? store.del('blobs', src.pcm) : null]);
            })
            .then(function () { return openProject(p.id); })
            .then(function () { showStorage(); });
    }

    // ------------------------------------------------------------------ separation

    // Splits the clip's edited sound (TiaSeparate.separate: what holds and what hits, or what repeats and the rest),
    // each part a new source of the project with a clip on it; the clip it came from stays as it is
    function separate() {
        if (!clip || !edited || !edited.data.length) { toast('Open some audio first.'); return; }
        if (separating) return;
        var c = clip, p = project, edits = JSON.parse(editsKey(c.edits)), btn = $('se-separate');
        var params = { method: $('se-separate-method').value }, r0 = selection();
        if (isModel(params.method)) params.overlap = Number($('se-separate-overlap').value) || 4;
        // REPET: a selection is one repeat, its period
        if (params.method === 'repet' && r0 && r0.end - r0.start > 0.2 * edited.rate) params.period = (r0.end - r0.start) / edited.rate;
        separating = true;
        btn.disabled = true;
        btn.textContent = 'Separating…';
        runSeparation({ rate: edited.rate, data: edited.data.slice() }, params, function (f) {
            btn.textContent = 'Separating… ' + Math.round(f * 100) + '%';
        }, function (f) {
            btn.textContent = 'Loading the model… ' + Math.round(f * 100) + '%';
        }).then(function (r) {
            return addParts(p, c, edits, r);
        }).then(function (names) {
            toast('Made ' + (names.length === 2 ? 'two' : names.length) + ' clips: ' + names.slice(0, -1).join(', ') +
                ' and ' + names[names.length - 1] + '. The clip picker has them.');
        }).catch(function (e) {
            toast('Could not separate it: ' + e.message + '.');
        }).then(function () {
            separating = false;
            btn.disabled = false;
            btn.textContent = 'Separate';
        });
    }

    function isModel(method) { return method === 'scnet' || method === 'scnet4'; }

    function runSeparation(source, params, progress, loading) {
        if (isModel(params.method)) return runModel(source, params.method === 'scnet4', params.overlap, progress, loading);
        return new Promise(function (resolve, reject) {
            var inline = function () {
                if (!window.TiaSeparate) { reject(new Error('tia-separate.js did not load')); return; }
                setTimeout(function () {
                    try { resolve(window.TiaSeparate.separate(source, params)); } catch (e) { reject(e); }
                }, 50);
            };
            var w;
            try { w = typeof Worker !== 'undefined' ? new Worker(SEPARATE_URL) : null; } catch (e) { w = null; }
            if (!w) { inline(); return; }
            w.onmessage = function (ev) {
                var m = ev.data;
                if (m.progress !== undefined) { progress(m.progress); return; }
                w.terminate();
                if (m.error) reject(new Error(m.error));
                else resolve(m);
            };
            // the worker didn't load (a page opened from a file): here instead
            w.onerror = function (ev) {
                if (ev.preventDefault) ev.preventDefault();
                w.terminate();
                inline();
            };
            w.postMessage({ id: 1, source: source, params: params });
        });
    }

    // SCNet in its worker (tia-separate-ml-worker.js): the drums and the rest, or the four stems
    function runModel(source, stems, overlap, progress, loading) {
        return new Promise(function (resolve, reject) {
            if (typeof Worker === 'undefined') { reject(new Error('this browser has no workers, which the model needs')); return; }
            if (!mlWorker) {
                try { mlWorker = new Worker(ML_URL); } catch (e) { reject(new Error('the model\'s worker didn\'t start')); return; }
            }
            var id = ++mlJobs, w = mlWorker;
            w.onmessage = function (ev) {
                var m = ev.data;
                if (m.id !== id) return;
                if (m.loading !== undefined) { loading(m.loading); return; }
                if (m.progress !== undefined) { progress(m.progress); return; }
                if (m.error) reject(new Error(m.error));
                else resolve(m);
            };
            w.onerror = function (ev) {
                if (ev.preventDefault) ev.preventDefault();
                w.terminate();
                mlWorker = null;
                reject(new Error('the model\'s worker failed' + (ev.message ? ': ' + ev.message : '') + ' (the page needs make site\'s build, served over http)'));
            };
            w.postMessage({ id: id, source: source, stems: stems, overlap: overlap || 4 });
        });
    }

    // The parts as sources of the project (their samples stored, how they were made recorded) and a clip on each,
    // with the settings of the clip they came from
    function addParts(p, c, edits, r) {
        var now = Date.now(), made = [];
        r.parts.forEach(function (part) {
            var sid = part[0] + '-' + newId();
            var src = {
                id: sid, name: c.name + ': ' + part[0], kind: 'separated', rate: part[1].rate, length: part[1].data.length,
                pcm: P.pcmKey(p.id, sid),
                from: { clip: c.id, clipName: c.name, source: c.source, edits: edits, method: r.params.method, part: part[0], params: r.params }
            };
            // (a millisecond apart, so the picker lists them in this order)
            made.push({ src: src, clip: P.newClip(newId(), p, sid, src.name, now + made.length, [], c.params), data: part[1].data });
        });
        return Promise.all(made.map(function (m) { return store.put('blobs', m.data.buffer, m.src.pcm); }))
            .then(function () { return store.get('projects', p.id); })
            .then(function (fresh) {
                if (!fresh) throw new Error('its project is gone');
                made.forEach(function (m) { fresh.sources.push(m.src); });
                fresh.modified = now;
                if (project && project.id === fresh.id) project.sources = fresh.sources;
                return Promise.all([store.put('projects', fresh)].concat(made.map(function (m) { return store.put('clips', m.clip); })));
            })
            .then(refreshList)
            .then(function () {
                askPersist();
                showStorage();
                var names = made.map(function (m) { return m.clip.name; });
                // REPET: the period it used, as a hint for the next try
                if (r.params.method === 'repet') names[names.length - 1] += ' (repeating every ' + r.params.period.toFixed(2) + ' s)';
                return names;
            });
    }

    function deleteProject() {
        if (!project) return;
        var p = project;
        store.byIndex('clips', 'project', p.id).then(function (clips) {
            if (!confirm('Delete the project "' + p.name + '", its audio, its ' + clips.length + ' clip' + (clips.length === 1 ? '' : 's') +
                ' and their kept conversions?')) return null;
            return Promise.all(clips.map(function (c) { return store.byIndex('conversions', 'clip', c.id); })).then(function (lists) {
                var dels = [store.del('projects', p.id), store.del('blobs', P.originalKey(p.id))];
                p.sources.forEach(function (s) { dels.push(store.del('blobs', s.pcm)); });
                clips.forEach(function (c) { dels.push(store.del('clips', c.id)); });
                lists.forEach(function (l) { l.forEach(function (c) { dels.push(store.del('conversions', c.id)); }); });
                return Promise.all(dels);
            }).then(function () {
                closeProject();
                return refreshList();
            }).then(function (list) {
                if (list.length) return openProject(list[0].id);
                showStorage();
            });
        });
    }

    // ------------------------------------------------------------------ zip (store only; deflate read when the browser can)

    var CRC_TABLE = (function () {
        var t = new Uint32Array(256);
        for (var n = 0; n < 256; n++) {
            var c = n;
            for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            t[n] = c >>> 0;
        }
        return t;
    }());

    function crc32(b) {
        var c = 0xffffffff;
        for (var i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    }

    function zip(files) {
        var enc = new TextEncoder();
        var parts = [], central = [], offset = 0;
        files.forEach(function (f) {
            var name = enc.encode(f.name), data = f.data, crc = crc32(data);
            var local = new DataView(new ArrayBuffer(30));
            local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
            local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
            local.setUint16(26, name.length, true);
            var cen = new DataView(new ArrayBuffer(46));
            cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
            cen.setUint16(8, 0x0800, true); cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true);
            cen.setUint32(24, data.length, true); cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
            parts.push(new Uint8Array(local.buffer), name, data);
            central.push(new Uint8Array(cen.buffer), name);
            offset += 30 + name.length + data.length;
        });
        var size = central.reduce(function (s, p) { return s + p.length; }, 0);
        var end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
        end.setUint32(12, size, true); end.setUint32(16, offset, true);
        return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), { type: 'application/zip' });
    }

    function inflateRaw(data) {
        if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('this browser cannot unpack compressed zips'));
        var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
    }

    function unzip(bytes) {
        var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        var end = -1;
        for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
            if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
        }
        if (end < 0) return Promise.reject(new Error('not a zip file'));
        var count = dv.getUint16(end + 10, true), p = dv.getUint32(end + 16, true);
        var dec = new TextDecoder(), out = {}, jobs = [];
        for (var n = 0; n < count; n++) {
            if (dv.getUint32(p, true) !== 0x02014b50) return Promise.reject(new Error('damaged zip file'));
            var method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
            var nameLen = dv.getUint16(p + 28, true), extra = dv.getUint16(p + 30, true), note = dv.getUint16(p + 32, true);
            var local = dv.getUint32(p + 42, true);
            var name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
            var at = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
            var data = bytes.subarray(at, at + size);
            if (method === 0) out[name] = data;
            else if (method === 8) {
                jobs.push(inflateRaw(data).then(function (key, d) { out[key] = d; }.bind(null, name)));
            }
            p += 46 + nameLen + extra + note;
        }
        return Promise.all(jobs).then(function () { return out; });
    }

    // The project as one zip: project.json, the original file, each made source's samples (32-bit WAV), and every
    // clip's kept conversions
    function exportProject() {
        if (!project) { toast('Open some audio first.'); return; }
        var p = project;
        store.byIndex('clips', 'project', p.id).then(function (clips) {
            var made = p.sources.filter(function (x) { return x.id !== 'original'; });
            return Promise.all([store.get('blobs', P.originalKey(p.id))]
                .concat(made.map(function (x) { return store.get('blobs', x.pcm); }))
                .concat(clips.map(function (c) { return store.byIndex('conversions', 'clip', c.id); })))
                .then(function (r) {
                    var convs = [].concat.apply([], r.slice(1 + made.length));
                    var enc = new TextEncoder();
                    var files = [
                        { name: 'project.json', data: enc.encode(JSON.stringify(P.exportMeta(p, clips, convs, S.VERSION), null, 2) + '\n') },
                        { name: 'original/' + p.original.name, data: new Uint8Array(r[0]) }
                    ];
                    made.forEach(function (x, i) {
                        files.push({ name: 'sources/' + x.id + '.wav', data: S.wav(new Float32Array(r[1 + i]), x.rate, 32) });
                    });
                    convs.forEach(function (c) { files.push({ name: 'conv/' + c.id + '.bin', data: new Uint8Array(c.data) }); });
                    download(zip(files), (p.name.replace(/\.[a-z0-9]+$/i, '').replace(/[^A-Za-z0-9_-]+/g, '_') || 'project') + '.zip',
                        'application/zip');
                });
        });
    }

    // A project's zip (or a workspace's, from before projects), as a new project: every record gets a new id
    function importProject(bytes) {
        var files, m;
        unzip(bytes).then(function (f) {
            files = f;
            var json = files['project.json'] || files['workspace.json'];
            if (!json) throw new Error('it has no project.json');
            m = P.importMeta(JSON.parse(new TextDecoder().decode(json)));
            var orig = files[m.originalFile];
            if (!orig) throw new Error('it has no original audio');
            stop();
            return decodeAudio(orig).then(function (decoded) {
                var pid = newId(), ids = {}, puts = [];
                var p = Object.assign({}, m.project, { id: pid, modified: Date.now() });
                p.sources = m.project.sources.map(function (x) {
                    return Object.assign({}, x, x.id === 'original' ? { rate: decoded.rate, length: decoded.data.length } : {},
                        { pcm: P.pcmKey(pid, x.id) });
                });
                puts.push(store.put('blobs', orig.slice().buffer, P.originalKey(pid)));
                puts.push(store.put('blobs', decoded.data.slice().buffer, P.pcmKey(pid, 'original')));
                p.sources.forEach(function (x) {
                    if (x.id === 'original') return;
                    var file = files[m.sourceFiles[x.id]];
                    if (!file) throw new Error('it has no audio for the source ' + x.name);
                    var w = S.parseWav(file);
                    puts.push(store.put('blobs', S.mono(w.channels).buffer, P.pcmKey(pid, x.id)));
                });
                m.clips.forEach(function (c) { ids[c.id] = newId(); });
                p.lastClip = ids[m.project.lastClip] || ids[m.clips[0] && m.clips[0].id] || null;
                m.clips.forEach(function (c) { puts.push(store.put('clips', Object.assign({}, c, { id: ids[c.id], project: pid }))); });
                m.conversions.forEach(function (c) {
                    var data = files['conv/' + c.id + '.bin'];
                    if (!data || !ids[c.clip]) return;
                    puts.push(store.put('conversions', Object.assign({}, c, { id: newId(), clip: ids[c.clip], data: data.slice().buffer })));
                });
                puts.push(store.put('projects', p));
                return Promise.all(puts).then(function () {
                    if (!p.lastClip) throw new Error('it has no clips');
                    return openClip(p.lastClip);
                });
            });
        }).then(function () { toast('Imported ' + project.name + '.'); })
            .catch(function (e) { toast('Could not import it: ' + e.message + '.'); });
    }

    // ------------------------------------------------------------------ converter settings

    function rateOptions(ui) {
        var lineRate = S.LINE_RATE[ui.tv][ui.clock];
        var select = document.querySelector('#se-params [data-param="lines"]');
        var labels = { 0.5: 'Two a line', 1: 'Every line', 2: 'Every 2 lines', 4: 'Every 4 lines', 8: 'Every 8 lines' };
        var notes = { 0.5: ', screen blank', 1: ', screen blank' };
        var codec = S.CODECS[ui.codec] || S.CODECS.pcm;
        select.textContent = '';
        [0.5, 1, 2, 4, 8].forEach(function (l) {
            var o = new Option(labels[l] + ': ' + hz(lineRate / l) + (notes[l] || ''), String(l));
            // a compressed codec is too slow to decode at the fastest rates on a banked cart
            o.disabled = l < codec.minLines;
            select.appendChild(o);
        });
        select.value = String(ui.lines);
    }

    // resynthesis: updates once a frame down to every 4 pairs of lines; the mixed player takes an even number of
    // pairs, so for it an NTSC frame is 130 (a pair short) and half one 66
    function unitOptions(ui) {
        var select = document.querySelector('#se-params [data-param="units"]');
        var even = ui.method === 'mixed', frame = ui.tv === 'pal' ? 156 : even ? 130 : 131, lineRate = S.LINE_RATE[ui.tv].stellerator;
        var half = even ? 2 * Math.round(frame / 4) : Math.round(frame / 2);
        var list = [frame, half, 32, 16, 8, 4];
        var labels = [even && ui.tv !== 'pal' ? 'About once a frame' : 'Once a frame', 'Twice a frame', 'Every 32 pairs of lines', 'Every 16 pairs',
            'Every 8 pairs', 'Every 4 pairs'];
        // a frame's worth from the other TV or method
        if (ui.units === 130 || ui.units === 131 || ui.units === 156) ui.units = frame;
        if (ui.units === 65 || ui.units === 66 || ui.units === 78) ui.units = half;
        select.textContent = '';
        list.forEach(function (u, i) { select.appendChild(new Option(labels[i] + ': ' + hz(lineRate / (2 * u)), String(u))); });
        select.value = String(list.indexOf(ui.units) >= 0 ? ui.units : frame);
    }

    function codecOptions() {
        var select = document.querySelector('#se-params [data-param="codec"]');
        select.textContent = '';
        Object.keys(S.CODECS).forEach(function (id) {
            var c = S.CODECS[id];
            select.appendChild(new Option(c.name + (c.bits < 4 ? ' (every ' + c.minLines + ' lines or slower, one channel)' : ''), id));
        });
    }

    // a codec's limits, applied to the settings: its fastest rate, and its channels
    function fitCodec(ui) {
        var codec = S.CODECS[ui.codec];
        if (!codec) { ui.codec = 'pcm'; codec = S.CODECS.pcm; }
        if (ui.lines < codec.minLines) ui.lines = codec.minLines;
        if (codec.channels.indexOf(ui.channels) < 0) ui.channels = codec.channels[0];
        return ui;
    }

    function readUi() {
        var ui = {};
        document.querySelectorAll('#se-params [data-param]').forEach(function (el) {
            var k = el.getAttribute('data-param');
            if (el.type === 'checkbox') ui[k] = el.checked;
            else if (['lines', 'channels', 'gainDb', 'drive', 'units', 'synthChannels', 'change', 'octave', 'compress', 'balance'].indexOf(k) >= 0) {
                ui[k] = Number(el.value) || 0;
            }
            else ui[k] = el.value;
        });
        if (!ui.lines) ui.lines = UI_DEFAULTS.lines;
        if (!ui.channels) ui.channels = UI_DEFAULTS.channels;
        return ui;
    }

    function writeUi(ui) {
        if (!document.querySelector('#se-params [data-param="codec"]').options.length) codecOptions();
        ui = fitCodec(Object.assign({}, ui));
        rateOptions(ui);
        unitOptions(ui);
        document.querySelectorAll('#se-params [data-param]').forEach(function (el) {
            var k = el.getAttribute('data-param');
            if (el.type === 'checkbox') el.checked = !!ui[k];
            else el.value = String(ui[k]);
        });
        syncUi(ui);
    }

    function enable(param, on) {
        var el = document.querySelector('#se-params [data-param="' + param + '"]');
        el.disabled = !on;
        el.closest('label').classList.toggle('disabled', !on);
    }

    function syncUi(ui) {
        var mixed = ui.method === 'mixed', synth = ui.method === 'synth' || mixed, style = ui.style || 'sound';
        document.querySelectorAll('#se-params .se-sample').forEach(function (el) { el.hidden = synth; });
        document.querySelectorAll('#se-params .se-mix').forEach(function (el) { el.hidden = !mixed; });
        document.querySelectorAll('#se-params .se-synth').forEach(function (el) {
            // a setting for some styles names them (se-sound, se-melody, se-drums); se-tonal is the pitched styles';
            // se-two needs both channels, which the mixed method doesn't give the tones
            var cl = el.classList, styled = cl.contains('se-sound') || cl.contains('se-melody') || cl.contains('se-drums');
            el.hidden = !synth || (cl.contains('se-tonal') && style === 'drums') || (styled && !cl.contains('se-' + style)) ||
                (mixed && cl.contains('se-two'));
        });
        var pcmCodec = (S.CODECS[ui.codec] || S.CODECS.pcm).bits === 4;
        // a compressed codec stores its own codes: one channel, no packing choice, no error feedback
        enable('packing', pcmCodec && ui.channels !== 2);
        enable('channels', pcmCodec);
        enable('dither', pcmCodec);
        $('se-gain-label').textContent = ui.gainMode === 'fit' ? 'Headroom, dB' : 'Gain, dB';
        // the lead tracker follows one line: no voice to choose
        enable('voice', ui.tracker !== 'lead');
        var boost = document.querySelector('#se-params [data-param="boost"]');
        boost.disabled = !ui.filter;
        boost.closest('label').classList.toggle('disabled', !ui.filter);
    }

    function converterParams(ui) {
        if (ui.method === 'mixed') {
            // the tones as resynthesis would make them on one channel, and the sample's settings
            var t = converterParams(Object.assign({}, ui, { method: 'synth', synthChannels: 1, second: 'off' }));
            delete t.synth;
            delete t.channels;
            delete t.second;
            if (t.units % 2) t.units--;
            return Object.assign(t, { mixed: true, balance: ui.balance || 0, dither: ui.mixDither === 'diffuse' ? 'diffuse' : 'none',
                tones: ui.mixTones || '', sample: ui.mixSample || '' });
        }
        if (ui.method === 'synth') {
            if (ui.style === 'melody') {
                return { synth: true, tv: ui.tv, units: ui.units || 131, style: 'melody', wave: ui.wave || 'square',
                    second: ui.second || 'off', octave: ui.octave || 0, compress: ui.compress || 1, voice: ui.voice || 'strongest', tracker: ui.tracker || 'notes' };
            }
            if (ui.style === 'drums') return { synth: true, tv: ui.tv, units: ui.units || 131, style: 'drums', compress: ui.compress || 1 };
            return { synth: true, tv: ui.tv, units: ui.units || 131, channels: ui.synthChannels || 2, change: ui.change, tracker: ui.tracker || 'notes' };
        }
        return {
            tv: ui.tv, clock: ui.clock, lines: ui.lines, channels: ui.channels, packing: ui.packing,
            table: ui.table, filter: ui.filter, boost: !!ui.boost, drive: Math.max(0, ui.drive), dither: ui.dither,
            gain: ui.gainMode === 'fit' ? 'fit' : ui.gainDb,
            headroom: ui.gainMode === 'fit' ? Math.max(0, ui.gainDb) : 0,
            codec: ui.codec || 'pcm'
        };
    }

    function onParamChange(e) {
        var ui = readUi();
        var param = e && e.target && e.target.getAttribute('data-param');
        if (param === 'codec') {
            // its limits may move the rate or the channels
            ui = fitCodec(ui);
            writeUi(ui);
        } else if (param === 'method' && ui.method === 'mixed' && !ui.mixTones && !ui.mixSample) {
            // the parts of a separation, if this clip has them, then again from the top
            mixDefaults(ui).then(function (u) {
                if (u.mixTones) { writeUi(u); onParamChange(); }
            });
            unitOptions(ui);
            ui = readUi();
        } else if (param === 'tv' || param === 'clock' || param === 'method') {
            rateOptions(ui);
            unitOptions(ui);
            ui = readUi();
        }
        syncUi(ui);
        if (!clip) return;
        clip.params = ui;
        saveClip();
        convertNow(false);
        renderCards();
        draw();
    }

    // ------------------------------------------------------------------ edits

    function selection() {
        if (!sel || !edited) return null;
        var a = Math.min(sel.a, sel.b), b = Math.max(sel.a, sel.b);
        var s = Math.max(0, Math.round(a * edited.rate)), e = Math.min(edited.data.length, Math.round(b * edited.rate));
        return e > s ? { start: s, end: e } : null;
    }

    function editText(e, rate) {
        var where = e.start == null && e.end == null ? 'all'
            : sec((e.start || 0) / rate) + '–' + (e.end == null ? 'end' : sec(e.end / rate)) + ' s';
        switch (e.op) {
            case 'gain': return 'Gain ' + (e.db > 0 ? '+' : '') + e.db + ' dB, ' + where;
            case 'normalize': return 'Normalize to ' + (e.db || 0) + ' dB, ' + where;
            case 'fade': return 'Fade ' + e.dir + ', ' + where;
            case 'speed': return 'Speed ×' + e.factor;
            case 'dc': return 'Remove DC, ' + where;
            default: return e.op.charAt(0).toUpperCase() + e.op.slice(1) + ', ' + where;
        }
    }

    function doEdit(kind) {
        if (!clip) { toast('Open some audio first.'); return; }
        var r = selection();
        var e;
        if (kind === 'crop' || kind === 'delete') {
            if (!r) { toast('Select part of the audio to ' + kind + '.'); return; }
            e = { op: kind, start: r.start, end: r.end };
        } else if (kind === 'speed') {
            var f = Number($('se-speed').value);
            if (!(f >= 0.1 && f <= 8)) { toast('Speed is a factor from 0.1 to 8.'); return; }
            e = { op: 'speed', factor: f };
        } else {
            e = kind === 'fade-in' ? { op: 'fade', dir: 'in' } : kind === 'fade-out' ? { op: 'fade', dir: 'out' } : { op: kind };
            if (kind === 'gain') e.db = Number($('se-gain-db').value) || 0;
            if (r) { e.start = r.start; e.end = r.end; }
        }
        clip.edits.push(e);
        if (kind === 'crop') sel = null;
        else if (kind === 'delete') sel = { a: r.start / edited.rate, b: r.start / edited.rate };
        else if (kind === 'speed' && sel) sel = { a: sel.a / e.factor, b: sel.b / e.factor };
        stop();
        saveClip();
        recompute(true);
        if (kind === 'crop' || kind === 'speed') fit();
        draw();
    }

    function undo() {
        if (!clip || !clip.edits.length) return;
        clip.edits.pop();
        stop();
        saveClip();
        recompute(true);
        clampView();
        draw();
    }

    function clearEdits() {
        if (!clip || !clip.edits.length) return;
        if (!confirm('Clear all ' + clip.edits.length + ' edits?')) return;
        clip.edits = [];
        sel = null;
        stop();
        saveClip();
        recompute(true);
        fit();
    }

    function renderEdits() {
        var list = $('se-edits');
        list.textContent = '';
        if (!clip || !clip.edits.length) {
            var li = document.createElement('li');
            li.className = 'empty';
            li.textContent = clip ? 'No edits: the source as loaded.' : 'Open some audio to edit it.';
            list.appendChild(li);
        } else {
            // positions in each edit count samples of the audio as it was then; the rate never changes
            clip.edits.forEach(function (e) {
                var item = document.createElement('li');
                item.textContent = editText(e, pcm.rate);
                list.appendChild(item);
            });
            list.scrollTop = list.scrollHeight;
        }
        $('se-undo').disabled = !clip || !clip.edits.length;
        $('se-clear-edits').disabled = !clip || !clip.edits.length;
        updateScope();
    }

    function updateScope() {
        var r = selection();
        $('se-edit-scope').textContent = !clip ? '' : r ? 'on ' + sec(r.start / edited.rate) + '–' + sec(r.end / edited.rate) + ' s' : 'on everything';
    }

    // ------------------------------------------------------------------ conversion

    function recompute(edits) {
        if (edits) {
            edited = clip ? S.applyEdits(pcm, clip.edits) : null;
            renderEdits();
        }
        convertNow(false);
        renderCards();
    }

    function convertNow(force) {
        cancelResynth();
        conv = tia = diff = cap = capRaw = null;
        $('se-show-c-label').hidden = true;
        emuReport('');
        if (!edited || !edited.data.length) { renderMetrics(); return; }
        var seconds = edited.data.length / edited.rate, params;
        try {
            params = converterParams(readUi());
            if ((params.synth || params.mixed) && !R) throw new Error('tia-resynth.js did not load');
        } catch (e) {
            renderMetrics();
            toast('Could not convert: ' + e.message);
            return;
        }
        var slow = params.synth || params.mixed;
        if (seconds > (slow ? AUTO_RESYNTH_SECONDS : AUTO_CONVERT_SECONDS) && !force) { renderMetrics('long'); return; }
        if (slow) { startResynth(params, force); return; }
        try {
            conv = S.convert(edited, params);
        } catch (e) {
            renderMetrics();
            toast('Could not convert: ' + e.message);
            return;
        }
        finishConversion();
    }

    // ------------------------------------------------------------------ resynthesis, in the background

    // Starts a resynthesis of `edited` in the worker (or, for the mixed method, of its parts: they load first); the
    // page carries on, and the metrics show its progress
    function startResynth(params, force) {
        var job = resynth.job = { id: ++resynth.next, force: force, progress: 0 };
        renderMetrics('busy');
        var whole = edited;
        var parts = params.mixed ? Promise.all([partSound(params.tones), partSound(params.sample)]) : Promise.resolve(null);
        parts.then(function (two) {
            if (resynth.job !== job) return;
            var msg = { id: job.id, source: { rate: whole.rate, data: whole.data }, params: params };
            if (two) { msg.tones = two[0]; msg.sample = two[1]; }
            var w = resynthWorker();
            if (w) { w.postMessage(msg); return; }
            // no worker: here, after the page has shown that it is busy
            setTimeout(function () {
                if (resynth.job !== job) return;
                var c, error = null;
                try { c = two ? R.mix(two[0], two[1], params, null, whole) : R.resynthesize(whole, params); } catch (e) { error = e.message; }
                resynthDone(job.id, c, error);
            }, 50);
        }, function (e) { resynthDone(job.id, null, e.message); });
    }

    function resynthWorker() {
        if (resynth.worker) return resynth.worker;
        if (resynth.broken || typeof Worker === 'undefined') return null;
        var w;
        try { w = new Worker(WORKER_URL); } catch (e) { resynth.broken = true; return null; }
        w.onmessage = function (ev) {
            var m = ev.data, job = resynth.job;
            if (!job || m.id !== job.id) return;
            if (m.progress !== undefined) { job.progress = m.progress; showResynthProgress(); return; }
            resynthDone(m.id, m.conv, m.error);
        };
        // the worker didn't load (a page opened from a file, for one): do it here from now on
        w.onerror = function (ev) {
            if (ev.preventDefault) ev.preventDefault();
            w.terminate();
            if (resynth.worker === w) resynth.worker = null;
            resynth.broken = true;
            var job = resynth.job;
            if (job) { resynth.job = null; convertNow(job.force); renderCards(); draw(); }
        };
        resynth.worker = w;
        return w;
    }

    function resynthDone(id, c, error) {
        if (!resynth.job || resynth.job.id !== id) return;
        resynth.job = null;
        if (error || !c) {
            renderMetrics();
            toast('Could not resynthesize: ' + (error || 'no result'));
            return;
        }
        conv = c;
        finishConversion();
        renderCards();
        draw();
    }

    // Stops the resynthesis running, if one is: the worker is ended, and a new one starts with the next
    function cancelResynth() {
        if (!resynth.job) return;
        resynth.job = null;
        if (resynth.worker) { resynth.worker.terminate(); resynth.worker = null; }
    }

    function showResynthProgress() {
        var el = $('se-resynth-progress');
        if (!el || !resynth.job) return;
        var pct = Math.round(resynth.job.progress * 100);
        el.value = pct;
        el.textContent = pct + '%';
    }

    // ------------------------------------------------------------------ metrics

    function finishConversion() {
        tia = S.preview(conv);
        diff = { rate: tia.rate, data: new Float32Array(tia.data.length) };
        for (var i = 0; i < tia.data.length; i++) {
            var k = Math.round(i / tia.rate * edited.rate);
            diff.data[i] = tia.data[i] - (k < edited.data.length ? edited.data[k] : 0);
        }
        renderMetrics();
    }

    function metricRow(dl, label, value, warn, title) {
        var div = document.createElement('div');
        if (warn) div.className = 'warn';
        if (title) div.title = title;
        var dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = label;
        dd.textContent = value;
        div.appendChild(dt);
        div.appendChild(dd);
        dl.appendChild(div);
    }

    function romBars(el, bytes) {
        el.textContent = '';
        S.ROM_SIZES.forEach(function (r) {
            var use = bytes / r.bytes;
            var span = document.createElement('span');
            span.className = 'se-bar' + (use > 1 ? ' over' : '');
            span.title = 'Data bytes against a ' + r.name + ' cartridge, before the player\'s own code';
            span.innerHTML = '<span></span><span class="track"><span class="fill"></span></span>';
            span.firstChild.textContent = r.name + ' ' + Math.round(use * 100) + '%';
            span.querySelector('.fill').style.width = Math.min(100, use * 100) + '%';
            el.appendChild(span);
        });
    }

    function renderMetrics(why) {
        updateCartFit();
        var dl = $('se-metrics'), rom = $('se-rom');
        dl.textContent = '';
        rom.textContent = '';
        $('se-conv-version').textContent = 'converter ' + S.VERSION;
        ['se-keep', 'se-dl-bin', 'se-dl-inc', 'se-dl-tia'].forEach(function (id) { $(id).disabled = !conv; });
        if (!conv && !why && resynth.job) why = 'busy';
        if (!conv) {
            var p = document.createElement('p');
            p.className = 'muted';
            p.style.margin = '0';
            p.style.gridColumn = '1 / -1';
            var synth = readUi().method !== 'sample', b;
            if (why === 'long' || why === 'cancelled') {
                p.textContent = why === 'cancelled' ? 'Cancelled. ' : synth
                    ? 'This is over ' + AUTO_RESYNTH_SECONDS + ' s, so it resynthesizes on request (crop it to keep it quick). '
                    : 'This is over ' + AUTO_CONVERT_SECONDS + ' s, so it converts on request (crop it to keep it quick). ';
                b = document.createElement('button');
                b.className = 'btn';
                b.textContent = synth ? 'Resynthesize' : 'Convert';
                b.addEventListener('click', function () { convertNow(true); renderCards(); draw(); });
                p.appendChild(b);
            } else if (why === 'busy') {
                p.textContent = 'Resynthesizing… ';
                var bar = document.createElement('progress');
                bar.id = 'se-resynth-progress';
                bar.max = 100;
                bar.value = 0;
                bar.style.verticalAlign = 'middle';
                p.appendChild(bar);
                p.appendChild(document.createTextNode(' '));
                b = document.createElement('button');
                b.className = 'btn';
                b.textContent = 'Cancel';
                b.addEventListener('click', function () { cancelResynth(); renderMetrics('cancelled'); });
                p.appendChild(b);
            } else {
                p.textContent = clip ? 'Nothing to convert.' : 'Open some audio to convert it.';
            }
            dl.appendChild(p);
            showResynthProgress();
            return;
        }
        var m = conv.metrics;
        if (conv.kind === 'mixed') {
            metricRow(dl, 'Updates', hz(m.rate), false, 'How often the player writes channel 0\'s tone registers; channel 1 plays a value every 2 lines, ' + hz(conv.sampleRate));
            metricRow(dl, 'Length', sec(m.seconds) + ' s');
            metricRow(dl, 'Data', bytesText(m.bytes));
            metricRow(dl, 'Per second', bytesText(Math.round(m.bytesPerSecond)));
            if (m.hits != null) metricRow(dl, 'Hits', String(m.hits), false, 'The onsets found in the tones\' part');
            metricRow(dl, 'Spectral distance', dbText(m.lsd), false,
                'How far what plays (B) is from the edited source (A), as for resynthesis: the mean difference in band levels, frame by ' +
                'frame, with the volume matched. Lower is closer.');
            metricRow(dl, 'Tones alone', dbText(m.toneLsd), false, 'Channel 0 against its part, the same way');
            metricRow(dl, 'Sample', dbText(m.sampleSnr), false,
                'Channel 1, as heard (what plays less channel 0), against its part, both below ' + (0.4 * conv.sampleRate / 1000).toFixed(1) +
                ' kHz with the volume matched, as for a sample. Higher is closer.');
            metricRow(dl, 'Balance', Number.isFinite(m.balance) ? m.balance.toFixed(1) + ' dB' : '—', m.balance < conv.params.balance - 0.05,
                'The sample\'s level against the tones\', from their balance in the source: the Balance setting, or lower where the ' +
                'sample\'s peak would pass the channel\'s full scale');
            metricRow(dl, 'Clipped', m.clipped ? m.clipped + ' values' : 'none', m.clipped > 0.01 * m.values,
                'Values of the sample out of the channel\'s reach: channel 0 playing loud leaves channel 1 less room, as the TIA\'s mix compresses');
            romBars(rom, m.bytes);
            return;
        }
        if (conv.kind === 'synth') {
            metricRow(dl, 'Updates', hz(m.rate), false, 'How often the player writes the tone registers');
            metricRow(dl, 'Length', sec(m.seconds) + ' s');
            metricRow(dl, 'Data', bytesText(m.bytes));
            metricRow(dl, 'Per second', bytesText(Math.round(m.bytesPerSecond)));
            if (m.notes != null) {
                metricRow(dl, 'Notes', String(m.notes), false, 'The notes the tune plays: each start of a pitch after a rest or a change');
                metricRow(dl, 'Moved', m.octaves ? (m.octaves > 0 ? '+' : '') + m.octaves + ' octave' + (Math.abs(m.octaves) > 1 ? 's' : '') : 'none',
                    false, 'Octaves the tune was moved by, to fit the waveform\'s range and by the Octave setting');
            }
            if (m.hits != null) metricRow(dl, 'Hits', String(m.hits), false, 'The onsets found: in the low part (channel 0) and the rest (channel 1)');
            metricRow(dl, 'Spectral distance', dbText(m.lsd), false,
                'How far what plays (B) is from the edited source (A), in spectra rather than waveforms (a resynthesis keeps ' +
                'none of the source\'s phases): the mean difference in band levels, frame by frame, with the volume matched and ' +
                'what is 50 dB under a frame\'s loudest band counted as that. Lower is closer; a pure tone, which the TIA ' +
                'can only play as a pulse wave, comes to about 7 dB.' + (m.notes != null ? ' Following the melody leaves the ' +
                'timbre behind on purpose, so this comes out high and isn\'t the aim.' : ''));
            romBars(rom, m.bytes);
            return;
        }
        metricRow(dl, 'Write rate', hz(m.rate));
        metricRow(dl, 'Length', sec(m.seconds) + ' s');
        metricRow(dl, 'Data', bytesText(m.bytes));
        metricRow(dl, 'Per second', bytesText(Math.round(m.bytesPerSecond)));
        var cmp = S.compareToSource(tia, edited, conv);
        metricRow(dl, 'Against the source', dbText(cmp.snr), false,
            'What plays (B) against the edited source (A), both below ' + (cmp.band / 1000).toFixed(1) +
            ' kHz, with the hold\'s delay allowed for and the volume matched: everything you hear, from the filter to ' +
            'the hold. Higher is closer.');
        metricRow(dl, 'Level', (cmp.gain > 0 ? (20 * Math.log10(cmp.gain)).toFixed(1) : '—') + ' dB',
            Math.abs(20 * Math.log10(cmp.gain || 1e-9)) > 1,
            'How much the source had to be scaled to match what plays: 0 dB is the volume coming through right');
        var coded = S.CODECS[conv.params.codec].bits < 4;
        metricRow(dl, coded ? 'Coding SNR' : 'Rounding SNR', dbText(m.snr), false,
            (coded ? 'The codec\'s error alone (the ' + S.CODECS[conv.params.codec].name + ' codes, against what the converter ' +
                'aimed for), over the whole band.' : 'The rounding to the TIA\'s levels alone, against what the converter aimed ' +
                'for, over the whole band.') +
            ' The boost lowers it on purpose: it aims for a louder top end, so there is less room for the rest.');
        metricRow(dl, (coded ? 'Coding < ' : 'Rounding < ') + (m.band / 1000).toFixed(1) + ' kHz', dbText(m.bandSnr), false,
            coded ? 'The same, low-passed' : 'The same, low-passed: what error feedback improves');
        metricRow(dl, 'Clipped', m.clipped ? m.clipped + ' writes' : 'none', m.clipped > 0,
            'Writes the gain pushed past the lowest or highest level');
        metricRow(dl, 'Levels used', m.lowest + '–' + m.highest + ' of 0–' + (conv.params.channels === 2 ? 30 : 15));
        romBars(rom, m.bytes);
    }

    function editsKey(edits) { return JSON.stringify(edits || []); }

    function keep() {
        if (!conv || !clip) return;
        var ui = readUi();
        var rec = {
            id: newId(), clip: clip.id, created: Date.now(), version: conv.version,
            params: conv.params, ui: ui, edits: JSON.parse(editsKey(clip.edits)),
            writes: conv.kind === 'synth' || conv.kind === 'mixed' ? conv.count : conv.values.length, rate: conv.rate,
            kind: conv.kind || 'sample', map: conv.map,
            metrics: { seconds: conv.metrics.seconds, bytes: conv.metrics.bytes, snr: conv.metrics.snr,
                bandSnr: conv.metrics.bandSnr, clipped: conv.metrics.clipped, lsd: conv.metrics.lsd, sampleSnr: conv.metrics.sampleSnr },
            data: conv.bytes.slice().buffer
        };
        store.put('conversions', rec).then(function () {
            kept.push(rec);
            renderCards();
            saveClip();
            showStorage();
            toast('Kept: ' + cardTitle(rec) + '.');
        }, function (e) { toast('Could not keep it: ' + e.message); });
    }

    function cardTitle(c) {
        var p = c.params;
        if (p.mixed) {
            var tones = cardTitle({ rate: c.rate, params: Object.assign({}, p, { mixed: false, synth: true, channels: 1, second: 'off' }) });
            return 'mixed: ' + tones.replace(', one channel', '') + '; a sample' + (p.dither === 'diffuse' ? ' with feedback' : '') +
                (p.balance ? ', balance ' + (p.balance > 0 ? '+' : '') + p.balance + ' dB' : '');
        }
        if (p.synth && p.style === 'melody') {
            return hz(c.rate) + ' updates, melody, ' + (p.tracker === 'lead' ? 'lead, ' : p.voice && p.voice !== 'strongest' ? ({ top: 'highest', bottom: 'lowest', smooth: 'smoothest' }[p.voice] || p.voice) + ' voice, ' : '') + p.wave + (p.second === 'up' ? ', octave above' : p.second === 'down' ? ', octave below' : '') +
                (p.octave ? (p.octave > 0 ? ', higher' : ', lower') : '') + (p.compress !== 1 ? ', range \u00f7' + p.compress : '');
        }
        if (p.synth && p.style === 'drums') return hz(c.rate) + ' updates, drums' + (p.compress !== 1 ? ', range \u00f7' + p.compress : '');
        if (p.synth) {
            return hz(c.rate) + ' updates, resynthesis, ' + (p.tracker === 'lead' ? 'lead, ' : '') + (p.channels === 1 ? 'one channel' : 'two channels') +
                (p.change !== 1 ? ', tone changes ' + (p.change > 1 ? 'costly' : p.change ? 'cheap' : 'free') : '');
        }
        var codec = S.CODECS[p.codec || 'pcm'];
        return hz(c.rate) + ', ' + (codec && codec.bits < 4 ? codec.name : p.channels === 2 ? 'two channels' : 'one channel') +
            (p.dither !== 'none' ? ', ' + (p.dither === 'shape2' ? '2nd-order' : '1st-order') + ' feedback' : '') +
            (p.filter ? (p.boost ? ', highs boosted' : '') : ', unfiltered');
    }

    function sameAsCurrent(c) {
        return conv && c.version === S.VERSION && editsKey(c.edits) === editsKey(clip.edits) &&
            JSON.stringify(c.params) === JSON.stringify(conv.params);
    }

    function asConversion(c) {
        if (c.kind === 'mixed') return S.mixConversion(new Uint8Array(c.data), c.params, c.map);
        if (c.kind === 'synth') {
            var sc = S.synthConversion(new Uint8Array(c.data), c.params, c.map);
            sc.params = c.params;
            return sc;
        }
        return { params: c.params, rate: c.rate, bytes: new Uint8Array(c.data), values: { length: c.writes } };
    }

    function renderCards() {
        var box = $('se-cards');
        box.textContent = '';
        $('se-kept-count').textContent = kept.length ? String(kept.length) : '';
        if (!kept.length) {
            var p = document.createElement('p');
            p.className = 'empty';
            p.textContent = clip ? 'Press Keep to save a conversion with the workspace, to compare settings or download it later.'
                : 'Conversions you keep show here.';
            box.appendChild(p);
            return;
        }
        kept.forEach(function (c) {
            var card = document.createElement('div');
            card.className = 'se-card' + (sameAsCurrent(c) ? ' current' : '');
            var title = document.createElement('div');
            title.className = 'title';
            title.textContent = cardTitle(c);
            var meta = document.createElement('div');
            meta.className = 'meta';
            meta.textContent = sec(c.metrics.seconds) + ' s, ' + bytesText(c.metrics.bytes) +
                (c.kind === 'synth' || c.kind === 'mixed' ? ', distance ' + dbText(c.metrics.lsd) : ', SNR ' + dbText(c.metrics.snr)) +
                (c.metrics.clipped ? ', ' + c.metrics.clipped + ' clipped' : '') + ', ' + new Date(c.created).toLocaleString();
            card.appendChild(title);
            card.appendChild(meta);
            var bars = document.createElement('div');
            bars.className = 'se-rom';
            bars.style.padding = '0';
            romBars(bars, c.metrics.bytes);
            card.appendChild(bars);
            var stale = c.version !== S.VERSION ? 'Made by converter ' + c.version + '; this is ' + S.VERSION + '.'
                : editsKey(c.edits) !== editsKey(clip.edits) ? 'Made before the latest edits.' : '';
            if (stale) {
                var s = document.createElement('div');
                s.className = 'stale';
                s.textContent = stale;
                card.appendChild(s);
            }
            var actions = document.createElement('div');
            actions.className = 'actions';
            var add = function (label, fn, title2) {
                var b = document.createElement('button');
                b.className = 'btn ghost';
                b.textContent = label;
                if (title2) b.title = title2;
                b.addEventListener('click', fn);
                actions.appendChild(b);
            };
            add('Use settings', function () {
                writeUi(Object.assign({}, UI_DEFAULTS, c.ui));
                onParamChange();
            }, 'Convert the current audio with these settings');
            add('.bin', function () { download(new Uint8Array(c.data), stem() + '_' + c.id + '.bin'); });
            add('.inc', function () { download(S.asmInclude(asConversion(c), { label: 'Sample' }), stem() + '_' + c.id + '.inc', 'text/plain'); });
            add('Delete', function () {
                store.del('conversions', c.id).then(function () {
                    kept = kept.filter(function (k) { return k !== c; });
                    renderCards();
                    showStorage();
                });
            });
            card.appendChild(actions);
            box.appendChild(card);
        });
    }

    // ------------------------------------------------------------------ the view

    function total() {
        var t = edited ? edited.data.length / edited.rate : 0;
        if (tia) t = Math.max(t, tia.data.length / tia.rate);
        return t;
    }

    function width() { return canvas.clientWidth || 800; }

    function clampView() {
        var w = width(), T = total();
        var maxSpp = T > 0 ? T / w : 0.001;
        var minSpp = 1 / (Math.max(edited ? edited.rate : 8000, tia ? tia.rate : 0) * 24);
        view.spp = Math.max(minSpp, Math.min(maxSpp, view.spp));
        view.t0 = Math.max(0, Math.min(view.t0, T - w * view.spp));
    }

    function fit() {
        view.t0 = 0;
        view.spp = total() > 0 ? total() / width() : 0.001;
        clampView();
        draw();
    }

    function zoomAt(factor, x) {
        var t = view.t0 + x * view.spp;
        view.spp *= factor;
        clampView();
        view.t0 = t - x * view.spp;
        clampView();
        draw();
    }

    function zoomToSelection() {
        if (!sel || sel.a === sel.b) { toast('Select part of the audio to zoom to it.'); return; }
        var a = Math.min(sel.a, sel.b), b = Math.max(sel.a, sel.b);
        view.spp = (b - a) / width();
        view.t0 = a;
        clampView();
        draw();
    }

    function css(name, fallback) {
        return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
    }

    function peaks(data) {
        var p = peakCache.get(data);
        if (p) return p;
        var n = Math.ceil(data.length / PEAK_BLOCK);
        var mn = new Float32Array(n), mx = new Float32Array(n);
        for (var b = 0; b < n; b++) {
            var lo = Infinity, hi = -Infinity;
            for (var i = b * PEAK_BLOCK, e = Math.min(data.length, i + PEAK_BLOCK); i < e; i++) {
                var v = data[i];
                if (v < lo) lo = v;
                if (v > hi) hi = v;
            }
            mn[b] = lo;
            mx[b] = hi;
        }
        p = { min: mn, max: mx };
        peakCache.set(data, p);
        return p;
    }

    function drawTrace(ctx, trace, color, top, height, steps, scale) {
        var w = width(), rate = trace.rate, data = trace.data;
        var mid = top + height / 2, k = height / 2 * 0.92 * (scale || 1);
        var y = function (v) { return Math.max(top, Math.min(top + height, mid - v * k)); };
        var perPx = view.spp * rate;
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        if (perPx > 1.5) {
            var pk = perPx >= PEAK_BLOCK * 4 ? peaks(data) : null;
            for (var x = 0; x < w; x++) {
                var s0 = Math.floor((view.t0 + x * view.spp) * rate);
                var s1 = Math.floor((view.t0 + (x + 1) * view.spp) * rate);
                if (s0 >= data.length) break;
                if (s1 <= 0) continue;
                s0 = Math.max(0, s0);
                s1 = Math.min(data.length, Math.max(s1, s0 + 1));
                var lo = Infinity, hi = -Infinity, i;
                if (pk) {
                    for (i = Math.floor(s0 / PEAK_BLOCK); i <= Math.floor((s1 - 1) / PEAK_BLOCK); i++) {
                        if (pk.min[i] < lo) lo = pk.min[i];
                        if (pk.max[i] > hi) hi = pk.max[i];
                    }
                } else {
                    for (i = s0; i < s1; i++) {
                        if (data[i] < lo) lo = data[i];
                        if (data[i] > hi) hi = data[i];
                    }
                }
                var y0 = y(hi), y1 = y(lo);
                ctx.fillRect(x, y0, 1, Math.max(1, y1 - y0));
            }
            return;
        }
        var first = Math.max(0, Math.floor(view.t0 * rate) - 1);
        var last = Math.min(data.length - 1, Math.ceil((view.t0 + w * view.spp) * rate) + 1);
        var px = function (i) { return (i / rate - view.t0) / view.spp; };
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (var j = first; j <= last; j++) {
            var yy = y(data[j]);
            if (j === first) ctx.moveTo(px(j), yy); else ctx.lineTo(px(j), yy);
            if (steps) ctx.lineTo(px(j + 1), yy);
        }
        ctx.stroke();
        if (!steps && perPx < 0.2) {
            for (var m = first; m <= last; m++) ctx.fillRect(px(m) - 1.5, y(data[m]) - 1.5, 3, 3);
        }
    }

    function niceStep(spp) {
        var steps = [1, 2, 5];
        for (var e = -5; e < 4; e++) {
            for (var s = 0; s < 3; s++) {
                var v = steps[s] * Math.pow(10, e);
                if (v / spp >= 80) return v;
            }
        }
        return 1000;
    }

    function draw() {
        var dpr = window.devicePixelRatio || 1;
        var w = width(), h = canvas.clientHeight || 300;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
        }
        var ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        var ink = css('--ink', '#e8ecff'), muted = css('--muted', '#aab4d6'), border = css('--border', '#3a4668');
        var accent = css('--accent', '#22d3ee'), alt = css('--alt', '#fbbf24');
        ctx.font = '11px ' + css('--font-code', 'monospace');

        if (!edited) {
            ctx.fillStyle = muted;
            ctx.textAlign = 'center';
            ctx.fillText('Open or drop a WAV, MP3 or FLAC here.', w / 2, h / 2);
            ctx.textAlign = 'start';
            $('se-status').textContent = '';
            return;
        }
        var showA = $('se-show-a').checked, showB = $('se-show-b').checked && tia, showD = $('se-show-d').checked && diff;
        var mainTop = RULER + 2, mainH = (showD ? (h - RULER) * 0.68 : h - RULER - 4);
        var diffTop = mainTop + mainH + 4, diffH = h - diffTop - 2;
        var xOf = function (t) { return (t - view.t0) / view.spp; };

        // selection
        if (sel) {
            var a = xOf(Math.min(sel.a, sel.b)), b = xOf(Math.max(sel.a, sel.b));
            ctx.fillStyle = accent;
            ctx.globalAlpha = 0.16;
            ctx.fillRect(a, RULER, Math.max(1, b - a), h - RULER);
            ctx.globalAlpha = 1;
            ctx.fillRect(Math.round(a), RULER, 1, h - RULER);
            if (b - a >= 1) ctx.fillRect(Math.round(b), RULER, 1, h - RULER);
        }

        // ruler and center lines
        ctx.fillStyle = border;
        ctx.fillRect(0, RULER, w, 1);
        ctx.fillRect(0, Math.round(mainTop + mainH / 2), w, 1);
        if (showD) {
            ctx.fillRect(0, diffTop - 2, w, 1);
            ctx.fillRect(0, Math.round(diffTop + diffH / 2), w, 1);
        }
        var step = niceStep(view.spp);
        var decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
        ctx.fillStyle = muted;
        for (var t = Math.ceil(view.t0 / step) * step; t < view.t0 + w * view.spp; t += step) {
            var x = Math.round(xOf(t));
            ctx.fillRect(x, RULER - 5, 1, 5);
            ctx.fillText(t.toFixed(decimals) + ' s', x + 3, RULER - 6);
        }

        if (showA) drawTrace(ctx, edited, accent, mainTop, mainH, false);
        if (showB) {
            ctx.globalAlpha = 0.85;
            drawTrace(ctx, tia, alt, mainTop, mainH, true);
            ctx.globalAlpha = 1;
        }
        if (cap && $('se-show-c').checked) {
            ctx.globalAlpha = 0.7;
            drawTrace(ctx, cap, ink, mainTop, mainH, true);
            ctx.globalAlpha = 1;
        }
        if (showD) {
            ctx.fillStyle = muted;
            ctx.fillText('difference ×4', 6, diffTop + 12);
            drawTrace(ctx, diff, muted, diffTop, diffH, true, 4);
        }

        if (player.node) {
            var px = xOf(position());
            ctx.fillStyle = ink;
            ctx.fillRect(Math.round(px), RULER, 2, h - RULER);
        }

        var T = total();
        var status = 'View ' + sec(view.t0) + '–' + sec(Math.min(T, view.t0 + w * view.spp)) + ' s of ' + sec(T) + ' s';
        if (sel) {
            var sa = Math.min(sel.a, sel.b), sb = Math.max(sel.a, sel.b);
            status = (sb > sa ? 'Selection ' + sec(sa) + '–' + sec(sb) + ' s (' + sec(sb - sa) + ' s)' : 'Cursor ' + sec(sa) + ' s') + ' · ' + status;
        }
        status += ' · ' + hz(edited.rate) + ' source';
        $('se-status').textContent = status;
    }

    function timeAt(clientX) {
        var r = canvas.getBoundingClientRect();
        return Math.max(0, Math.min(total(), view.t0 + (clientX - r.left) * view.spp));
    }

    function bindView() {
        canvas.addEventListener('pointerdown', function (e) {
            if (!edited || e.button !== 0) return;
            canvas.focus();
            canvas.setPointerCapture(e.pointerId);
            var t = timeAt(e.clientX);
            drag = { x: e.clientX };
            sel = e.shiftKey && sel ? { a: sel.a, b: t } : { a: t, b: t };
            updateScope();
            draw();
        });
        canvas.addEventListener('pointermove', function (e) {
            if (!drag) return;
            sel.b = timeAt(e.clientX);
            var r = canvas.getBoundingClientRect();
            if (e.clientX > r.right - 8) { view.t0 += 12 * view.spp; clampView(); }
            if (e.clientX < r.left + 8) { view.t0 -= 12 * view.spp; clampView(); }
            updateScope();
            draw();
        });
        var end = function (e) {
            if (!drag) return;
            if (Math.abs(e.clientX - drag.x) < 3 && !e.shiftKey) sel = { a: sel.a, b: sel.a };
            drag = null;
            updateScope();
            draw();
        };
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
        canvas.addEventListener('wheel', function (e) {
            if (!edited) return;
            e.preventDefault();
            var r = canvas.getBoundingClientRect();
            if (e.ctrlKey || e.metaKey) {
                zoomAt(Math.exp(e.deltaY * 0.01), e.clientX - r.left);
            } else {
                var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
                view.t0 += d * view.spp;
                clampView();
                draw();
            }
        }, { passive: false });
        canvas.addEventListener('keydown', function (e) {
            if (!edited) return;
            var key = e.key.toLowerCase();
            if (key === ' ') { e.preventDefault(); if (player.node) stop(); else play(player.which); }
            else if (key === 'a' || key === 'b') { e.preventDefault(); play(key); }
            else if (key === 'escape') { sel = null; updateScope(); draw(); }
            else if (key === '+' || key === '=') zoomAt(0.5, width() / 2);
            else if (key === '-') zoomAt(2, width() / 2);
        });
        window.addEventListener('resize', function () { clampView(); draw(); });

        var view_ = $('se-view');
        view_.addEventListener('dragover', function (e) { e.preventDefault(); view_.classList.add('dragging'); });
        view_.addEventListener('dragleave', function () { view_.classList.remove('dragging'); });
        view_.addEventListener('drop', function (e) {
            e.preventDefault();
            view_.classList.remove('dragging');
            var f = e.dataTransfer.files && e.dataTransfer.files[0];
            if (f) readFile(f);
        });
    }

    // ------------------------------------------------------------------ playback

    function audioBuffer(trace) {
        var b = bufferCache.get(trace.data);
        if (b) return b;
        b = player.ctx.createBuffer(1, Math.max(1, trace.data.length), trace.rate);
        b.copyToChannel(trace.data, 0);
        bufferCache.set(trace.data, b);
        return b;
    }

    function position() {
        if (!player.node) return player.from;
        var p = player.ctx.currentTime - player.startedAt;
        var len = player.to - player.from;
        if (player.loop && len > 0) p %= len;
        return Math.min(player.to, player.from + p);
    }

    function play(which, at) {
        if (!edited) return;
        var trace = which === 'b' ? tia : edited;
        if (!trace) { toast(which === 'b' ? 'There is no conversion to play yet.' : 'Open some audio first.'); return; }
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { toast('This browser cannot play audio from the page.'); return; }
        if (!player.ctx) player.ctx = new AC();
        if (player.ctx.state === 'suspended') player.ctx.resume();
        var from = 0, to = total();
        if (sel) {
            var a = Math.min(sel.a, sel.b), b = Math.max(sel.a, sel.b);
            if (b > a) { from = a; to = b; } else from = a;
        }
        var start = at !== undefined ? at : from;
        if (start >= to) start = from;
        if (emu.listening) stopEmulator();
        halt();
        var node = player.ctx.createBufferSource();
        node.buffer = audioBuffer(trace);
        node.connect(player.ctx.destination);
        player.loop = $('se-loop').checked;
        if (player.loop) {
            node.loop = true;
            node.loopStart = from;
            node.loopEnd = to;
            node.start(0, start);
        } else {
            node.start(0, start, Math.max(0, to - start));
        }
        player.node = node;
        player.which = which;
        player.from = from;
        player.to = to;
        player.startedAt = player.ctx.currentTime - (start - from);
        node.onended = function () { if (player.node === node) stop(); };
        $('se-play-a').classList.toggle('playing', which === 'a');
        $('se-play-b').classList.toggle('playing', which === 'b');
        tick();
    }

    // A and B swap at the same place
    function toggleTo(which) {
        if (player.node) play(which, position()); else play(which);
    }

    function halt() {
        if (player.node) {
            var n = player.node;
            player.node = null;
            try { n.stop(); } catch (e) { /* already stopped */ }
            n.disconnect();
        }
        cancelAnimationFrame(player.raf);
    }

    function stop() {
        halt();
        $('se-play-a').classList.remove('playing');
        $('se-play-b').classList.remove('playing');
        draw();
    }

    function tick() {
        cancelAnimationFrame(player.raf);
        if (!player.node) return;
        var p = position(), w = width();
        if (p < view.t0 || p > view.t0 + w * view.spp) { view.t0 = p - w * view.spp * 0.1; clampView(); }
        draw();
        player.raf = requestAnimationFrame(tick);
    }

    // ------------------------------------------------------------------ Stellerator

    function emuReport(text, ok) {
        var el = $('se-report');
        el.textContent = text;
        el.classList.toggle('ok', ok === true);
        el.classList.toggle('bad', ok === false);
    }

    function emuStatus(text) { $('se-emu-status').textContent = text || ''; }

    function loadScript(src) {
        return new Promise(function (resolve, reject) {
            var script = document.createElement('script');
            script.src = src;
            script.onload = resolve;
            script.onerror = function () { reject(new Error('could not load ' + src)); };
            document.body.appendChild(script);
        });
    }

    // Stellerator, and the player template, on first use
    function loadEmulator() {
        if (emu.loading) return emu.loading;
        emuStatus('loading…');
        emu.loading = (window.TiamatGate ? TiamatGate.ready : Promise.resolve()).then(function () {
            return Promise.all([
                typeof $6502 !== 'undefined' && $6502.Stellerator ? null : loadScript('js/stellerator-embedded.js'),
                loadTemplate(conv ? S.playerFor(conv.params) : S.PLAYERS.pcm)
            ]);
        }).then(function () {
            if (typeof $6502 === 'undefined' || !$6502.Stellerator) throw new Error('Stellerator did not load');
            if (!window.TiaCapture) throw new Error('tia-capture.js did not load');
            var St = $6502.Stellerator;
            var canvas = $('se-emu-canvas');
            emu.stellerator = new St(canvas, 'js/stellerator.js', {
                gamma: 1,
                scalingMode: St.ScalingMode.qis,
                tvEmulation: St.TvEmulation.none,
                phosphorLevel: 0.5,
                scanlineLevel: 0,
                keyboardTarget: canvas,
                paddleViaMouse: false,
                enableTouch: false,
                fullscreenViaKeyboard: false,
                pauseViaKeyboard: false
            });
            emu.capture = TiaCapture.attach(emu.stellerator);
            emuStatus('');
        }).catch(function (e) {
            emu.loading = null;
            emuStatus('');
            throw e;
        });
        return emu.loading;
    }

    // a player template by name (samplay, samcodec, samsynth, sammix); with no name, the one the conversion needs
    function loadTemplate(name) {
        name = name || (conv ? S.playerFor(conv.params) : S.PLAYERS.pcm);
        if (emu.templates[name]) return Promise.resolve(emu.templates[name]);
        if (emu.templateLoading[name]) return emu.templateLoading[name];
        emu.templateLoading[name] = Promise.resolve().then(function () {
            return fetch('roms/' + name + '_NTSC.a26');
        }).then(function (r) {
            if (!r.ok) throw new Error('the player ROM is missing (' + r.status + ')');
            return r.arrayBuffer();
        }).then(function (b) {
            var t = new Uint8Array(b);
            S.parsePlayer(t);
            emu.templates[name] = t;
            emu.templateLoading[name] = null;
            return t;
        }).catch(function (e) {
            emu.templateLoading[name] = null;
            throw e;
        });
        return emu.templateLoading[name];
    }

    function template() { return conv ? emu.templates[S.playerFor(conv.params)] : null; }

    // the conversion in the player, or null with the reason in the cart line
    function build(options) {
        if (!conv || !template()) return null;
        return S.buildRom(conv, template(), Object.assign({ cart: $('se-cart').value }, options || {}));
    }

    function updateCartFit() {
        var el = $('se-cart-fit');
        el.classList.remove('over');
        if (!conv) { el.textContent = ''; return; }
        if (!template()) {
            loadTemplate().then(updateCartFit, function () { el.textContent = 'The player ROM is not on this site.'; });
            return;
        }
        try {
            var b = build();
            el.textContent = b.cart + ': ' + b.data.toLocaleString('en-US') + ' of ' + b.capacity.toLocaleString('en-US') +
                ' data bytes, ' + Math.round(b.use * 100) + '%; kernel ' + b.kernel;
        } catch (e) {
            el.textContent = e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.';
            el.classList.add('over');
        }
    }

    function tvMode(St) { return conv.params.tv === 'pal' ? St.TvMode.pal : St.TvMode.ntsc; }

    function runConfig(built) {
        var St = $6502.Stellerator;
        return {
            controllerPort0: St.ControllerType.joystick,
            controllerPort1: St.ControllerType.joystick,
            cartridgeType: built.cartridgeType
        };
    }

    function check() {
        if (!conv) { toast('Convert something first.'); return; }
        if (emu.busy) return;
        stop();
        emu.busy = true;
        var c = conv;
        emuReport('Running the player in Stellerator…');
        loadEmulator().then(function () { return loadTemplate(); }).then(function () {
            if (c !== conv) throw new Error('the conversion changed');
            var built = build({ marker: true });
            var St = $6502.Stellerator;
            emu.listening = false;
            return TiaCapture.captureRom(emu.stellerator, emu.capture, built.rom, {
                samples: S.captureLength(c, built), tvMode: tvMode(St), config: runConfig(built)
            }).then(function (result) {
                if (c !== conv) return;
                var r = S.analyzeCapture(result.samples, c, built);
                capRaw = { rate: result.sampleRate, data: result.samples };
                if (r.start >= 0 && r.start + r.length <= result.samples.length) {
                    var seg = result.samples.slice(r.start, r.start + r.length);
                    var m = c.map, k = 1 / (m.half * m.scale);
                    for (var i = 0; i < seg.length; i++) seg[i] = (seg[i] - m.center) * k;
                    cap = { rate: result.sampleRate, data: seg };
                    $('se-show-c-label').hidden = false;
                }
                var lines = r.report.slice();
                lines.unshift(built.cart + ' cart, kernel ' + built.kernel + ', ' + built.data + ' data bytes. Captured ' +
                    result.samples.length + ' samples at ' + hz(result.sampleRate) + '.');
                if (cap && c.kind !== 'synth' && c.kind !== 'mixed') {
                    var cmp = S.compareToSource(cap, edited, c);
                    lines.push('Against the edited source (A), both below ' + (cmp.band / 1000).toFixed(1) + ' kHz: ' +
                        dbText(cmp.snr) + ' SNR, level ' + (20 * Math.log10(cmp.gain || 1e-9)).toFixed(1) + ' dB.');
                }
                emuReport(lines.join('\n'), r.ok);
                draw();
            });
        }).catch(function (e) {
            emuReport('Could not run it: ' + (e && e.message || e) + '.', false);
        }).then(function () { emu.busy = false; });
    }

    function listen() {
        if (!conv) { toast('Convert something first.'); return; }
        if (emu.busy) return;
        stop();
        emu.busy = true;
        loadEmulator().then(function () { return loadTemplate(); }).then(function () {
            var built = build({ marker: false, loop: true });
            var St = $6502.Stellerator;
            return emu.stellerator.stop().then(function () {
                return emu.stellerator.run(built.rom, tvMode(St), runConfig(built));
            }).then(function (state) {
                if (state === St.State.error) throw emu.stellerator.lastError() || new Error('the emulator stopped');
                emu.listening = true;
                emuStatus('playing, looped');
            });
        }).catch(function (e) {
            emuReport('Could not run it: ' + (e && e.message || e) + '.', false);
        }).then(function () { emu.busy = false; });
    }

    function stopEmulator() {
        if (!emu.stellerator) return;
        emu.listening = false;
        emuStatus('');
        emu.stellerator.stop();
    }

    function downloadRom() {
        if (!conv) { toast('Convert something first.'); return; }
        loadTemplate().then(function () {
            var built = build({ marker: false, loop: true });
            download(built.rom, stem() + '_' + built.cart + '.a26');
        }).catch(function (e) { toast('Could not build the ROM: ' + e.message + '.'); });
    }

    // ------------------------------------------------------------------ loading

    function readFile(file) {
        if (/\.zip$/i.test(file.name)) {
            file.arrayBuffer().then(function (b) { importProject(new Uint8Array(b)); });
            return;
        }
        file.arrayBuffer().then(function (b) {
            return loadAudio(new Uint8Array(b), file.name, { kind: 'file' });
        }, function () { toast('Could not read ' + file.name + '.'); });
    }

    function loadUrl(url) {
        url = url.trim();
        if (!url) return;
        if (/^http:/i.test(url) && location.protocol === 'https:') {
            toast('This page can\'t load http: links, only https:. Download the file and drop it here.');
            return;
        }
        var name = decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || 'audio');
        fetch(url).then(function (r) {
            if (!r.ok) throw new Error('the server answered ' + r.status);
            return r.arrayBuffer();
        }).then(function (b) {
            return loadAudio(new Uint8Array(b), name, { kind: 'url', url: url });
        }).catch(function (e) {
            if (e instanceof TypeError) {
                toast('That site doesn\'t let other pages read its files. Download it and drop it here.');
            } else {
                toast('Could not load it: ' + e.message + '.');
            }
        });
    }

    function sweep() {
        var rate = 44100, n = rate, d = new Float32Array(n);
        var f0 = 100, f1 = 5000, k = (f1 - f0) / 1;
        for (var i = 0; i < n; i++) {
            var t = i / rate;
            d[i] = 0.8 * Math.sin(2 * Math.PI * (f0 * t + k * t * t / 2));
        }
        loadAudio(S.wav(d, rate, 16), 'Test sweep.wav', { kind: 'generated' });
    }

    // ------------------------------------------------------------------ wiring

    function bind() {
        $('se-open').addEventListener('click', function () { $('se-file').click(); });
        $('se-file').addEventListener('change', function () {
            var f = this.files[0];
            this.value = '';
            if (f) readFile(f);
        });
        $('se-url-form').addEventListener('submit', function (e) { e.preventDefault(); loadUrl($('se-url').value); });
        $('se-sweep').addEventListener('click', sweep);
        $('se-project').addEventListener('change', function () { if (this.value) openProject(this.value); });
        $('se-project-rename').addEventListener('click', renameProject);
        $('se-project-delete').addEventListener('click', deleteProject);
        $('se-export').addEventListener('click', exportProject);
        $('se-clip').addEventListener('change', function () { if (this.value) openClip(this.value); });
        $('se-clip-new').addEventListener('click', newClip);
        $('se-clip-rename').addEventListener('click', renameClip);
        $('se-clip-delete').addEventListener('click', deleteClip);
        $('se-import').addEventListener('click', function () { $('se-zip').click(); });
        $('se-zip').addEventListener('change', function () {
            var f = this.files[0];
            this.value = '';
            if (f) f.arrayBuffer().then(function (b) { importProject(new Uint8Array(b)); });
        });

        document.querySelectorAll('#sample-editor [data-edit]').forEach(function (b) {
            b.addEventListener('click', function () { doEdit(b.getAttribute('data-edit')); });
        });
        $('se-undo').addEventListener('click', undo);
        $('se-separate').addEventListener('click', separate);
        // the overlap is the model's alone
        var showOverlap = function () { $('se-separate-overlap').hidden = !isModel($('se-separate-method').value); };
        $('se-separate-method').addEventListener('change', showOverlap);
        showOverlap();
        $('se-clear-edits').addEventListener('click', clearEdits);
        $('se-dl-source').addEventListener('click', function () {
            if (!edited) { toast('Open some audio first.'); return; }
            download(S.wav(edited.data, edited.rate, 16), stem() + '_edited.wav', 'audio/wav');
        });

        document.querySelectorAll('#se-params [data-param]').forEach(function (el) {
            el.addEventListener('change', onParamChange);
        });
        $('se-keep').addEventListener('click', keep);
        $('se-dl-bin').addEventListener('click', function () { if (conv) download(conv.bytes, stem() + '.bin'); });
        $('se-dl-inc').addEventListener('click', function () {
            if (conv) download(S.asmInclude(conv, { label: 'Sample' }), stem() + '.inc', 'text/plain');
        });
        $('se-dl-tia').addEventListener('click', function () {
            if (!conv) return;
            var r = S.render(conv);
            download(S.wav(r.data, r.rate, 32), stem() + '_tia.wav', 'audio/wav');
        });

        $('se-check').addEventListener('click', check);
        $('se-listen').addEventListener('click', listen);
        $('se-emu-stop').addEventListener('click', stopEmulator);
        $('se-dl-rom').addEventListener('click', downloadRom);
        $('se-dl-capture').addEventListener('click', function () {
            if (!capRaw) { toast('Check it in Stellerator first.'); return; }
            download(S.wav(capRaw.data, capRaw.rate, 32), stem() + '_stellerator.wav', 'audio/wav');
        });
        $('se-cart').addEventListener('change', function () { updateCartFit(); cap = capRaw = null; $('se-show-c-label').hidden = true; emuReport(''); draw(); });
        $('se-show-c').addEventListener('change', draw);
        $('se-play-a').addEventListener('click', function () { toggleTo('a'); });
        $('se-play-b').addEventListener('click', function () { toggleTo('b'); });
        $('se-stop').addEventListener('click', stop);
        ['se-show-a', 'se-show-b', 'se-show-d'].forEach(function (id) { $(id).addEventListener('change', draw); });
        $('se-zoom-in').addEventListener('click', function () { zoomAt(0.5, width() / 2); });
        $('se-zoom-out').addEventListener('click', function () { zoomAt(2, width() / 2); });
        $('se-zoom-fit').addEventListener('click', fit);
        $('se-zoom-sel').addEventListener('click', zoomToSelection);
        bindView();
    }

    function start() {
        bind();
        writeUi(UI_DEFAULTS);
        renderEdits();
        renderMetrics();
        renderCards();
        draw();
        openIdb().then(idbStore, function () { return memoryStore(); }).then(function (s) {
            store = s;
            showStorage();
            return refreshList();
        }).then(function (list) {
            // the clip last open (a migrated workspace's clip keeps its id), else the latest project
            var last = null;
            try { last = localStorage.getItem(LAST_KEY); } catch (e) { /* none */ }
            return (last ? store.get('clips', last) : Promise.resolve(null)).then(function (c) {
                if (c) return openClip(c.id);
                if (list.length) return openProject(list[0].id);
            });
        }).catch(function (e) { toast('The sample editor could not start: ' + e.message); });
    }

    start();
}());

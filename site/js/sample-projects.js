// sample-projects.js - the sample editor's records: projects, their sources and clips (plans/tia_sample_editor_plan.md,
// section 13)
//
// A project is one recording, stored once. Its sources are audio: the original, and (later) parts made from it,
// each with the blob key of its mono samples. A clip is a name, a source, an edit list and the conversion settings;
// kept conversions belong to a clip. Version 1 of the editor's database had one workspace per recording, which
// migrate() turns into a project of one source and one clip, both with the workspace's id, so its blob keys, its
// conversions and the last-open setting stay as they are.
//
// One dependency-free script for the browser (window.TiaProjects) and node (require); no storage here, only the
// records, so node can test them.
//
//   newProject(id, name, now, original, rate, length)   a project with its original as the one source
//   newClip(id, project, source, name, now, edits, params)
//   pcmKey(projectId, sourceId), originalKey(projectId)  blob keys
//   migrate(workspaces, conversions)       version 1 records -> { projects, clips, conversions }
//   exportMeta(project, clips, conversions, converter)   project.json for a zip
//   importMeta(meta)                       a zip's metadata (version 1 or 2) -> { project, clips, conversions,
//                                          originalFile, sourceFiles }

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.TiaProjects = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var FORMAT = 'tiamat-sample-project', FORMAT_VERSION = 2;
    var V1_FORMAT = 'tiamat-sample-workspace';

    function copy(x) { return JSON.parse(JSON.stringify(x)); }

    // The original file's blob, and a source's samples: the original's key is version 1's, so a migrated
    // workspace's audio stays where it is
    function originalKey(projectId) { return projectId + '/original'; }
    function pcmKey(projectId, sourceId) {
        return sourceId === 'original' ? projectId + '/pcm' : projectId + '/' + sourceId + '/pcm';
    }

    // original: { kind ('file', 'url', 'generated'), name, url, bytes, how }
    function newProject(id, name, now, original, rate, length) {
        return {
            id: id, name: name, created: now, modified: now,
            original: { kind: original.kind, name: original.name || name, url: original.url || null,
                bytes: original.bytes || 0, how: original.how || '' },
            sources: [{ id: 'original', name: 'Original', kind: 'original', rate: rate, length: length, pcm: pcmKey(id, 'original') }],
            lastClip: null
        };
    }

    function newClip(id, project, source, name, now, edits, params) {
        return {
            id: id, project: project.id, source: source || 'original', name: name, created: now, modified: now,
            edits: copy(edits || []), params: copy(params || {})
        };
    }

    function sourceOf(project, id) {
        return project.sources.filter(function (s) { return s.id === id; })[0] || null;
    }

    // Version 1 workspaces and conversions to version 2's projects, clips and conversions
    function migrate(workspaces, conversions) {
        var projects = [], clips = [];
        (workspaces || []).forEach(function (w) {
            var src = w.source || {};
            var p = newProject(w.id, w.name, w.created || Date.now(),
                { kind: src.kind, name: src.name, url: src.url, bytes: src.bytes, how: src.how }, src.rate, src.length);
            p.modified = w.modified || p.created;
            p.lastClip = w.id;
            projects.push(p);
            var c = newClip(w.id, p, 'original', w.name, p.created, w.edits, w.params);
            c.modified = p.modified;
            clips.push(c);
        });
        var convs = (conversions || []).map(function (c) {
            var out = Object.assign({}, c);
            if (out.clip === undefined) out.clip = out.ws;
            delete out.ws;
            return out;
        });
        return { projects: projects, clips: clips, conversions: convs };
    }

    // A project's zip: project.json (this), the original file under original/, each made source's samples under
    // sources/<id>.wav, each kept conversion's bytes under conv/<id>.bin
    function exportMeta(project, clips, conversions, converter) {
        return {
            format: FORMAT, formatVersion: FORMAT_VERSION, converter: converter,
            project: copy(project),
            clips: copy(clips),
            conversions: conversions.map(function (c) {
                var out = Object.assign({}, c);
                delete out.data;
                return copy(out);
            })
        };
    }

    // A zip's metadata, either version, as one project: the files it names are originalFile and sourceFiles
    // ({ source id: path }); a version 1 workspace becomes a project of one clip
    function importMeta(meta) {
        if (meta && meta.format === FORMAT) {
            var p = meta.project;
            if (!p || !p.sources || !sourceOf(p, 'original')) throw new Error('its project has no original');
            var files = {};
            p.sources.forEach(function (s) { if (s.id !== 'original') files[s.id] = 'sources/' + s.id + '.wav'; });
            return { project: copy(p), clips: copy(meta.clips || []), conversions: copy(meta.conversions || []),
                originalFile: 'original/' + p.original.name, sourceFiles: files };
        }
        if (meta && meta.format === V1_FORMAT) {
            var w = meta.workspace;
            if (!w || !w.source) throw new Error('its workspace has no source');
            var m = migrate([w], (meta.conversions || []).map(function (c) { return Object.assign({}, c, { ws: w.id }); }));
            return { project: m.projects[0], clips: m.clips, conversions: m.conversions,
                originalFile: 'original/' + w.source.name, sourceFiles: {} };
        }
        throw new Error('it is not a sample editor project');
    }

    return {
        FORMAT: FORMAT,
        FORMAT_VERSION: FORMAT_VERSION,
        originalKey: originalKey,
        pcmKey: pcmKey,
        newProject: newProject,
        newClip: newClip,
        sourceOf: sourceOf,
        migrate: migrate,
        exportMeta: exportMeta,
        importMeta: importMeta
    };
}));

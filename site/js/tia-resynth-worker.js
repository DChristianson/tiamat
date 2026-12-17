// tia-resynth-worker.js - runs TiaResynth.resynthesize off the page's thread, for the sample editor
//
// Message in:  { id, source: { rate, data: Float32Array }, params }
// Messages out: { id, progress: 0..1 } as it goes, then { id, conv } or { id, error }
//
// The page cancels a job by terminating the worker (a new one starts with the next job), so the library
// of rendered settings, cached here, lasts only as long as no job is cancelled.

/* global importScripts, TiaResynth */
importScripts('tia-sample.js', 'tia-resynth.js');

self.onmessage = function (event) {
    var job = event.data, last = -1;
    try {
        var conv = TiaResynth.resynthesize(job.source, job.params, function (f) {
            var pct = Math.floor(f * 100);
            if (pct !== last) { last = pct; self.postMessage({ id: job.id, progress: f }); }
        });
        self.postMessage({ id: job.id, conv: conv }, [conv.bytes.buffer]);
    } catch (e) {
        self.postMessage({ id: job.id, error: e && e.message ? e.message : String(e) });
    }
};

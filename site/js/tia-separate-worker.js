// tia-separate-worker.js - runs TiaSeparate off the page's thread, for the sample editor
//
// Message in:  { id, source: { rate, data: Float32Array }, params }
// Messages out: { id, progress: 0..1 } as it goes, then { id, sustained, hits, params } or { id, error }

/* global importScripts, TiaSeparate */
importScripts('tia-separate.js');

self.onmessage = function (event) {
    var job = event.data, last = -1;
    try {
        var r = TiaSeparate.hpss(job.source, job.params, function (f) {
            var pct = Math.floor(f * 100);
            if (pct !== last) { last = pct; self.postMessage({ id: job.id, progress: f }); }
        });
        self.postMessage({ id: job.id, sustained: r.sustained, hits: r.hits, params: r.params },
            [r.sustained.data.buffer, r.hits.data.buffer]);
    } catch (e) {
        self.postMessage({ id: job.id, error: e && e.message ? e.message : String(e) });
    }
};

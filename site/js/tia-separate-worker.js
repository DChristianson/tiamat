// tia-separate-worker.js - runs TiaSeparate off the page's thread, for the sample editor
//
// Message in:  { id, source: { rate, data: Float32Array }, params }
// Messages out: { id, progress: 0..1 } as it goes, then { id, parts: [[name, { rate, data }], ...], params } or
// { id, error }; params.method picks HPSS ('hpss') or REPET ('repet')

/* global importScripts, TiaSeparate */
importScripts('tia-separate.js');

self.onmessage = function (event) {
    var job = event.data, last = -1;
    try {
        var r = TiaSeparate.separate(job.source, job.params, function (f) {
            var pct = Math.floor(f * 100);
            if (pct !== last) { last = pct; self.postMessage({ id: job.id, progress: f }); }
        });
        self.postMessage({ id: job.id, parts: r.parts, params: r.params }, r.parts.map(function (x) { return x[1].data.buffer; }));
    } catch (e) {
        self.postMessage({ id: job.id, error: e && e.message ? e.message : String(e) });
    }
};

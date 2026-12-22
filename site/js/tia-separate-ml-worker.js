// tia-separate-ml-worker.js - separates drums from the rest, or four stems, with SCNet, off the page's thread, for the sample editor
//
// The network runs in onnxruntime-web's WebAssembly build (js/onnx/, MIT, Microsoft), the model is
// models/scnet.int8.onnx (SCNet by its authors, starrytong/SCNet, MIT; export by audiojs): `make site` puts both there
// (onnx.mk pins them). Everything around the network is tia-separate-ml.js. The runtime and the model load with the first
// job and stay for the next.
//
// Message in:  { id, source: { rate, data: Float32Array }, stems, overlap }: stems true for four parts (drums, bass,
//              vocals, other: the four add back), else two (drums, rest); overlap 4 (the standard), 2 or 1 (faster:
//              TiaSeparateML.demix)
// Messages out: { id, loading: 0..1 } while the model downloads, { id, progress: 0..1 } as the segments go, then
//               { id, parts: [['drums', { rate, data }], ['rest', ...]] (or the four), params } or { id, error }

/* global importScripts, ort, TiaSeparateML */
importScripts('tia-sample.js', 'tia-separate-ml.js', 'onnx/ort.wasm.min.js');

var session = null;
var MODEL_URL = new URL('../models/scnet.int8.onnx', self.location.href).href;

function load(report) {
    if (session) return Promise.resolve(session);
    ort.env.wasm.wasmPaths = new URL('onnx/', self.location.href).href;
    // threads need a cross-origin-isolated page, which GitHub Pages can't make (no COOP/COEP headers)
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, (self.navigator && self.navigator.hardwareConcurrency) || 1) : 1;
    return fetch(MODEL_URL).then(function (r) {
        if (!r.ok) throw new Error('the model is missing (' + r.status + '): make site downloads it');
        var total = Number(r.headers.get('content-length')) || 0;
        if (!r.body || !total) return r.arrayBuffer();
        // the download's progress
        var reader = r.body.getReader(), buf = new Uint8Array(total), got = 0;
        var pump = function () {
            return reader.read().then(function (c) {
                if (c.done) return buf.buffer;
                buf.set(c.value, got);
                got += c.value.length;
                report(got / total);
                return pump();
            });
        };
        return pump();
    }).then(function (model) {
        return ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    }).then(function (s) {
        session = s;
        return s;
    });
}

self.onmessage = function (event) {
    var job = event.data, last = -1;
    load(function (f) { self.postMessage({ id: job.id, loading: f }); }).then(function (s) {
        var K = TiaSeparateML.SCNET;
        var run = function (input) {
            var feeds = {};
            feeds[K.input] = new ort.Tensor('float32', input, [1, 4, K.bins, K.frames]);
            return s.run(feeds).then(function (out) { return out[K.output].data; });
        };
        return TiaSeparateML.demix(job.source, run, function (f) {
            var pct = Math.floor(f * 100);
            if (pct !== last) { last = pct; self.postMessage({ id: job.id, progress: f }); }
        }, { overlap: job.overlap || 4 });
    }).then(function (r) {
        var parts = job.stems ? ['drums', 'bass', 'vocals', 'other'].map(function (k) { return [k, r.stems[k]]; })
            : [['drums', r.drums], ['rest', r.rest]];
        self.postMessage({ id: job.id, parts: parts,
            params: { method: job.stems ? 'scnet4' : 'scnet', model: 'scnet.int8.onnx', overlap: r.overlap, segments: r.segments } },
            parts.map(function (x) { return x[1].data.buffer; }));
    }).catch(function (e) {
        self.postMessage({ id: job.id, error: e && e.message ? e.message : String(e) });
    });
};

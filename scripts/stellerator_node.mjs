// Runs a 2600 ROM in Stellerator's emulation worker (js/stellerator.js, 6502.ts, vendored) under node,
// with no browser, and captures its raw audio: the TIA samples the web page gets from
// getPCMChannel(), two per scanline (31,440 Hz NTSC).
//
//   import { captureAudio } from './stellerator_node.mjs';
//   const { samples, sampleRate } = await captureAudio({ rom: bytes, samples: 70000 });
//
// The worker is loaded into a vm context that stands in for a web worker: its postMessage comes
// here, and its onmessage is called with our messages. They follow worker-rpc's protocol (type 0 a
// signal, 1 an RPC, 2 an RPC's answer) and the message names in 6502.ts's
// src/web/stella/service/worker/messages.ts. The emulator runs with its rate limit off, as fast as it
// can. The config is the one Stellerator.run() builds (cycle-accurate CPU, PCM audio), so a capture
// here matches one taken in the page.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_WORKER = path.join(ROOT, 'js/stellerator.js');

const TV_MODE = { ntsc: 0, pal: 1, secam: 2 };
const CPU_TYPE = { cycle: 0, instruction: 1 }; // stateMachine, batchedAccess

export async function captureAudio({ rom, samples, tvMode = 'ntsc', cpu = 'cycle', cartridgeType, worker = DEFAULT_WORKER,
    timeoutMs = 60000 }) {
    const pending = new Map();
    const signals = {};
    let nextTransaction = 0;
    let workerError = null;

    const context = {
        console, setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, clearImmediate,
        performance, Promise
    };
    context.self = context;
    context.globalThis = context;
    context.postMessage = (message) => {
        if (message.type === 2) {
            const transaction = pending.get(message.transactionId);
            if (transaction) {
                pending.delete(message.transactionId);
                if (message.id === 'resolve_transaction') transaction.resolve(message.payload);
                else transaction.reject(new Error(String(message.payload)));
            } else if (message.id === 'error') {
                workerError = new Error('worker: ' + message.payload);
            }
        } else if (message.type === 0 && signals[message.id]) {
            signals[message.id](message.payload);
        }
    };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(worker, 'utf8'), context, { filename: worker });

    const send = (message) => context.onmessage({ data: message });
    const rpc = (id, payload) => new Promise((resolve, reject) => {
        const transactionId = nextTransaction++;
        pending.set(transactionId, { resolve, reject });
        send({ type: 1, transactionId, id, payload });
    });
    const signal = (id, payload) => send({ type: 0, id, payload });

    const chunks = [];
    let total = 0;
    let finish;
    const finished = new Promise((resolve) => { finish = resolve; });
    signals['audio/pcm/newFrame/0'] = ({ id, buffer }) => {
        const frame = new Float32Array(buffer);
        if (total < samples) {
            chunks.push(frame.slice());
            total += frame.length;
            if (total >= samples) finish();
        }
        signal('audio/pcm/returnFrame/0', { id, buffer });
    };
    signals['video/newFrame'] = ({ id, buffer }) => signal('video/returnSurface', { id, buffer });
    signals['emulation/error'] = (message) => { workerError = new Error('emulation: ' + message); finish(); };

    const config = {
        tvMode: TV_MODE[tvMode], enableAudio: true, randomSeed: -1, emulatePaddles: true, frameStart: -1,
        pcmAudio: true, cpuType: CPU_TYPE[cpu], controllerPort0: 0, controllerPort1: 0
    };
    // cartridgeType is one of 6502.ts's CartridgeType names ('vanilla_4k', 'bankswitch_8k_F8', ...); left
    // out, the emulator detects it from the ROM
    const started = await rpc('emulation/start', { buffer: Array.from(rom), config, cartridgeType });
    if (started !== 'paused') throw new Error('the emulator did not start (state ' + started + ')');
    const { sampleRate } = await rpc('audio/pcm/getParameters/0');
    await rpc('emulation/setRateLimit', false);
    await rpc('emulation/resume');

    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('no audio after ' + timeoutMs + ' ms')), timeoutMs);
    });
    try {
        await Promise.race([finished, timeout]);
    } finally {
        clearTimeout(timer);
        await rpc('emulation/stop');
    }
    if (workerError) throw workerError;

    const out = new Float32Array(samples);
    let at = 0;
    for (const chunk of chunks) {
        const n = Math.min(chunk.length, samples - at);
        out.set(chunk.subarray(0, n), at);
        at += n;
    }
    return { samples: out, sampleRate };
}

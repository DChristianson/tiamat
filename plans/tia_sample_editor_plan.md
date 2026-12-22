# TIA sample editor (plan)

Status: steps 1 to 4 of section 8 are built:
- calibration: the ROM, the capture hook, its model and a headless test;
- the editor shell: the sample editor on the Tools page;
- the JS converter, with its tests;
- the emulator round trip: a player ROM that plays every conversion exactly as modeled in Stellerator;
- two writes a line on the sample points, for one channel.

Step 6, compressed PCM through pluggable codecs, is done: 2-bit ADPCM and 1-bit adaptive delta play in
their own player and are in the page. Step 7, resynthesis, is under way (section 12): its player, an exact
model of the TIA's tone generator, a first analysis and its spectral comparison are built and in the page;
finer pitch is next. This is a browser-based sample editor and
converter for the TIA sound chip (2600/7800): load and edit audio, convert it to something a TIA player
can play, play the conversion in Stellerator in the page, and compare the captured output with the
original. The research report this was saved from had an interactive scope (a waveform against its
TIA-quantized staircase, by write rate, channels and level table); its figures are in the tables below.

## Summary

Start with 4-bit PCM through AUDV at one write per scanline (15.7 kHz). The page plays conversions in
Stellerator (6502.ts), which reproduces this rate faithfully and lets the page read its raw TIA samples,
so the round trip from editor to emulator to captured waveform can be trusted. Build the converter as
plain JS, testable in node like `tiamat-abc.js`. Store workspaces in IndexedDB, not localStorage. The ELF
cart mainly makes the kernel flexible: the ARM streams, decodes and mixes, and the 6502 just stores.
Writing AUDV more than twice a line (PWM) only helps if the console's DAC follows AUDV between audio
ticks, which is unverified, and only desktop Stella or real hardware can show it.

Decisions so far (section 10): speech comes from dropped files only; the converter is JS; the emulator
is Stellerator; the carts are plain F8 (8K) and F6 (16K).

## 1. The tool is a pipeline, with each workspace keeping every stage

1. **Source**: file, URL or drop; decoded to Float32.
2. **Edit list**: trim, gain envelope, pitch, normalize: non-destructive.
3. **Converter**: resample to write instants, quantize to levels, pack.
4. **Player ROM**: generic player plus the conversion's bytes.
5. **Emulator**: Stellerator, in the page.
6. **Capture**: raw TIA samples at 31,440 Hz.
7. **Compare**: align, overlay, difference trace, SNR.

### Workspace schema (IndexedDB `tiamat-samples`)

This is the first version's schema, one recording per workspace. Section 13 replaces it with projects that
share a recording among several clips and the parts separated from it.

| Store | Key | Holds |
|---|---|---|
| workspaces | `id` | name, dates, source (kind, name, url or text, rate), ordered edit list, conversion ids |
| blobs | `<ws>/original` | original file bytes or Float32 PCM; rendered audio is a disposable cache |
| conversions | `id` | method, params, converter version, data ArrayBuffer, optional capture (Float32, emulator, rate) |

### Why IndexedDB, not localStorage

localStorage is a small synchronous key-value store of strings, about 5 MB per site. Audio would have to
be base64-encoded (a third larger), and every write blocks the page. IndexedDB is an asynchronous
database in the browser: it stores ArrayBuffers and Blobs as they are, holds object stores with keys and
indexes, does transactions, and its quota is a share of free disk, usually hundreds of MB or more. Both
stay in one browser on one device. localStorage is still fine for small settings such as the last-open
workspace.

### Why each stage is kept

The edit list makes undo a pop and re-rendering cheap. Recording the converter version with each
conversion lets old conversions be regenerated or flagged when the converter changes. Export a workspace
as one uncompressed zip (`workspace.json`, `original.wav`, `conv/*.bin`, captures), and each conversion
as `.bin`, an assembler include, or a playable ROM.

Browsers can evict storage, Safari after 7 days without a visit. Call `navigator.storage.persist()`,
show usage from `estimate()`, and keep the export button always visible.

## 2. Web stack: plain JS does it all; WebAssembly buys nothing yet

### Loading audio

`decodeAudioData` reads WAV, MP3 and FLAC in every browser; Vorbis fails in Safari. Try the decode and
show the browser's error rather than trusting `canPlayType`. It resamples to its context's rate, so
decode in an `OfflineAudioContext` at a known rate, or parse WAV yourself (about 60 lines, and it handles
8-bit and u-law cleanly).

URLs need CORS on the remote server. A refusal is a bare `TypeError: Failed to fetch`, indistinguishable
from a network error, and `http:` is blocked on the https site. Say: "That site doesn't let other pages
read its files. Download it and drop it here." GitHub raw files work.

**Do:** decode to Float32 at the native rate, then do the anti-alias filter and decimation in your own JS
windowed-sinc. Browsers resample differently and the spec only guarantees 8–96 kHz, so this keeps
conversions bit-identical across browsers and testable against goldens.

### Speech

`speechSynthesis` cannot be captured to a buffer: no output stream exists, and the workarounds are
fragile loopback hacks. Decided: no speech engine in the tool. Speech comes in as a dropped or loaded
file, recorded from any TTS or a voice. The engines below are kept for reference.

| Engine | Size | License | Fit |
|---|---|---|---|
| SAM (`sam-js`) | small, one file | none (abandonware) | Best: returns PCM, retro voice, matches 4-bit output |
| meSpeak / espeak-ng | JS + data files | GPL-3.0 | Intelligible; GPL clashes with an MIT site |
| Piper / VITS | MBs + 20–60 MB voices | MIT, espeak GPL | Overkill for 4 kHz–8 kHz, 4-bit audio |
| Kokoro-js | ~90 MB (q8) | Apache-2.0 | Overkill; needs a bundler |

### Microphone

Use `getUserMedia` with echo cancellation, noise suppression and auto gain off, captured through an
AudioWorklet. Avoid MediaRecorder, which is lossy.

### Waveform view

wavesurfer.js v7 (BSD-3, 30 kB UMD, regions and envelope plugins as separate files) vendors like abcjs,
but it is built around one media element per view. The defining view here is several traces on one
timeline (original, conversion, capture, difference) at sample-level zoom.

**Do:** write a canvas renderer, about 300–500 lines: a min/max peak pyramid per power-of-two zoom, a
polyline below one sample per pixel, and steps for TIA streams. Use wavesurfer plus regions only for a
throwaway prototype. peaks.js is LGPL with a Konva dependency.

### DSP for the edits

A 5-second clip at 31.4 kHz is about 160k samples. Gain envelopes, normalize, trim, sinc resampling,
biquads and error diffusion all take milliseconds in JS. Pitch shift is a varispeed resample (pitch and
length move together, as on a sampler); a small WSOLA is enough if time-preserving shift is wanted.
SoundTouch is LGPL and Rubber Band GPL.

WebAssembly only helps if the converter must be shared with the C code. `clang --target=wasm32
-nostdlib` plus `wasm-ld` avoids emscripten but adds Homebrew llvm and lld to `tools.mk` and CI; Apple's
clang probably lacks the wasm32 target *(unverified)*.

**Do:** a dependency-free `site/js/tia-sample.js` that runs in the browser and in node, with a
`make test-*` target against goldens, like the ABC translator.

### UX to borrow

Selection first, then effects apply to it (Audacity, ocenaudio). Live preview while dragging a
parameter. A/B buttons and an overlay with a level-matched toggle. A spectrogram toggle to show aliasing
at low TIA rates. Conversions as cards: method, rate, bytes, a bar of ROM use against 4K/8K/32K, play
and play-in-emulator. AudioMass shows a no-backend web editor works; its license is inconsistent, so
borrow patterns, not code. The existing 2600 converters (wav2ataripl, WaveTari) are command-line tools
with no preview: an emulator round trip is new.

## 3. TIA hardware: a 31.4 kHz audio clock, two 4-bit volumes, and a compressive mix

### Clocks

| | Line rate | Audio tick | CPU |
|---|--:|--:|--:|
| NTSC | 15,699.76 Hz | 31,399.5 Hz | 1,193,182 Hz |
| PAL | 15,556.55 Hz | 31,113 Hz | 1,182,298 Hz |
| 6502.ts NTSC | 15,720 Hz | 31,440 Hz | idealized |

There are two audio ticks per 76-cycle line, unevenly spaced (color clocks 9 and 81). The 7800 gives the
TIA the same 228 color clocks per line, so its audio rates match *(believed, not verified)*; Maria DMA
steals CPU time on visible lines.

### The volume DAC

AUDC = 0 forces the channel output high, so AUDV becomes a 4-bit DAC. Set AUDF = 0 with it so it settles
in a few ticks. AUDC 11 is documented as the same, but js7800 treats only 0 as constant: use 0. Only the
divider and the polynomial counters advance on the two ticks per line, so AUDF and AUDC changes are
picked up at most twice a line. AUDV is different: in Stella's model, and reportedly on hardware, it
drives the output DAC directly, so a change shows between ticks *(hardware unverified)*. 6502.ts reads it
only at the two ticks.

### The mix

Stella and 6502.ts use the same table, from Chris Brenner's measurements as optimized by Thomas Jentzsch:

```
out(v) = 2v / (30 + v),   v = AUDV0 + AUDV1  (0..30)
```

So two channels give 31 distinct levels, about 4.95 bits, and one channel alone reaches only 0.667 of
full scale. The bottom step (0.065) is about four times the top one (0.017). js7800 mixes linearly, so
its levels are wrong for two-channel tests.

### Waveforms: f = 31,399.5 / (D · (AUDF + 1))

| AUDC | Waveform | D | NTSC range (Hz) |
|---|---|--:|--:|
| 0, B | constant high (DAC) | — | — |
| 1 | 4-bit poly, buzzy | 15 | 2093–65.4 |
| 2, 3 | poly4 gated by div-31 / poly5 | 465 | 67.5–2.1 |
| 4, 5 | square | 2 | 15700–490.6 |
| 6, A | div-31 pulse | 31 | 1013–31.7 |
| 7, 9 | 5-bit poly | 31 | 1013–31.7 |
| 8 | 9-bit poly, white noise | 511 | 61.4–1.9 |
| C, D | square ÷3 | 6 | 5233–163.5 |
| E | div-31 pulse ÷3 | 93 | 337.6–10.5 |
| F | poly5 ÷3 | 93 | 337.6–10.5 |

### Divider glitch

An AUDF write only changes the compare value. If the new AUDF is below the running counter, the counter
runs to 31 and wraps: one long period of (32 − counter) + (AUDF + 1) ticks. This is what
`src/a26_demos/freqsync.s` tests, and why TIunA writes only on period boundaries.

### Analog path

The output is unipolar with a large DC level, then an RF modulator; no schematic values for the low-pass
or AC coupling were found. A line-in capture of a real console would settle it; without one, the
emulator capture is the reference.

## 4. Three ways to play a sample, each suited to different material

### A. 4-bit PCM through AUDV

Write samples to AUDV at a fixed rate. AUDV ignores the high nibble, so the low nibble of a packed byte
stores directly; the high one costs `lsr` ×4 or a 256-byte table. Prior art: SAM2600 synthesizes formant
speech into AUDV1 at 7,860 Hz with the display on; Tjoppen's Sound Coder fits about 70 s in 32 K with a
1-bit DPCM codec at about 3 kHz.

| Writes | Rate | Free cycles | Display | B/s, 4-bit | 4 K lasts | 32 K lasts |
|---|--:|--:|---|--:|--:|--:|
| 1 per frame | 60 Hz (PAL 50) | whole frame | yes | 30 | 136 s | 18 min |
| 1 per 8 lines (TIAMAT) | 1,962 Hz | ~590 | yes | 981 | 4.2 s | 33 s |
| 1 per 4 lines | 3,925 Hz | ~290 | easy | 1,962 | 2.1 s | 16.7 s |
| 1 per 2 lines | 7,850 Hz | ~140 | yes | 3,925 | 1.04 s | 8.3 s |
| 1 per line | 15,700 Hz | ~60 | tight | 7,850 | 0.52 s | 4.2 s |
| 2 per line | 31,400 Hz | ~25 | blank | 15,700 | 0.26 s | 2.1 s |
| ELF, ARM-fed | same rates | most of the line | yes | ARM side | — | — |

The two slow rates are what existing drivers already run at. At one write per frame, AUDV cannot carry a
waveform (anything above 30 Hz aliases), so it is a volume envelope over a tone or noise source: that is
Method C. At one write per 8 lines the band ends at about 980 Hz, so only bass, kicks and thuds survive,
and the held steps add a strong whine at 1,962 Hz and its multiples that no filter on the console
removes. That warble can be a sound of its own, and it costs nothing extra in TIAMAT's driver timing.

Two channels at AUDC 0 reach the 31 sums: write AUDV0 = ⌈v/2⌉ and AUDV1 = ⌊v/2⌋, about 6 cycles more per
sample and one byte per sample. Streaming beyond 4 K means F8/F6/F4 bank switching. DPC+ and CDFJ have a
digital audio mode where the 6502 only does `lda AMPLITUDE / sta AUDV0`. The ELF cart's `vcsWrite3`
(`src/a26_elf/vcsLib.h`) is a 3-cycle bus-stuffed store, so at the same 1–2 writes per line the 6502
spends almost nothing on audio, and the ARM can decode ADPCM, mix voices and resample in real time, with
data from the cart's much larger storage. Its 3-cycle writes could also reach about 25 per line, but that
only matters for PWM (Method B).

Quantization figures from the report's scope (a 220 Hz tone with two overtones, quantized without
dither): one channel gives 16 levels, two channels 31; ROM use is half a byte per sample for one channel
(nibbles), a byte per sample for two.

### B. PWM and noise shaping

This method rests on one assumption: that the console's output follows AUDV between the two audio ticks
of a line. If it does, toggling AUDV between neighboring levels faster than the ticks averages to
in-between levels. If the hardware only takes AUDV at the ticks, two writes per line is the ceiling and
this method is out. A first-order error-feedback quantizer gains about 30·log10(OSR) − 5.2 dB in band,
second order about 50·log10(OSR) − 12.9 dB. At ELF rates (390k writes/s, 8 kHz bandwidth, OSR ≈ 24)
that is +36 or +56 dB in theory, limited in practice by the nonlinear mix and the analog filter.

> **Limit:** out of scope for now. Only a line-in capture of a real console toggling AUDV mid-line can
> test the assumption, and Stellerator samples twice a line. Even then it is worthwhile only at 8 or more
> writes per line, so ELF or CDFJ, and neither browser emulator can show it. At 1–2 writes per line, use
> mild noise shaping that pushes error to 5–7 kHz, not sigma-delta.

### C. Frequency dithering (TIunA) and resynthesis

TIunA (`tiuna/main.asm`) services each channel every second line. It holds AUDF value N for N+1
services, exactly 4 divider periods, so every write lands on a period boundary, and an 8-bit fraction
accumulator chooses N or N+1. The mean period becomes `freq + 1 + frac/256` ticks.

Resynthesis treats a sample as frames of (AUDC, AUDF + frac, AUDV) per channel: track pitch (YIN),
loudness (RMS) and noisiness (spectral flatness) per TV frame, then search the TIA modes for the closest
spectrum. Channel 0 tracks pitch with a tonal mode, channel 1 adds shaped noise. About 3–4 bytes per
channel per frame, 360–480 B/s.

### Method by material

| Material | Best method | Why |
|---|---|---|
| Drums, percussion | Resynthesis with noise modes, or short PCM at 4–8 kHz | Noise plus an envelope is the TIA's own idiom, and very cheap |
| Tonal, monophonic | Resynthesis with TIunA pitch | In tune and tiny; timbre limited to TIA waveforms |
| Speech | Recorded speech as 4-bit PCM at 7.8 kHz, with its loud and quiet parts evened out first (dynamic-range compression) and its quantization hiss pushed up into the highs (noise shaping). Or speech synthesized on the console, as SAM2600 does | Vowels are recognized by formants: resonant peaks at a few hundred to a few thousand Hz. TIA tones can't make them, so tone resynthesis sounds like a robotic buzz. PCM keeps them, at about 3.9 KB per second. SAM2600 stores phonemes instead (about 30 bytes per second) and has the 6502 sum three formant oscillators, restarted at each pitch pulse, into AUDV at 7.8 kHz |
| Heavy distorted guitar | PCM at 7.8–15.7 kHz; or resynthesis with buzzy modes (1, 6/7, C) on the riff's root, a second channel a fifth up, TIunA to tune it | Distortion is already compressed and harmonic-rich, so it suits 4 bits well and masks quantization noise. The TIA's poly modes are distortion-like on their own. Palm-mute chugs are just a volume envelope |
| Scratching | A short PCM loop played by a variable-rate pointer (fractional step per line), so rate and direction come from the paddle or the data | Pitch sweeps continuously and fast. Baking a scratch into PCM works but wastes ROM; a rate-stepped loop is a few cycles more per write and makes live scratching possible. Resynthesis loses the timbre |
| Bitcrushing | Native: PCM at 3.9–7.8 kHz with the anti-alias filter turned off | The TIA is a bitcrusher already (4-bit, low rate, zero-order hold). Offer it in the editor as a preview effect that uses the real level table, and as a converter option to skip the low-pass for deliberate aliasing |
| High-speed percussion | A kit of short one-shot PCM hits triggered by a sequence; or noise modes with AUDV updated every line or two | Frame-rate resynthesis (16.7 ms) smears attacks. Each hit stored once and retriggered is far cheaper than a rendered loop. The player can update volume at 7.8–15.7 kHz, so envelopes stay sharp. A PCM channel can't also play tones, so keep the other channel for pitch |

## 5. The math: resample to the real write instants, quantize in the output domain, search the registers

### Converter pipeline for PCM

1. Mono, normalize, then compress or limit: the TIA has 4–5 bits of range.
2. Anti-alias low-pass at about 0.45·fs (windowed-sinc or Kaiser, 60+ dB stopband).
3. Resample to the player's actual write instants. Use 15,699.76 Hz lines for hardware and 15,720 Hz
   when validating in 6502.ts. If writes are uneven (two per line at cycles 3 and 41), compute each
   sample at its own instant: the error then disappears instead of becoming spurs at the line rate.
4. Optionally pre-emphasize for zero-order-hold droop: `H(f) = sinc(f/fs)`, −3.9 dB at fs/2.
5. Fit gain and offset so the signal sits mid-table, then quantize to the nearest reachable level (16 or
   31 entries of 2v/(30+v)), with error diffusion `e = x − L[q]`.
6. Pack nibbles or bytes for the player.

### Error budgets

```
quantization  SNR ≈ 6.02·bits + 1.76 dB   (4 bits ≈ 25.8 dB)
timing jitter SNR ≈ −20·log10(2π·f·σt)    (σt 2 µs at 3 kHz ≈ 28 dB)
```

Cycle-exact writes at a constant phase keep jitter below quantization noise.

### Comparing a capture with the original

1. Take the raw emulator samples (31,440 Hz) before Web Audio resampling, and resample them to the
   original's rate with a polyphase sinc.
2. Remove DC, then fit gain and offset (one channel) or invert 2v/(30+v) (two channels).
3. Align by FFT cross-correlation (GCC-PHAT is robust), with a parabolic fit at the peak for sub-sample
   accuracy. Correlate start and end windows: drift means a clock mismatch.
4. Report SNR, segmental SNR over 20–30 ms frames, log-spectral distance, and envelope correlation; for
   resynthesis, pitch error in cents. Optionally low-pass to 5–7 kHz first to approximate the console.

### PWM and noise shaping: error feedback onto the level table

Low-pass the source to the band B you want, then resample it to the write rate f_w, giving x[n]. Quantize
each value to the reachable levels L (16 or 31 entries of 2v/(30+v)) and feed the error forward:

```
u[n] = x[n] − e[n−1]                (1st order)
u[n] = x[n] − 2e[n−1] + e[n−2]      (2nd order)
q[n] = argmin_k |L[k] − u[n]|      write AUDV = q[n]
e[n] = L[q[n]] − u[n]
y[n] = x[n] + (1 − z⁻¹)^N e[n]     error is high-passed
```

The error spectrum is pushed above B by the noise transfer function (1 − z⁻¹)^N. With OSR = f_w / 2B and
step size Δ, the in-band noise power is about

```
σ² ≈ (Δ²/12) · π^(2N) / ((2N + 1) · OSR^(2N+1))
```

which gives the +30·log10(OSR) and +50·log10(OSR) dB figures above. Three practical details:

- **Steps are uneven.** Δ is 0.065 at the bottom and 0.017 at the top, so noise is worst on quiet
  passages. Keep x within L[1]..L[n−1], and clamp u, or a second-order loop can run away.
- **Writes are not evenly spaced.** If write i holds its value for w_i cycles, what counts is the
  time-weighted average. Carry the error in level × cycles: e_i = w_i·(L[q_i] − u_i), and divide by the
  next write's w.
- **Plain duty-cycle PWM** is the simplest version. Over M writes, k at level a+1 and M − k at level a
  average to L[a] + (k/M)·(L[a+1] − L[a]). That adds log2(M+1) bits, but it puts a carrier at f_w/M,
  which must sit above hearing (M ≤ 16 at 390k writes/s).

### Resynthesis: analysis, then a search over register settings

Cut the source into frames at the player's update rate (60 Hz, or every few lines), each with a Hann
window two frames long. For each frame, measure:

```
pitch (YIN)   d(τ) = Σ_j (x[j] − x[j+τ])²
              d′(τ) = d(τ) · τ / Σ_{k≤τ} d(k)
              τ* = first dip under 0.1, refined by a parabola
              f0 = fs / τ*      voiced if d′(τ*) < 0.1
loudness      r = √(mean x²)
noisiness     SF = exp(mean log P) / mean P    (P = power spectrum)
```

Turning a pitch into registers, for a mode with divisor D (table in section 3):

```
P     = 31,399.5 / (D · f0)        period in audio ticks
AUDF  = round(P) − 1               plain
n = ⌊P⌋,  frac = round(256·(P − n))  TIunA
error = 1200·log2(P / (AUDF + 1))  cents
```

Choosing the mode and volume is analysis by synthesis. There are only 16 × 32 = 512 (AUDC, AUDF) pairs,
so precompute each one's magnitude spectrum once from one period of the channel model; volume only
scales it by L[v]. For each frame, pick the pair and volume that minimize the log-mel distance

```
D = Σ_b ( log M_target[b] − log(L[v] · M_c,f[b] + ε) )²
```

using tonal modes when SF is low and noise modes (8, 3, F) when it is high. For two channels, pick
channel 0, subtract its power spectrum from the target, and pick channel 1 against what remains.

Finally, smooth over time with dynamic programming (Viterbi): minimize Σ_t D_t + λ·(number of register
changes). Each change costs data bytes and can glitch the divider, so λ trades fidelity against size.
The player then needs only the changes, which TIunA's wait bytes already encode.

## 6. Resynthesis prior art: tried twice on the TIA, done well only on richer chips

Almost every chip scene plays recordings as PCM through the volume registers. Converting a recording to
a chip's own tone settings is rare. Two TIA attempts exist, both reported as mediocre, and the useful
methods come from AY, OPL and speech research. AtariAge items are from search snippets *(unverified)*.

| Project | Chip | Method | Result | What to borrow |
|---|---|---|---|---|
| wav2tia, Eric Ball (AtariAge blog 13936) | TIA | Rendered every AUDC+AUDF pair for two frames; matched each 1/60 s of input by correlation or least squares | "Initial results say no" for speech; some inflection, a few letters *(unverified)* | The rendered library; but match spectra, not waveforms, because waveform matching is phase-sensitive |
| wave2tia / sound2tia, RevEng (7800basic thread 301293) | TIA | Mode 1: detected fundamental. Mode 2: FFT of each chunk against FFTs of TIA sounds, at several phases | "Doomed to mediocrity"; used for sound effects, then hand-tweaked *(unverified)* | Rendering TIA sounds at several phases helped |
| [8bitsound](https://github.com/riesvriend/8bitsound) | AY-3-8910 | STFT peaks to 3 voices with pitch continuity; noise gated by onset, flatness and centroid; optional stem separation | Melody and bass come through well; dense mixes and vocals approximate | Same 50/60 Hz frames and 4-bit volume as the TIA; its drum gating stops hiss leaking into tonal parts |
| [WAV2VGM](https://github.com/caiannello/WAV2VGM) | OPL2/OPL3 | 4096-point STFT at 100 Hz. "Chains": dynamic programming pulls out one continuous pitch path at a time, subtracts it, repeats on the residual | Speech "glitchy but absolutely understandable"; a CNN did not beat the simple method | Chain extraction with subtraction; calibrating each voice by rendering it in an emulator |
| [AY speech, Nick Bild](https://www.hackster.io/nickbild/ay-3-8910-speech-synthesis-fe5f43) | AY-3-8910 | Rendered every tone and noise setting; matched 30 ms speech segments to the nearest spectrogram | Roughly intelligible | The closest template: the TIA's 16 × 32 × 16 palette is small enough to search exhaustively |
| [pcmenc](https://github.com/maxim-zhao/pcmenc), [wav_to_psg](https://github.com/maxim-zhao/wav_to_psg) | SN76489, AY | PCM: searches volume combinations of all channels per sample (described as Viterbi); a DC offset puts the signal where log levels are densest | Good sample playback | Searching a small state space with a path cost; fitting to the chip's level grid, as for 2v/(30+v) |
| [SAM2600](https://github.com/rossumur/SAM2600) | TIA | Phonemes at 25–30 B/s; two sine formants (F1, F2) summed into AUDV at 7,860 Hz, reset each pitch period; hardware noise for unvoiced sounds | Intelligible speech, but it uses the whole kernel | The formant model, which a frame-rate converter can approximate |
| [Sine-wave speech](https://www.haskinslaboratories.org/s/SWSOverview2005.pdf) (Haskins Labs) | theory | Three sinusoids following F1–F3 frequency and amplitude | Highly intelligible | Why two tone channels on F1 and F2 might carry rough speech |

Nothing turned up for the SID, NES APU or Game Boy: their scenes play PCM through volume registers or
synthesize speech on the CPU. Optimization research (white-box synth matching, DiffMoog, a
differentiable TR-808) targets richer synths, and with the TIA's small per-frame state space, brute
force or dynamic programming beats gradient methods. Sampled voice on the 2600 (Quadrun, Open, Sesame!)
is consistently described as AUDV PCM; Quadrun's was compressed to about 700 bytes and played with the
screen blank.

### Methods worth borrowing

1. **Exhaustive matching against a rendered library.** Render every (AUDC, AUDF) pair through the TIA
   model. Score with a log-mel or coarse filterbank distance, never waveform correlation or raw FFT, and
   fit AUDV in closed form.
2. **Dynamic programming across frames**, with a cost for switching settings, so voices hold steady and
   the data compresses. Fit channel 0, subtract its spectrum, fit channel 1 on the residual, then repeat
   once or twice.
3. **Pitch chains for music.** Track bass and lead lines and quantize each to the nearest reachable pitch
   over all tonal mode families (÷2, ÷6, ÷31, ÷93), which widens the pitch grid far beyond 32 values.
   Pick the mode by timbre and tuning error.
4. **Formant mapping for speech.** Track F1 and F2 by LPC, put one pure-tone channel (AUDC 4 or C) on
   each, and switch to noise modes (8, F) when spectral flatness is high: SAM2600's model at frame rate.
5. **Drum gating** from 8bitsound: onset, flatness and centroid decide when noise plays, and the centroid
   sets the noise AUDF.

### What to expect

Frame-rate resynthesis should carry melody, bass and drums well. Speech at 60 Hz with TIA tones will be
barely intelligible: both TIA attempts stalled there, and the thread on TIA speech without samples called
it a lost cause. The working 2600 speech (Quadrun, SAM2600) all goes through AUDV at audio rate.

Two things the earlier attempts lacked are in reach here: a perceptual spectral distance instead of
waveform matching, and dynamic programming over frames instead of frame-by-frame choice. Updating every
few scanlines instead of once per frame, as TIunA's driver already does for pitch, is the other lever,
at a cost in data.

## 7. Emulator fidelity decides what the browser can judge

The page uses Stellerator. It samples the TIA twice per scanline, so anything that writes AUDV more often
cannot be measured in the page. js7800 and desktop Stella are listed for comparison only.

| Emulator | How it samples | Mix | Faithful for | Capture tap |
|---|---|---|---|---|
| Stellerator (6502.ts) | Point-samples each channel at color clocks 37 and 149; no averaging | 2v/(30+v) | 1 write per line; 2 per line if one lands in each half: a write on cycle 11 or earlier after WSYNC is heard by the line's first sample, one on cycle 48 or earlier by its second (measured; see below) | A driver on `getPCMChannel().newFrame` (`site/js/tia-capture.js`); copy each frame at once. `_emulationService.setRateLimit(false)` renders faster than real time (tested) |
| js7800 (ProSystem), not used | `Tia.Process(2)` once per line: only the last AUDV write of a line is heard | linear | 1 write per line, one channel; frame-rate resynthesis | Patch `createScriptProcessor` before init and tee its node into a recorder worklet; real time only |
| Stella (desktop) | Averages volume per color clock between ticks, 2 samples per line | 2v/(30+v) | Best reference for PWM, though it averages before the mix | Native only; raw stream hook for logging |

### Running a conversion in Stellerator

1. Assemble the player once with dasm, with the sample data at a fixed address. The page builds each ROM
   by copying the conversion's bytes into that region, so no assembler runs in the browser. One player
   per method and cart size (4K, F8, F6).
2. Start it the way `site/js/demos.js` does: `new $6502.Stellerator(canvas, 'js/stellerator.js', …)`,
   then `run(romBytes, Stellerator.TvMode.ntsc, options)`. Stellerator detects the cart type from the
   ROM; check that detection picks the player's bank-switching scheme.
3. Before it starts, register a capture driver with `_driverManager.addDriver` that copies every frame
   from `getPCMChannel().newFrame`: 1,048 samples per NTSC frame at 31,440 Hz.
4. Have the player mark its first sample, for example with a short full-scale pulse, so the capture can
   be trimmed before alignment.
5. For instant results, switch off the rate limit while capturing, with no audio output, then switch it
   back on for listening.

### RSYNC moves Stellerator's sample points

6502.ts runs the audio clock on its own counter, which starts with the line counter at power-on but is not
moved by RSYNC; RSYNC sets the line counter to 225. On the console the audio clock is decoded from the line
counter, so it follows. The usual clear loop at reset stores 0 to every address from $FF down, which writes
RSYNC ($03 and $43); after it, Stellerator's samples sit at cycles 22 and 61 of a line instead of 11 and 48.
Players for the editor must not write RSYNC, so the emulator samples where the console would (as
`calibrate.s` does).

### Risks

The capture driver, `_driverManager` and `_emulationService.setRateLimit` are private parts of 6502.ts:
pin the vendored build and keep the hooks in one small module (`site/js/tia-capture.js`). The
faster-than-real-time path works: headless in node (`scripts/stellerator_node.mjs`), 2 s of audio takes
about 0.3 s. Stellerator's idealized clock (15,720 lines per
second, not 15,699.76) shifts pitch by about 0.13%: use its rate when validating and the hardware rate
when exporting.

**Do:** treat Stellerator's raw tap as the reference capture. Also port 6502.ts's MIT `PCMChannel.ts`
(about 120 lines, keeping its notice) to render a conversion's register stream directly in JS, so the
comparison draws instantly before any emulator runs.

## 8. Order of work: calibrate first, then widen

1. **Calibration ROM.** Done: `src/a26_demos/calibrate.s`, with `site/js/tia-capture.js` (the capture
   hook), `site/js/tia-calibrate.js` (model and analysis), Record and Measure on the Demos page, and
   `make test-tia`, which runs it in Stellerator's worker headless in node. AUDC = AUDF = 0; a stream of
   (AUDV0, AUDV1) pairs in steps of 2 lines (7.85 kHz), written on cycles 2 and 5 after WSYNC; staircases
   0–15 on each channel and 0–30 on both, a 981 Hz square, one- and two-channel 491 Hz sines, markers, and a
   clockslide probe of the sample points. The capture matches the model exactly: the levels are
   2v/(30+v) in single precision, there is no drift, and the sample points are as in section 7. It differs
   from the first sketch: a 4K run-length stream rather than a bank-switched nibble stream (the player for
   conversions is step 4), and 2-line steps, which leave room per step for VSYNC and the stream. Not done: a
   reference recording in desktop Stella.
2. **Editor shell.** Done: the sample editor section of the Tools page, `site/js/sample-editor.js`.
   - **Workspaces:** kept in IndexedDB as in section 1, and exported and imported as a zip.
   - **Loading:** by file, URL or drop. WAV is parsed in JS at its own rate; other formats are decoded
     by the browser at 48 kHz.
   - **View:** one canvas with three traces: source (A), TIA (B, level matched) and their difference.
     It has selection, zoom and scroll, and a min/max block cache, not a full pyramid.
   - **Edits:** crop, delete, silence, fades, reverse, remove DC, normalize, gain and varispeed, with
     undo.
   - **Playback:** A/B, which swaps at the same place, with a loop option.
   - **Conversions:** kept as cards, each recording the converter version and the edits it was made
     with.

   Not done yet:
   - a spectrogram;
   - a live preview while dragging a setting (it converts on each change instead);
   - microphone input;
   - conversion in a worker (sources over 30 s convert on request).
3. **JS converter.** Done: `site/js/tia-sample.js`, tested by `make test-tia-sample` against goldens in
   `test/tia_sample/`.
   - **Resampling:** a Kaiser-windowed sinc evaluated at each write instant. The two-a-line rate uses
     Stellerator's sample points.
   - **Settings:** the mix or linear level table, 1 or 2 channels, nibble or byte packing, a tanh drive,
     fit or fixed gain, and the filter can be turned off for bitcrushing.
   - **Error feedback:** first or second order.
   - **Metrics:** SNR over the whole band and below 4 kHz, clipping, levels used, and ROM use.
   - **Version:** every conversion records the converter version.
   - **Boost for the hold:** `boost`, off by default, is a 13-tap filter fitted to 1/sinc(f/fs), within
     0.1 dB up to the cutoff. It raises the highs before quantizing by what the hold takes off them, so
     what Stellerator plays is flat. A tone at 0.38 of the write rate loses 2.0 dB without it and is
     within 0.2 dB with it. It is off by default because a console's own output stage filters the highs
     too, by an amount not yet measured.

   Error feedback only pays when the write rate is well above the band you listen to. On a 440 Hz sine,
   first-order feedback raises the SNR below 4 kHz:
   - by 3.7 dB at two writes a line;
   - by 1.6 dB at one a line;
   - but costs 2.9 dB at one write every 2 lines (7.86 kHz).

   Second order does worse than first at these rates. So the default is plain rounding.
4. **Emulator round trip.** Done.
   - **The player:** `src/a26_demos/samplay.s` is one 4K bank: a `TIAPLY` header, the player at
     `$FD00`, and 3,328 data bytes a bank. `TiaSample.buildRom` fills it, writes the header, and
     repeats it twice for F8 or four times for F6.
   - **Kernels:** four of them, for 1 line a write and for 2, 4 and 8 lines, each in bytes (one
     channel, or two channels split into nibbles) or nibbles.
   - **Timing:**
     - Every line writes AUDV0 on cycle 2 and AUDV1 on cycle 8.
     - Lines go in pairs. The frame is counted on A lines, and page and bank changes are made on B
       lines, so their slow paths never share a line.
     - Byte data is padded to an even length, so the end is never found on a page change.
     - The worst line, one that wraps the frame and half-matches the end, finishes at cycle 71. Its
       `sta WSYNC` must start by cycle 73.
   - **Sequence:** silence, a marker of 4 pairs at full scale (silent when not asked for, so the
     timing is the same), a 60-pair gap, then the sample, and silence or a loop after it.
   - **In the page:** the Stellerator panel builds the ROM and runs it faster than real time. It lines
     the capture up on the marker and requires it to equal `render()` sample for sample. It draws the
     capture as trace C and compares it with the source (`compareToSource`), and Listen plays the ROM
     looping.
   - **Tests:** `make test-tia-sample` runs every kernel, cart, PAL, the instruction-level CPU and
     looping.

   Findings:
   - **The first build slipped a line.** One case missed by a line where a partial end match met a
     frame wrap. So the tests set the frame to 1–3 pairs, which takes the frame's slow path on every A
     line. Adding 4 cycles to the worst line now fails them, as the cycle counts predict.
   - **Comparing with the source needs the hold's delay.** A sample-by-sample comparison penalizes
     the band limit and the hold. So `compareToSource` low-passes both to the band, delays the source
     by the hold's mean delay (half a write less half an emulator sample), and fits the gain. It then
     tracks the converter's own figure below 4 kHz within about a dB.
   - **The band sits below the anti-alias roll-off.** It is 0.4 of the write rate, not 0.45; at the
     roll-off, the playback would be filtered twice and the source once. For a 100 Hz to 5 kHz sweep
     at 7.86 kHz, the boost raises the result from 20.7 to 23.2 dB, against the converter's own
     23.4.
   - **The metrics panel shows the comparison too.** It shows "Against the source" and "Level", worked
     out from B with no emulator run, on a grid of 2.5 times the band: about 9 ms per second of audio.
     The converter's own figures are renamed "Rounding SNR", because they measure only the rounding,
     against what the converter aimed for. So the boost lowers them on purpose, and only the comparison
     with the source shows what it gains.

   Not done yet:
   - looking for the start without a marker (cross-correlation);
   - a spectrogram of the difference.
5. **Two-channel 31-level PCM**, writes placed on 6502.ts's sample points; validate against Stella's
   table. Done, except two channels at two writes a line:
   - **Two channels at one write a line** were done in step 4 (K1B). Their levels are Stella's table,
     checked by the calibration ROM.
   - **One channel at two writes a line** (31,440 Hz, the screen blank) is the player's K2N kernel.
     Each line writes the byte read on the line before: its low nibble on cycle 2, its high nibble on
     cycle 15. Stellerator takes its first sample after cycle 11 and its second after cycle 48, so it
     hears one nibble with each. Cycle 15 is also before cycle 27, where the console's second audio
     tick is believed to be.
   - **K2N has no cycle to spare.** Its worst line comes to exactly 73 cycles, the limit. Adding one
     cycle fails the stress tests, so the count is confirmed.
   - **The converter takes its values at Stellerator's sample points**, color clocks 37 and 149. For
     the console, the instants may be the ticks at 9 and 81 instead, which is not verified.
   - **One-channel byte packing is repacked as nibbles** for this kernel.
   - **Two channels at two writes a line won't fit:** four AUDV writes and two reads come to about 95
     cycles a line, before any frame or page upkeep. An F6 would hold only 0.4 s of it anyway.
     `buildRom` says so.

   Measured on the 100 Hz to 5 kHz test sweep, against its source, below 4 kHz:
   - one channel at two writes a line: 30.2 dB, or 36.0 dB with first-order error feedback;
   - two channels at one write a line, for the same 15,720 bytes a second: 28.7 dB.

   So for the same data, writing twice as often with error feedback beats the second channel.
6. **Compressed PCM, through pluggable codecs.** Done; the design and measurements are section 11. The
   order:
   1. The codec registry, with PCM moved into it unchanged (the same bytes and goldens). Done:
      `TiaSample.CODECS` and `registerCodec`. A codec's `minLines` limits its rate. `buildRom` refuses
      codecs the player can't decode yet. The goldens gained only `"codec": "pcm"`, and every hash is
      unchanged.
   2. 2-bit ADPCM: its tables and an encoder. Done: `adpcm2`, built by `TiaSample.tableCodec`, which
      makes any codec of section 11's kind from a `next(state, code)` function. Its encoder is exact (a
      Viterbi search over all 64 states), not a look-ahead. The step table and the measurements are in
      section 11.
   3. The generic 2-bit decoding kernel, with round-trip and stress tests. Done: KC2, in a second
      player built from the same source, `samcodec` (section 11, "The ROM"). Every cart, PAL, the
      instruction-level CPU, looping and the 1–3 pair stress runs play exactly what the model says.
   4. 1-bit adaptive delta on the same machinery. Done: `delta1`, played by KC1, which is KC2 from the
      same macro with a 7-bit state mask, one shift a code and 8 codes a byte. No new test code was
      needed beyond its properties: the round trips, stress runs and loop run for both codecs.
   5. A Codec setting in the page, and the measurements here. Done: choosing a compressed codec moves the
      rate to 2 lines or slower and one channel, and turns off packing and error feedback; the
      Stellerator panel fetches the player the codec needs.
7. **Resynthesis** for drums and tonal samples, with a TIunA-style player reading about 4 bytes per
   channel per frame. Fully measurable in both emulators. In progress; the design is section 12. The
   order:
   1. An exact model of the tone generator, and a player for register updates. Done: `ToneChannel` (a
      port of 6502.ts's), `synthConversion`, and `samsynth`. Random registers in every AUDC mode play
      exactly as modeled, on every cart.
   2. The analysis: the source's frames against a library of every (AUDC, AUDF) spectrum, two channels
      chosen per frame, smoothed over frames. Done, a first version: `site/js/tia-resynth.js`
      (`TiaResynth.resynthesize`); section 12 has how it works and what it measures.
   3. A comparison that suits resynthesis: spectra, not waveforms. Done: `TiaResynth.compare`, the
      log-spectral distance of the exact render from the source.
   4. In the page: a Method setting (PCM or resynthesis) and its settings. Done: Method, Updates,
      Channels and Tone changes; the metrics show the spectral distance, and the Stellerator panel runs
      `samsynth`.
   5. Pitch tracking, so it plays the notes: the first version matched spectra alone, in bands two
      semitones wide, and let a note's timbre outweigh its pitch. Done: YIN, and a tonal frame's channel
      0 kept on its pitch; section 12, "Pitch".
   6. Finer pitch: TIunA's switching between AUDF N and N + 1, aimed at the tracked pitch. Done, a first
      version: the KF kernel and its model, the fraction aimed at the pitch on the modes that take it
      cleanly; section 12, "Finer pitch". Then the volume from loudness: section 12, "Volume".
   7. Drums: the hits as a 2600 plays them, gated on onsets (section 6's method 5). Done: the Drums style;
      section 12, "Drums".
   8. The mixed player: one part resynthesized on channel 0 and another sampled on channel 1, such as a beat's drums
      as the TIA plays them over the rest as 4-bit PCM. Done: `sammix` (kernel KM), `TiaResynth.mix` and the Mixed
      method; section 12, "The mixed player".
8. **Speech comparison** on dropped speech files: 7.8 kHz PCM against SAM2600-style formants.
9. **Later: accelerated carts.** Compressed PCM faster than one write every 2 lines, and PWM, need a cart
   that does the work: ELF, DPC+ or CDFJ. Stellerator runs DPC+ and CDF (its cart types include
   `bankswitch_dpc_plus` and `bankswitch_cdf`), so those could be checked in the page; ELF probably not.
   A codec's JS decoder is its specification, so an ARM decoder can follow the same tables. To be decided
   when we get there.
10. **Projects and clips** (section 13): a project holds one recording, the sources made from it and any
    number of clips, each an edit list and settings on one source. IndexedDB version 2 migrates every
    workspace to a project of one source and one clip; the zip format follows. Done: `site/js/sample-projects.js`
    and the page's Project and Clip bars; section 13, "Built".
11. **Separation** (section 13): a Separate edit that turns a clip's sound into two sources of its project,
    by harmonic-percussive separation (HPSS) first, then optionally by repeating pattern (REPET).
    Machine-learned separation is a later, optional step, whose model would be loaded on demand. HPSS, REPET
    and a model (SCNet) done: `site/js/tia-separate.js` and `tia-separate-ml.js`, run in their workers, and the
    Separate button with its method; section 13, "Built (step 11)".

## 9. Open questions

Hardware-only questions (the analog filter, the 7800 audio path, hardware mixing quirks) are set aside:
with no real console, Stellerator is the reference.

- Settled: 6502.ts's sample points sit where its source suggests, for a ROM that never writes RSYNC
  (section 7).
- Settled: the machine-learned separation is SCNet small, int8 (section 13, "Built (step 11): SCNet"). Still
  open: whether MUSDB18's educational terms reach any weights trained on it (no project has settled it).

## 10. Decisions

- **Speech: dropped files only.** No speech engine is vendored, so SAM's missing license doesn't matter.
- **Converter: JS.** A dependency-free `site/js/` module that runs in the browser and in node, with
  golden tests through `make`. No wasm, so no new tools in `tools.mk` or CI.
- **Emulator: Stellerator.** The capture tap and the rate-limit switch are private APIs; pin the
  vendored build.
- **Carts: plain F8 (8K) and F6 (16K)** for now. Each player is a bank-switched stream that runs in
  Stellerator; with 4-bit packing that is about 1.7 s (F8) or 3.4 s (F6) at 7.86 kHz, and more with the
  codecs of section 11. Compressed PCM plays at one write every 2 lines or slower on these; faster needs
  an accelerated cart (step 9).
- **Codecs: pluggable, as table-driven state machines** (section 11). The first two after PCM are 2-bit
  ADPCM and 1-bit adaptive delta, both done. They play in their own player, `samcodec`, as the PCM player
  has no room.

## 11. Pluggable codecs (step 6)

A codec turns the converter's target levels into data bytes, and says exactly how the player turns them
back. PCM stores each level. The compressed codecs store moves from the level before, so they need fewer
bits a sample:

| At 7,860 samples a second | 4-bit PCM | 2-bit ADPCM | 1-bit delta |
|---|--:|--:|--:|
| Samples a byte | 2 | 4 | 8 |
| Bytes a second | 3,930 | 1,965 | 983 |
| In an F6 cart | 3.4 s | 6.8 s at most | 13.5 s at most |
| Where it struggles | — | sharp attacks, sudden jumps | fast loud highs (it can't keep up: slope overload); a steady hiss |

- **1-bit delta:** each bit means step up or step down. The adaptive kind grows the step after runs of
  the same direction and shrinks it when the signal turns, so it can follow louder signals than a fixed
  step would.
- **2-bit ADPCM:** each code picks one of four moves (big down, small down, small up, big up), from a
  step size that adapts the same way.
- **The F6 figures are upper bounds:** compressed codecs give up a page a bank for their tables (see
  "The ROM" below).

How much the struggles matter depends on the material. "Against the source" measures each codec on the
real audio.

### Every codec is a state machine of tables

The decoder's state is one byte: for ADPCM, the current level and the current step size combined. Each
code read from the data picks the next state. The level to write is the state's low nibble, so no table
is needed for it: `stx AUDV0` writes the state as it is, and AUDV ignores the high bits.

```
state = NEXT[code << 6 | state]       2-bit codes, 64 states; 1-bit: code << 7, 128 states
AUDV  = state & 15
```

- **On the 6502:** there is one generic decoding kernel per code width (1 or 2 bits; PCM is the 4-bit
  case). It knows no codec: it reads codes and looks them up. A codec brings only its 256-byte table,
  which `buildRom` writes into each bank beside the data, and its start state, which goes in the header.
  A new codec needs no new assembly, as long as it fits a state byte and 256 transitions. 2-bit ADPCM over
  16 levels and 4 step sizes is 64 states × 4 codes: exactly one page.
- **The codes of a byte are read from its top bits down.** With the code in the top bits and the state
  below them, the index is `(state & $3F) | (bits & $C0)`, which the 6502 gets in 10 cycles with
  `txa / eor bits / and #$3F / eor bits`.
- **In JS:** a registry, `TiaSample.CODECS`, with `registerCodec` to add one. Each codec gives:
  - its `id`, its `name`, and its bits a sample;
  - `encode(target, levels, params)`, which returns `{ values, bytes }`;
  - `decode(bytes, count, params)`, which is exactly what the player does;
  - `tables(params)`, the bytes for the ROM (none for PCM).
- **The encoder simulates the decoder, exactly.** With 64 or 128 states, there is no need to look a few
  samples ahead (as pcmenc does): a Viterbi search keeps, for every state, the best path that ends
  there, write by write, and follows the best one back. Of every sequence of codes, it finds the one
  whose levels are closest to the targets in total squared error. That is 256 steps a write: about 15 ms
  for a second of audio at 2 lines a write. A test checks it against all 4^6 paths of a short target.
- **The start state has level 0,** so the silence before the sample stays silent. ADPCM starts at its
  largest step size, so it reaches the middle level in two writes.
- **The rest of the converter doesn't change.** Its `values` are whatever the codec decodes to. Render,
  preview, the comparison with the source and the Stellerator check all work unchanged. The round trip
  then proves that the 6502 decodes bit for bit what the JS model says, for every codec, with no test
  code of its own.

### What the code can't do
- **A codec must fit a state byte and a 256-entry table.** Anything needing arithmetic on the 6502 needs
  its own kernel.
- **The state resets only where the sample starts,** and when it loops. It is not reset at bank changes:
  the stream is continuous.

### The ROM
- **Two players from one source.** The PCM player had 10 bytes free, so the codecs have their own:
  `samplay.s` built with `CODEC_PLAYER` defined is `samcodec` (`a26_samcodec.cfg`). It keeps the header,
  sequence and end handling, and swaps the PCM kernels for the codec kernels (428 of 758 bytes used, so
  the 1-bit kernel fits). `TiaSample.playerFor(params)` names the player a conversion needs, and
  `buildRom` refuses the wrong one.
- **Its banks:** data at `$F000-$FBFF` (3,072 bytes), the codec's table at `$FC00`, the player at
  `$FD00`. PCM keeps its 3,328 bytes a bank.
- **The header is version 2** in both players: it adds the table's page (0 in the PCM player) and the
  start state (0 for PCM), which GapStart, and AfterStart when it loops, put in X.
- **The data is a whole, even number of bytes.** The converter pads the targets to a multiple of 8
  writes (2 bytes of 2-bit codes), repeating the last, so the player plays exactly the values the codec
  decodes, and the end is never found on the line that changes pages.

### Rates and timing
- **KC2 decodes on A lines and reads on B lines.** The A line counts the frame and the write's pairs
  (43 cycles), then decodes (28): 71 cycles at worst. The B line that follows, every fourth time, checks
  the end, reads a byte and may change the bank: 69 cycles at worst. Adding 3 cycles to the A line, or 6
  to the B line, fails the stress tests.
- **Bank changes got 5 cycles cheaper, for both players.** The ZP pointer `hot` now holds the playing
  bank's hotspot, and the bank is its low byte: `inc hot / lda (hot),y` with Y already 0. The header's
  end bank is the hotspot's low byte plus the bank. Without this, KC2's B line came to 74.
  (`CHECK_END`'s fast path is 6 cycles, not the 5 its comment said.)
- **The last value plays its full time.** The end is found on a B line; the value written there holds
  to where the next A line would have decoded, then silence (`KC_End`).
- That fits one write every 2 lines or slower on F8 and F6, so the page offers compressed codecs only at
  those rates. Faster rates belong to the accelerated carts of step 9.

### 2-bit ADPCM: the step table and what it buys
The moves for each step size, codes 0 to 3, were picked by a search over SNR against the source at 2
lines a write, on tones, a sweep, noise and a voice-like pulse train through three formants:

| Step size | Moves | Then |
|---|---|---|
| 0 | −2, 0, 0, +2 | the second 0, like the big moves, goes up a size |
| 1 | −3, −1, +1, +3 | big moves up a size, small ones down |
| 2 | −9, −2, +2, +9 | the same |
| 3 | −13, −5, +5, +13 | the same |

Small moves of 0 at the smallest size let silence hold still; without them a quiet passage buzzes at
half the write rate. Tuning further on synthetic signals would only fit them.

Against the source, below 3.1 kHz (0.4 of 7,860 Hz), in dB:

| | 440 Hz | 1 kHz | 2 kHz | Sweep to 3.5 kHz | Noise | Voice-like | Quiet 300 Hz |
|---|--:|--:|--:|--:|--:|--:|--:|
| ADPCM, 2 lines (1,965 B/s) | 22.4 | 16.7 | 12.4 | 11.1 | 6.8 | 11.4 | 22.2 |
| PCM, 4 lines (1,965 B/s) | 25.3 | 10.2 | −43.9 | 0.2 | 0.7 | 9.4 | 25.5 |
| PCM, 2 lines (3,930 B/s) | 26.6 | 26.5 | 25.6 | 20.9 | 17.1 | 15.7 | 26.6 |

- **For the same data, ADPCM doubles the band.** PCM at 4 lines can't play above 1.97 kHz at all, so
  anything with content there (the sweep, noise, the 2 kHz tone) is far better as ADPCM.
- **Below PCM's band, PCM wins.** On low tones it is 3 dB better, as its 16 levels already describe
  them well, and the ADPCM steps can't always land on the right one.
- **It is not a free halving.** At the same rate, PCM is 4–10 dB better: ADPCM is for fitting twice the
  length, or twice the band, in a cart.

### 1-bit delta: the step sizes and what it buys
The state is the level, a step size (2 bits) and the last bit's direction: 128 states, 2 codes. A bit
that goes the same way as the last grows the size and one that turns shrinks it; the move is the new
size, of **0, 1, 2 or 4** levels. The 0 lets silence hold still, since a turn at the smallest size
doesn't move. The decoder starts at the largest size, going up, at level 0. Of the tables tried (sizes
up to 9, a reset to the smallest on a turn, moving by the old size), none was best on everything; these
sizes average nearly the best at 2 lines and the best at 4.

Against the source, below 3.1 kHz, in dB, at 983 bytes a second:

| | 440 Hz | 1 kHz | 2 kHz | Sweep to 3.5 kHz | Noise | Voice-like | Quiet 300 Hz |
|---|--:|--:|--:|--:|--:|--:|--:|
| Delta, 2 lines | 12.6 | 8.1 | 0.6 | 0.6 | 0.6 | 4.9 | 13.1 |
| ADPCM, 4 lines | 13.1 | 7.7 | −50.7 | −0.5 | −0.9 | 4.8 | 15.6 |
| PCM, 8 lines | 9.2 | −41.6 | −40.3 | −5.3 | −5.4 | 1.7 | 12.7 |

- **It is for length, not quality:** 12.5 s in an F6 at 7,860 writes a second. Loud fast content
  overloads its slope, and is lost (about 0 dB).
- **For the same data it is the best of the three** on everything above about 1 kHz, and level with
  ADPCM on the voice-like signal; ADPCM keeps the low tones better.

## 12. Resynthesis (step 7)

The data is the TIA's own tone registers, updated a few hundred times a second at most, instead of a level
for every write. A conversion is a list of updates of 4 bytes:

```
AUDV0 << 4 | AUDC0,   AUDF0,   AUDV1 << 4 | AUDC1,   AUDF1
```

At one update a frame that is 240 bytes a second: 55 s in an F6 cart.

### The model must be exact
- **The tone generator is ported, not approximated.** `TiaSample.ToneChannel` is 6502.ts's PCMChannel
  (Stella's AudioChannel): a 5-bit divider and two counters, the pulse and the noise, stepped by phase0 at
  color clocks 9 and 81, with phase1 at 37 and 149 giving the output. A test checks the periods of the
  pure, divide-by-6, divide-by-31 and 4-bit modes.
- **When a write lands matters.** A write on cycle c lands on color clock 3c + 2 or 3c + 3 (the
  calibration ROM places it), so the model knows which tick sees it, and refuses a write that might land
  on one. A register change in mid-period can glitch the divider, and the model plays the glitch too.
- **The counters start settled.** In the player's gap, AUDC, AUDF and AUDV are 0 for 240 ticks, which
  leaves the pulse counter at 5 and the noise counter at $1F. The end of a sample sets them back to 0, so
  a loop starts the same way.

### The player: samsynth
- **A third build of `samplay.s`,** with `SYNTH_PLAYER` defined: the PCM layout (3,328 bytes a bank, 832
  updates), kernel KS. The header (version 3, in all three players) gains the count of updates.
- **An update every `units` pairs of lines,** 2 to 255: 131 is once an NTSC frame; 2 is 3,930 a second.
  The update's first B line writes channel 0 and its second channel 1, each AUDC on cycle 7, AUDV on 18
  and AUDF on 28: between the ticks at 9, 37 and 81, the same on every line. So the lines that vary
  (counting the frame and the updates, changing pages) write nothing, and the model needs no knowledge
  of the frame. The end's two AUDV writes land between 81 and 149 whichever way the frame went.
- **Its slowest line is 69 cycles:** the second B line when it changes banks. Adding 6 cycles fails the
  stress tests; 4 pass.

### The analysis (`site/js/tia-resynth.js`)
As section 5 sets out, with what the first trials taught:
- **Frames** at the update rate, each with a Hann window two updates long (at least 512 samples, so
  fast updates keep some frequency resolution), and their power in log-spaced bands: 6 an octave from
  40 Hz to 12 kHz, 44 bands, each at least a bin wide.
- **A library** of every (AUDC, AUDF) setting's spectrum, rendered by the model once: 124 distinct
  settings that make a sound (AUDC 0's steady level, and settings that repeat another, are left out).
  AUDV only scales it, by the one-channel mix.
- **The distance** is the mean squared difference of log band powers, where what is 50 dB under the
  frame's loudest band counts as that (`range`), so faint harmonics don't decide a match.
- **Two channels a frame:** the 48 settings closest to the frame alone (from logs worked out once, so
  this is quick) are the shortlist; channel 0 is chosen from them, channel 1 against the frame with
  channel 0 beside it, then channel 0 again, never both on one setting. The best 8 such pairs, and each
  with channel 1 silent, are kept.
- **Analysis by synthesis:** each kept pair is rendered for a window by the model, with the real mix,
  and scored on that. Adding powers misses two things: two close tones beat (a 218 Hz square went from
  7.2 to 1.1 dB when this came in), and the mix compresses.
- **Smoothing over frames** by dynamic programming over the kept pairs, with a cost for each change of
  AUDC or AUDF on a sounding channel (`change`, in units of the mean distance): changes glitch the
  divider and sound like clicks. Volume changes and silence are free.
- **The level:** the loudest frame plays at what one channel at full volume plays at its loudest.
- **Speed:** on a 5 s wobbling tone, chords of squares and drums, per second of audio in node: with
  two channels 40–70 ms at once a frame and 80–140 ms at every 32 pairs; with one, 50–90 ms. With two
  channels it was 5 to 7 times that (0.3 s and 0.9 s) before these, which change no choice:
  - a distance stops summing once it passes the worst choice kept (its terms are all positive), a hair
    beyond, so rounding never drops one that would have been kept;
  - channel 0 alone reuses the shortlist's logs;
  - "channel 0 again" is worked out once for each channel 1 several first picks lead to, and a pair is
    rendered once.

  One does change choices, by noise: beside the other channel, AUDV is searched from the setting's best
  AUDV alone, down then up while it gets closer, instead of all 15. Its distances moved by -0.1 to +0.2 dB
  (+0.1 on the two-channel tune golden), and a version that went a step further moved them as much the
  other way.
- **In the page** it runs in a worker, `site/js/tia-resynth-worker.js` (the page's thread is held for
  at most a few ms), with progress and a Cancel button, which ends the worker; a setting changed while it
  runs starts it again. If the worker doesn't load, it runs on the page. Sources over 10 s resynthesize
  only on request (30 s for sample conversion).

### Judging it
A resynthesis keeps none of the source's phases, so the waveform comparison used for PCM says nothing.
`TiaResynth.compare` renders the conversion exactly and measures the log-spectral distance from the source,
frame by frame in the same bands and range, with the level matched; the page shows it as "Spectral
distance". Lower is closer. On the test signals, in dB:

| Updates | 220 Hz square | Tune of squares | Noise | 440 Hz sine | Drums |
|---|--:|--:|--:|--:|--:|
| Once a frame (60 Hz) | 2.0 | 4.2 | 6.5 | 6.8 | 10.5 |
| Every 32 pairs (246 Hz) | 1.1 | 4.3 | 4.5 | 8.3 | 15.1 |

- **Squares and noise are the TIA's own sounds,** and come close.
- **A sine can only be a pulse wave,** whose harmonics a sine doesn't have.
- **Drums are hard:** a kick is nearly a sine at 40–100 Hz, and a channel's volume spans only about 24 dB
  (AUDV 1 against 15), so decays fall to silence. Faster updates follow the decay but not the pitch.

### Pitch
Matching spectra alone wasn't musical. Its bands are a sixth of an octave wide, about two semitones, so a
tone a semitone off cost it next to nothing, and a source whose timbre looks like a buzzy or noise mode
went to that mode at whatever pitch. On a scale from A3 to A5 (notes of 0.4 s, the louder channel's
setting against the note), in cents:

| Source | Median | Worst notes |
|---|--:|---|
| Squares | 15 | 46 |
| Sines | 15–16 | 82, 111, and 218 with two channels |
| Sawtooths | 43–57 | a semitone off, and the top notes as noise (thousands) |

The nearest a plain AUDF can play these notes is 13 cents, at the median.

So the analysis now tracks pitch first, as section 5 proposed:
- **YIN** on the source at the output rate: a window of 2048 samples (65 ms), lags to 1024 (31 Hz), every
  512 samples, the frame using the nearest. The difference function comes from one FFT (the window and
  its lags as the two halves of one complex transform). A short period is placed again at its dip about
  256 lags in (k periods on, divided by k), so steady tones read within 1 cent from 55 Hz to 2 kHz.
- **A tonal frame** is one whose aperiodicity is under 0.2 (`voicing`), no more than 40 dB under the
  loudest frame, and whose fundamental is sounding: its band no more than 20 dB under the frame's
  loudest (`presence`). Without that check, two notes a sixth apart (330 and 523 Hz) read as their common
  period, 65 Hz, which no note plays; chords then fell 0.6–2.7 dB behind, and now match or beat the
  spectral choice, which they get.
- **On a tonal frame,** channel 0 chooses among the tonal settings within 50 cents of the pitch
  (`tolerance`; when none is, the nearest and up to 25 cents beyond it), and the spectra choose the mode
  among them: the timbre. Channel 1 chooses among the settings near half, 1, 2, 3 and 4 times the pitch,
  and the noise modes (AUDC 2, 3 and 8). Other frames choose from everything, as before.
  A free channel 1, no louder than channel 0, did no better on chords and was slower.

On the scale every note now plays within the tolerance on channel 0, sawtooths included: the median is
the grid's 15 cents and the worst 46 (a note AUDF can't come closer to), with one setting a note. The
spectral distance moved both ways, as the pitch now outranks the shape: squares 0.4–0.7 dB closer, a
sawtooth on one channel 1.2 dB further, drums at every 32 pairs 1.3 dB closer; the tune golden 4.29 to
4.41. It costs about a tenth more time. The tests keep the tracker within a cent, the sawtooth scale on
its notes with one setting each, and the chord's common period out.

Not done yet: listening on real material, compressing the dynamics before the analysis (as drive does for
PCM), smarter choices for drums (8bitsound's gating, section 6), and a second pitch for chords.

### Finer pitch
AUDF gives only 32 periods a mode: the nearest a plain AUDF plays a note is 13 cents off at the median, and
up to about 50. TIunA switches between N and N + 1 to reach the pitches between, and so does KF, the synth
player's second kernel:
- **The data stays 4 bytes an update:** the AUDF byte's top 3 bits, which the TIA ignores, are a fraction
  in eighths (KS plays the same data at the plain pitch). An eighth of the step reaches within 1/16 of it:
  under 10 cents for most notes, and 3 bits more would cost 2 bytes an update and a page change off the
  update's boundary.
- **Each channel is serviced every second line,** 4 divider ticks: channel 0 at the A line's start,
  channel 1 at the B line's, AUDF written on cycle 5 every time. A value N is held for N + 1 services, 4
  whole periods, so every write lands at the same point of a period; when a hold ends, the fraction (<< 5)
  goes into an 8-bit accumulator, and the next hold is N, or N + 1 on a carry. The service takes 32 cycles
  either way (the hold pads with two `jsr` to an `rts`), so every write stays on a fixed cycle.
- **An update is read a step a B line** over 6 pairs: the count and the end, AUDC and AUDV of channel 0
  (cycles 50 and 61), its AUDF byte, the same for channel 1, the page (and the bank, a step more). So KF
  needs an update every 8 pairs or more; every 4 stays with KS. A new AUDF takes over when the hold playing
  ends, at most 32 services (4 ms) later.
- **The player grew,** so samsynth has its own linker config, with data at `$F000-$FBFF`: 768 updates a
  bank instead of 832.
- **The model,** `renderFine` in tia-sample.js, steps the same state line by line; random updates with
  fractions, in every AUDC mode, play in Stellerator exactly as it predicts, on 4K, F6 across every bank,
  PAL, the instruction CPU and frames of 1 to 3 pairs.

In the analysis (`fine: 'auto'`, on when updates come every 8 pairs or more), a tonal frame's channel 0 aims
its mean period at the pitch, and channel 1 at the harmonic it was chosen near. Not every mode takes a
fraction: a hold of 4 periods cuts a poly mode's bit pattern at other points each time. Rendered with
fractions, 93-98% of the square and pulse modes' power stays on the mean pitch's harmonics (AUDC 4, 12, 6,
14), against 72-88% for the poly modes (1, 7, 15), which the pitch tracker then reads an octave low. So only
the square and pulse modes get fractions, and with finer pitch a setting must reach within 10 cents
(`fineTolerance`) to be chosen.

Measured by tracking the pitch of the exact render, on a scale of 20 notes from A2 to E6:

| Source | Plain AUDF, median / worst | Finer pitch, median / worst |
|---|--:|--:|
| Squares | 13 / 48 cents | 4 / 14 |
| Sawtooths | 13 / 48 | 4 / 43 (two channels), 4 / 11 (one) |
| Sines | 13 / 48 (one note read 20 semitones low) | 6 / 13 |

Two changes came with it: on a tonal frame channel 1 no longer plays the octave under (it made a sine read
lower) or the pitch itself (two equal tones at whatever phase their dividers have can cancel), and of the
noise modes only white noise (AUDC 8), not AUDC 2 and 3, whose rumble the ear takes for a low pitch. The
tune golden went from 4.41 to 4.92 dB, as channel 1 no longer doubles the notes.

### Volume
The spectral distance hardly constrained the volume: a pulse wave can't match a sine's shape at any volume,
and against a floor 50 dB under the frame's loudest band, the harmonics a pulse has and a sine doesn't cost
far more than a quiet fundamental. A steady sine at half scale played at AUDV 1 or 2; a melody whose notes
rise and fall by 18 dB played its loudest note at AUDV 2 to 4. Two changes:
- **The choice's floor is 30 dB** (`range`), roughly what decides a tone's color; the spectral distance the
  page shows keeps 50 (`judgeRange`), so the measurements stay comparable.
- **A loudness term:** the frame's total power counts as 4 more bands (`loudness`), so the level must match
  as well as the shape.

On that melody each note now plays within 2 dB of the source's level (sines, loudest at AUDV 15), and squares
and sawtooths within 5 (the quiet notes a volume step loud: AUDV 1 and 2 are 6 dB apart). Every note of the
scales above still lands within 14 cents. Measured as before (50 dB), the spectral distance moved:

| Source | Before | After |
|---|--:|--:|
| Tune of squares (golden) | 4.92 | 3.61 |
| Chords, two channels, once a frame / every 32 pairs | 9.35 / 8.95 | 6.82 / 8.05 |
| Melody of squares / sines | 7.30 / 8.86 | 6.95 / 9.44 |
| Wobbling tone, once a frame | 8.0 | 8.6 |
| Drums, one channel, every 32 pairs | 13.2 | 17.7 |
| Chirp (golden, a sine sweep) | 9.81 | 10.42 |

The losses are all on sines and kicks (a 60 Hz decaying sine, which is tonal, so it plays a 60 Hz pulse),
where a louder pulse wave brings harmonics the source doesn't have, and the 50 dB measure counts each as
the old choice did. It can't tell a louder, buzzier kick from a worse one: listening has to. A lighter
loudness weight (1 or 2) doesn't win the drums back (15.9 to 16.9). The chirp's first updates, whose frames
have no pitch (a sweep that fast doesn't repeat over the pitch tracker's window), played AUDC 2 at full volume,
a short click. AUDC 2 and 3 are pulses 2 to 67 times a second; frames without a pitch no longer choose them
unless asked (`rumble`). Without them the chirp starts on AUDC 14, and the measures hardly move: the chirp
10.67 to 10.58 dB, an organ recording unchanged at 9.97 without its 89 rumble updates, drums at most 0.17 dB
further. Keeping the pitch tracker's window inside the sound at its ends was tried first: it changed nothing on
a tone that starts at once, and made the sweep's start read less periodic, not more.

### Follow the melody
On a recording of the Toccata and Fugue in D minor (organ, 11.8 s), matching the sound sounded glitchy: channel
1 played white noise in 58% of the updates (filling the reverb's and the other voices' spectrum), channel 0
was silent while only that noise played in 218 of 706, the tracked pitch jumped an octave 40 times (the
organ's octave pipe: A3, then A4, then A3), each jump changing the mode too, and 30% of the updates had no
pitch (reverb, voices) and took rumble and buzz modes. What was wanted was a square lead that follows the
tune: a different aim, not a better spectral match. So resynthesis has two styles (`style`):
- **Match the sound** (`sound`): all of the above.
- **Follow the melody** (`melody`): the tune's pitch and loudness on one waveform; the timbre is left behind.

The melody style:
- **One line of pitch.** Per frame, a rest or one of three candidates (YIN's pitch, an octave under, an octave
  over), each costing how badly the sound repeats at that period: the difference against the window's energy,
  not d', which leans to longer lags (a plain square at A4 read better at twice its period), and between the
  lags by a parabola (a period that isn't a whole number of samples repeats at no whole lag). The octaves
  cost a little more (`octaveBias`, 0.07), as a tone repeats at twice its period too: a plain square's
  octave under is 0.013 worse than its own period, an organ's own period 0.05-0.1 worse than its octave under.
  A path over the frames adds a cost for each step by its size, much more for a jump wider than a major
  sixth (an octave pipe makes an octave, or an octave and a step), and for each rest; a second pass also
  charges for straying more than an octave from the first's median (an organ's pedal voice). Costs scale with
  the frame's length, so the same holds at any update rate. A rest under 60 ms where the sound isn't quiet
  holds the note (a dropout of a frame is a click).
- **One waveform**: square (AUDC 4 and 12), pulse (6, 14) or buzz (1), finer pitch on the first two. A note
  keeps its mode while it plays within 15 cents. The tune is moved by the fewest octaves that fit 90% of
  its notes into the waveform's range (the square's lowest is 164 Hz), then by the Octave setting; a note still
  outside is folded in.
- **Volume from loudness**: the signal's power over each update (the bands hold averages, which made higher
  notes read 3 dB quieter), in dB against the loudest but the top 2%, divided by `compress` (the page's
  Loudness range, half by default), mapped to the nearest AUDV level of the real mix; a note never under AUDV 1.
- **Channel 1**: silent, or the tune an octave above or below, 6 dB under.

On synthetic tunes: an organ-like tone (its octave twice as loud as the note) holds one octave on every note;
a half-second octave leap plays (one shorter than about 0.3 s plays in the octave before); notes 6 dB apart
play within 3.5 dB of that (AUDV's steps are up to 6 dB at the bottom). On the fugue: the opening reads A-G-A,
G-F-E-D-C#-D, 26 notes in 11.8 s, moved up two octaves, in 0.5 s. Its spectral distance is high (14.6 dB) and
isn't the aim. B, the preview, played 28 dB quiet at first: its level came from the analysis's band powers,
which the melody's loudness (the signal's) isn't measured in. Both styles now set it from the measured RMS of
the render against the source's, which also moved the spectral distances a little (the tune golden 3.61 to
3.86), as its floor follows that level. A fugue has several voices: the line follows the strongest periodic one, and still changes
octave where the recording's register does (the sound repeats only at the lower period there). Choosing a
voice would be the next step.

### Voices
Where several notes sound at once, the pitch tracker gives the strongest periodicity, which hops between
voices: on two parts (a tune of squares over a louder bass) the line took the bass for some notes, an octave
of it for others, and the tune for none. The Voice setting (`voice`) picks which to follow: Strongest (the
tracker's, as before), Highest or Lowest.

**Finding the voices** (after Klapuri, "Multiple fundamental frequency estimation by summing harmonic
amplitudes", 2006), every 512 samples:
- A spectrum of 4096 points (130 ms, Hann), its magnitudes square-rooted. Each pitch on a grid of a fifth of a
  semitone from 55 Hz to 1.76 kHz scores the peaks within a quarter tone of its first 10 harmonics, weighted
  0.8 to the h - 1.
- The best is a voice, its pitch refined from the peaks of its first 4 harmonics (those at 0.3 of the
  fundamental or more), each placed between bins by a parabola.
- Its harmonics are taken out, up to the 40th, by what a voice falling off as 1/h from its fundamental (a
  square, a sawtooth) would give them, on the linear scale and no more than is there; when its even
  harmonics are mostly missing (their lower median under 0.3 of the odd ones'), it is a square and takes
  none of them.
- Then the next best, up to 3 voices, while it scores 0.4 of the first, its fundamental is 0.25 of the
  spectrum's top, and its 2nd or 3rd harmonic (within an eighth of a tone) is 0.3 of its fundamental.

Each rule came from a failure on test mixes of squares and sawtooths: the "smooth spectrum" Klapuri cancels by
left a square's odd harmonics (the same voice was found twice); cancelling on the compressed scale took a
shared bin's other voice; stopping at the 10th harmonic left a square's 11th and 13th to pass for a voice at
1.2 kHz; a median taken as the upper middle of four let one shared harmonic call a square a sawtooth. Now
they find: one voice, two (a fifth apart, two octaves apart, an octave apart) and three-note chords of
sawtooths exactly; of three-note chords of squares, the bass and the top (up to 27 cents flat) but not the
middle.

**Following one.** With Highest or Lowest, a frame's candidates are its voices and each voice's octaves (a
little dearer, 0.15: an organ's doubling an octave up is found in some frames and not others, and the line
holds that octave through them), each costing how much less it scores than the strongest (0.5 at most) and
how many octaves it is under the highest or over the lowest (1 an octave); the path's step, jump, rest and
register costs are as before. Afterwards a note shorter than 50 ms (two voices changing at once) continues
the note before it.

On the two parts, Highest plays the tune and Lowest the bass, note for note, for squares and sawtooths. On the
fugue, Highest gives the opening in the upper register, A5 then G F E D C# D held, with 14 jumps wider than a
sixth in 11.8 s (Strongest: 12, but between voices); the denser part after it still hops where the voices
cross. Lowest follows the lower voices but changes octave where the pedal and manuals double each other. It
takes 0.8 s for the fugue, against 0.44 for Strongest.

**Smoothest** (`smooth`) prefers neither end: a voice costs only how much less it scores than the strongest, at
half the weight (0.25), so the path's step costs decide more, and the line stays on the voice it is on. A
tune that dips below a quieter held note (G4 down to G3 and back, over C4) plays note for note, where Highest
takes the held C4 while the tune is under it. Following it showed the held note through for 50 ms at each of
the tune's attacks, so the shortest note became 60 ms. Where two voices move together it may drift between
them; and a held drone is the smoothest line of all, so it wins where it is as strong as the tune. On the
fugue it reads the opening in the middle register (A4 G4 A4, F4 E4 D4 C#4 D4), 26 notes with 9 wide jumps
(Highest: 41 and 14), smoother but missing some notes (the second G).

### The lead tracker
The "rest" of a beat over a synth, separated by SCNet, resynthesized as hiss and buzz in Match the sound. YIN
called 12 of its 3,224 frames pitched (aperiodicity median 0.50, against 0.2 to pass), so almost every frame was
matched as noise. What it holds: a synth lead in quick notes (E6, G6, B6, C7 and the like, every 0.1 to 0.15 s)
that bends between them, its partials in pairs about 25 cents apart (a detuned unison, which beats), over a bass
on E2 about as loud and a quiet pad on E4 and G#4. No period repeats cleanly there, with the bass under the lead
and the unison beating; with the bass filtered out (a 250 Hz high-pass) YIN still passed only 6% of frames.

The Pitch setting (`tracker`) is Notes (YIN, as before) or Lead (`leadTrack`), for both styles. Every 512 samples:
- A spectrum of 1024 samples (33 ms, Hann, zero-padded to 4096), short so a glide doesn't smear. Its peaks
  from 100 Hz up, placed between bins by a parabola on the log.
- The 6 strongest peaks within 40 dB of the top each propose a pitch as their 1st to 4th harmonic, from 100 Hz to
  4 kHz. Each scores the peaks within 3% of its first 6 harmonics (wide: a detuned or bending partial is),
  weighted 0.7 to the h - 1, on the linear scale.
- The cheapest path over the frames. A pitch costs how much less it scores than the frame's best (the log of the
  ratio) and 0.6 for each octave it is under the highest of those scoring half the best: without that a bass,
  rich in harmonics, outscored the lead in every frame. A move costs 0.002 a cent (to an octave), 0.25 more past
  1.5 semitones and 0.5 more past 950 cents, so a glide is cheap and a leap is dear; a rest costs 2.5 a frame
  and 0.6 to enter or leave, and a frame 40 dB under the loudest rests for free.
- Between the steps a frame's pitch is interpolated on the log while both ends sound within 3 semitones (a glide
  played as one, not as 16 ms steps). The melody style takes the path as its line (quiet frames rest), without
  its octave candidates, voices or shortest-note rule, which held a glide as one note and jumped at its end. Match
  the sound treats each frame the path gives a pitch as tonal (its fundamental's band still within 20 dB of the
  loudest), with channel 0 on it and channel 1 on its harmonics or noise.

Tuned on test mixes of a lead in random notes 80 to 250 ms long with 40 ms glides and vibrato (three saws 0.7%
apart) over a louder saw bass on E2 and a quiet pad: with a window of 2048 the steps inside changes of note went
wrong 11% of the time, at 1024 3%; the bass cost and the rest's costs set the rest. Within 50 cents 90.5% of the
time, 99.8% where the lead holds (half the steps; the rest are inside changes, where the pitch is moving), and
never an octave off. On the separated rest it follows B6, G6, bending down through F#6 and F6 to E6, B5, C7
bending 2066 to 2112 Hz, A6 rising to C7, with a pitch 99% of the time and the bass taken 2%; Match the sound's
tonal frames went from none to 96%, and the melody's from 42% to all.

### Drums
Match the sound plays a drum part poorly: on the drums SCNet separated from a beat over a synth it played the
kicks on AUDC 14 and 6 well enough but almost never chose noise, so the hats and snares were missing, and on a
drum loop with silences it let a tone or noise through some of the gaps. The Drums style (`style: 'drums'`) plays
the hits the way 2600 drivers do, after 8bitsound's gating (section 6):
- **Two parts.** Channel 0 takes the signal under 150 Hz (the kick, a tom's body), channel 1 what is over 500 Hz
  (snare, hats, cymbals), each by a Linkwitz-Riley filter (two 2nd-order Butterworth sections). Between them,
  a snare's 185 Hz body, neither. With one split at 150 Hz, the start of a kick (150 Hz, falling) set off full
  noise on channel 1; and the high part can't be the signal less the low part, as first written: the filter turns
  the phase, and that difference kept most of a low sine.
- **Onsets and a gate, per part.** A part's level over 12 ms, 6 dB over its least in the 20 ms before, within 45 dB
  of the loudest (either part's, but the top 2%), at least 50 ms after the last, is a hit; the channel sounds from it
  while the part stays within 30 dB of the hit's peak. Frame by frame (4 ms at every 32 pairs) a noise's level
  flickers by 6 dB, which counted 372 hits in 13 s; smoothed, 103.
- **Channel 0: the kick's falling pitch.** The low part's strongest frequency from 30 to 250 Hz (a 2048-sample
  window, 65 ms: the bands are too coarse down there), and the tonal settings within 150 cents of it, the closest
  in shape (the mean-removed log spectrum against the part's, within `range` dB) chosen. A hit keeps its AUDC
  while one is near (AUDC 6 and 14 alternated, two timbres in one kick), and a setting holds for 0.1 s or while
  nearly as close. On a kick falling from 150 to 50 Hz it plays 113, 101, 72, 63, 60, 53 Hz on AUDC 6.
- **Channel 1: noise** (AUDC 8), its AUDF by the shape, so the high part's brightness picks it: AUDF 0 and 1 for
  hats and snares, 8 for a kick's click.
- **Volume** from each part's level against the loudest, the range divided by the Loudness range setting.

Measured in spectral distance (dB, lower closer), against Match the sound:

| Source | Match the sound | Drums |
|---|--:|--:|
| The separated drums, every 32 pairs | 10.55 | 8.89 |
| The same, once a frame | 10.28 | 9.68 |
| A drum loop with gaps, every 32 pairs | 13.07 | 11.90 |

On the loop, Drums is silent in every gap and each hit starts its channel within a frame. The tests check that,
the kick's pitch on one mode (within 3 semitones, where it falls fastest the 65 ms window lags), the hats off
channel 0, noise on channel 1 and the distance against Match the sound, and keep a golden.

### The mixed player
Separation gives a recording's parts, and each suits one method: drums as the TIA plays them, the rest (a bass, a
lead, a voice) as a sample. The mixed player, `sammix`, plays one of each: **channel 0 the tones**, from an update
every `units` pairs of lines, and **channel 1 a sample**, 4-bit PCM through AUDV1 with AUDC1 = AUDF1 = 0, a value
every pair of lines (7.86 kHz NTSC).
- **Why channel 1 samples at 2 lines a write.** At one a line, every line would have to write AUDV1 and every other
  line read a byte, and an update's three register writes and its reads would have to fit around them; at 2 lines
  a write the B lines read, one byte at most each, and every line has room for the slow paths. The tones' writes
  can't share a line with a second sample write at all.
- **The data, 2 bytes an update and a nibble a pair,** interleaved in the order the kernel reads it: CV0 F0 P(0,0),
  then for each update k CV(k+1) P(k,1) F(k+1) P(k,2) .. P(k,u/2-1) P(k+1,0), where CV is AUDV0 << 4 | AUDC0, F
  AUDF0 and P(k,i) the byte of update k's pairs 2i and 2i + 1 (low nibble first); what is read past the last update
  is 0. So `units` is even, 4 to 254 (an NTSC frame is then 130 pairs, a pair short, "about once a frame"). The
  data is 2 + u/2 bytes an update: 4,420 bytes a second at every 32 pairs, 4,050 at once a frame, against 3,930 for
  the sample alone. An F6 holds 3 s; 3,328 bytes a bank, the PCM player's layout and linker config.
- **The kernel, KM.** Every line writes AUDV1 on cycle 5. The A line of an update's first pair writes channel 0
  from bytes read before, AUDC on cycle 11, AUDV on 22 and AUDF on 28: the same slots between the ticks at 9, 37
  and 81 as KS's, so the model is KS's. Each B line takes a step through a vector: S0 (the sample's high nibble, the
  next update's CV), S1 (a byte), S2 (the high nibble, the next F), then SP (a byte) and SH (the high nibble) in
  turn, and SL (the next update's first byte, then the update or the end). The second pair's A line counts the
  updates. Each read may change the page or the bank. The slowest line is S2's at 72 cycles, then S0's at 71; a
  `nop` in either fails the stress runs. The steps share a page, so the player's set-up went to a subroutine to
  keep the sequence's steps in theirs.
- **The model,** `TiaSample.mixPlay`, steps both channels line by line; random updates and values play in
  Stellerator exactly as it predicts on 4K, F8, F6 across every bank, PAL, the instruction CPU, looping and frames
  of 1 to 3 pairs.

The converter, `TiaResynth.mix(tones, sample, params)`:
- **The tones** are `resynthesize` on one channel, any style, without finer pitch (KF's every-other-line service
  can't share the kernel). The drums style on one channel plays the low hits where they sound and the high part's
  noise between them.
- **The sample** is the PCM converter's target at 2 lines a write, at the tones' level per unit of the source (the
  render's RMS over the part's, as the preview measures it), so the parts keep their balance in the source, moved
  by the Balance setting, but never louder than the sample's peak at full scale: matching the balance, an organ
  under the drum loop clipped 44% of its values. The page shows the balance it got.
- **Each value is chosen beside what channel 0 plays.** The mix compresses: a value v over a channel 0 at level a
  adds L[a + v] - L[a], with L(n) = 2n / (30 + n), so a channel 0 at full volume leaves channel 1 half its range.
  `TiaSample.mixQuantize` picks the value whose rise over the pair's 4 samples of channel 0 comes closest to the
  target, with optional first-order error feedback. Beside a silent channel 0 that is plain rounding.
- **Judged** by the spectral distance of the whole render against the whole (the clip's edited sound), with the
  tones' own distance, and the sample's SNR as heard: the render less channel 0's, against its part.

On RP_edited.wav (13 s, a beat over a synth), split by SCNet into drums and the rest, every 32 pairs, spectral distance
in dB (lower closer) and bytes a second:

| Conversion | Distance | Bytes a second |
|---|--:|--:|
| PCM, one channel, every 2 lines | 6.86 | 3,930 |
| PCM, two channels, every line | 4.11 | 15,720 |
| Resynthesis, Match the sound, two channels | 8.30 | 983 |
| Mixed: the drums in the Drums style, the rest sampled | 6.90 | 4,421 |
| Mixed: the drums matched (Match the sound), the rest sampled | 6.42 | 4,421 |
| Mixed: the rest matched, the drums sampled | 7.22 | 4,421 |
| Mixed: the rest as a lead (Follow the melody, Lead), the drums sampled | 11.24 | 4,421 |

The sample comes through at 12.8-14.9 dB SNR against its part. So the mixed player sounds as close as the sample
alone at the same rate, for 12% more data, with the drums played by the TIA. That's a matter of taste the
distance can't settle: the samples are for listening.

Not done: a sample at one write a line (the kernel would need the tones' writes and reads around a write every
line), choosing the tones and the sample together (the tones are chosen first, blind to what the sample adds), and
finer pitch on the tones.

## 13. Projects, clips and separation (steps 10 and 11)

A workspace holds one recording and one way of using it: its own copy of the audio, one edit list, one set of
settings, its kept conversions. Two crops of one recording are two workspaces with two copies and nothing
between them, and a part separated from a mix would be a third. The edit list is already what makes a crop,
so the recording should be stored once and the edit lists made many.

### The model
- **A project** is one recording, stored once, with a name. It holds sources and clips.
- **A source** is audio: the original, or a part made from it. A separated part is new audio, computed once
  and stored, with how it was made (the clip and its edit list it came from, the method and its settings), so
  it can be made again or explained.
- **A clip** is what a workspace is now, less the audio: a name, its source, an edit list, conversion
  settings, kept conversions. Two crops of the beat are two clips on one source; the synth as a melody and
  the beat as samples are clips on the two separated sources.

| Store | Key | Holds |
|---|---|---|
| projects | `id` | name, dates, the original's description (kind, name, url, rate, length), sources: [{ id, name, kind 'original' or 'separated', rate, length, from: { clip, edits, method, params } }] |
| clips | `id`, index `project` | project, source, name, dates, edit list, settings |
| blobs | `<project>/original`, `<project>/<source>/pcm` | the file as loaded; each source's mono samples |
| conversions | `id`, index `clip` | as now, keyed to a clip |

localStorage keeps the last project and clip.

### Migration (IndexedDB version 2)
Every workspace becomes a project of one source (the original) and one clip, and the clip takes the
workspace's id, so its kept conversions stay keyed as they are (the index is renamed `clip`). The blobs move
to the project's keys. Nothing is lost and nothing is recomputed. The migration is a pure function of the
old records, so node can test it; the IndexedDB upgrade only applies it.

### The page
A project picker, then the project's clips. New clip starts from the current clip's edits (so a second crop
is a new clip and a different selection); rename and delete as now, and deleting a project deletes its
sources, clips and conversions. Each clip shows its source. Separate, in the edits panel, adds the parts as
sources of the project and a clip on each, named after the clip they came from ("bass line: sustained").
Export and import move a project as one zip (`project.json`, `original/<name>`, `sources/<id>.wav` as 32-bit
float, `conv/*.bin`); a version 1 workspace zip still imports, as a project of one clip.

A separated part takes about 2.3 MB per 13 s (mono, 44.1 kHz, 32-bit). Storing it, rather than separating
again on every open (about 2 s), keeps switching clips instant; the storage line already shows the total.

### Separating
Separation works on the clip's edited sound, not the whole original: crop first and it stays quick, and the
parts line up with the clip.

**Harmonic-percussive separation (HPSS, Fitzgerald 2010).** In a spectrogram, what holds is smooth along time
and what hits is smooth along frequency. A median filter along time estimates the first and one along
frequency the second; soft masks (each estimate squared, over the sum of both squared) split every bin
between them, and the inverse transform gives two signals that add back to the source exactly. Plain JS:
an STFT of 2048 with a hop of 512 and a square-root Hann window both ways, medians of 17 frames (0.2 s) and
17 bins (370 Hz). On `RP_edited.wav`, a loud beat over a synth (13.1 s, mono 44.1 kHz), in node:
- 1.8 s; the parts add back to the source within 90 dB.
- Sustained -19.6 dB, hits -24.8 dB, the source -17.7.
- The hits take the beat's attacks, hats and snares. A kick's body is a low tone decaying over a fifth of a
  second, smooth along time and narrow in frequency, so it stays with the sustained part: under 150 Hz that
  part is -20.7 dB against -29.2, and its low band still pulses with the beat (every 0.42 s, correlation
  0.76). Longer time medians (0.36 and 0.48 s) moved nothing; it is the frequency median that doesn't see
  a narrow low tone as a hit.
- By ear (the owner's), HPSS sounded better than REPET on this file.

**Repeating pattern (REPET, Rafii and Pardo 2013).** A loop at a steady tempo repeats exactly: the median of
each spectrogram bin across the periods is the loop, and the rest is what changes. At a bar (1.68 s, four
beats of 0.42 s) it moved the kick's body to the beat (under 150 Hz: -23.3 dB against the rest's -25.8), but
some still pulsed in the rest (correlation 0.68), and it needs the period: detected from the beat's
self-similarity, or from a selected bar. A second method, after HPSS.

Both run in a worker, like resynthesis, as a dependency-free `site/js/tia-separate.js` that node can test:
synthetic mixes (a held tone with clicks; a loop of noise bursts under a changing tone) must split as they
were made, and the parts must add back to the source.

### Later: machine-learned separation
Trained models separate far better than either: drums, bass, vocals and the rest as separate stems, kick
bodies included. The candidates, all with code under the MIT license (to check, with their weights):
- **Spleeter** (Deezer, 2019): a U-Net on spectrograms, 2, 4 or 5 stems; TensorFlow.
- **Open-Unmix** (2019): an LSTM on spectrograms, 4 stems; PyTorch.
- **Demucs** (Meta; v4 is Hybrid Transformer Demucs): waveform and spectrogram together, the best of the
  three in published comparisons; PyTorch.

In the page they would run through a runtime for converted models (ONNX Runtime Web on WebAssembly or
WebGPU, or TensorFlow.js), in a worker, on the clip's edited sound, giving one source per stem.

What that costs, and why it is a separate step:
- **A download of tens to hundreds of MB** of weights, and a runtime of several MB: far more than the page
  is. It would load only when asked for, the first time, like Stellerator, and be cached by the browser.
- **The editor's rule so far is no dependencies.** The model and runtime would be pinned by URL and SHA-256 and
  checked, as `emulatorjs.mk` pins EmulatorJS, and fetched only with the owner's agreement; nothing would be
  downloaded or vendored before that.
- **The weights' license**, separate from the code's: models trained on research datasets may carry their
  terms. To check before serving them from the site.
- **Speed is unknown:** Demucs on a CPU in WebAssembly may take longer than the clip. To measure.
- **Tests:** the plumbing (stems in, sources out) can be tested with a stub; the model itself only by
  listening and by measuring on known mixes.

Order: projects and clips first (the migration is the risky part), then HPSS, then REPET, then, if wanted,
a machine-learned model.

### Built (step 10)
- **`site/js/sample-projects.js`** (`TiaProjects`, browser and node) holds the records and nothing else: new
  projects and clips, blob keys, the migration, and the zip metadata both ways. A source names its blob
  (`pcm`), so the original keeps version 1's key (`<project>/pcm`) and a made source gets `<project>/<source>/pcm`.
- **The migration** gives a workspace's project and clip the workspace's id, so its blob keys, the last-open
  setting (now a clip's id) and its conversions' key all hold; a conversion's `ws` becomes `clip`. It runs in the
  IndexedDB upgrade's own transaction (reading the old workspaces and conversions, writing the new records,
  dropping the old store), so it is all or nothing.
- **The page** has a Project bar (picker, Rename, Delete, Export, Import) and a Clip bar (picker, New clip,
  Rename, Delete). New clip starts from the current clip's edits and settings. A project keeps at least one
  clip, so a lone clip's Delete is off: delete the project. Deleting a project deletes its blobs, clips and
  their conversions.
- **The zip** is `project.json` (format `tiamat-sample-project`, version 2), `original/<name>`,
  `sources/<id>.wav` (32-bit float) for made sources, `conv/<id>.bin`. Import gives every record a new id, so a
  project imported twice is two projects; a version 1 zip (`workspace.json`) imports as a project of one clip.
- **Tested** in node (the migration, the metadata both ways, a clip's copy of its edits, a refused zip) and in
  Chrome: a workspace with an edit and a kept conversion made by the previous build, opened by this one in the
  same profile, came back as a project and clip with both; a second clip, export, import of that and of the
  previous build's zip, deleting a clip and a project all worked, without errors. (Serving two builds at one
  address, Chrome's cache gave the old page to the new run until the cache was turned off: a reminder that a
  real visitor's first load after a deploy may mix old and new files.)

### Built (step 11): HPSS
- **`site/js/tia-separate.js`** (`TiaSeparate.hpss`, browser, worker and node): the measured method above, its
  sizes in seconds and hertz so it holds at any rate (a window of 46 ms, a power of two in samples: 2048 at 44.1
  kHz; medians of 0.2 s and 370 Hz). Insertion-sorted medians: 0.8 s for the 13 s beat-over-synth file in node,
  0.9 s in the page, against 1.8 s for the prototype.
- **The parts add back exactly** (to rounding, -170 dB). The prototype's frames left the first and last few
  hundred samples under fewer than four windows, so the parts added back only within -41 dB where a sound starts
  loud; the frames now start a window less a hop before the sound and run past its end.
- **The page's Separate button** works on the clip's edited sound in `tia-separate-worker.js` (or on the page if
  workers fail), with its progress on the button, and adds two sources to the project (`<part>-<id>`, kind
  `separated`, with `from`: the clip, its source and edits, the method and settings, the part) and a clip on
  each, named "<clip>: sustained" and "<clip>: hits", with the clip's settings. The clip it came from stays.
  Deleting a separated source's last clip deletes the source and its samples; the original always stays. Export
  writes each source as `sources/<id>.wav` (32-bit), import reads it back.
- **Tested** in node (a held tone with clicks every quarter second: the tone goes to what holds, the clicks to
  what hits, and the parts add back; a sound shorter than the window, silence, another rate; the worker gives
  the same parts) and in Chrome on the beat-over-synth file: separate, open the hits clip and convert it, export
  (5.8 MB, the two parts as 32-bit WAVs) and import, delete a part's clip (its source goes), without errors.

### Built (step 11): REPET
- **`TiaSeparate.repet`** shares HPSS's spectrogram and its inverse (`stft`, `split`, which hands one part a mask and
  the other the rest, so they add back exactly). The model of what repeats is each bin's median across the
  periods; a bin's share of it is min(model, bin) / bin.
- **The period** is a selection's length, when the page has one (select one repeat, a bar), else the beat
  spectrum's: each bin's power correlated with itself at each lag (bins up to 8 kHz), averaged and normalized
  at lag 0, and the lag of its highest peak between 0.8 s (a bar rather than a beat) and a third of the sound
  (three repeats at least, for a median). With no peak, it says so and asks for a selection.
- **The page's Separate** has a method: Holds / hits (HPSS) or Repeats / rest (REPET), whose parts are
  "<clip>: repeats" and "<clip>: rest", and whose message gives the period used.
- **Measured** on a drum loop repeating every 0.5 s (a 60 Hz thump and a noise burst) under a tune that changes
  every 0.37 s: with the period given, 96% of the loop goes to what repeats (2% of the tune), and 98% of the tune
  to the rest; found, the period was 1.0 s (two loops), with the same split. HPSS on the same mix keeps 87% of
  the loop, its thumps, with what holds. On the beat-over-synth file it found 3.40 s (two bars of 1.68 s) and
  split it into repeats at -18.5 dB and the rest at -30.2, in 0.3 s; the parts add back to -170 dB.

### Built (step 11): SCNet
**Choosing the model.** A survey of the ONNX exports of music separation networks (2026-12-17):
- Demucs (htdemucs and its variants, 84-316 MB) separates well (drums SDR about 10.1 dB), but its weights are not
  MIT: its maintainer wrote that they are "provided only for scientific purposes" (facebookresearch/demucs#327),
  whatever community upload pages say. Not for a public site.
- Spleeter's 2019 networks are much weaker, and Deezer has not said what license its weights carry.
- **SCNet** (Tong et al., ICASSP 2024): its author confirmed in writing that its weights are MIT and may be
  redistributed, ONNX exports included, with attribution (starrytong/SCNet#35). audiojs's int8 export of the small
  network is 12.9 MB (drums SDR 9.44 dB on the MUSDB18 previews; the large one, 45.1 MB, 10.26 dB), made for
  onnxruntime-web, its STFT outside the graph. The small one was chosen: the best drums per MB by far.

All of these were trained on MUSDB18, which is licensed for educational use; whether that reaches the weights no
project has settled. A free site with the credits asked for is what the author allowed.

**The pieces**, no one else's web project, only the runtime and the model:
- **`onnx.mk`** pins onnxruntime-web 1.31.1's WebAssembly build (`ort.wasm.min.js`, `ort-wasm-simd-threaded.mjs` and
  `.wasm`, 14.9 MB) from jsDelivr and `scnet.int8.onnx` at a revision of audiojs/scnet on Hugging Face, each by
  SHA-256. `make site` downloads them once into `build/downloads/onnx` (as `emulatorjs.mk` does EmulatorJS) and
  copies the runtime to `js/onnx/` and the model to `models/`; nothing is committed.
- **`site/js/tia-separate-ml.js`** (`TiaSeparateML.demix`) is everything around the network, from the model card and
  @audio/neural-separate's account of Music-Source-Separation-Training's `demix()`: the input at 44.1 kHz, mono as
  both channels, normalized by its mean and deviation; an input over 16.5 s reflected out at both ends; segments of
  485,100 samples every quarter of one, weighted by linear fades over a tenth (none at the first's start or the
  last's end) and divided by the summed weights; a segment past the end reflected out when more than half is input,
  else zero-padded; per segment `SCNet.forward`'s padding (to an odd number of hops, so 476 frames), the STFT (n
  4096, hop 1024, no window, scaled by 1/sqrt(4096), centered with reflect padding), the network, the inverse
  (divided by the frames' overlap). Each stem comes back with both channels averaged, by the deviation; the rest
  is the source less the drums, so the two add back exactly. Four stems keeps the network's drums, bass and vocals,
  and "other" is the source less those three (the network's other plus what the four left out), so the four add
  back exactly too.
- **`site/js/tia-separate-ml-worker.js`** loads the runtime and the model with the first job (the download's progress
  on the button) and keeps them; one thread, as GitHub Pages can't send the headers threads need. The page's methods
  are Drums / rest (model) and Four stems (model), one run of the network either way; the tools page credits SCNet, Music-Source-Separation-Training, audiojs and
  onnxruntime-web.
- **Overlap**, beside the method when it is the model's: Standard (each moment in four segments, as above), Half
  overlap (two: a segment every half of one, the same fades) or No overlap (one: back to back, no fades), `demix`'s
  `options.overlap` 4, 2 or 1. The work is in proportion to the segments, so half and a quarter of the time; the
  joins every 11 s can show with none. A source of 11-16.5 s takes as few segments at the standard (two or three: its
  ends are reflected out only past that), and half overlap would take more, so `demix` runs the overlap asked for or
  more, whichever takes the fewest segments (more on a tie), and says which (`overlap`, kept in the part's params). A
  3-minute song takes 69, 34 and 17. On the beat-over-synth file three times over (39.4 s, four stems: 18, 9 and 4
  segments) it took 206, 101 and 47 s. Against the standard, each stem's difference under the whole mix: half overlap
  drums -31.9 dB, bass -30.9, vocals -54.2, other -29.5; none -28.0, -29.7, -51.8, -25.5 (that file's bass is 29 dB
  under the mix and its vocals 49, so against themselves they differ far more: 2.6 and 4.9 dB at half overlap).

**Measured**, in Chrome (headless, this Mac, WebAssembly, one thread) on the 13.1 s beat-over-synth file: 22 s, two
segments of about 10 s each (four stems: 23 s). Below 150 Hz, where the kick's body is:

| Method | The beat's part | The other part |
|---|--:|--:|
| HPSS (hits) | -29.2 dB | -20.7 dB |
| REPET (repeats, a bar) | -23.3 dB | -25.8 dB |
| SCNet (drums) | -20.2 dB | -31.4 dB |

and the rest's low band no longer pulses with the beat. **Tested** in node with stand-in networks (one handing its
input back as the drums gives the input less its mean, within -147 dB, through one segment, two and the reflected
ends; one giving nothing gives no drums; another rate comes back at its own; the parts add back; one handing its input back as the bass gives it back
as the bass, and the four stems add back) and in Chrome
through the page's controls; half and no overlap give the stand-in's drums back as exactly, in 9 and 4 segments
for 40 s where the standard takes 18.

**What didn't make it faster** (measured in Chrome on this Mac; the work is on the local branch
`separate-parallel-shelved`):

- **WebGPU.** onnxruntime-web's WebGPU build (its own 28.7 MB WebAssembly) put every node on the GPU but separated the
  13.1 s file in 21.3 s against 22.4 s. SCNet's 12 LSTMs (3 dual-path blocks; 86% of the steps along time or the
  time-FFT bins, 14% along the 57 bands) run one GPU program a step, 4,974 a segment, and the GPU's time grows with the
  work: two or four sessions at once took 9.4 s a segment each.
- **Patching the model.** The batch (1) and the segment (476 frames) are numbers in the graph: the input, about 20
  Reshape shapes, the LSTMs' initial states and four constant time-FFT matrices. Copies patched to batch 4 (equal to
  four runs within 6e-6) or to 22 s and 44 s segments were no faster per second of audio on either backend (WebGPU
  0.86-0.91 s against 0.88), and on WebAssembly batch 4 and 44 s ran out of its 4 GB; the longer segments drifted
  from the standard result (24.9 dB at 22 s, 21.4 dB at 44 s; SCNet was trained on 11 s).
- **Workers.** Segments on a pool of workers, each with its own session, were about 3x faster with 4, the output the
  same to the bit, but each worker's WebAssembly memory grows to 1.23 GB with its first segment (the network's
  intermediate tensors; 159 MB for the session) and never shrinks: 4.9 GB for four. Threads inside one session would
  share one copy, but need the cross-origin isolation headers GitHub Pages can't send.

## Sources

- Stella TIA audio: github.com/stella-emu/stella, src/emucore/tia/Audio.cxx, AudioChannel.cxx
- 6502.ts: github.com/6502ts/6502.ts, src/machine/stella/tia/PCMAudio.ts, PCMChannel.ts; repo files
  js/stellerator-embedded.js.map, js/js7800.min.js
- Mixing lineage: Chris Brenner, "TIA Sounding Off In The Digital Domain", AtariAge topic 249865;
  pkg.go.dev/github.com/jetsetilly/gopher2600/hardware/tia/audio/mix
- Waveforms: 7800.8bitdev.org, Atari 2600 VCS Sound Frequency and Waveform Guide
- TIunA: github.com/AYCEdemo/twin-tiuna (this repo's tiuna/); Furnace doc/7-systems/tia.md
- SAM2600: rossumur.github.io/SAM2600, hackaday.io/project/174316-sam-2600
- Sound Coder: demozoo.org/productions/34339; AtariAge topic 198229
- TIAtune: github.com/utz82/tiatune; audio2fourbits: little-scale.blogspot.com/2009/06/audio2fourbits.html
- AtariAge threads: 256280 (4-bit PCM), 298816 (when is AUDV read), 370460 (8-bit audio), 298498
  (WaveTari), blog 138 entry 5907 (wav2ataripl)
- Separation: D. Fitzgerald, "Harmonic/percussive separation using median filtering", DAFx 2010; Z. Rafii and
  B. Pardo, "REpeating Pattern Extraction Technique (REPET)", IEEE TASLP 2013; Spleeter (Deezer), Open-Unmix,
  Demucs (Meta): their repositories on GitHub
- Web: MDN audio codecs guide, Using AudioWorklet, storage quotas and eviction; web.dev
  storage-for-the-web; WebKit bug 226922; Mozilla bugs 865553, 1377893
- Libraries: github.com/katspaugh/wavesurfer.js, github.com/bbc/peaks.js, github.com/discordier/sam,
  masswerk.at/mespeak, npm kokoro-js, github.com/diffusionstudio/vits-web,
  github.com/jakearchibald/idb-keyval, github.com/pkalogiros/AudioMass, github.com/Daninet/rubberband-wasm

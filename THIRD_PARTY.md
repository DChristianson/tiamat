# Third-party code and credits

TIAMAT's own code is under the [MIT License](LICENSE). This repository and the web site also include
the following, each under its own license.

## Emulators (web site)

- **js7800**, the Atari 7800 emulator on the Tiamat 7800 page (`js/js7800.min.js`), by raz0red.
  GNU General Public License, version 2; the full text is in `js/js7800.min.js.LICENSE.txt`.
  Source: <https://github.com/raz0red/js7800>. The build here is from the `keyportari` branch of
  <https://github.com/DChristianson/js7800/tree/keyportari>, which adds KeyPortari key mappings.
- **Stellerator** from **6502.ts**, the Atari 2600 emulator on the demos page
  (`js/stellerator.js`, `js/stellerator-embedded.js`), by Christian Speckner. MIT License.
  Source: <https://github.com/6502ts/6502.ts>. The bundles also contain tslib (Microsoft, 0BSD;
  notice in `js/stellerator.js.LICENSE.txt`), async-mutex, microevent.ts, screenfull, seedrandom,
  thumbulator.ts, worker-rpc and other npm packages under their own permissive licenses.

## Tools page (ABC translator)

- **abcjs** 6.7.3 (`js/abcjs-basic-min.js`), by Paul Rosen and Gregory Dyke: the staff notation in the
  ABC translator on the Tools page, and a second reader of ABC in the translator tests. MIT License; the text is in
  `js/abcjs-basic-min.js.LICENSE.txt`. Source: <https://github.com/paulrosen/abcjs>.

## Cartridge code

- **`src/a26_elf/vcsLib.h`**, the interface to the ELF cartridge loader on the Atari 2600, from the
  PlusCart firmware in United Carts of Atari by Al_Nafuur and contributors
  (<https://github.com/Al-Nafuur/United-Carts-of-Atari>). GNU General Public License, version 3. The
  2600 ELF cartridge (`tiamat_elf.a26`) is built with it, so that ROM is distributed under GPLv3,
  with its complete source in this repository; the rest of TIAMAT stays MIT.
- **`src/a26_demos/include/vcs.h` and `macro.h`**, the standard 2600 headers distributed with
  [DASM](https://dasm-assembler.github.io/) (<https://github.com/dasm-assembler/dasm>). DASM itself is
  GPLv2; these companion headers carry no separate license text.
- **cc65** runtime and libraries are linked into the 7800 cartridge; `src/a78/exehdr.s` replaces
  cc65's 7800 header. cc65 is under the zlib license: <https://github.com/cc65/cc65>.
- The PAL color mapping in the 2600 demos is by Al_Nafuur at AtariAge.

## Music

- **Korobeiniki** is a traditional Russian folk song.
- **The Entertainer** is by Scott Joplin (1902, public domain); the arrangement in the examples is
  by Karri.
- The **Amen break** example is a drum pattern after "Amen, Brother" by The Winstons (1969).

## Test data

- **O'Neill's Music of Ireland** transcriptions in `test/abc/corpus/oneills/`: forty tunes in ABC by
  the contributors to the O'Neill's Project (1997-2000), from
  <https://trillian.mit.edu/~jc/music/book/ONeills/_1850/>. GNU General Public License, version 2 or
  later; the text is in that folder's `COPYING`, and its `NOTICE.md` credits each transcriber. The
  music (Francis O'Neill, 1903) is in the public domain.
- **Examples from the ABC 2.1 standard** in `test/abc/standard/`, by Chris Walshaw
  (<https://abcnotation.com/wiki/abc:standard:v2.1>). Creative Commons
  Attribution-NonCommercial-ShareAlike 3.0; see that folder's `LICENSE.md`.

The goldens made from these files carry the same licenses. The build does not use them.

## Fonts

The web pages load Archivo, IBM Plex Mono and Silkscreen from Google Fonts (SIL Open Font License);
they are not included in this repository.

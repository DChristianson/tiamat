import re
import sys

from dataclasses import dataclass, asdict, field
from math import log

#
# parse tuning information
#


def cents(f1, f2):
    return 1200 * log(f1 / f2, 2)

def de_to_en(name: str):
    name = name.replace('b','a#')
    name = name.replace('h','b')
    return name

@dataclass
class Note:
    cx: int
    fx: int
    system: str
    name: str
    output_freq: float
    target_freq: float
    cents: float = field(init=False)

    def __post_init__(self):
        self.cents = cents(self.output_freq, self.target_freq)

# Distortion: 0 & 11
# Waveform  : always high
#             (used to output 4-bit samples by changing the volume very fast)
# Clockspeed: pixelclock/114


# Distortion: 1
# Waveform  : 001010000111011
# Clockspeed: pixelclock/114

# Pitch   NTSC    Note    Freq    Cent    PAL     Note    Freq    Cent
# -----   ----    ----    ----    ----    ---     ----    ----    ----



_cx_pat = re.compile(r'^Distortion: (.*)')
_header = re.compile(r'^Pitch (.*)')
_splitter = re.compile(r'\s+')
_below = re.compile(r'below')
_silent = re.compile(r'silent')
_and = re.compile(r'\s+[&]?\s*')


def until(fp, pattern):
    while True:
       line = fp.readline()
       if not line:
           return None
       line = line.strip()
       if pattern.match(line):
          return line

def skip(fp):
    fp.readline()

def parse(fp):
    while True:
        distortion = until(fp, _cx_pat)
        if distortion is None:
            break
        distortions = _cx_pat.match(distortion).group(1).strip()
        cx_list = list(int(i) for i in _and.split(distortions))
        until(fp, _header)
        skip(fp)
        while True:
            line = fp.readline().strip()
            if '' == line:
                break
            if _silent.search(line):
                continue
            if _below.search(line):
                break
            fx, freq_ntsc, note_ntsc, target_ntsc_freq, _, freq_pal, note_pal, target_pal_freq, _ =  _splitter.split(line)
            for cx in cx_list:
                yield Note(
                    cx=cx,
                    fx=int(fx),
                    system='ntsc',
                    target_freq=float(target_ntsc_freq),
                    freq=float(freq_ntsc)
                    name=de_to_end(note_ntsc)
                )
                yield Note(
                    cx=cx,
                    fx=int(fx),
                    system='pal',
                    target_freq=float(target_ntsc_freq),
                    freq=float(freq_pal),
                    target_freq=float(target_pal_freq),
                    name=de_to_en(note_pal)
                )
        

pitch_map = [[]] * 16
for note in parse(sys.stdin):
    pitch_map = distortion_maps[note.cx]
    fi

note_names_en = ['a','a#','b','c','c#','d','d#','e','f','f#','g','g#']
system_maps = {}
for system in ['ntsc', 'pal']:
    system_map = {}
    for n in note_names_en:
        for o in range(0, 9):
            note = 
            system_map[f'{n}{o}'] = 

    system_map = system_maps[note.system]
    if 
    print(asdict(note))

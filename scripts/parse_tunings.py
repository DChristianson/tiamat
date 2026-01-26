import re
import sys

from dataclasses import dataclass, asdict

#
# parse tuning information
#



@dataclass
class Note:
    voice: str
    name: str
    cx: int
    fx: int
    setup: str


# -------------------------------------------------------------------
# SETUP #1
# -------------------------------------------------------------------

# ------------------------------
#  6 001 Bass
#  7 010 Pitfall
# ------------------------------
#  #  Note NTSC PAL   Bass Code  Pitfall Code
# --  ---- ---  ---  ----------- -----------
#  0   b5  +45  +32  [%00100000] [%01000000]


_divider = re.compile(r'^---+')
_splitter = re.compile(r'\s+')
_id_elide = re.compile(r'(\([^)]+\))|[^a-zA-Z0-9_ ]')

def normalize_id(s):
    s = _id_elide.sub('', s)
    s = s.strip().replace(' ', '_')
    s = s.lower()
    return s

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
        section = until(fp, _divider)
        if section is None:
            break
        if len(section) > 50:
            setup = normalize_id(fp.readline().strip())
            skip(fp)
        else:
            voices = []
            while True:
                line = fp.readline().strip()
                if _divider.match(line):
                    break
                cx, _, voice = _splitter.split(line, 2)
                voices.append({"voice": normalize_id(voice), "cx": cx})
            skip(fp)
            skip(fp)
            while True:
                line = fp.readline().strip()
                if '' == line:
                    break
                fx, name, _ =  _splitter.split(line, 2)
                for v in voices:
                    yield Note(setup=setup, voice=v['voice'], cx=v['cx'], fx=fx, name=name)

setup_voice_maps = {}
for note in parse(sys.stdin):
    if not note.setup in setup_voice_maps:
        setup_voice_maps[note.setup] = {}
    voice_maps = setup_voice_maps[note.setup]
    if not note.voice in voice_maps:
        voice_maps[note.voice] = {}
    voice_map = voice_maps[note.voice] 
    if note.name in voice_map:
        print(f'found note {note.name} twice in {note.voice}')
        continue
    voice_map[note.name] = note

note_names_en = ['a','a#','b','c','c#','d','d#','e','f','f#','g','g#']
for setup, voice_maps in setup_voice_maps.items():
    print(f'{setup.upper()}_TUNING')
    for o in range(0, 9):
        for n in note_names_en:
            note_name = f'{n}{o}'
            found = False
            for voice, voice_map in voice_maps.items():
                note = voice_map.get(note_name)
                if note:
                    found = True
                    print(f'    byte {note.cx}, {note.fx} ; {voice}/{note_name}')
            if not found:
                print(f'    byte -1, -1 ; {note_name}')

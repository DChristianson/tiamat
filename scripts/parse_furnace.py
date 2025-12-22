import itertools
import re
import sys


def sliding_window(iterable, n=2, step=1):
    iterables = list(itertools.islice(iterable, i, None, step) for i, iterable in enumerate(itertools.tee(iterable, n)))  
    return zip(*iterables)

## Patterns

_section = re.compile('# (?P<name>.*)')
_subsection = re.compile('## (?P<name>.*)')
_orders = re.compile('(?P<order>[0-9A-F]+) [|] (?P<ch0>[0-9A-F]+) (?P<ch1>[0-9A-F]+)')
_order = re.compile ('----- ORDER (?P<order>[0-9A-F]+)')
_line = re.compile('(?P<line>[0-9A-F]+) [|](?P<note0>...) .. .. ....[|](?P<note1>...) .. .. ....')


#----- ORDER 00
#00 |D-5 01 .. ....|OFF .. .. ....
#01 |... .. .. ....|... .. .. ....
#02 |E-5 01 .. ....|... .. .. ....
#03 |... .. .. ....|... .. .. ....


def tokenize(stream):
    for line in stream:
        m = _section.match(line)
        if not m:
            continue
        section_name = m.group('name')
        if 'Subsongs' == section_name:
            break
    print(section_name)
    for line in stream:
        m = _subsection.match(line)
        if not m:
            continue
        song_name = m.group('name')
        break
    print(song_name)

    song_order = []
    orders = {}
    for line in stream:
        m = _orders.match(line)
        if m:
            song_order.append([int(m.group('ch0'), base=16), int(m.group('ch1'), base=16)])
        m = _order.match(line)
        if m:
            current_order = int(m['order'], base=16)
            orders[current_order] = []
        m = _line.match(line)
        if m:
            orders[current_order].append([m.group('note0'), m.group('note1')])

    return song_order, orders

_note_trans = str.maketrans({'_': '', '-': '', '#': 's'})

def normalize(note: str, last: str):
    match note:
        case 'OFF':
            return '~'
        case '...':
            return last
        case _:
            return note.translate(_note_trans)

def decode(stream):
    song_order, orders = tokenize(stream)
    last = ['...', '...']
    for order0, order1 in song_order:
        for i in range(0, 16):
            ch0, ch1 = normalize(orders[order0][i][0], last[0]), normalize(orders[order1][i][1], last[1])
            yield (ch0, ch1)
            last = [ch0, ch1]


for bar in sliding_window(sliding_window([ch0 for ch0, ch1 in decode(sys.stdin)], 2, 2), 4, 4):
    phrase = []
    for a, b in bar:
        if a != b:
            phrase.append(f'[{a} {b}]')
        else:
            phrase.append(a)        
    print('[' + ' '.join(phrase) + ']')
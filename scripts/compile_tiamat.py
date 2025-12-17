import sys

_openclose = '<>[]'
_operators = '*'
_whitespace = ' \r\n\t'
_comment = ';'
_newline = '\n'

def tokenize(stream):
    for line in stream:
        token = ''
        for i, c in enumerate(line):
            if c in _openclose:
                if '' != token:
                    yield token
                    token = ''
                yield str(c)
                continue
            if c in _whitespace:
                if '' != token:
                    yield token
                    token = ''
                continue
            if c in _operators:
                if '' != token:
                    yield token
                    token = ''
                yield str(c)
                continue
            if c in _comment:
                break
            token += c
        if '' != token:
            yield token
            token = ''
        yield _newline

def load_symfile(file):
    symbol_map = {}
    return symbol_map


symbols = {} 
with open('assets/font8x8.symfile') as fp:
    for i, line in enumerate(fp):
        symbol = line.strip()
        symbols[symbol] = i

codes = {
    '4x': symbols['MULT_4'],
    '3x': symbols['MULT_3'],
    '2x': symbols['MULT_2'],
    '<': symbols['CHOOSE_START'],
    '>': symbols['CHOOSE_END'],
    '[': symbols['SUBCYCLE_START'],
    ']': symbols['SUBCYCLE_END'],
    '~': symbols['SYMBOL_N___'],
    'kd': symbols['SYMBOL_N_KD'],
    'hh': symbols['SYMBOL_N_HH'],
    'sn': symbols['SYMBOL_N_SN'],
}

for note in ['a', 'as', 'b', 'c', 'cs', 'd', 'ds', 'e', 'f', 'fs', 'g', 'gs']:
    note_root = 'SYMBOL_N_' + note.upper()
    if len(note) == 1:
        note_root += '_'
    for octave in range(0, 8):        
        note_name = note_root + str(octave)
        code = note + str(octave)
        if note_name in symbols:
            codes[code] = symbols[note_name]

def transpile(tokens):
    token_codes = ', '.join(str(codes[token.lower()]) for token in tokens)
    legend = ' '.join(tokens)
    return f'    byte {token_codes} ; {legend}'


token_buffer = []
for token in tokenize(sys.stdin):
    if token == _newline:
        if len(token_buffer) > 0:
            print(transpile(token_buffer))
            token_buffer = []
        continue
    token_buffer.append(token)
if len(token_buffer) > 0:
    print(transpile(token_buffer))
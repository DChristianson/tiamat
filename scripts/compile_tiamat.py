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

notes = ['a', 'as', 'b', 'c', 'cs', 'd', 'ds', 'e', 'f', 'fs', 'g', 'gs']

for note in notes:
    note_root = 'SYMBOL_N_' + note.upper()
    if len(note) == 1:
        note_root += '_'
    for octave in range(0, 8):        
        note_name = note_root + str(octave)
        code = note + str(octave)
        if note_name in symbols:
            codes[code] = symbols[note_name]

def compile(tokens):
    stack = []
    program = []
    event_counter = 0
    last_operator_index = -1
    last_gate_index = -1

    def push_context():
        stack.append(event_counter)
        stack.append(last_operator_index)
        stack.append(last_gate_index)

    def pop_context():
        nonlocal last_gate_index, last_operator_index, event_counter
        last_gate_index = stack.pop()
        last_operator_index = stack.pop()
        event_counter = stack.pop()

    def check_unary_multiply():
        if last_gate_index > -1 and program[last_operator_index].startswith("CYCLE"):
            program.append(f'BCNE({last_operator_index + 1})')
            pop_context()

    for token in tokens:
        match token:
            case '>':
                if last_gate_index > -1:
                    program[last_gate_index] = program[last_gate_index].replace('X', str(last_operator_index))
                pop_context()

            case ']':
                program[last_operator_index] = program[last_operator_index].replace('X', str(event_counter))
                pop_context()

            case '<':
                push_context()
                event_counter = 0
                last_gate_index = len(program)
                last_operator_index = len(program)
                program.append('GATE0(X)')
                continue

            case '[':
                if last_gate_index > -1 and last_gate_index < len(program) - 1:
                    program[last_gate_index] = program[last_gate_index].replace('X', str(len(program)))
                    last_gate_index = len(program)
                    program.append('SKIP(X)')
                push_context()
                event_counter = 0
                last_gate_index = -1
                last_operator_index = len(program)
                program.append('CYCLE(X)')
                continue

            case '4x'|'3x'|'2x':
                if last_gate_index > -1 and last_gate_index < len(program) - 1:
                    program[last_gate_index] = program[last_gate_index].replace('X', str(len(program)))
                    last_gate_index = len(program)
                    program.append('SKIP(X)')
                push_context()
                event_counter = 0
                last_gate_index = len(program)
                last_operator_index = len(program)
                program.append(f'CYCLE({token[0]})')
                continue

            case _:
                if last_gate_index > -1 and last_gate_index < len(program) - 1:
                    program[last_gate_index] = program[last_gate_index].replace('X', str(len(program)))
                    last_gate_index = len(program)
                    program.append('SKIP(X)')
                program.append(token)

        print(event_counter, last_operator_index, last_gate_index, token, stack, program[last_operator_index].startswith("CYCLE"))
        check_unary_multiply()
        event_counter += 1

    return program

def transpile(tokens):
    token_codes = ', '.join(str(codes[token.lower()]) for token in tokens)
    legend = ' '.join(tokens)
    return f'    byte {token_codes} ; {legend}'

all_tokens = []
token_buffer = []
total = 0
for token in tokenize(sys.stdin):
    if token == _newline:
        if len(token_buffer) > 0:
            print(transpile(token_buffer))
            token_buffer = []
        continue
    all_tokens.append(token)
    token_buffer.append(token)
if len(token_buffer) > 0:
    print(transpile(token_buffer))
print(f'    ; {len(all_tokens)} bytes')

for index, code in enumerate(compile(all_tokens)):
    print(index, code)

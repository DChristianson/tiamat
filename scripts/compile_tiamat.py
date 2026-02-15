import enum
import sys

_openclose = '<>[]'
_operators = '@!*+-,|?'
_whitespace = ' \r\n\t'
_comment = ';'
_newline = '\n'
_openclose_reverse = {
    '<': '>',
    '[': ']',
    '>': '<',
    ']': '['
}

_operator_precedence = {
    ' ': 0,
    ',': 0,
    '+': 1,
    '-': 1,
    '|': 1,
    '?': 2,
    '*': 3,
    '@': 4,
    '!': 4,
}

def tokenize(stream):
    """
    Tokenize input stream
    
    :param stream: Input stream
    """
    for line in stream:
        token = ''
        ws = False
        for i, c in enumerate(line):
            if c in _openclose:
                if '' != token:
                    yield token
                    ws = False
                    token = ''
                yield str(c)
                continue
            if c in _whitespace:
                if not (ws or '' == token):
                    yield token
                    token = ''
                token = ' '
                ws = True
                continue
            if c in _operators:
                if '' != token:
                    yield token
                    ws = False
                    token = ''
                yield str(c)
                continue
            if c in _comment:
                ws = False
                break
            if ws:
                yield token
                token = ''
                ws = False
            token += c
        if '' != token:
            yield token
            token = ''
        yield _newline

def load_symfile(file):
    symbol_map = {}
    return symbol_map

_SYMBOLS = (
    [str(i) for i in range(0, 10)] +
    [chr(i) for i in range(97, 123)] + 
    list("_+-*!|@?^%.,=[]<>() ")
)

symbols = {} 
for i, symbol in enumerate(_SYMBOLS):
    symbols[symbol] = i
symbols['~'] = symbols['_']

notes = ['a', 'as', 'b', 'c', 'cs', 'd', 'ds', 'e', 'f', 'fs', 'g', 'gs']

class ILCodes(enum.Enum):
    CYCLE = 0x80
    ALTER = 0xc0
    BCNE = 0xe0
    STOP = 0xff

def is_cycle_end(evt):
    return isinstance(evt, list) and evt[0] == ILCodes.BCNE
    
def il_alter(cycles_per_second, event_count, skip):
    return [ILCodes.ALTER, cycles_per_second, event_count, skip]

def il_cycle(cycles_per_second, event_count, skip):
    return [ILCodes.CYCLE, cycles_per_second, event_count, skip]

def il_pop(address):
    return [ILCodes.BCNE, address]

def compile(tokens):
    """
    Compile tokens into intermediate code
    """
    output_queue = []
    cycle_stack = []
    operator_stack = []
    event_count = 0

    def push_event(evt):
        nonlocal output_queue
        if isinstance(evt, list):
            output_queue.extend(evt)
        else:
            output_queue.append(evt)

    def replace_event(index, evt):
        nonlocal output_queue
        assert(isinstance(evt, list))
        output_queue[index:index+len(evt)] = evt

    def pop_event():
        nonlocal output_queue
        if len(output_queue) >= 2 and output_queue[-2] == ILCodes.BCNE:
            evt = output_queue[-2:]
            output_queue[-2:] = []
        else:
            evt = output_queue.pop()
        return evt

    def apply_operator(op):
        nonlocal event_count
        match op:
            case ' ':
                pass

            case '@':
                multiplier = int(pop_event())
                # get last operation to modify
                evt = pop_event()
                if is_cycle_end(evt):
                    _, cycle_start = evt
                    cycle_mode, cycle_speed, cycle_event_count, cycle_skip = output_queue[cycle_start:cycle_start+4]
                    replace_event(cycle_start, [
                        cycle_mode,
                        cycle_speed / multiplier,
                        cycle_event_count * multiplier,
                        cycle_skip
                    ])
                else:
                    cycle_start = len(output_queue)
                    push_event(il_cycle(1 / multiplier, multiplier, 0))
                    output_queue.append(evt)
                push_event(il_pop(cycle_start))
                event_count += multiplier - 1

            case '!':
                multiplier = int(pop_event())
                # get last operation to modify
                evt = pop_event()
                if is_cycle_end(evt):
                    _, cycle_start = evt
                    cycle_mode, cycle_speed, cycle_event_count, cycle_skip = output_queue[cycle_start:cycle_start+4]
                    replace_event(cycle_start, [
                        cycle_mode,
                        cycle_speed,
                        cycle_event_count * multiplier,
                        cycle_skip
                    ])
                else:
                    cycle_start = len(output_queue)
                    push_event(il_cycle(1, multiplier, 0))
                    push_event(evt)
                push_event(il_pop(cycle_start))
                event_count += multiplier - 1

            case '*':
                multiplier = int(pop_event())
                # get last operation to modify
                evt = pop_event()
                if is_cycle_end(evt):
                    _, cycle_start = evt
                    cycle_mode, cycle_speed, cycle_event_count, cycle_skip = output_queue[cycle_start:cycle_start+4]
                    replace_event(cycle_start, [
                        cycle_mode,
                        cycle_speed * multiplier,
                        cycle_event_count * multiplier,
                        cycle_skip
                    ])
                else:
                    cycle_start = len(output_queue)
                    push_event(il_cycle(multiplier, multiplier, 0))
                    push_event(evt)
                push_event(il_pop(cycle_start))

            case '?':
                # get last operation and increase skip ratio
                evt = pop_event()
                if is_cycle_end(evt):
                    _, cycle_start = evt
                    cycle_mode, cycle_speed, cycle_event_count, cycle_skip = output_queue[cycle_start:cycle_start+4]
                    replace_event(cycle_start, [
                        cycle_mode,
                        cycle_speed,
                        cycle_event_count,
                        cycle_skip + 1
                    ])
                else:
                    cycle_start = len(output_queue)
                    push_event(il_cycle(1, 1, 1))
                    push_event(evt)
                push_event(il_pop(cycle_start))

            case '|':
                # get last two operations
                # merge with random playback
                raise ValueError(f'Operator not implemented {op}')

            case '+' | '-':
                # get last two operations
                # post note modifier logic
                raise ValueError(f'Operator not implemented {op}')
        
            case _:
                raise ValueError(f'Operator not implemented {op}')

    for token in tokens:
        match token:
            case '>' | ']':
                last_token = None
                open_token = _openclose_reverse[token]
                while len(operator_stack) > 0:
                    last_token = operator_stack.pop()
                    if last_token == open_token:
                        break
                    apply_operator(last_token)
                assert last_token == open_token, f'Mismatched {token} found'
                cycle_start = cycle_stack.pop()
                cycle_mode, _, _, cycle_skip = output_queue[cycle_start:cycle_start+4]
                if token == ']':
                    replace_event(cycle_start, [cycle_mode, event_count, event_count, cycle_skip])
                elif token == '>':
                    replace_event(cycle_start, [cycle_mode, 1, event_count, cycle_skip])
                event_count = cycle_stack.pop() + 1
                push_event(il_pop(cycle_start))

            case '<':
                cycle_stack.append(event_count)
                cycle_stack.append(len(output_queue))
                push_event(il_alter(1, 'Y', 0))
                operator_stack.append(token)
                event_count = 0

            case '[':
                cycle_stack.append(event_count)
                cycle_stack.append(len(output_queue))
                push_event(il_cycle('X', 'Y', 0))
                operator_stack.append(token)
                event_count = 0

            case ' ' | ',':
                predecence = _operator_precedence[token]
                while len(operator_stack) > 0:
                    last_token = operator_stack[-1]
                    if last_token in _openclose:
                        break
                    last_precedence = _operator_precedence[last_token]
                    if last_precedence >= predecence:
                        apply_operator(operator_stack.pop())
                    else:
                        break
            
            case '*' | '@' | '!' | '+' | '-' | '|' | '?':
                predecence = _operator_precedence[token]
                while len(operator_stack) > 0:
                    last_token = operator_stack[-1]
                    if last_token in _openclose:
                        break
                    last_precedence = _operator_precedence[last_token]
                    if last_precedence >= predecence:
                        apply_operator(operator_stack.pop())
                    else:
                        break
                operator_stack.append(token)

            case _:
                event_count += 1
                push_event(token)

    while len(operator_stack) > 0:
        apply_operator(operator_stack.pop())

    return output_queue

# def transpile(tokens):
#     token_codes = ', '.join(str(symbols[tc.lower()]) for token in tokens for tc in token)
#     legend = ''.join(tokens)
#     return f'    byte {token_codes} ; {legend}'

all_tokens = []
token_buffer = []
total = 0
for token in tokenize(sys.stdin):
    if token == _newline:
        # if len(token_buffer) > 0:
        #     print(transpile(token_buffer))
        #     token_buffer = []
        continue
    all_tokens.append(token)
    # token_buffer.append(token)
# if len(token_buffer) > 0:
#     print(transpile(token_buffer))
# print(f'    ; {len(all_tokens)} bytes')

for _, code in enumerate(compile(all_tokens)):
    print(code)

#!/usr/bin/env python3
import re
import sys

# (mnemonic, addressing_mode): (opcode, cycles)
OPINFO = {
    ("adc", "imm"): (0x69, 2), ("adc", "zp"): (0x65, 3), ("adc", "zpx"): (0x75, 4), ("adc", "abs"): (0x6D, 4),
    ("adc", "absx"): (0x7D, 4), ("adc", "absy"): (0x79, 4), ("adc", "indx"): (0x61, 6), ("adc", "indy"): (0x71, 5),
    ("and", "imm"): (0x29, 2), ("and", "zp"): (0x25, 3), ("and", "zpx"): (0x35, 4), ("and", "abs"): (0x2D, 4),
    ("and", "absx"): (0x3D, 4), ("and", "absy"): (0x39, 4), ("and", "indx"): (0x21, 6), ("and", "indy"): (0x31, 5),
    ("asl", "acc"): (0x0A, 2), ("asl", "zp"): (0x06, 5), ("asl", "zpx"): (0x16, 6), ("asl", "abs"): (0x0E, 6), ("asl", "absx"): (0x1E, 7),
    ("bcc", "rel"): (0x90, 2), ("bcs", "rel"): (0xB0, 2), ("beq", "rel"): (0xF0, 2), ("bmi", "rel"): (0x30, 2),
    ("bne", "rel"): (0xD0, 2), ("bpl", "rel"): (0x10, 2), ("bvc", "rel"): (0x50, 2), ("bvs", "rel"): (0x70, 2),
    ("bit", "zp"): (0x24, 3), ("bit", "abs"): (0x2C, 4),
    ("brk", "impl"): (0x00, 7),
    ("clc", "impl"): (0x18, 2), ("cld", "impl"): (0xD8, 2), ("cli", "impl"): (0x58, 2), ("clv", "impl"): (0xB8, 2),
    ("cmp", "imm"): (0xC9, 2), ("cmp", "zp"): (0xC5, 3), ("cmp", "zpx"): (0xD5, 4), ("cmp", "abs"): (0xCD, 4),
    ("cmp", "absx"): (0xDD, 4), ("cmp", "absy"): (0xD9, 4), ("cmp", "indx"): (0xC1, 6), ("cmp", "indy"): (0xD1, 5),
    ("cpx", "imm"): (0xE0, 2), ("cpx", "zp"): (0xE4, 3), ("cpx", "abs"): (0xEC, 4),
    ("cpy", "imm"): (0xC0, 2), ("cpy", "zp"): (0xC4, 3), ("cpy", "abs"): (0xCC, 4),
    ("dec", "zp"): (0xC6, 5), ("dec", "zpx"): (0xD6, 6), ("dec", "abs"): (0xCE, 6), ("dec", "absx"): (0xDE, 7),
    ("dex", "impl"): (0xCA, 2), ("dey", "impl"): (0x88, 2),
    ("eor", "imm"): (0x49, 2), ("eor", "zp"): (0x45, 3), ("eor", "zpx"): (0x55, 4), ("eor", "abs"): (0x4D, 4),
    ("eor", "absx"): (0x5D, 4), ("eor", "absy"): (0x59, 4), ("eor", "indx"): (0x41, 6), ("eor", "indy"): (0x51, 5),
    ("inc", "zp"): (0xE6, 5), ("inc", "zpx"): (0xF6, 6), ("inc", "abs"): (0xEE, 6), ("inc", "absx"): (0xFE, 7),
    ("inx", "impl"): (0xE8, 2), ("iny", "impl"): (0xC8, 2),
    ("jmp", "abs"): (0x4C, 3), ("jmp", "ind"): (0x6C, 5),
    ("jsr", "abs"): (0x20, 6),
    ("lda", "imm"): (0xA9, 2), ("lda", "zp"): (0xA5, 3), ("lda", "zpx"): (0xB5, 4), ("lda", "abs"): (0xAD, 4),
    ("lda", "absx"): (0xBD, 4), ("lda", "absy"): (0xB9, 4), ("lda", "indx"): (0xA1, 6), ("lda", "indy"): (0xB1, 5),
    ("ldx", "imm"): (0xA2, 2), ("ldx", "zp"): (0xA6, 3), ("ldx", "zpy"): (0xB6, 4), ("ldx", "abs"): (0xAE, 4), ("ldx", "absy"): (0xBE, 4),
    ("ldy", "imm"): (0xA0, 2), ("ldy", "zp"): (0xA4, 3), ("ldy", "zpx"): (0xB4, 4), ("ldy", "abs"): (0xAC, 4), ("ldy", "absx"): (0xBC, 4),
    ("lsr", "acc"): (0x4A, 2), ("lsr", "zp"): (0x46, 5), ("lsr", "zpx"): (0x56, 6), ("lsr", "abs"): (0x4E, 6), ("lsr", "absx"): (0x5E, 7),
    ("nop", "impl"): (0xEA, 2),
    ("ora", "imm"): (0x09, 2), ("ora", "zp"): (0x05, 3), ("ora", "zpx"): (0x15, 4), ("ora", "abs"): (0x0D, 4),
    ("ora", "absx"): (0x1D, 4), ("ora", "absy"): (0x19, 4), ("ora", "indx"): (0x01, 6), ("ora", "indy"): (0x11, 5),
    ("pha", "impl"): (0x48, 3), ("php", "impl"): (0x08, 3), ("pla", "impl"): (0x68, 4), ("plp", "impl"): (0x28, 4),
    ("rol", "acc"): (0x2A, 2), ("rol", "zp"): (0x26, 5), ("rol", "zpx"): (0x36, 6), ("rol", "abs"): (0x2E, 6), ("rol", "absx"): (0x3E, 7),
    ("ror", "acc"): (0x6A, 2), ("ror", "zp"): (0x66, 5), ("ror", "zpx"): (0x76, 6), ("ror", "abs"): (0x6E, 6), ("ror", "absx"): (0x7E, 7),
    ("rti", "impl"): (0x40, 6), ("rts", "impl"): (0x60, 6),
    ("sbc", "imm"): (0xE9, 2), ("sbc", "zp"): (0xE5, 3), ("sbc", "zpx"): (0xF5, 4), ("sbc", "abs"): (0xED, 4),
    ("sbc", "absx"): (0xFD, 4), ("sbc", "absy"): (0xF9, 4), ("sbc", "indx"): (0xE1, 6), ("sbc", "indy"): (0xF1, 5),
    ("sec", "impl"): (0x38, 2), ("sed", "impl"): (0xF8, 2), ("sei", "impl"): (0x78, 2),
    ("sta", "zp"): (0x85, 3), ("sta", "zpx"): (0x95, 4), ("sta", "abs"): (0x8D, 4), ("sta", "absx"): (0x9D, 5),
    ("sta", "absy"): (0x99, 5), ("sta", "indx"): (0x81, 6), ("sta", "indy"): (0x91, 6),
    ("stx", "zp"): (0x86, 3), ("stx", "zpy"): (0x96, 4), ("stx", "abs"): (0x8E, 4),
    ("sty", "zp"): (0x84, 3), ("sty", "zpx"): (0x94, 4), ("sty", "abs"): (0x8C, 4),
    ("tax", "impl"): (0xAA, 2), ("tay", "impl"): (0xA8, 2), ("tsx", "impl"): (0xBA, 2), ("txa", "impl"): (0x8A, 2),
    ("txs", "impl"): (0x9A, 2), ("tya", "impl"): (0x98, 2),

    # Illegal opcode used by this project.
    ("dcp", "zp"): (0xC7, 5), ("dcp", "zpx"): (0xD7, 6), ("dcp", "abs"): (0xCF, 6),
    ("dcp", "absx"): (0xDF, 7), ("dcp", "absy"): (0xDB, 7), ("dcp", "indx"): (0xC3, 8), ("dcp", "indy"): (0xD3, 8),
}

BY_OPCODE = {v[0]: v[1] for v in OPINFO.values()}
BRANCHES = {"bcc", "bcs", "beq", "bmi", "bne", "bpl", "bvc", "bvs"}


class State:
    def __init__(self):
        self.running = 0
        self.started = False


def parse_number(token: str):
    t = token.strip()
    if not t:
        return None
    if t.startswith("#"):
        t = t[1:]
    if t.startswith("<") or t.startswith(">"):
        t = t[1:]
    if t.startswith("$"):
        try:
            return int(t[1:], 16)
        except ValueError:
            return None
    if t.startswith("%"):
        try:
            return int(t[1:], 2)
        except ValueError:
            return None
    if re.fullmatch(r"\d+", t):
        return int(t, 10)
    return None


def addr_mode(mnemonic: str, operand: str):
    op = operand.strip()
    op_u = op.upper()
    if not op:
        return "impl"
    if mnemonic in BRANCHES:
        return "rel"
    if op_u == "A":
        return "acc"
    if op_u.startswith("#"):
        return "imm"
    if op_u.startswith("(") and op_u.endswith(",X)"):
        return "indx"
    if op_u.startswith("(") and op_u.endswith("),Y"):
        return "indy"
    if op_u.startswith("(") and op_u.endswith(")"):
        return "ind"

    if op_u.endswith(",X"):
        base = op[:-2].strip()
        n = parse_number(base)
        return "zpx" if n is None or n < 0x100 else "absx"

    if op_u.endswith(",Y"):
        base = op[:-2].strip()
        n = parse_number(base)
        if mnemonic in {"ldx", "stx"}:
            return "zpy" if n is None or n < 0x100 else "absy"
        return "absy" if n is None or n >= 0x100 else "zpy"

    n = parse_number(op)
    if mnemonic in {"jsr", "jmp"}:
        return "abs"
    return "zp" if n is None or n < 0x100 else "abs"


def split_label(code: str):
    stripped = code.lstrip()
    indent = code[:len(code) - len(stripped)]

    if ":" in stripped:
        first, after = stripped.split(":", 1)
        if re.fullmatch(r"[A-Za-z_\.][\w\.]*", first):
            return indent, first + ":", after.strip()
    return indent, "", stripped


def decode_instruction(code: str):
    indent, label, rest = split_label(code)
    if not rest:
        return None

    parts = rest.split(None, 1)
    mnemonic_raw = parts[0].lower()
    mnemonic = mnemonic_raw if mnemonic_raw.startswith(".") else mnemonic_raw.split(".", 1)[0]
    operand = parts[1].strip() if len(parts) > 1 else ""

    if mnemonic == ".byte":
        first = operand.split(",", 1)[0].strip()
        value = parse_number(first)
        if value is not None and 0 <= value <= 0xFF and value in BY_OPCODE:
            return {
                "indent": indent,
                "label": label,
                "rest": rest,
                "mnemonic": mnemonic,
                "operand": operand,
                "opcode": value,
                "cycles": BY_OPCODE[value],
            }
        return None

    mode = addr_mode(mnemonic, operand)
    info = OPINFO.get((mnemonic, mode))
    if info is None and mode in {"zpx", "zpy", "zp"}:
        info = OPINFO.get((mnemonic, "abs"))
    if info is None and mode in {"absx", "absy"}:
        info = OPINFO.get((mnemonic, "zpx")) or OPINFO.get((mnemonic, "zpy"))
    if info is None:
        return None

    opcode, cycles = info
    return {
        "indent": indent,
        "label": label,
        "rest": rest,
        "mnemonic": mnemonic,
        "operand": operand,
        "opcode": opcode,
        "cycles": cycles,
    }


def is_wsync_write(mnemonic: str, operand: str):
    if mnemonic not in {"sta", "stx", "sty"}:
        return False
    op_clean = operand.replace(" ", "").upper()
    return op_clean.startswith("WSYNC")


def annotate_line(raw_line: str, state: State):
    line = raw_line.rstrip("\n")
    code_part = line.split(";", 1)[0].rstrip()
    if not code_part.strip():
        return {"keep": line, "prefix": None, "comment": None}

    decoded = decode_instruction(code_part)
    if decoded is None:
        return {"keep": line, "prefix": None, "comment": None}

    opcode = decoded["opcode"]
    cycles = decoded["cycles"]

    if state.started:
        sum_after = (state.running + cycles) % 76
        sum_text = str(sum_after)
    else:
        sum_after = state.running
        sum_text = "NA"

    if decoded["label"]:
        prefix = f"{decoded['indent']}{decoded['label']} {decoded['rest']}"
    else:
        prefix = f"{decoded['indent']}{decoded['rest']}"

    comment = f"; OP=${opcode:02X} CYC={cycles} SUM={sum_text}"

    if is_wsync_write(decoded["mnemonic"], decoded["operand"]):
        state.started = True
        state.running = 0
    elif state.started:
        state.running = sum_after

    return {"keep": None, "prefix": prefix.rstrip(), "comment": comment}


def main():
    state = State()
    entries = []
    max_prefix = 0

    for raw in sys.stdin:
        entry = annotate_line(raw, state)
        entries.append(entry)
        if entry["prefix"] is not None:
            max_prefix = max(max_prefix, len(entry["prefix"]))

    for entry in entries:
        if entry["prefix"] is None:
            print(entry["keep"])
        else:
            pad = " " * (max_prefix - len(entry["prefix"]) + 1)
            print(f"{entry['prefix']}{pad}{entry['comment']}")


if __name__ == "__main__":
    main()

import argparse
import json
import sys
from typing import List, Dict


def parse_note(n: str):
	try:
		return int(n)
	except:
		return None

def parse_hex(hexstr, bits):
    value = int(hexstr, 16)
    if value & (1 << (bits - 1)):
        value -= 1 << bits
    return value

def encode_pitch_table(pitch_table: List, fromNote: int = None, toNote: int = None):
	indices = list(parse_hex(e['index'], 32) for e in pitch_table)
	max_code = toNote if toNote is not None else max(indices)
	min_code = fromNote if fromNote is not None else min(indices)
	print(f'got codes {max_code}, {min_code}', file=sys.stderr)
	num_codes = max_code - min_code + 1
	name_data = list(str(i) for i in range(min_code, max_code + 1))
	audcx_data = [0] * num_codes
	audfx_data = [0] * num_codes
	frac_data = [0] * num_codes
	for entry in pitch_table:
		note = parse_hex(entry['index'], 32) 
		if note < min_code or note > max_code:
			continue
		index = note - min_code
		name = entry['name']
		name_data[index] = name
		audcx = parse_hex(entry['audcx'], 32)
		audcx_data[index] = audcx
		freq = parse_hex(entry['audfx'], 32)
		audfx = freq >> 8
		audfx_data[index] = audfx
		frac = freq & 0xff
		frac_data[index] = frac
	return audcx_data, audfx_data, frac_data, name_data

def encode_deltas(audfx_data: List, frac_data: List):
	# period change for one semitone up, in 1/256ths of an AUDF step. The divider is
	# AUDF + 1. 3678 is (1 - 2^(-1/12)) * 65536, also used in the 2600 ELF driver.
	return [(((audfx << 8) + frac + 256) * 3678) >> 16 for audfx, frac in zip(audfx_data, frac_data)]

def from_json(file):
	with open(file) as fp:
		return json.load(fp)

if __name__ == "__main__":

	# Parse arguments
	parser = argparse.ArgumentParser(description = "", prog = "tiamat_compile_pitch_table")
	parser.add_argument("source", help = "Source file")
	parser.add_argument("--pitch-table", default=None)
	parser.add_argument("--from-note", default=None)
	parser.add_argument("--to-note", default=None)
	parser.add_argument("--format", choices=["dasm", "ca65"], default="dasm", help="byte directive style (default: dasm)")
	args = parser.parse_args()

	print('reading pitch tables', file=sys.stderr)
	tunings = from_json(args.source)

	name_filter = args.pitch_table.upper() if args.pitch_table is not None else None
	if name_filter is not None and name_filter not in (name.upper() for name in tunings):
		parser.error(f'no pitch table {args.pitch_table} in {args.source}, expected one of: {", ".join(tunings)}')
	byte = '.byte' if args.format == 'ca65' else 'byte'
	from_note = parse_note(args.from_note)
	to_note = parse_note(args.to_note)

	print('processing tunings', file=sys.stderr)
	for name, pitch_table in tunings.items():
		table_name = name.upper()
		if name_filter is not None and table_name != name_filter:
			continue
		audcx_data, audfx_data, frac_data, name_data = encode_pitch_table(pitch_table, from_note, to_note)

		origin = '* - 1' if args.format == 'ca65' else '. - 1'
		print(f'NOTE____ = 0')
		for i, note_name in enumerate(name_data):
			note_name = note_name.upper().replace('#', 's')
			print(f'NOTE_{note_name} = {i + 1}')
		print()

		print(f'SCALE_AUDCX_{table_name} = {origin}')
		for i, audcx in enumerate(audcx_data):
			print(f'    {byte} {audcx} ; {name_data[i]} ({i})')
		print()
		
		print(f'SCALE_AUDFX_{table_name} = {origin}')
		for i, audfx in enumerate(audfx_data):
			print(f'    {byte} {audfx} ; {name_data[i]} ({i})')
		print()
		
		print(f'SCALE_FRAQ_{table_name} = {origin}')
		for i, frac in enumerate(frac_data):
			print(f'    {byte} {frac} ; {name_data[i]} ({i})')
		print()

		# for pitch bend, only the 7800 driver uses these
		deltas = encode_deltas(audfx_data, frac_data)
		for part, values in (('LO', [d & 0xff for d in deltas]), ('HI', [d >> 8 for d in deltas])):
			print(f'SCALE_DELTA{part}_{table_name} = {origin}')
			for i, value in enumerate(values):
				print(f'    {byte} {value} ; {name_data[i]} ({i})')
			print()

#
# adapted from hammersdev's TIuna 2 TIA export
#
import argparse
import os   # File system operations


def process_data(data : str) -> str:
	idata = bytearray.fromhex(data)

	pos = 0
	while pos < len(idata):
		ib = idata[pos]
#		print(f"byte 0x{ib:02x}")
		if ib == 0xE0:
			# 11100000 x x x  loop/end
			# I guess this is used as the end marker without additional bytes - at least we do so now
			print(f'loop/end')
			print(f'{hex(ib)}')
			pos += 1
		elif ib == 0xC0:
			# 11000000        bank end
			# Not needed because we don't do bankswitching
			print("0xC0 bank end removed")
			pos += 1
		elif ib & 0x80:
			# 1vcwxxxx .      dt vol/set ctrl/set wait/wait
			count = 0
			if ib & 0x40:
				count += 1
			if ib & 0x20:
				count += 1
			if ib & 0x10:
				count += 1
			count = (count - 1 + 1) >> 1
			extra = len(idata) - pos - 1
			if extra < count:
				print(f"Count is {count}, extra ist {extra}")
				exit(1)
			print(f'dt vol/set ctrl/set wait/wait')
			print(f'{hex(ib)}.{count}')
			pos += count + 1
		elif (ib & 0xE0) == 0x60:
			# 011xxxxx x      set freq (second byte is frac)
			# Get frac value and inc freq when over half way up
			ibf = idata[pos + 1]
			print(f'set freq')
			print(f'{hex(ib)}.{hex(ibf)}')
			print(f'freq = {(ib & 0x1F)+ (ibf / 256.0)}')
			pos += 2
		elif (ib & 0xE0) == 0x40:
			# 010xxxxx        set freq hi
			print("0x40 found")
			exit(1)
		elif ib == 0x3F:
			# 00111111 w      set wait
			print(f'wait')
			print(f'{hex(ib)}.{hex(idata[pos+1])}')
			pos += 2
		elif ib == 0x3E:
			# 00111110 x      sync
			print(f'sync')
			print(f'{hex(ib)}.{hex(idata[pos+1])}')
			pos += 2
		elif (ib & 0xC0) == 0x00:
			# 00xxxxxx x      call
			print(f'call')
			print(f'{hex(ib)}.{hex(idata[pos+1])}')
			pos += 2
		else:
			print(f"Unknown command 0x{ib:02x}")
			exit(1)

def main() -> None:

	# Parse arguments
	parser = argparse.ArgumentParser(description = "Parse frequencies from code", prog = "TIunA2TIA")
	parser.add_argument("sourcefilename", metavar = "source_filename", help = "Source file")
	args = parser.parse_args()

	if not os.path.exists(args.sourcefilename):
		print(f"File '{args.sourcefilename}' not found")
		return -1

	done = 0


	# Open file and parse through
	with open(args.sourcefilename, "r") as file_handle:
		for line in file_handle:
			if done:
				break
			line_stripped = line.strip()
			if not line_stripped:
				continue

			match line_stripped[0]:
				case '.':
					if (
						(line_stripped.find(".section") == 0)
						or
						(line_stripped.find(".endsection") == 0)
						or
						(line_stripped.find(".align") == 0)
					):
						continue
					if line_stripped.find(".text") == 0:
						# Now this is what it's all about
						data = line_stripped[line_stripped.find("x\"") + 2 : line_stripped.rfind("\"")].lower()
						if len(data) & 1:
							print(f"Data length error")
							exit(-1)
						# Convert data if possible
						process_data(data)
				case _:
					pass

	return

if __name__ == "__main__":

	main()














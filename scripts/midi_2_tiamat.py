import argparse

from mido import MidiFile


note_names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B", "C"]

def main():
    # Parse arguments
    parser = argparse.ArgumentParser(description = "Convert Midi file to Tiamat Note Sequence", prog = "midi_2_tiamat")
    parser.add_argument("source", metavar = "source", help = "Source file")
    args = parser.parse_args()
    
    midi = MidiFile(args.source, clip=True)

    for i, track in enumerate(midi.tracks):
        print(f"\nTrack {i}: {track.name}")
        for msg in track:
            print(msg.type)
            if msg.type != 'note_on':
                 continue
            name_index = int(msg.note % 12)
            octave = int(msg.note / 12) - 1
            print(msg)
            print(f'{note_names[name_index]}{str(octave)}')


if __name__ == "__main__":
	main()


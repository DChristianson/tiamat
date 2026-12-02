# Atari 7800 Ring Tuning

## Ring tuning 

“Ring tuning” is a method of alternating between multiple TIA frequency settings to producing a "ringing" sound that approximates a desired frequency. It is based on frequency interpolation techniques used by the [TiUNA]((https://github.com/AYCEdemo/twin-tiuna) audio driver developed by [Natt Akuma](https://github.com/akumanatt).

## Practical implementation and data flow

In the ring-tuning routines, the values of the TIA's AUDF0/AUDF1 (frequency) and AUDC0/AUDC1 (control) registers are manipulated at
fixed intervals using hardware interrupts.

The flow is:

1. The main loop in [src/a78/main.c](src/a78/main.c#L180-L201) runs `update_audio()` once per frame while playback is active.
2. `update_audio()` in [src/a78/audio_driver.s](src/a78/audio_driver.s#L18-L50) examines the current note for each channel.
3. For a normal note write the desired frequency data into shadow registers:
   - `_audfq1` / `_audf1`
   - `_audfq0` / `_audf0`
4. The NMI handler in [src/a78/audio_interrupt.s](src/a78/audio_interrupt.s#L8-L41) is what actually updates the TIA based on a combination of the target frequency (_audf0/_audf1) and the accumulated fractional (_audfq0/_audfq1) quotient.

The key trick is the export aliasing in [src/a78/audio_interrupt.s](src/a78/audio_interrupt.s#L4-L9):

- `_audq0 := _audq0_lda + 1`
- `_audfq0 := _audfq0_adc + 1`
- `_audf0 := _audf0_lda + 1`

This means the code in `audio_driver.s` is writing to what look like ordinary variables, but those labels are actually patching the code of the NMI handler to make it produce audio at a given frequency.



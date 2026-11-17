# FM-1 Emulator notes

Clean-room: written from the open pi32v2 instruction table (CC0) and the open m-bootloader spec (MIT). No GPL emulator code used.

## Status
- M1: panel UI, firmware library (IndexedDB), GitHub releases list.
- M2 (done): CPU core, both cores, interrupts, timers, RTOS boot, SPI NOR flash, CRC16 engine, P33 bridge, ADC, indirect register port at 0x11800.
- M3 (in progress): SPI1 ST7789 LCD draws the real V1.6 UI in the page (about 9 s after Boot). Next: key matrix, encoders, MIDI.

## Layout
- `js/pkg.js` .fwsc de-weave, ENC cipher, key search, app area decrypt, ELF loader
- `tools/gen-isa.py` table to `js/isa-data.js`; `js/isa.js` decoder
- `js/cpu.js` syntax-driven executor; `js/bus.js` memory map; `js/periph.js` devices; `js/boot.js` handoff
- `tools/trace.js firmware.fwsc [steps] [log] [addr] [count]` headless run and state dump; `tools/dis.js`

## Facts used
- RAM 0x01C00000..0x01C80000, ROM 0x01E00000, flash window 0x02000000 (decrypted app area), entry 0x02000140 in V1.6
- rep with a count register leaves the register at 0 (inferred from firmware loop shape)
- testset.b sets Z when the lock byte was already held (inferred from spinlock shape)
- Regs pushed with rets: rets at the lowest address (assumed)

## Peripheral facts learned
- CRC16 engine 0x13500: +4 seed/result, bytes written to +0, CCITT poly 0x1021, seed 0. The sdfile directory check needs it (file table at 0x02000000, 32 byte entries: crc16, offset, size, flags, 16 byte name).
- Indirect register port 0x11800: +4 write (addr<<8|data), bit 14 requests a read, bit 15 reports done.
- Audio clock block 0x20000: writing 1 to +0x1C latches a counter into +0x20 and self-clears.
- SPI1 0x11D00 LCD: CS PC7, D/C PC8; DMA control 0x2021 swaps bytes in each 16 bit pixel; ST7789 init then 240x240 RGB565 big endian. Interrupt source 20 is the SPI1 ISR (not wired yet).
- '.p' parallel forms use fields d/a/b; the fallback maps them onto r/s/t.
- Boot takes about 115M cycles of idle waiting (time warped) before the UI appears.

## Audio and input status
- Encoders and keys are contacts in the SPI2-scanned matrix (js/keys.js). Encoder counts live in RAM at base 0x1c33ee0 + 5272 + 20 * n (+0 down, +4 up).
- MIDI in: UART0 0x12100, bytes go to the RX DMA buffer (+0x1C), count at +0x28, source 20 (js/uart.js). The firmware ring takes the bytes.
- I2S 0x12e00 source 11 (js/i2s.js): CON bits 15:12 flip per block, +8 holds the block flags. The ISR only does real work when the block interval matches [base+796] (about 1114103 timer counts), so TTMR_PER_INSTR is 1.5 and the period 742735 instructions.
- Output is queued to an AudioWorklet (js/audio.js, 48 kHz stereo, 256 frames per block, guessed).
- Open: the tx buffers stay silent. Core 1 only ever gets one init command (mailbox 0x1c32400); no render commands are posted, and nothing writes the mixer buffer at 0x1c1b3a0. The trigger for rendering is not found yet.

## Synth trigger search (open)
- Core 1 main loop polls a job byte at 0x1c11400 (1 = job, type at +1). Nothing on core 0 writes it in 250M instructions, with or without MIDI notes, I2S blocks, or any single matrix contact held (all 66 column/row combos probed).
- The I2S ISR does run its full path and posts to the RTOS, but no render job follows. The LCD shows the OSC page, "001 PIANO 3".
- The ADC reads only channel 31 in this model, so the volume pot is not an ADC input here.
- Untested here: GitHub release downloads (the sandbox blocks the API). Felucca, ChoralRootFM1, JIANT and melodee builds are not checked.

## Second pass at the render trigger (still open)
- "dx7_cpu0" and "app_core" are thread names in a table at 0x2043a86 and 0x2043a98. The init path at 0x20209e0 creates the dx7 thread with an event object at base+3700 (0x1c34d54). The I2S ISR posts to that event on every block (1c01914 then 20580ec), but the object's waiter list stays empty, so no thread is blocked on it.
- TIMER1 (source 5, handler 0x202ab4a) is the RTOS software-timer queue, not audio.
- Core 1 has two job paths: byte 0x1c11400 and per-channel slots (576 bytes each from 0x1c48b40, flag at +0x80). Neither is written by core 0 in 250M instructions.
- Next idea: find the dx7 thread's entry from the create call at 0x20209ea (args: name, prio 30, stack 768) and check whether that thread ever runs. Compare against the DX7.bin overlay load path.

## Synth output found
- The dx7 thread (entry 0x1c09548) waits on the I2S event, hands blocks to core 1, and core 1 renders mono floats (512 per block, ping-pong) into the buffers listed at 0x1c0fd40 + 8 and + 12. The I2S tx DMA buffers stay silent in this firmware path.
- A MIDI note-on (UART) produces a smooth waveform with peak about 0.1. Block length 512 at 44.1 kHz fits the nominal block timing (1114103 timer counts at 96 MHz).
- i2s.grab() reads those float blocks, converts to Int16 stereo and feeds the AudioWorklet. Real-time playback needs about 64 MIPS, so the page underruns until the emulator speeds up (M5).

## Performance
- Decode cache is direct-mapped arrays (bus.js), parallel ops reuse scratch arrays, cores step in chunks of 64. About 4.1M to 6.0M instr/s in node with the synth active (8M/s in the browser worker with both cores).
- The CPU now runs in js/worker.js; the page only draws frames (up to 30 per second), plays audio blocks and sends keys, knobs and notes.
- Real time needs about 64M instr/s. The remaining cost is the closure-based executors (field lookups by dynamic key). Next step is a block translator for core 1's DSP loops (0x1c03800 to 0x1c03bc0 and 0x1c0bfc0 to 0x1c0c180).

## Speed round 2
- Wait-loop parking (machine.js attachSpin): a core that repeats one loop iteration with identical registers, RAM-only reads and no new writes is parked until an interrupt or another core writes a word it read. The idle `rti` spin on core 0 parks the same way (cpu.js).
- Translated blocks (cpu.stepBlock): up to 48 decoded instructions run without per-instruction dispatch, ending at unconditional transfers; conditional branches exit the block dynamically. Blocks are keyed by start pc and invalidated by an epoch bump when RAM code pages are written.
- Key matrix scan interval is 4000 instructions per column phase.
- Result: 4.1M to 22M cycles/s in node with identical LCD frames and audio. The headless browser run shows about 0.36x real time for audio.
- Tried scaling the virtual clock (3 counts per instruction, 371k instructions per block): the firmware's boot timing breaks, so reverted.

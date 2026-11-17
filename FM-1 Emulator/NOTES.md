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

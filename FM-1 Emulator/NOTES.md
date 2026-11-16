# FM-1 Emulator notes

Clean-room: written from the open pi32v2 instruction table (CC0) and the open m-bootloader spec (MIT). No GPL emulator code used.

## Status
- M1: panel UI, firmware library (IndexedDB), GitHub releases list.
- M2 (in progress): package decode, decoder from table, CPU core, boot handoff. V1.6 boots through startup, cache init and spinlocks, then waits on a RAM flag in the OS init (needs interrupts, timers, second core).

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

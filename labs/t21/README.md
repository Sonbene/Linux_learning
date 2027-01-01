# T21 — Device Tree: read-only synthetic lab

All addresses, bindings prefixed `edu,`, controller indices and signal wiring
are invented solely for a teaching fixture. **Never boot these DTBs, deploy
them, bind a driver to them, or use their addresses to access MMIO.**
No board or root privileges required. A real pin map must be confirmed from
the exact revision schematic, SoC TRM and upstream binding.

- Linux, WSL2 or disposable VM: `make check` builds the C model and validates
  BE cells, range translation, exact boundary, malformed lengths and overflow.
- With `dtc` and `fdtget` (Ubuntu package `device-tree-compiler`):
  `make dt-check` compiles both fixture trees in a temp directory, verifies
  properties and the phandle, contrasts a disabled parent, decompiles and
  recompiles. This is **not** schema validation or Linux probe verification.
  A roundtrip may print warnings because decompilation uses numeric phandles.
- For manual inspection: `dtc -I dts -O dtb -i . -o board.dtb board.dts`,
  `dtc -I dtb -O dts -o roundtrip.dts board.dtb`, and
  `fdtget -t x board.dtb /soc@48000000/gpio@10000 reg`.
- Cell values printed by `fdtget -t x` are hexadecimal; decimal offset 21 is
  printed as 15. Do not treat the phandle number as a fixed ABI.
- `make clean` removes only lab outputs; keep the original source unchanged.

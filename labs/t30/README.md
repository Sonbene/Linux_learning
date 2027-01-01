# T30 — offline lab

Run `make check` in a temporary copy. Model output and synthetic fixtures are not evidence of a running driver or a real waveform. No root, device writes, MMIO, module loading or board access. See the lesson for the state contract, expected results and independent negative tests.

Run `make dt-check` with dtc/fdtget for offline artifact checks. Synthetic provider does not implement a PWM driver.

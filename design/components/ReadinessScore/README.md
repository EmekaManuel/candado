# ReadinessScore

A 0–100 score shown as a big number over a 40-tick lattice bar. The ticks echo the logo's grid.

- 80+ **Quantum-ready** (`locked`), 40–79 **Partly ready** (`partial`), under 40 **Not ready** (`exposed`).
- Put it in a panel beside the authority list. `summary` names the single biggest issue.
- Animate ticks filling only when the score changes after a lock (stagger 8ms per tick), never on load.

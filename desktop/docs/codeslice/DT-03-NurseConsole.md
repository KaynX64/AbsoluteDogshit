# DT-03 · NurseConsole.tsx

[Desktop slice index](../CODESLICE.md)

## DT-03 · desktop/src/features/nurse/NurseConsole.tsx

Anchor commit: `f2df80b` (base for working-tree ranges).

Presentation: `ExpectedArrivals.tsx`, `SosBand.tsx`, `nursePresentation.tsx`.

| # | Lines | Anchor | Entry point |
|---|---|---|---|
| 1 | 1-93 | — | Imports and declarations |
| 2 | 94-140 | export default function | Console state and heartbeat |
| 3 | 141-175 | const fetchLiveQueue | Live queue and SOS reads |
| 4 | 176-248 | const updateSosStatus | SOS updates, inventory and no-show counts |
| 5 | 249-333 | const fetchExpected | Expected arrivals and realtime refresh |
| 6 | 334-361 | const callNextPatient | Call the next triage patient |
| 7 | 362-418 | const waiting | Derived queue and booking metrics |
| 8 | 419-556 | <SosBand | Shared SOS and notice UI, inventory and analytics views |
| 9 | 557-579 | <ExpectedArrivals | Today's bookings list |
| 10 | 580-905 | <QrIntakeScanner | Triage, patient intake and live queue |

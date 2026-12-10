# DT-03 · NurseConsole.tsx

[Desktop slice index](../CODESLICE.md)

## DT-03 · desktop/src/features/nurse/NurseConsole.tsx

Anchor commit: `36f1e76` (base for working-tree ranges).

Presentation lives in `ExpectedArrivals.tsx`, `nursePresentation.tsx`, and the shared `../emergency/SosBand.tsx`. The console owns status requests and the closure confirmation.

| # | Lines | Anchor | Entry point |
|---|---|---|---|
| 1 | 1-95 | — | Imports and declarations |
| 2 | 96-142 | export default function | Console state and heartbeat |
| 3 | 143-181 | const fetchLiveQueue | Live queue and cancellable SOS reads |
| 4 | 182-254 | const updateSosStatus | SOS updates, inventory and no-show counts |
| 5 | 255-352 | const fetchExpected | Expected arrivals, access-scoped SOS refresh and realtime subscriptions |
| 6 | 353-380 | const callNextPatient | Call the next triage patient |
| 7 | 381-429 | const waiting | Derived queue and booking metrics |
| 8 | 430-570 | <SosBand | Shared SOS panel, action feedback and compact alerts for inventory and analytics |
| 9 | 571-593 | <ExpectedArrivals | Today's bookings list |
| 10 | 594-918 | <QrIntakeScanner | Triage, patient intake and live queue |

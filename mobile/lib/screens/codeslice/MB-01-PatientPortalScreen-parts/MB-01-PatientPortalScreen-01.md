<!-- split from mobile/lib/screens/codeslice/MB-01-PatientPortalScreen.md — part 01 of 02 -->
# MB-01 · patient_portal_screen.dart

Mobile screens slice map · [index](../../CODESLICE.md) · check from repo root: `python3 scripts/verify_codeslice.py mobile/lib/screens/codeslice .`

## MB-01 · mobile/lib/screens/patient_portal_screen.dart

| # | Lines | Anchor | Contents |
|---|---|---|---|
| 1 | 1-102 | class PatientPortalScreen | Public widget and session state |
| 2 | 103-209 | void initState | Startup, disposal and lifecycle |
| 3 | 210-340 | Future<void> _replayQueuedSosEvents | SOS replay and consent |
| 4 | 341-560 | Future<void> _initQueueSocket | Queue, pass and profile refresh |
| 5 | 561-685 | void _startHold | SOS actions and sign-out |
| 6 | 686-808 | Widget build | Lazy destinations and portal shell |

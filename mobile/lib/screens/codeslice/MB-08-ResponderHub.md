# MB-08 - ResponderHub

[Mobile slice index](../CODESLICE.md)

## MB-08 · mobile/lib/widgets/responder_hub.dart
**LOC:** 517 - **Anchor commit:** working tree

The compact strip has its own minimal presentation. ActiveIncidentCard owns the main-screen patient card and aligned action buttons. SosAlertActions retains permissions, submission guards and closure confirmation.

| # | Lines | Anchor | Description |
|---|-------|--------|-------------|
| 1 | 1-117 | `class ActiveIncidentBanner` | material_ui imports, compact status/location strip, detail shortcut and optional mute |
| 2 | 118-148 | `class ResponderHubButton` | Workspace shortcut on the health pass and profile cards |
| 3 | 149-324 | `class ResponderHub extends` | Duty controls, live location sharing and Android auto-share setting, refresh, alert cards and staff report entry |
| 4 | 325-344 | `Future<void> showResponderIncident` | Themed incident detail sheet entry point |
| 5 | 345-499 | `class ResponderIncidentDetail` | Incident details, straight-line distance, shared Maps and status controls |
| 6 | 500-517 | `class _MuteButton` | Accessible per-incident mute action |

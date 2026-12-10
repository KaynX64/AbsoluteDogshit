# MB-07 · EmergencyAlertService

Mobile slice map · [index](../CODESLICE.md)

## MB-07 · mobile/lib/services/emergency_alert_service.dart
**LOC:** 1255 · **Anchor commit:** working tree

| # | Lines | Anchor | Description |
|---|-------|--------|-------------|
| 1 | 1-29 | `_firebaseMessagingBackgroundHandler` | Background Firebase initialization |
| 2 | 30-84 | `_generateWavBytesIsolate` | Fallback WAV synthesized only if the alarm asset fails |
| 3 | 85-168 | `enum DeliveryStatus` | Delivery UI state, session fields and live location controller |
| 4 | 169-327 | `void beginSession` | Authentication binding, account auto-share preference, sign-out and Android push retirement fallback |
| 5 | 328-402 | `void setForeground` | Foreground lifecycle, reconnect recovery and authenticated socket |
| 6 | 403-510 | `void _clearAccess` | Capability and tier refresh, live location share creation and session guards |
| 7 | 511-751 | `Future<bool> refreshIncidents` | Single-flight roster, status actions, read-only report APIs, shared counts, PDFs and permission recovery |
| 8 | 752-787 | `Future<void> setDutyMode` | Local mode persistence and registration retry |
| 9 | 788-889 | `Future<bool> initializeFirebase` | FCM streams, foreground hints and cold/warm tap verification |
| 10 | 890-966 | `Future<String?> currentFcmToken` | Device token and per-installation registration |
| 11 | 967-1055 | `Future<void> requestNotificationPermission` | Android channels and local notification tap registration |
| 12 | 1056-1117 | `void _announce` | Generic local SOS tray entries and cancellation |
| 13 | 1118-1197 | `void testSiren` | Bounded sound test and serialized foreground alarm playback |
| 14 | 1198-1255 | `Future<void> showAppointmentConfirmedNotification` | Local appointment and queue notifications |

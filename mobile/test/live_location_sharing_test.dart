import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mobile/services/emergency_alert_service.dart';
import 'package:mobile/services/responder_roster.dart';
import 'package:mobile/widgets/live_location_sharing.dart';

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets('Android auto-share is account-scoped and waits for permission', (
    tester,
  ) async {
    final originalPlatform = debugDefaultTargetPlatformOverride;
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    final binding = tester.binding;
    final messenger = binding.defaultBinaryMessenger;
    const locationChannel = MethodChannel('flutter.baseflow.com/geolocator');
    const gpsChannel = EventChannel('flutter.baseflow.com/geolocator_updates');
    var permission = 2;
    var settingsOpens = 0;
    messenger.setMockMethodCallHandler(locationChannel, (call) async {
      switch (call.method) {
        case 'isLocationServiceEnabled':
          return true;
        case 'checkPermission':
          return permission;
        case 'openAppSettings':
          settingsOpens++;
          return true;
        default:
          fail('Unexpected call to ${call.method}');
      }
    });
    messenger.setMockStreamHandler(
      gpsChannel,
      MockStreamHandler.inline(onListen: (_, _) {}),
    );

    final starts = <int>[];
    var stops = 0;
    final service = EmergencyAlertService.test(
      MockClient((request) async {
        if (request.url.path.endsWith('/responder-access')) {
          return http.Response(
            '{"authorized":true,"tier":"community","canShareLiveLocation":true}',
            200,
          );
        }
        if (request.url.path.endsWith('/active')) {
          return http.Response('[]', 200);
        }
        if (request.method == 'POST') {
          starts.add(jsonDecode(request.body)['alertId'] as int);
          return http.Response(
            '{"id":"24d13987-d720-40fb-b2c1-80070e4413f7"}',
            201,
          );
        }
        if (request.method == 'DELETE') {
          stops++;
          return http.Response('', 204);
        }
        fail('Unexpected request ${request.method} ${request.url.path}');
      }),
    );
    addTearDown(() {
      service.endSession();
      messenger.setMockMethodCallHandler(locationChannel, null);
      messenger.setMockStreamHandler(gpsChannel, null);
      debugDefaultTargetPlatformOverride = originalPlatform;
    });

    Future<void> signIn(int id) async {
      service.beginSession('fixture-session-$id', id);
      await tester.pumpAndSettle();
      await service.refreshAccess();
      await service.refreshIncidents(manual: true);
      await tester.pumpAndSettle();
    }

    void addAlert(int id) => service.roster.accept(
      Incident.parse({'alert_id': id, 'user_id': 8, 'status': 'triggered'})!,
    );

    binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await signIn(11);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: LiveLocationSharing(service: service)),
      ),
    );

    expect(service.roster.incidents, isEmpty);
    expect(service.liveLocation.autoShareEnabled, isFalse);
    await tester.tap(find.text('Auto-share location'));
    await tester.pumpAndSettle();
    expect(service.liveLocation.autoShareEnabled, isTrue);
    expect(starts, isEmpty);
    await tester.tap(find.text('Open location settings'));
    expect(settingsOpens, 1);

    addAlert(7);
    await tester.pumpAndSettle();
    expect(starts, isEmpty, reason: 'While-in-use permission is insufficient');
    binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    permission = 3;
    addAlert(9);
    await tester.pump();
    expect(
      starts,
      isEmpty,
      reason: 'An incoming SOS cannot start this service in the background',
    );
    binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(find.text('Open location settings'), findsNothing);
    expect(starts, isEmpty, reason: 'Two SOS alerts require a manual choice');

    service.roster.statusChanged(9, IncidentStatus.resolved);
    await tester.pumpAndSettle();
    expect(starts, [7]);
    await tester.tap(find.text('Stop sharing'));
    await tester.pump(const Duration(seconds: 6));
    binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(stops, 1);
    expect(starts, [7], reason: 'A manual stop holds for the current SOS');

    service.roster.statusChanged(7, IncidentStatus.resolved);
    binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    addAlert(10);
    await tester.pump();
    expect(starts, [7]);
    binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(starts, [7, 10]);
    await tester.tap(find.text('Auto-share location'));
    await tester.pump(const Duration(seconds: 6));
    await tester.pumpAndSettle();
    expect(stops, 2);
    expect(service.liveLocation.autoShareEnabled, isFalse);

    service.roster.statusChanged(10, IncidentStatus.resolved);
    await tester.tap(find.text('Auto-share location'));
    await tester.pumpAndSettle();
    await signIn(12);
    expect(service.liveLocation.autoShareEnabled, isFalse);
    await signIn(11);
    expect(service.liveLocation.autoShareEnabled, isTrue);
    expect(starts, [7, 10], reason: 'An idle account does not publish');
  });

  for (final platform in [TargetPlatform.android, TargetPlatform.linux]) {
    testWidgets('location sharing follows the ${platform.name} lifecycle', (
      tester,
    ) async {
      final originalPlatform = debugDefaultTargetPlatformOverride;
      debugDefaultTargetPlatformOverride = platform;
      const locationChannel = MethodChannel('flutter.baseflow.com/geolocator');
      const gpsChannel = EventChannel(
        'flutter.baseflow.com/geolocator_updates',
      );
      final messenger = tester.binding.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(locationChannel, (call) async {
        return switch (call.method) {
          'isLocationServiceEnabled' => true,
          'checkPermission' => 2,
          _ => throw UnsupportedError(call.method),
        };
      });
      MockStreamHandlerEventSink? gps;
      Map<Object?, Object?>? settings;
      var cancellations = 0;
      messenger.setMockStreamHandler(
        gpsChannel,
        MockStreamHandler.inline(
          onListen: (arguments, events) {
            settings = arguments as Map<Object?, Object?>?;
            gps = events;
          },
          onCancel: (_) {
            cancellations++;
            gps = null;
          },
        ),
      );
      void emitFix(double latitude) => gps!.success({
        'latitude': latitude,
        'longitude': 120.23,
        'accuracy': 9.0,
        'timestamp': DateTime.now().millisecondsSinceEpoch,
      });

      final calls = <http.Request>[];
      var incidentOpen = true;
      final service = EmergencyAlertService.test(
        MockClient((request) async {
          if (request.url.path.endsWith('/responder-access')) {
            return http.Response(
              '{"authorized":true,"tier":"community","canShareLiveLocation":true}',
              200,
            );
          }
          if (request.url.path.endsWith('/active')) {
            return http.Response(
              '[{"alert_id":7,"user_id":8,"status":"triggered",'
              '"latitude":16.03,"longitude":120.23}]',
              200,
            );
          }
          calls.add(request);
          if (request.method == 'POST') {
            return http.Response(
              '{"id":"24d13987-d720-40fb-b2c1-80070e4413f7"}',
              201,
            );
          }
          return http.Response(
            '',
            request.method == 'PUT' && !incidentOpen ? 409 : 204,
          );
        }),
      );
      addTearDown(() {
        service.endSession();
        messenger.setMockMethodCallHandler(locationChannel, null);
        messenger.setMockStreamHandler(gpsChannel, null);
        debugDefaultTargetPlatformOverride = originalPlatform;
      });

      Widget hub() => MaterialApp(
        home: Scaffold(body: LiveLocationSharing(service: service)),
      );

      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      service.beginSession('fixture-mobile-session', 11);
      await tester.pump();
      await service.refreshAccess();
      await service.refreshIncidents(manual: true);
      await tester.pumpWidget(hub());
      expect(calls, isEmpty);
      expect(gps, isNull);

      await tester.tap(find.text('Share live location'));
      await tester.pumpAndSettle();
      expect(calls.map((request) => request.method), ['POST']);
      expect(jsonDecode(calls.first.body), {'alertId': 7});
      expect(gps, isNotNull);

      emitFix(16.03);
      await tester.pump();
      expect(calls.last.method, 'PUT');
      expect(jsonDecode(calls.last.body)['latitude'], 16.03);
      expect(jsonDecode(calls.last.body)['sequence'], 1);
      await tester.pump(const Duration(seconds: 5));

      if (platform == TargetPlatform.android) {
        await tester.pumpWidget(const SizedBox.shrink());
      }
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump();
      if (platform == TargetPlatform.android) {
        final notification =
            settings?['foregroundNotificationConfig'] as Map<Object?, Object?>;
        expect(notification['enableWakeLock'], true);
        expect(notification['setOngoing'], true);
        expect(cancellations, 0);

        emitFix(16.031);
        await tester.pump();
        expect(calls.last.method, 'PUT');
        expect(jsonDecode(calls.last.body)['latitude'], 16.031);
        expect(jsonDecode(calls.last.body)['sequence'], 2);

        // The server can close an incident while the hub and socket are away.
        incidentOpen = false;
        await tester.pump(const Duration(seconds: 5));
        emitFix(16.032);
        await tester.pump();
        expect(calls.last.method, 'DELETE');
        expect(cancellations, 1);
        expect(service.liveLocation.incidentId, isNull);
        incidentOpen = true;
      } else {
        expect(calls.last.method, 'DELETE');
        expect(cancellations, 1);
      }

      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpWidget(hub());
      await tester.pump(const Duration(seconds: 5));
      await tester.pumpAndSettle();
      expect(find.text('Share live location'), findsOneWidget);
      expect(tester.binding.lifecycleState, AppLifecycleState.resumed);
      expect(service.liveLocation.busy, isFalse);
      await tester.tap(find.text('Share live location'));
      await tester.pumpAndSettle();
      expect(gps, isNotNull, reason: service.liveLocation.status);
      emitFix(16.033);
      await tester.pump();
      service.roster.setMode(ResponderDutyMode.offDuty);
      await tester.pump();
      expect(calls.last.method, 'DELETE');
      expect(cancellations, 2);
      expect(find.text('Share live location'), findsNothing);
    });
  }
}

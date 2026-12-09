import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mobile/services/emergency_alert_service.dart';
import 'package:mobile/services/responder_roster.dart';
import 'package:mobile/widgets/live_location_sharing.dart';

void main() {
  testWidgets('shares only after opt-in and stops sending in the background', (
    tester,
  ) async {
    final originalPlatform = debugDefaultTargetPlatformOverride;
    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    const locationChannel = MethodChannel('flutter.baseflow.com/geolocator');
    final messenger = tester.binding.defaultBinaryMessenger;
    var latitude = 16.03;
    messenger.setMockMethodCallHandler(locationChannel, (call) async {
      return switch (call.method) {
        'isLocationServiceEnabled' => true,
        'checkPermission' => 2,
        'getCurrentPosition' => {
          'latitude': latitude,
          'longitude': 120.23,
          'accuracy': 9.0,
          'timestamp': DateTime.now().millisecondsSinceEpoch,
        },
        _ => throw UnsupportedError(call.method),
      };
    });
    final calls = <http.Request>[];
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
            '[{"alert_id":7,"user_id":8,"status":"triggered"}]',
            200,
          );
        }
        calls.add(request);
        return request.method == 'POST'
            ? http.Response(
                '{"id":"24d13987-d720-40fb-b2c1-80070e4413f7"}',
                201,
              )
            : http.Response('', 204);
      }),
    );
    addTearDown(() {
      service.endSession();
      messenger.setMockMethodCallHandler(locationChannel, null);
      debugDefaultTargetPlatformOverride = originalPlatform;
    });

    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    service.beginSession('fixture-mobile-session', 11);
    await tester.pump();
    await service.refreshAccess();
    await service.refreshIncidents(manual: true);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: LiveLocationSharing(service: service)),
      ),
    );
    expect(calls, isEmpty);
    expect(find.text('Share live location'), findsOneWidget);
    await tester.tap(find.text('Share live location'));
    await tester.pumpAndSettle();
    expect(
      find.text('Sharing live location with desktop dispatch.'),
      findsOneWidget,
    );
    expect(calls.map((request) => request.method), ['POST', 'PUT']);
    expect(jsonDecode(calls[0].body), {'alertId': 7});
    expect(jsonDecode(calls[1].body)['latitude'], 16.03);
    expect(jsonDecode(calls[1].body)['sequence'], 1);

    latitude = 16.031;
    await tester.pump(const Duration(seconds: 5));
    expect(jsonDecode(calls.last.body)['latitude'], 16.031);
    expect(jsonDecode(calls.last.body)['sequence'], 2);

    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await tester.pump();
    expect(calls.last.method, 'DELETE');
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump(const Duration(seconds: 10));
    expect(find.text('Share live location'), findsOneWidget);
    expect(calls.map((request) => request.method), [
      'POST',
      'PUT',
      'PUT',
      'DELETE',
    ]);

    await tester.tap(find.text('Share live location'));
    await tester.pumpAndSettle();
    service.roster.setMode(ResponderDutyMode.offDuty);
    await tester.pump();
    expect(calls.last.method, 'DELETE');
    expect(find.text('Share live location'), findsNothing);
    expect(calls.any((request) => request.method == 'GET'), false);
  });
}

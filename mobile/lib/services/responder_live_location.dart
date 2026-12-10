import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:geolocator/geolocator.dart';

import 'responder_location_share.dart';
import 'responder_roster.dart';

/// Owns the location stream for the signed-in responder, across screens.
class ResponderLiveLocation extends ChangeNotifier with WidgetsBindingObserver {
  ResponderLiveLocation(this._roster, this._openShare, this._storage);

  static const _interval = Duration(seconds: 5);
  static const _expiry = Duration(seconds: 60);
  static const _maxFixAge = Duration(seconds: 15);
  static const _stopTimeout = Duration(seconds: 5);

  final ResponderRoster _roster;
  final Future<ResponderLocationShare?> Function(int) _openShare;
  final FlutterSecureStorage _storage;
  Future<void> _preferenceWrite = Future.value();
  int? _accountId;
  int _accountVersion = 0;
  bool _autoShareEnabled = false;
  bool _preferenceBusy = false;
  bool _hasBackgroundPermission = false;
  bool _observing = false;
  bool _suspended = false;
  bool _automaticShare = false;
  int? _autoAttemptedIncident;
  int? _manuallyStoppedIncident;
  StreamSubscription<Position>? _positions;
  ResponderLocationShare? _share;
  Completer<void>? _resume;
  Timer? _cooldown;
  Timer? _idle;
  int _attempt = 0;
  int? _incidentId;
  String? _status;
  bool _starting = false;
  bool _stopping = false;
  bool _sending = false;
  bool _hasPublished = false;

  bool get continuesInBackground =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
  int? get incidentId => _incidentId;
  String? get status => _status;
  bool get busy => _starting || _stopping;
  bool get hasPublished => _hasPublished;
  bool get autoShareEnabled => _autoShareEnabled;
  bool get autoShareAvailable =>
      continuesInBackground &&
      _accountId != null &&
      _roster.canShareLiveLocation;
  bool get preferenceBusy => _preferenceBusy;
  bool get needsBackgroundPermission =>
      _autoShareEnabled && !_hasBackgroundPermission;

  String _preferenceKey(int accountId) => 'responder_auto_share_$accountId';

  void resetAccount() {
    _accountVersion++;
    _accountId = null;
    _autoShareEnabled = false;
    _preferenceBusy = false;
    _hasBackgroundPermission = false;
    _autoAttemptedIncident = null;
    _manuallyStoppedIncident = null;
    _suspended = false;
    _status = null;
    stop();
    _syncObservers();
    notifyListeners();
  }

  Future<void> loadAutoSharePreference(int? accountId) async {
    if (!continuesInBackground || accountId == null) return;
    final version = _accountVersion;
    _accountId = accountId;
    _preferenceBusy = true;
    notifyListeners();
    try {
      await _preferenceWrite.catchError((Object _) {});
      final value = await _storage.read(key: _preferenceKey(accountId));
      if (version != _accountVersion) return;
      _autoShareEnabled = value == 'true';
      _syncObservers();
    } catch (_) {
      if (version == _accountVersion) {
        _status = 'Could not load the auto-share setting.';
      }
    } finally {
      if (version == _accountVersion) {
        _preferenceBusy = false;
        notifyListeners();
        unawaited(_refreshBackgroundPermission());
      }
    }
  }

  Future<void> setAutoShareEnabled(bool enabled) async {
    final accountId = _accountId, version = _accountVersion;
    if (accountId == null ||
        !_roster.canShareLiveLocation ||
        _preferenceBusy ||
        enabled == _autoShareEnabled ||
        _suspended) {
      return;
    }
    _preferenceBusy = true;
    if (!enabled) {
      _autoShareEnabled = false;
      _hasBackgroundPermission = false;
      if (_automaticShare) stop();
      _syncObservers();
    }
    notifyListeners();
    try {
      await (_preferenceWrite = _storage.write(
        key: _preferenceKey(accountId),
        value: enabled.toString(),
      ));
      if (version != _accountVersion) return;
      _autoShareEnabled = enabled;
      _autoAttemptedIncident = null;
      _manuallyStoppedIncident = null;
      if (_incidentId == null) _status = null;
      _syncObservers();
    } catch (_) {
      if (version == _accountVersion) {
        _status = 'Could not save the auto-share setting.';
      }
    } finally {
      if (version == _accountVersion) {
        _preferenceBusy = false;
        notifyListeners();
        unawaited(_refreshBackgroundPermission());
      }
    }
  }

  Future<void> openLocationSettings() async {
    final version = _accountVersion;
    try {
      if (await Geolocator.openAppSettings()) return;
    } catch (_) {
      // The system settings page can also be opened directly by the responder.
    }
    if (version == _accountVersion) {
      _setStatus('Open HealthLink’s location permissions in Android Settings.');
    }
  }

  void suspendAutoSharing(bool suspended) {
    _suspended = suspended;
    if (suspended) {
      stop();
    } else {
      _autoAttemptedIncident = null;
      unawaited(_refreshBackgroundPermission());
    }
  }

  void _syncObservers() {
    final shouldObserve = _autoShareEnabled || _incidentId != null;
    if (shouldObserve == _observing) return;
    _observing = shouldObserve;
    if (shouldObserve) {
      WidgetsBinding.instance.addObserver(this);
      _roster.addListener(_checkIncident);
    } else {
      WidgetsBinding.instance.removeObserver(this);
      _roster.removeListener(_checkIncident);
    }
  }

  Future<void> _refreshBackgroundPermission() async {
    final version = _accountVersion;
    if (!_autoShareEnabled ||
        _suspended ||
        WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) {
      return;
    }
    var allowed = false;
    try {
      allowed = await Geolocator.checkPermission() == LocationPermission.always;
    } catch (_) {
      // Automatic sharing stays off until Android confirms permission.
    }
    if (version != _accountVersion || !_autoShareEnabled || _suspended) return;
    if (_hasBackgroundPermission != allowed) {
      _hasBackgroundPermission = allowed;
      if (!allowed && _automaticShare) stop();
      notifyListeners();
    }
    _tryAutoShare();
  }

  void _tryAutoShare() {
    if (!_autoShareEnabled ||
        !_hasBackgroundPermission ||
        _suspended ||
        busy ||
        _roster.loading ||
        _incidentId != null ||
        WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) {
      return;
    }
    final incidents = _roster.incidents;
    // With concurrent SOS alerts, the responder chooses which one to join.
    if (incidents.length != 1) return;
    final id = incidents.single.id;
    if (id == _autoAttemptedIncident ||
        id == _manuallyStoppedIncident ||
        !canShare(id)) {
      return;
    }
    _autoAttemptedIncident = id;
    unawaited(_start(id, automatic: true));
  }

  bool canShare(int id) =>
      _roster.canShareLiveLocation &&
      _roster.mode != ResponderDutyMode.offDuty &&
      _roster[id] != null;

  bool _isCurrent(int attempt) => _attempt == attempt && _incidentId != null;

  Future<void> start(int id) => _start(id);

  Future<void> _start(int id, {bool automatic = false}) async {
    final binding = WidgetsBinding.instance;
    if (_suspended ||
        busy ||
        _incidentId != null ||
        !canShare(id) ||
        binding.lifecycleState != AppLifecycleState.resumed) {
      return;
    }
    final attempt = ++_attempt;
    _starting = true;
    _incidentId = id;
    _automaticShare = automatic;
    _syncObservers();
    _setStatus('Checking location access…');

    try {
      final enabled = await Geolocator.isLocationServiceEnabled();
      if (!_isCurrent(attempt)) return;
      if (!enabled) {
        stop(message: 'Turn on location services to share.');
        return;
      }
      var permission = await Geolocator.checkPermission();
      if (!_isCurrent(attempt)) return;
      if (!automatic && permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (!_isCurrent(attempt)) return;
      if (automatic && permission != LocationPermission.always) {
        _hasBackgroundPermission = false;
        stop(
          message:
              'Allow all the time in Android location settings to auto-share.',
        );
        return;
      }
      if (permission != LocationPermission.always &&
          permission != LocationPermission.whileInUse) {
        stop(message: 'Allow location access to share with desktop dispatch.');
        return;
      }
      if (binding.lifecycleState == AppLifecycleState.inactive) {
        // The Android permission sheet can return before the activity resumes.
        final resume = _resume = Completer<void>();
        await resume.future.timeout(const Duration(seconds: 4));
        if (!_isCurrent(attempt)) return;
      }
      if (binding.lifecycleState != AppLifecycleState.resumed) {
        stop();
        return;
      }
      final share = await _openShare(id);
      if (!_isCurrent(attempt)) {
        await share?.stop();
        return;
      }
      _share = share;
      if (share == null ||
          binding.lifecycleState != AppLifecycleState.resumed) {
        stop(
          message: 'Could not start sharing. Open HealthLink and try again.',
        );
        return;
      }

      final settings = continuesInBackground
          ? AndroidSettings(
              accuracy: LocationAccuracy.high,
              intervalDuration: _interval,
              foregroundNotificationConfig: const ForegroundNotificationConfig(
                notificationTitle: 'Sharing responder location',
                notificationText: 'Open HealthLink to stop sharing.',
                notificationChannelName: 'Responder location sharing',
                enableWakeLock: true,
                setOngoing: true,
              ),
            )
          : const LocationSettings(accuracy: LocationAccuracy.high);
      _positions = Geolocator.getPositionStream(locationSettings: settings)
          .listen(
            (position) => unawaited(_publish(attempt, share, position)),
            onError: (Object error) => _locationFailed(attempt, error),
            onDone: () {
              if (_isCurrent(attempt)) {
                stop(message: 'Location updates ended. Tap to share again.');
              }
            },
          );
      _renewExpiry();
      _setStatus('Waiting for a GPS fix…');
    } catch (_) {
      if (_isCurrent(attempt)) {
        stop(message: 'Could not start sharing. Try again.');
      }
    } finally {
      _starting = false;
      notifyListeners();
      _tryAutoShare();
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _finishPermissionWait();
      _autoAttemptedIncident = null;
      unawaited(_refreshBackgroundPermission());
    } else if (state == AppLifecycleState.detached ||
        (state != AppLifecycleState.inactive &&
            (!continuesInBackground || _positions == null))) {
      stop();
    }
  }

  void _finishPermissionWait() {
    _resume?.complete();
    _resume = null;
  }

  void _checkIncident() {
    final id = _incidentId;
    if (id != null && !canShare(id)) stop();
    if (_roster.mode == ResponderDutyMode.offDuty) {
      _autoAttemptedIncident = null;
    }
    _tryAutoShare();
  }

  void _renewExpiry() {
    _idle?.cancel();
    _idle = Timer(
      _expiry,
      () => stop(message: 'Location sharing timed out. Tap to share again.'),
    );
  }

  Future<void> _publish(
    int attempt,
    ResponderLocationShare share,
    Position position,
  ) async {
    if (!_isCurrent(attempt) ||
        _sending ||
        (_cooldown?.isActive ?? false) ||
        DateTime.now().difference(position.timestamp) > _maxFixAge) {
      return;
    }
    _sending = true;
    _cooldown = Timer(_interval, () => _cooldown = null);
    final result = await share.publish(
      position.latitude,
      position.longitude,
      position.accuracy,
    );
    if (!_isCurrent(attempt)) return;
    _sending = false;
    switch (result) {
      case LocationUpdate.sent:
        _hasPublished = true;
        _renewExpiry();
        _setStatus('Sharing live location with desktop dispatch.');
      case LocationUpdate.retry:
        _setStatus('Location update could not reach dispatch. Retrying…');
      case LocationUpdate.ended:
        stop(
          message: 'Location sharing ended. Refresh incidents to share again.',
        );
    }
  }

  void _locationFailed(int attempt, Object error) {
    if (!_isCurrent(attempt)) return;
    stop(
      message: switch (error) {
        PermissionDeniedException() => 'Location permission was turned off.',
        LocationServiceDisabledException() =>
          'Location services were turned off.',
        _ => 'Could not receive location updates. Tap to share again.',
      },
    );
  }

  void _setStatus(String status) {
    if (_status == status) return;
    _status = status;
    notifyListeners();
  }

  void stopByUser() {
    _manuallyStoppedIncident = _incidentId;
    stop(
      message: _autoShareEnabled ? 'Auto-sharing paused for this SOS.' : null,
    );
  }

  void stop({String? message}) {
    if (_incidentId == null) return;
    _attempt++;
    _finishPermissionWait();
    _cooldown?.cancel();
    _cooldown = null;
    _idle?.cancel();
    final positions = _positions;
    final share = _share;
    _positions = null;
    _share = null;
    _sending = false;
    _hasPublished = false;
    _incidentId = null;
    _automaticShare = false;
    _syncObservers();
    _status = message;
    _stopping = true;
    notifyListeners();
    if (share != null) unawaited(share.stop());
    unawaited(_close(positions));
  }

  Future<void> _close(StreamSubscription<Position>? positions) async {
    try {
      await positions?.cancel().timeout(_stopTimeout);
    } catch (_) {
      // A failed cancellation cannot publish another fix. The API share expires.
    } finally {
      _stopping = false;
      notifyListeners();
      _tryAutoShare();
    }
  }
}

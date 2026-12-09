import 'dart:async';

import 'package:geolocator/geolocator.dart';
import 'package:material_ui/material_ui.dart';

import '../services/emergency_alert_service.dart';
import '../services/responder_location_share.dart';
import '../services/responder_roster.dart';

class LiveLocationSharing extends StatefulWidget {
  const LiveLocationSharing({super.key, required this.service});

  final EmergencyAlertService service;

  @override
  State<LiveLocationSharing> createState() => _LiveLocationSharingState();
}

class _LiveLocationSharingState extends State<LiveLocationSharing>
    with WidgetsBindingObserver, AutomaticKeepAliveClientMixin {
  int? _selectedIncident;
  int? _sharingIncident;
  int _attempt = 0;
  bool _openingShare = false;
  bool _routeVisible = false;
  Completer<void>? _resumePermission;
  ResponderLocationShare? _share;
  Timer? _nextUpdate;
  Timer? _idleExpiry;
  String? _status;

  ResponderRoster get _roster => widget.service.roster;
  bool _available(int id) =>
      _roster.canShareLiveLocation &&
      _roster.mode != ResponderDutyMode.offDuty &&
      _roster[id] != null;

  @override
  bool get wantKeepAlive => _sharingIncident != null;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _roster.addListener(_checkIncident);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _routeVisible = ModalRoute.isCurrentOf(context) ?? true;
    if (!_routeVisible) _stop(rebuild: false);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _finishPermissionWait();
    } else if (_openingShare || state != AppLifecycleState.inactive) {
      _stop();
    }
  }

  void _checkIncident() {
    final id = _sharingIncident;
    if (id != null && !_available(id)) _stop();
  }

  bool _current(int attempt) => mounted && _routeVisible && attempt == _attempt;

  void _finishPermissionWait() {
    _resumePermission?.complete();
    _resumePermission = null;
  }

  void _stop({String? message, bool rebuild = true}) {
    if (_sharingIncident == null) return;
    _attempt++;
    _nextUpdate?.cancel();
    _idleExpiry?.cancel();
    _finishPermissionWait();
    final share = _share;
    if (share != null) unawaited(share.stop());
    _share = null;
    _openingShare = false;
    _sharingIncident = null;
    _status = message;
    if (rebuild && mounted) {
      updateKeepAlive();
      setState(() {});
    }
  }

  Future<void> _start(int id) async {
    final attempt = ++_attempt;
    setState(() {
      _sharingIncident = id;
      _status = 'Checking location access…';
    });
    updateKeepAlive();
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        if (_current(attempt)) {
          _stop(message: 'Turn on location services to share.');
        }
        return;
      }
      var permission = await Geolocator.checkPermission();
      if (!_current(attempt)) return;
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (!_current(attempt)) return;
      if (permission != LocationPermission.always &&
          permission != LocationPermission.whileInUse) {
        _stop(message: 'Allow location access to share with desktop dispatch.');
        return;
      }
      if (WidgetsBinding.instance.lifecycleState ==
          AppLifecycleState.inactive) {
        // Android may return the permission result just before focus comes back.
        final resume = _resumePermission = Completer<void>();
        await resume.future.timeout(const Duration(seconds: 4));
        if (!_current(attempt)) return;
      }
      if (!_available(id) ||
          WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) {
        _stop();
        return;
      }
      _openingShare = true;
      final share = await widget.service.startLocationShare(id);
      if (!_current(attempt)) {
        await share?.stop();
        return;
      }
      if (share == null) {
        _stop(
          message: 'Could not start sharing. Refresh incidents and try again.',
        );
        return;
      }
      _share = share;
      _restartExpiry();
      await _sendPosition(attempt, share);
    } catch (_) {
      if (_current(attempt)) {
        _stop(message: 'Could not start sharing. Try again.');
      }
    }
  }

  void _restartExpiry() {
    _idleExpiry?.cancel();
    _idleExpiry = Timer(
      const Duration(seconds: 60),
      () => _stop(message: 'Location sharing timed out. Tap to share again.'),
    );
  }

  Future<void> _sendPosition(int attempt, ResponderLocationShare share) async {
    if (!_current(attempt)) return;
    String status;
    try {
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 8),
        ),
      );
      if (!_current(attempt)) return;
      final result = await share.publish(
        position.latitude,
        position.longitude,
        position.accuracy,
      );
      if (!_current(attempt)) return;
      if (result == LocationUpdate.ended) {
        _stop(
          message: 'Location sharing ended. Refresh incidents to share again.',
        );
        return;
      }
      if (result == LocationUpdate.sent) _restartExpiry();
      status = result == LocationUpdate.sent
          ? 'Sharing live location with desktop dispatch.'
          : 'Location update could not reach dispatch. Retrying…';
    } on PermissionDeniedException {
      if (_current(attempt)) {
        _stop(message: 'Location permission was turned off.');
      }
      return;
    } on LocationServiceDisabledException {
      if (_current(attempt)) {
        _stop(message: 'Location services were turned off.');
      }
      return;
    } catch (_) {
      status = 'Waiting for a GPS fix…';
    }
    if (!_current(attempt)) return;
    setState(() => _status = status);
    _nextUpdate = Timer(
      const Duration(seconds: 5),
      () => unawaited(_sendPosition(attempt, share)),
    );
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _roster.removeListener(_checkIncident);
    _stop(rebuild: false);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final incidents = _roster.incidents;
    final selected =
        _sharingIncident ??
        (_selectedIncident != null && _roster[_selectedIncident!] != null
            ? _selectedIncident
            : incidents.firstOrNull?.id);
    if (selected == null || !_available(selected)) {
      return const SizedBox.shrink();
    }
    final sharing = _sharingIncident != null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 12),
        Text('Live location', style: Theme.of(context).textTheme.titleMedium),
        const Text('Share with desktop dispatch while this hub is open.'),
        if (incidents.length > 1)
          DropdownButton<int>(
            isExpanded: true,
            value: selected,
            items: [
              for (final incident in incidents)
                DropdownMenuItem(
                  value: incident.id,
                  child: Text(
                    'SOS #${incident.id} · ${incident.reportedLocation}',
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
            ],
            onChanged: sharing
                ? null
                : (value) => setState(() => _selectedIncident = value),
          )
        else
          Text('SOS #$selected'),
        OutlinedButton.icon(
          onPressed: sharing ? () => _stop() : () => _start(selected),
          icon: Icon(sharing ? Icons.location_off_outlined : Icons.my_location),
          label: Text(sharing ? 'Stop sharing' : 'Share live location'),
          style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48)),
        ),
        if (_status != null) Semantics(liveRegion: true, child: Text(_status!)),
      ],
    );
  }
}

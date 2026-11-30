// mobile/lib/screens/patient_portal_screen.dart
import 'dart:async';

import '../services/mobile_session_data.dart';

import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;

import '../theme/app_palette.dart';
import '../theme/account_theme_controller.dart';
import '../widgets/account_settings_button.dart';
import '../widgets/sign_out_confirmation.dart';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:geolocator/geolocator.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

import '../config/api_config.dart';
import '../utils/responsive.dart';
import '../widgets/session_timeout_listener.dart';
import '../widgets/valetudo_logo.dart';
import '../services/emergency_alert_service.dart';
import '../widgets/responder_hub.dart';
import '../services/offline_sos_service.dart';
import '../services/connectivity_service.dart';
import 'login_screen.dart';
import 'edit_profile_screen.dart';
import 'consultation_scheduler_screen.dart';
import 'documents_viewer_screen.dart';
import 'change_password_screen.dart';

part 'patient_portal/identity.dart';
part 'patient_portal/navigation.dart';
part 'patient_portal/consent_dialogs.dart';
part 'patient_portal/overview.dart';
part 'patient_portal/sos.dart';
part 'patient_portal/profile.dart';

class PatientPortalScreen extends StatefulWidget {
  final Map<String, dynamic> user;
  final Map<String, dynamic>? initialProfile;
  const PatientPortalScreen({
    super.key,
    required this.user,
    this.initialProfile,
    this.client,
  });
  final http.Client? client;

  @override
  State<PatientPortalScreen> createState() => _PatientPortalScreenState();
}

class _PatientPortalScreenState extends State<PatientPortalScreen>
    with WidgetsBindingObserver {
  final _data = MobileSessionData.instance;
  late final int _generation;
  bool _foreground = true;
  bool get _sessionCurrent => mounted && _data.isCurrent(_generation);
  String? get _account => widget.user['user_id']?.toString();
  Future<void>? _queueRequest;
  bool _queueRefreshQueued = false;
  Future<Map<String, dynamic>?>? _emergencyInfo;
  late final Future<void> _dashboardReady;
  int _currentIndex = 0;
  final _storage = const FlutterSecureStorage();
  http.Client get _client => widget.client ?? ApiConfig.client;

  String _qrToken = '';
  bool _loadingQR = false;
  DateTime? _qrExpiresAt;
  Timer? _qrTimer;

  Map<String, dynamic>? _profileData;
  bool _loadingProfile = false;

  bool _hasConsented = false;

  Map<String, dynamic>? _activeQueueTicket;
  Timer? _queuePollingTimer;
  io.Socket? _socket;
  String _previousQueueStatus = '';

  bool _sosConsent = false;
  bool _isHolding = false;
  final ValueNotifier<double> _holdProgressNotifier = ValueNotifier<double>(
    0.0,
  );
  Timer? _holdTimer;
  Timer? _sosRetry;
  bool _isDispatchingSOS = false;
  String _sosStatusMessage = '';

  /// Role-aware display strings, recomputed on every build from the
  /// currently loaded profile. Cheap enough — no caching needed.
  _PatientIdentity get _identity =>
      _PatientIdentity.fromProfile(_profileData, widget.user);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _generation = _data.generation;
    _foreground =
        WidgetsBinding.instance.lifecycleState == null ||
        WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;
    final consent = _checkPrivacyConsent();
    final qr = _fetchQRPass();
    final initialProfile = widget.initialProfile;
    if (initialProfile != null) {
      _profileData = initialProfile;
      unawaited(_cacheEmergencyInfo(initialProfile));
    }
    final profile = initialProfile == null
        ? _fetchProfile()
        : Future<void>.value();
    _dashboardReady = Future.wait([
      consent,
      qr,
      profile,
      _fetchActiveQueueTicket(),
    ]).then((_) => _schedulePreload());
    _initQueueSocket();
    ConnectivityService().addListener(_onConnectivityChanged);
    unawaited(_replayQueuedSosEvents());

    _updateQueuePolling();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    ConnectivityService().removeListener(_onConnectivityChanged);
    _queuePollingTimer?.cancel();
    _qrTimer?.cancel();
    _sosRetry?.cancel();
    _holdTimer?.cancel();
    _holdProgressNotifier.dispose();
    _socket?.dispose();
    super.dispose();
  }

  // ===========================================================================
  // CONNECTIVITY + OFFLINE SOS REPLAY
  // ===========================================================================

  void _onConnectivityChanged() {
    _updateQueuePolling();
    if (_foreground && ConnectivityService().isOnline) {
      unawaited(_replayQueuedSosEvents());
      unawaited(_fetchActiveQueueTicket(silent: true));
      unawaited(_dashboardReady.then((_) => _schedulePreload()));
      _refreshPassIfNeeded();
    }
    if (mounted) setState(() {});
  }

  void _updateQueuePolling() {
    _queuePollingTimer?.cancel();
    _queuePollingTimer = null;
    if (!_foreground || !ConnectivityService().isOnline) return;
    _queuePollingTimer = Timer.periodic(
      const Duration(seconds: 30),
      (_) => _fetchActiveQueueTicket(silent: true),
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    _updateQueuePolling();
    if (_foreground) {
      _fetchActiveQueueTicket(silent: true);
      unawaited(_dashboardReady.then((_) => _schedulePreload()));
      unawaited(_replayQueuedSosEvents());
      _refreshPassIfNeeded();
    } else {
      _sosRetry?.cancel();
    }
  }

  void _schedulePreload() {
    if (!mounted ||
        !_data.isCurrent(_generation) ||
        !_hasConsented ||
        !_foreground ||
        !ConnectivityService().isOnline) {
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted &&
          _data.isCurrent(_generation) &&
          _hasConsented &&
          _foreground &&
          ConnectivityService().isOnline) {
        unawaited(
          _data.preload(
            canContinue: () =>
                mounted && _foreground && ConnectivityService().isOnline,
          ),
        );
      }
    });
    WidgetsBinding.instance.ensureVisualUpdate();
  }

  Future<void> _replayQueuedSosEvents() async {
    final account = _account;
    if (!_sessionCurrent || !_foreground || account == null) return;
    try {
      final token = await _storage.read(key: 'jwt_token');
      if (!_sessionCurrent || token == null) return;
      final online = ConnectivityService().isOnline;
      final result = await OfflineSosService().sync(
        account: account,
        token: token,
        client: _client,
        online: online,
        isCurrent: () => _sessionCurrent && _foreground && !_signOutInProgress,
      );
      if (!mounted || !_data.isCurrent(_generation) || _signOutInProgress) {
        return;
      }
      if (result.message case final message?) {
        setState(() => _sosStatusMessage = message);
        if (result.accepted + result.unsent > 0 && _currentIndex != 2) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(message)));
        }
      }
      _sosRetry?.cancel();
      if (_foreground &&
          online &&
          !result.reauthenticate &&
          result.pending > 0) {
        _sosRetry = Timer(
          result.retryIn ?? const Duration(seconds: 1),
          _replayQueuedSosEvents,
        );
      }
    } catch (_) {
      if (_sessionCurrent) {
        setState(
          () => _sosStatusMessage = 'Could not read the SOS queue. Use the call buttons if you need help now.',
        );
      }
    }
  }

  // ===========================================================================
  // R.A. 10173 CONSENT
  // ===========================================================================

  Future<void> _checkPrivacyConsent() async {
    final token = await _storage.read(key: 'jwt_token');
    try {
      final res = await _client
          .get(
            Uri.parse('${ApiConfig.baseUrl}/api/privacy/status'),
            headers: {'Authorization': 'Bearer $token'},
          )
          .timeout(const Duration(seconds: 10));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        final consented = data['hasConsented'] == true;
        if (mounted && _data.isCurrent(_generation)) {
          setState(() => _hasConsented = consented);
          _data.consented = consented;
          if (!consented) _showConsentModal(isMandatory: true);
        }
      }
    } catch (_) {}
  }

  Future<void> _recordConsent() async {
    final token = await _storage.read(key: 'jwt_token');
    try {
      final res = await _client.post(
        Uri.parse('${ApiConfig.baseUrl}/api/privacy/consent'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $token',
        },
        body: jsonEncode({
          'consent_type': 'PHI_PROCESSING_RA_10173',
          'is_granted': true,
        }),
      );
      if (res.statusCode == 200) {
        if (!mounted || !_data.isCurrent(_generation)) return;
        setState(() => _hasConsented = true);
        _data.consented = true;
        await _fetchQRPass();
        await _fetchProfile();
        await _fetchActiveQueueTicket();
        await _dashboardReady;
        _schedulePreload();
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: const Text(
                'Privacy consent recorded under R.A. 10173. Access restored.',
              ),
              backgroundColor: AppPalette.of(context).background(0xFF284E3A),
            ),
          );
        }
      }
    } catch (_) {}
  }

  Future<void> _revokeConsent() async {
    final token = await _storage.read(key: 'jwt_token');
    try {
      final res = await _client.post(
        Uri.parse('${ApiConfig.baseUrl}/api/privacy/revoke'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $token',
        },
      );
      if (res.statusCode == 200 && _sessionCurrent) {
        final account = _account;
        if (account != null) {
          await OfflineSosService()
              .cacheEmergencyInfo(account)
              .catchError((Object _) {});
        }
        if (_sessionCurrent) await _signOut();
      }
    } catch (_) {}
  }

  // ===========================================================================
  // QUEUE + PROFILE FETCHERS
  // ===========================================================================

  Future<void> _initQueueSocket() async {
    try {
      final token = await _storage.read(key: 'jwt_token');
      if (!mounted || token == null) return;
      _socket = io.io(
        ApiConfig.socketUrl,
        io.OptionBuilder()
            .setTransports(['websocket', 'polling'])
            .setAuth({'token': token})
            .enableForceNew()
            .enableAutoConnect()
            .build(),
      );
      void invalidateAppointments(dynamic _) {
        if (_data.isCurrent(_generation)) {
          _data.invalidateAppointments(notifyHistory: true);
        }
      }

      _socket?.on('appointment:booked', invalidateAppointments);
      _socket?.on('appointment:cancelled', invalidateAppointments);
      _socket?.on('appointment:status_changed', invalidateAppointments);
      _socket?.on('prescription:status_changed', (_) {
        if (_data.isCurrent(_generation)) {
          _data.invalidate('/api/documents/prescriptions/my', notify: true);
        }
      });
      _socket?.on('documents:updated', (event) {
        if (!_sessionCurrent || event is! Map) return;
        final kind = event['kind'];
        if (kind == 'prescriptions' || kind == 'clearances') {
          _data.invalidate('/api/documents/$kind/my', notify: true);
        }
      });
      _socket?.onConnect((_) => _fetchActiveQueueTicket(silent: true));
      _socket?.on('queue:updated', (_) {
        _fetchActiveQueueTicket(silent: true);
      });
    } catch (_) {}
  }

  Future<void> _fetchActiveQueueTicket({bool silent = false}) {
    if (!mounted ||
        !_foreground ||
        !ConnectivityService().isOnline ||
        !_data.isCurrent(_generation)) {
      return Future.value();
    }
    final running = _queueRequest;
    if (running != null) {
      _queueRefreshQueued = true;
      return running;
    }
    return _queueRequest = _refreshQueue().whenComplete(
      () => _queueRequest = null,
    );
  }

  Future<void> _refreshQueue() async {
    do {
      _queueRefreshQueued = false;
      try {
        final token = await _storage.read(key: 'jwt_token');
        if (!mounted ||
            !_data.isCurrent(_generation) ||
            !_foreground ||
            !ConnectivityService().isOnline) {
          return;
        }
        final res = await _client
            .get(
              Uri.parse('${ApiConfig.baseUrl}/api/appointments/queue/my'),
              headers: {'Authorization': 'Bearer $token'},
            )
            .timeout(const Duration(seconds: 10));
        if (!mounted ||
            !_data.isCurrent(_generation) ||
            res.statusCode != 200) {
          return;
        }
        final data = jsonDecode(res.body);
        final ticket = data['hasActiveTicket'] == true
            ? data['ticket'] as Map<String, dynamic>?
            : null;
        final newStatus = ticket?['status'] ?? '';
        if (newStatus == 'in-consultation' &&
            _previousQueueStatus == 'waiting') {
          EmergencyAlertService().showQueueTurnNotification(
            ticketNo: ticket?['ticket_no'] ?? 'Your Ticket',
            doctorName: ticket?['doctor_name'] ?? 'Attending Doctor',
          );
        }
        _previousQueueStatus = newStatus;
        if (jsonEncode(ticket) != jsonEncode(_activeQueueTicket)) {
          setState(() => _activeQueueTicket = ticket);
        }
      } catch (_) {}
    } while (_queueRefreshQueued &&
        mounted &&
        _foreground &&
        ConnectivityService().isOnline &&
        _data.isCurrent(_generation));
  }

  bool get _hasValidPass =>
      _qrToken.isNotEmpty && (_qrExpiresAt?.isAfter(DateTime.now()) ?? false);

  void _selectTab(int index) {
    setState(() => _currentIndex = index);
    _refreshPassIfNeeded();
  }

  void _refreshPassIfNeeded() {
    if (_sessionCurrent &&
        _foreground &&
        _currentIndex == 0 &&
        _hasConsented &&
        !_hasValidPass &&
        ConnectivityService().isOnline) {
      unawaited(_fetchQRPass());
    }
  }

  Future<void> _fetchQRPass() async {
    if (!_sessionCurrent || _loadingQR) return;
    setState(() => _loadingQR = true);
    try {
      final token = await _storage.read(key: 'jwt_token');
      if (!mounted || token == null) return;
      final requestedAt = DateTime.now();
      final res = await _client
          .get(
            Uri.parse('${ApiConfig.baseUrl}/api/health-pass/token'),
            headers: {'Authorization': 'Bearer $token'},
          )
          .timeout(const Duration(seconds: 10));
      if (_sessionCurrent && res.statusCode == 200) {
        final pass = jsonDecode(res.body) as Map<String, dynamic>;
        final token = pass['qrToken'];
        final lifetime = pass['expiresInSeconds'];
        if (token is! String ||
            token.isEmpty ||
            lifetime is! int ||
            lifetime < 1) {
          return;
        }
        final expiresAt = requestedAt.add(Duration(seconds: lifetime));
        _qrTimer?.cancel();
        if (!expiresAt.isAfter(DateTime.now())) return;
        setState(() {
          _qrToken = token;
          _qrExpiresAt = expiresAt;
        });
        _qrTimer = Timer(expiresAt.difference(DateTime.now()), () {
          if (!_sessionCurrent) return;
          setState(() => _qrToken = '');
          _refreshPassIfNeeded();
        });
      }
    } catch (_) {
      // An existing pass can still be displayed until its expiry.
    } finally {
      if (mounted) setState(() => _loadingQR = false);
    }
  }

  Future<void> _fetchProfile() async {
    setState(() => _loadingProfile = true);
    try {
      final token = await _storage.read(key: 'jwt_token');
      if (!mounted || token == null) return;
      final res = await _client
          .get(
            Uri.parse('${ApiConfig.baseUrl}/api/profile/me'),
            headers: {'Authorization': 'Bearer $token'},
          )
          .timeout(const Duration(seconds: 10));
      if (mounted && _data.isCurrent(_generation) && res.statusCode == 200) {
        final decoded = jsonDecode(res.body) as Map<String, dynamic>;
        setState(() => _profileData = decoded);
        await _cacheEmergencyInfo(decoded);
      }
    } catch (_) {
      // Keep the last displayed profile when the refresh fails.
    } finally {
      if (mounted) setState(() => _loadingProfile = false);
    }
  }

  Future<void> _cacheEmergencyInfo(Map<String, dynamic> profile) async {
    final account = _account;
    if (!_sessionCurrent || account == null) return;
    try {
      final hp = profile['healthProfile'];
      await OfflineSosService().cacheEmergencyInfo(
        account,
        name: hp is Map ? hp['emergency_contact_name']?.toString() : null,
        phone: hp is Map ? hp['emergency_contact_phone']?.toString() : null,
      );
      _emergencyInfo = null;
      if (mounted) setState(() {});
    } catch (_) {}
  }

  // ===========================================================================
  // SOS
  // ===========================================================================

  Future<void> _launchDialer(String number) async {
    if (!await OfflineSosService().dialNumber(number) && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Could not open the dialer. Call $number from your phone.',
          ),
        ),
      );
    }
  }

  void _startHold() {
    if (_isDispatchingSOS) return;
    if (!_sosConsent) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: const Text(
            'Please check the consent box before triggering SOS.',
          ),
          backgroundColor: AppPalette.of(context).background(0xFF7A2E26),
        ),
      );
      return;
    }

    _isHolding = true;
    _holdProgressNotifier.value = 0.0;
    setState(() => _sosStatusMessage = 'Keep holding to send SOS.');

    const step = 50;
    const totalDuration = 2500;
    _holdTimer = Timer.periodic(const Duration(milliseconds: step), (timer) {
      final next = _holdProgressNotifier.value + (step / totalDuration);
      if (next >= 1.0) {
        _holdProgressNotifier.value = 1.0;
        _holdTimer?.cancel();
        _isHolding = false;
        _triggerEmergencySOS();
      } else {
        _holdProgressNotifier.value = next;
      }
    });
  }

  void _cancelHold() {
    if (_holdProgressNotifier.value < 1.0) {
      _holdTimer?.cancel();
      _isHolding = false;
      _holdProgressNotifier.value = 0.0;
      setState(() => _sosStatusMessage = 'SOS cancelled.');
    }
  }

  Future<void> _triggerEmergencySOS() async {
    final account = _account;
    if (!_sessionCurrent || account == null) return;
    setState(() {
      _isDispatchingSOS = true;
      _sosStatusMessage = 'Acquiring GPS location...';
    });

    try {
      LocationPermission permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (!_sessionCurrent || _signOutInProgress) return;
      if (permission != LocationPermission.whileInUse &&
          permission != LocationPermission.always) {
        setState(() {
          _sosStatusMessage = 'Location access denied. Use the call buttons to contact help now.';
        });
        return;
      }

      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 10),
        ),
      );
      if (!_sessionCurrent || _signOutInProgress) return;
      await OfflineSosService().queueSos(
        account,
        latitude: position.latitude,
        longitude: position.longitude,
      );
      if (!_sessionCurrent) return;
      setState(
        () => _sosStatusMessage =
            'SOS queued. Use the call buttons if you need help now.',
      );
      await _replayQueuedSosEvents();
    } catch (_) {
      if (_sessionCurrent) {
        setState(
          () => _sosStatusMessage = 'Could not prepare the SOS alert. Use the call buttons to contact help now.',
        );
      }
    } finally {
      if (mounted) setState(() => _isDispatchingSOS = false);
    }
  }

  bool _signOutInProgress = false;

  Future<void> _handleSignOut() async {
    if (_signOutInProgress) return;
    _signOutInProgress = true;
    try {
      if (!await confirmSignOut(context) || !mounted) return;
      await _signOut();
    } finally {
      _signOutInProgress = false;
    }
  }

  Future<void> _signOut() async {
    final token = await _storage.read(key: 'jwt_token');
    await EmergencyAlertService().signOut(token);
    if (mounted) AccountThemeScope.of(context).reset();
    await _storage.delete(key: 'jwt_token');
    await _storage.delete(key: 'user_data');
    if (!mounted) return;
    Navigator.pushAndRemoveUntil(
      context,
      MaterialPageRoute(builder: (_) => const LoginScreen()),
      (route) => false,
    );
  }

  // ===========================================================================
  // MAIN BUILD
  // ===========================================================================

  @override
  Widget build(BuildContext context) {
    final rs = Rs.of(context);
    final primaryGreen = AppPalette.of(context).color(0xFF284E3A);
    final firstName = widget.user['first_name'] ?? 'User';
    final lastName = widget.user['last_name'] ?? '';
    final tab = switch (_currentIndex) {
      1 => const ConsultationSchedulerScreen(),
      2 => _PortalSos(
        sosConsent: _sosConsent,
        changeConsent: (value) => setState(() => _sosConsent = value),
        holdProgressNotifier: _holdProgressNotifier,
        isHolding: _isHolding,
        sosStatusMessage: _sosStatusMessage,
        launchDialer: _launchDialer,
        emergencyInfo: () => _emergencyInfo ??= OfflineSosService()
            .readCachedEmergencyInfo(_account),
        startHold: _startHold,
        cancelHold: _cancelHold,
      ),
      3 => const DocumentsViewerScreen(),
      4 => _PortalProfile(
        initials: _getInitials(firstName, lastName),
        user: widget.user,
        profileData: _profileData,
        identity: _identity,
        loadingProfile: _loadingProfile,
        hasConsented: _hasConsented,
        selectTab: _selectTab,
        fetchProfile: _fetchProfile,
        checkPrivacyConsent: _checkPrivacyConsent,
        handleSignOut: _handleSignOut,
        showConsentModal: _showConsentModal,
        showRevokeDialog: _showRevokeDialog,
      ),
      _ => _PortalOverview(
        firstName: firstName,
        user: widget.user,
        profileData: _profileData,
        identity: _identity,
        loadingQR: _loadingQR,
        qrToken: _qrToken,
        hasValidPass: _hasValidPass,
        activeQueueTicket: _activeQueueTicket,
        fetchProfile: _fetchProfile,
        fetchActiveQueueTicket: _fetchActiveQueueTicket,
        fetchQRPass: _fetchQRPass,
        selectTab: _selectTab,
      ),
    };

    return SessionTimeoutListener(
      timeoutMinutes: 480,
      child: Scaffold(
        backgroundColor: AppPalette.of(context).background(0xFFF7F9F6),
        appBar: PreferredSize(
          preferredSize: Size.fromHeight(rs.h(64).clamp(64.0, 72.0)),
          child: SafeArea(
            child: Padding(
              padding: EdgeInsets.symmetric(
                horizontal: rs.w(20),
                vertical: rs.h(8),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Flexible(
                    child: Row(
                      children: [
                        ValetudoLogo(size: rs.w(34).clamp(28.0, 42.0)),
                        SizedBox(width: rs.w(8)),
                        Flexible(
                          child: Text(
                            'LeoVital',
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: rs.sp(18),
                              fontWeight: FontWeight.w900,
                              color: AppPalette.of(context).color(0xFF191C1A),
                              letterSpacing: -0.5,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  Row(
                    children: [
                      Container(
                        width: rs.w(36).clamp(32.0, 42.0),
                        height: rs.w(36).clamp(32.0, 42.0),
                        decoration: BoxDecoration(
                          color: AppPalette.of(context).color(0xFFE5EDE4),
                          shape: BoxShape.circle,
                        ),
                        child: Icon(
                          Icons.notifications_none_rounded,
                          size: rs.w(20),
                          color: primaryGreen,
                        ),
                      ),
                      SizedBox(width: rs.w(8)),
                      const AccountSettingsButton(),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
        body: Column(
          children: [
            const ActiveIncidentBanner(),
            if (!ConnectivityService().isOnline) _buildOfflineBanner(rs),
            Expanded(
              child: PageStorage(bucket: _data.bucket, child: tab),
            ),
          ],
        ),
        bottomNavigationBar: _buildCustomBottomNav(rs),
      ),
    );
  }
}

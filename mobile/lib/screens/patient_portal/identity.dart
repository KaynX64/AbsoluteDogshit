part of '../patient_portal_screen.dart';

/// Role-aware identity presentation for the mobile portal.
///
/// The mobile portal is currently reachable by any non-responder role
/// (students, faculty, non-teaching staff, and clinical staff who land
/// on it). Each population has different profile columns, so a single
/// hardcoded display line shows fabricated data for most of them.
/// This helper reads the primary_role and produces the right three
/// display strings for whichever role is logged in.
class _PatientIdentity {
  final String roleWord; // "Student" | "Faculty" | "Doctor" | ...
  final String identifier; // student_no | faculty_no | employee_no | admin_no | license_no | ''
  final String affiliation; // "BS Info Tech · Year 3" | "Dept · Position" | ...

  const _PatientIdentity({
    required this.roleWord,
    required this.identifier,
    required this.affiliation,
  });

  /// Joins non-empty parts with a separator.
  ///
  /// Static (not a closure inside the factory) so the getters below can
  /// call it. Dart closures don't leak out of the scope they're declared
  /// in, which is why putting this inside `fromProfile` broke the build.
  static String _joinNonEmpty(List<dynamic> parts, [String sep = ' · ']) {
    return parts
        .where((v) => v != null && v.toString().trim().isNotEmpty)
        .map((v) => v.toString().trim())
        .join(sep);
  }

  factory _PatientIdentity.fromProfile(
    Map<String, dynamic>? profileData,
    Map<String, dynamic> fallbackUser,
  ) {
    final u = profileData?['user'] ?? fallbackUser;
    final role = (u['primary_role'] ?? 'STUDENT').toString().toUpperCase();

    String trimmed(dynamic v) => (v ?? '').toString().trim();

    switch (role) {
      case 'FACULTY':
        return _PatientIdentity(
          roleWord: 'Faculty',
          identifier: trimmed(u['faculty_no']),
          affiliation: _joinNonEmpty([u['department'], u['position']]),
        );

      case 'NON_TEACHING':
        return _PatientIdentity(
          roleWord: 'Support Staff',
          identifier: trimmed(u['employee_no']),
          affiliation: _joinNonEmpty([u['department'], u['position']]),
        );

      case 'ADMIN':
        return _PatientIdentity(
          roleWord: 'Administrator',
          identifier: trimmed(u['admin_no']),
          affiliation: _joinNonEmpty([u['specialty'], u['department']]),
        );

      case 'DOCTOR':
        return _PatientIdentity(
          roleWord: 'Doctor',
          identifier: trimmed(u['license_no']),
          affiliation: _joinNonEmpty([u['specialty'], u['department']]),
        );

      case 'DENTIST':
        return _PatientIdentity(
          roleWord: 'Dentist',
          identifier: trimmed(u['license_no']),
          affiliation: _joinNonEmpty([u['specialty'], u['department']]),
        );

      case 'NURSE':
        return _PatientIdentity(
          roleWord: 'Nurse',
          identifier: trimmed(u['license_no']),
          affiliation: _joinNonEmpty([u['specialty'], u['department']]),
        );

      case 'EMERGENCY_RESPONDER':
        return _PatientIdentity(
          roleWord: 'Responder',
          identifier: '',
          affiliation: _joinNonEmpty([u['department']]),
        );

      case 'STUDENT':
      default:
        return _PatientIdentity(
          roleWord: 'Student',
          identifier: trimmed(u['student_no']),
          affiliation: _joinNonEmpty([
            u['course'],
            if (u['year_level'] != null) 'Year ${u['year_level']}',
          ]),
        );
    }
  }

  /// Compact form for the health pass: "Student · 22-LN-0123" or
  /// "Faculty · PSU-FAC-2024-0451" or just "Responder".
  String get roleWithIdentifier =>
      identifier.isEmpty ? roleWord : '$roleWord · $identifier';

  /// Verbose form for the profile header.
  String get fullSubtitle => _joinNonEmpty([roleWord, identifier, affiliation]);
}

String _getInitials(String firstName, String lastName) {
  final f = firstName.isNotEmpty ? firstName[0].toUpperCase() : '';
  final l = lastName.isNotEmpty ? lastName[0].toUpperCase() : '';
  return '$f$l'.isEmpty ? 'PS' : '$f$l';
}

String _formatRelativeDate(String? raw) {
  if (raw == null || raw.isEmpty) return 'Unknown';
  try {
    final dt = DateTime.parse(raw).toLocal();
    final diff = DateTime.now().difference(dt);
    final dateStr =
        '${dt.year}-${dt.month.toString().padLeft(2, '0')}-${dt.day.toString().padLeft(2, '0')}';
    if (diff.inDays < 1) return 'Today ($dateStr)';
    if (diff.inDays < 7) return '${diff.inDays}d ago ($dateStr)';
    if (diff.inDays < 365) {
      return '${(diff.inDays / 30).floor()}mo ago ($dateStr)';
    }
    return '${(diff.inDays / 365).toStringAsFixed(1)}y ago ($dateStr)';
  } catch (_) {
    return raw;
  }
}

Widget _qualifiedResponderBadge({required double top, required Widget child}) {
  final roster = EmergencyAlertService().roster;
  return ListenableBuilder(
    listenable: roster,
    child: Padding(
      padding: EdgeInsets.only(top: top),
      child: child,
    ),
    builder: (context, badge) =>
        roster.qualified ? badge! : const SizedBox.shrink(),
  );
}

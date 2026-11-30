part of '../patient_portal_screen.dart';

extension _PortalNavigation on _PatientPortalScreenState {
  Widget _buildOfflineBanner(Rs rs) {
    return Container(
      width: double.infinity,
      padding: EdgeInsets.symmetric(horizontal: rs.w(16), vertical: rs.h(10)),
      decoration: BoxDecoration(
        color: AppPalette.of(context).color(0xFFFDE8E8),
        border: Border(
          bottom: BorderSide(
            color: AppPalette.of(context).color(0xFFF8B4B4),
            width: 1,
          ),
        ),
      ),
      child: Row(
        children: [
          Icon(
            Icons.wifi_off_rounded,
            size: 16,
            color: AppPalette.of(context).color(0xFF7A2E26),
          ),
          SizedBox(width: rs.w(8)),
          Expanded(
            child: Text(
              'Offline · Last synced data shown. SOS still works via call.',
              style: TextStyle(
                fontSize: rs.sp(12),
                fontWeight: FontWeight.w600,
                color: AppPalette.of(context).color(0xFF7A2E26),
              ),
            ),
          ),
        ],
      ),
    );
  }

  // ===========================================================================
  // BOTTOM NAV
  // ===========================================================================

  Widget _buildCustomBottomNav(Rs rs) {
    final navHeight = rs.h(66).clamp(58.0, 74.0);
    return Container(
      decoration: BoxDecoration(
        color: AppPalette.of(context).color(0xFFF7F9F6),
        border: Border(
          top: BorderSide(
            color: AppPalette.of(context).color(0xFFE5EDE4),
            width: 1.0,
          ),
        ),
      ),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: navHeight,
          child: Padding(
            padding: EdgeInsets.symmetric(
              horizontal: rs.w(6),
              vertical: rs.h(4),
            ),
            child: Row(
              children: [
                Expanded(
                  child: _buildNavItem(
                    rs: rs,
                    index: 0,
                    label: 'Overview',
                    icon: Icons.home_outlined,
                    selectedIcon: Icons.home_rounded,
                  ),
                ),
                Expanded(
                  child: _buildNavItem(
                    rs: rs,
                    index: 1,
                    label: 'Appointments',
                    icon: Icons.calendar_today_outlined,
                    selectedIcon: Icons.calendar_month_rounded,
                  ),
                ),
                Expanded(
                  child: _buildSosNavItem(
                    rs: rs,
                    index: 2,
                    isActive: _currentIndex == 2,
                  ),
                ),
                Expanded(
                  child: _buildNavItem(
                    rs: rs,
                    index: 3,
                    label: 'Documents',
                    icon: Icons.article_outlined,
                    selectedIcon: Icons.article_rounded,
                  ),
                ),
                Expanded(
                  child: _buildNavItem(
                    rs: rs,
                    index: 4,
                    label: 'Profile',
                    icon: Icons.person_outline_rounded,
                    selectedIcon: Icons.person_rounded,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildNavItem({
    required Rs rs,
    required int index,
    required String label,
    required IconData icon,
    required IconData selectedIcon,
  }) {
    final isSelected = _currentIndex == index;
    final primaryGreen = AppPalette.of(context).color(0xFF284E3A);
    final softSagePill = AppPalette.of(context).color(0xFFE2EBE1);
    final textSub = AppPalette.of(context).color(0xFF5A635B);

    final pillWidth = rs.w(52).clamp(40.0, 56.0);
    final pillHeight = rs.h(30).clamp(24.0, 34.0);

    return InkWell(
      onTap: () => _selectTab(index),
      borderRadius: BorderRadius.circular(rs.r(18)),
      splashColor: Colors.transparent,
      highlightColor: Colors.transparent,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          AnimatedContainer(
            duration: const Duration(milliseconds: 180),
            width: pillWidth,
            height: pillHeight,
            decoration: BoxDecoration(
              color: isSelected ? softSagePill : Colors.transparent,
              borderRadius: BorderRadius.circular(rs.r(16)),
            ),
            child: Icon(
              isSelected ? selectedIcon : icon,
              size: rs.w(20).clamp(17.0, 22.0),
              color: isSelected ? primaryGreen : textSub,
            ),
          ),
          SizedBox(height: rs.h(3)),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: rs.sp(11),
                fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
                color: isSelected ? primaryGreen : textSub,
                letterSpacing: -0.2,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSosNavItem({
    required Rs rs,
    required int index,
    required bool isActive,
  }) {
    final sosActiveRed = AppPalette.of(context).color(0xFFA03B30);
    final sosInactivePeach = AppPalette.of(context).color(0xFFF6E2DB);

    final pillWidth = rs.w(52).clamp(40.0, 56.0);
    final pillHeight = rs.h(30).clamp(24.0, 34.0);

    return InkWell(
      onTap: () => _selectTab(index),
      borderRadius: BorderRadius.circular(rs.r(18)),
      splashColor: Colors.transparent,
      highlightColor: Colors.transparent,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          AnimatedContainer(
            duration: const Duration(milliseconds: 180),
            width: pillWidth,
            height: pillHeight,
            decoration: BoxDecoration(
              color: isActive ? sosActiveRed : sosInactivePeach,
              borderRadius: BorderRadius.circular(rs.r(16)),
            ),
            child: Icon(
              Icons.notifications_active_rounded,
              size: rs.w(19).clamp(16.0, 21.0),
              color: isActive ? Colors.white : sosActiveRed,
            ),
          ),
          SizedBox(height: rs.h(3)),
          Flexible(
            child: Text(
              'SOS',
              maxLines: 1,
              style: TextStyle(
                fontSize: rs.sp(11),
                fontWeight: FontWeight.w800,
                color: sosActiveRed,
                letterSpacing: 0.2,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

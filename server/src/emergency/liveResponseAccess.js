export function canViewLiveResponseMap(user, access) {
  return user.auth_method === 'desktop_password' &&
    access.tier === 'clinical' && access.appointmentLevel === 'staff';
}

export function canShareLiveResponseLocation(user, access) {
  return ['mobile_google', 'mobile_password'].includes(user.auth_method) &&
    ((access.tier === 'community' && access.appointmentLevel === 'community') ||
      (access.tier === 'clinical' && access.appointmentLevel === 'staff'));
}

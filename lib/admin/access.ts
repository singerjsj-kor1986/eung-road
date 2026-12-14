type AccessRole = 'owner' | 'bookkeeper' | 'employee';

/** 대표와 경리는 같은 업무 메뉴를 씁니다. 계정 권한 변경은 대표만 가능합니다. */
export function isManager(role: AccessRole): boolean {
  return role === 'owner' || role === 'bookkeeper';
}

export function canManageBilling(role: AccessRole): boolean {
  return isManager(role);
}

export function canChangeOwnerAccount(role: AccessRole): boolean {
  return role === 'owner';
}

export function canGrantAdminAccess(role: AccessRole): boolean {
  return role === 'owner';
}

export function canOpenAccountMenu(role: AccessRole): boolean {
  return isManager(role);
}

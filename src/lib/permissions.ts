import { Profile } from '@/lib/types';

export const PERMISSION_ACTIONS = ['view', 'create', 'edit', 'delete'] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export function hasPermission(
  profile: Pick<Profile, 'role' | 'permissions'> | null,
  section: string,
  action: PermissionAction
) {
  if (!profile) return false;
  if (profile.role === 'management') return true;
  if (section === 'users') return false;

  const permissions = profile.permissions || [];
  return permissions.includes(section) || permissions.includes(`${section}:${action}`);
}

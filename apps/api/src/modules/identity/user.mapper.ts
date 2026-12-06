/**
 * Prisma `User` → `UserProfile` 映射（唯一对外序列化出口，绝不泄漏 passwordHash）。
 */
import type { User } from '@prisma/client';
import {
  isAvatarPresetKey,
  isProfileComplete,
  isValidIanaTimezone,
  type UserProfile,
} from '@chisu/shared-types';

/** 安全解析 interests（JSON 文本数组；脏数据降级为空数组）。 */
export function parseInterests(raw: string | null): string[] {
  if (raw === null || raw.length === 0) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

export function toUserProfile(row: User): UserProfile {
  const interests = parseInterests(row.interests);
  const avatarKey = isAvatarPresetKey(row.avatarKey) ? row.avatarKey : null;
  const timezone = isValidIanaTimezone(row.timezone) ? row.timezone : 'Asia/Shanghai';
  const base = {
    displayName: row.displayName,
    avatarKey,
    interests,
    timezone,
  };
  return {
    id: row.id,
    handle: row.handle,
    email: row.email,
    displayName: row.displayName,
    avatarKey,
    interests,
    writingStyle: row.writingStyle,
    timezone,
    city: row.city,
    country: row.country,
    isSystem: row.isSystem,
    profileCompleted: isProfileComplete(base),
    termsAcceptedAt: row.termsAcceptedAt ? row.termsAcceptedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

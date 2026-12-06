/**
 * IdentityService（F-02）：`GET /me`、`PATCH /me`。
 *
 * 校验策略（对照 F-02 验收标准）：
 * - **必填校验**：`displayName` 非空 1–20 字；`interests` 至少 1 个、最多 5 个、每个 ≤12 字；
 * - **拒真实照片**：`avatarKey` 只接受 `AVATAR_PRESETS` 内的插画 key；
 *   传 URL / data:image / *.jpg 之类 → 400 `AVATAR_NOT_ALLOWED`（文案明确"不支持真实照片"）；
 * - **IANA 时区**：`timezone` 必须是 `Intl.DateTimeFormat` 可识别的 IANA 名称。
 */
import { Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import {
  isAvatarPresetKey,
  isValidIanaTimezone,
  looksLikePhotoOrUrl,
  MAX_INTEREST_LENGTH,
  MAX_INTERESTS,
  validateDisplayName,
  type AuthUser,
  type MeResponse,
  type UpdateProfileRequest,
  type UserProfile,
} from '@chisu/shared-types';
import { ClockService } from '../../core/clock/clock.service';
import { PrismaService } from '../../core/prisma/prisma.service';
import { DomainError } from '../../core/errors/domain-error';
import { toUserProfile } from './user.mapper';
import type { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class IdentityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
  ) {}

  /** 读取当前用户完整资料。 */
  async me(user: AuthUser): Promise<MeResponse> {
    const row = await this.requireUser(user.id);
    return { user: toUserProfile(row) };
  }

  /**
   * 更新身份配置（部分更新）。
   * @returns 更新后的完整资料
   */
  async updateProfile(user: AuthUser, dto: UpdateProfileDto): Promise<UserProfile> {
    const current = await this.requireUser(user.id);

    const patch: Record<string, unknown> = {};

    // ── 昵称 ──
    if (dto.displayName !== undefined) {
      const problem = validateDisplayName(dto.displayName);
      if (problem !== null) {
        throw new DomainError('VALIDATION_ERROR', {
          details: { fields: [{ field: 'displayName', message: problem }] },
        });
      }
      patch.displayName = dto.displayName.trim();
    }

    // ── 插画头像（拒真实照片） ──
    if (dto.avatarKey !== undefined) {
      if (looksLikePhotoOrUrl(dto.avatarKey)) {
        throw new DomainError('AVATAR_NOT_ALLOWED', {
          message: '请选择插画头像（不支持真实照片）',
          details: { field: 'avatarKey', reason: 'PHOTO_NOT_ALLOWED' },
        });
      }
      if (!isAvatarPresetKey(dto.avatarKey)) {
        throw new DomainError('AVATAR_NOT_ALLOWED', {
          message: '请从预设插画头像中选择',
          details: { field: 'avatarKey', reason: 'UNKNOWN_PRESET' },
        });
      }
      patch.avatarKey = dto.avatarKey;
    }

    // ── 兴趣标签 ──
    if (dto.interests !== undefined) {
      const normalized = this.normalizeInterests(dto.interests);
      patch.interests = JSON.stringify(normalized);
    }

    // ── 写作自述 ──
    if (dto.writingStyle !== undefined) {
      const style = dto.writingStyle === null ? null : dto.writingStyle.trim();
      if (style !== null && style.length > 200) {
        throw new DomainError('VALIDATION_ERROR', {
          details: { fields: [{ field: 'writingStyle', message: '写作自述最多 200 字' }] },
        });
      }
      patch.writingStyle = style !== null && style.length > 0 ? style : null;
    }

    // ── 时区（IANA） ──
    if (dto.timezone !== undefined) {
      if (!isValidIanaTimezone(dto.timezone)) {
        throw new DomainError('TIMEZONE_INVALID', {
          details: { field: 'timezone', reason: 'NOT_IANA', input: dto.timezone },
        });
      }
      patch.timezone = dto.timezone.trim();
    }

    // ── 城市 / 国家（ETA 距离判定来源，可选） ──
    if (dto.city !== undefined) {
      patch.city = this.cleanOptional(dto.city, 40);
    }
    if (dto.country !== undefined) {
      patch.country = this.cleanOptional(dto.country, 8)?.toUpperCase() ?? null;
    }

    if (Object.keys(patch).length === 0) {
      // 无字段变化：幂等返回当前资料
      return toUserProfile(current);
    }

    const updated = await this.prisma.user.update({
      where: { id: current.id },
      data: { ...patch, updatedAt: this.clock.now() },
    });
    return toUserProfile(updated);
  }

  /**
   * 兴趣标签归一：去空、去重、去超长、保序、最多 MAX_INTERESTS 个。
   * @throws DomainError INTERESTS_INVALID
   */
  private normalizeInterests(input: string[]): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of input) {
      if (typeof raw !== 'string') {
        throw new DomainError('INTERESTS_INVALID', { details: { reason: 'NOT_STRING' } });
      }
      const tag = raw.trim();
      if (tag.length === 0) continue;
      if (tag.length > MAX_INTEREST_LENGTH) {
        throw new DomainError('INTERESTS_INVALID', {
          message: `兴趣标签最多 ${MAX_INTEREST_LENGTH} 个字`,
          details: { reason: 'TOO_LONG', field: 'interests', input: tag },
        });
      }
      if (seen.has(tag)) continue;
      seen.add(tag);
      result.push(tag);
    }
    if (result.length === 0) {
      throw new DomainError('INTERESTS_INVALID', {
        message: '请至少选择一个兴趣标签',
        details: { reason: 'EMPTY' },
      });
    }
    if (result.length > MAX_INTERESTS) {
      throw new DomainError('INTERESTS_INVALID', {
        message: `兴趣标签最多 ${MAX_INTERESTS} 个`,
        details: { reason: 'TOO_MANY', max: MAX_INTERESTS },
      });
    }
    return result;
  }

  private cleanOptional(value: string | null, maxLength: number): string | null {
    if (value === null) return null;
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    return trimmed.slice(0, maxLength);
  }

  private async requireUser(userId: string): Promise<User> {
    const row = await this.prisma.user.findUnique({ where: { id: userId } });
    if (row === null) {
      throw new DomainError('UNAUTHORIZED');
    }
    if (row.status !== 'ACTIVE') {
      throw new DomainError('ACCOUNT_DISABLED');
    }
    return row;
  }
}

/** 便于测试直接构造的请求体类型别名。 */
export type UpdateProfilePayload = UpdateProfileRequest;

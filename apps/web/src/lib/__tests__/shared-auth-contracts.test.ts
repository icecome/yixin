/**
 * 共享契约单测（F-01 / F-02 校验纯函数）。
 *
 * 这些函数前后端共用，任一侧行为漂移都会导致「前端放行、后端拒绝」的体验断裂，
 * 因此单独覆盖：IANA 时区、照片头像识别、密码强度、昵称、兴趣上限。
 */
import { describe, expect, it } from 'vitest';

import {
  AVATAR_PRESET_KEYS,
  MAX_INTERESTS,
  isAvatarPresetKey,
  isProfileComplete,
  isValidEmail,
  isValidIanaTimezone,
  looksLikePhotoOrUrl,
  normalizeEmail,
  validateDisplayName,
  validatePasswordStrength,
} from '@chisu/shared-types';

describe('shared-types · IANA 时区', () => {
  it('接受常用 IANA 名称', () => {
    for (const tz of ['Asia/Shanghai', 'Asia/Tokyo', 'Europe/Lisbon', 'UTC', 'America/New_York']) {
      expect(isValidIanaTimezone(tz)).toBe(true);
    }
  });

  it('拒绝偏移量写法与虚构时区', () => {
    for (const tz of ['+08:00', '-0500', 'GMT+8', 'Mars/Base', '', 'Asia/Nowhere']) {
      expect(isValidIanaTimezone(tz)).toBe(false);
    }
  });

  it('拒绝非字符串', () => {
    expect(isValidIanaTimezone(null)).toBe(false);
    expect(isValidIanaTimezone(8)).toBe(false);
  });
});

describe('shared-types · 头像（拒真实照片）', () => {
  it('预设 key 全部合法', () => {
    for (const key of AVATAR_PRESET_KEYS) {
      expect(isAvatarPresetKey(key)).toBe(true);
      expect(looksLikePhotoOrUrl(key)).toBe(false);
    }
  });

  it('识别照片/外链', () => {
    for (const value of [
      'https://example.com/a.jpg',
      'http://cdn/a.png',
      'data:image/png;base64,AAA',
      'blob:http://localhost/abc',
      'photo.JPEG',
      'file:///c:/a.webp',
    ]) {
      expect(looksLikePhotoOrUrl(value)).toBe(true);
    }
  });

  it('非预设的普通字符串不算照片（但也不是合法头像 key）', () => {
    expect(looksLikePhotoOrUrl('not-a-preset')).toBe(false);
    expect(isAvatarPresetKey('not-a-preset')).toBe(false);
  });
});

describe('shared-types · 邮箱与密码', () => {
  it('邮箱归一为小写去空白', () => {
    expect(normalizeEmail('  Alice@Chisu.TEST ')).toBe('alice@chisu.test');
  });

  it('邮箱格式校验', () => {
    expect(isValidEmail('alice@chisu.test')).toBe(true);
    expect(isValidEmail('  ALICE@CHISU.TEST ')).toBe(true);
    expect(isValidEmail('not-an-email')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
  });

  it('密码强度：需字母 + 数字、8–64 位、无空格', () => {
    expect(validatePasswordStrength('chisu1234')).toBeNull();
    expect(validatePasswordStrength('short1')).toContain('至少');
    expect(validatePasswordStrength('onlyletters')).toContain('数字');
    expect(validatePasswordStrength('12345678')).toContain('字母');
    expect(validatePasswordStrength('chisu 1234')).toContain('空格');
    expect(validatePasswordStrength('a1'.repeat(40))).toContain('最多');
  });

  it('昵称：非空、≤20 字、禁换行', () => {
    expect(validateDisplayName('阿黎')).toBeNull();
    expect(validateDisplayName('   ')).toContain('请填写');
    expect(validateDisplayName('一'.repeat(21))).toContain('最多');
    expect(validateDisplayName('第一行\n第二行')).toContain('换行');
  });
});

describe('shared-types · 身份配置完成度', () => {
  it('四项齐备才算完成', () => {
    expect(
      isProfileComplete({
        displayName: '阿黎',
        avatarKey: 'fern',
        interests: ['阅读'],
        timezone: 'Asia/Shanghai',
      }),
    ).toBe(true);

    expect(
      isProfileComplete({ displayName: '阿黎', avatarKey: null, interests: ['阅读'], timezone: 'Asia/Shanghai' }),
    ).toBe(false);
    expect(
      isProfileComplete({ displayName: '阿黎', avatarKey: 'fern', interests: [], timezone: 'Asia/Shanghai' }),
    ).toBe(false);
    expect(
      isProfileComplete({ displayName: '阿黎', avatarKey: 'fern', interests: ['阅读'], timezone: 'Mars/Base' }),
    ).toBe(false);
  });

  it('兴趣上限常量为 5', () => {
    expect(MAX_INTERESTS).toBe(5);
  });
});

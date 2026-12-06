/**
 * ProfilePage（F-02 · P-03）：身份配置。
 *
 * 验收对照：
 * - **必填校验**：昵称非空、至少 1 个兴趣标签、时区必须有效；
 * - **拒真实照片**：头像只能选预设插画（UI 层面没有任何上传入口，服务端二次拒绝）；
 * - **IANA 时区**：下拉为常用 IANA 列表，同时允许手填（服务端 `Intl` 校验）；
 * - 保存成功后回跳 `?next=` 指定页面（默认 /mailbox）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import {
  AVATAR_PRESETS,
  COMMON_TIMEZONES,
  INTEREST_TAGS,
  MAX_INTERESTS,
  isValidIanaTimezone,
  validateDisplayName,
} from '@chisu/shared-types';

import { IllustrationAvatar } from '../../components/IllustrationAvatar/IllustrationAvatar';
import { useMe, useUpdateProfile } from '../../features/auth/api';
import { useCurrentUser } from '../../features/session/use-session';
import { readErrorMessage, readFieldErrors } from '../../lib/http';
import styles from './ProfilePage.module.css';

/**
 * 身份配置页。
 */
export function ProfilePage() {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const nextPath = search.get('next') ?? '/mailbox';

  const sessionUser = useCurrentUser();
  // 已登录（或开发态有身份）时拉取服务端资料，保证刷新后回填最新值
  const meQuery = useMe(true);
  const user = sessionUser ?? meQuery.data?.user ?? null;

  const updateMutation = useUpdateProfile();

  const [displayName, setDisplayName] = useState('');
  const [avatarKey, setAvatarKey] = useState<string>(AVATAR_PRESETS[0].key);
  const [interests, setInterests] = useState<string[]>([]);
  const [writingStyle, setWritingStyle] = useState('');
  const [timezone, setTimezone] = useState('Asia/Shanghai');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('CN');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  // 服务端资料回填（刷新后不丢）
  useEffect(() => {
    if (user === null) return;
    setDisplayName(user.displayName ?? '');
    setAvatarKey(user.avatarKey ?? AVATAR_PRESETS[0].key);
    setInterests(user.interests ?? []);
    setWritingStyle(user.writingStyle ?? '');
    setTimezone(isValidIanaTimezone(user.timezone) ? user.timezone : 'Asia/Shanghai');
    setCity(user.city ?? '');
    setCountry(user.country ?? 'CN');
  }, [user]);

  const toggleInterest = useCallback((tag: string) => {
    setInterests((prev) => {
      if (prev.includes(tag)) return prev.filter((item) => item !== tag);
      if (prev.length >= MAX_INTERESTS) return prev;
      return [...prev, tag];
    });
  }, []);

  const validate = useCallback((): boolean => {
    const errors: Record<string, string> = {};
    const nameProblem = validateDisplayName(displayName);
    if (nameProblem !== null) errors.displayName = nameProblem;
    if (interests.length === 0) errors.interests = '请至少选择一个兴趣标签';
    if (!isValidIanaTimezone(timezone)) errors.timezone = '请选择有效的 IANA 时区';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }, [displayName, interests, timezone]);

  const handleSave = useCallback(async () => {
    setError(null);
    setSaved(false);
    if (!validate()) return;
    try {
      await updateMutation.mutateAsync({
        displayName: displayName.trim(),
        avatarKey,
        interests,
        writingStyle: writingStyle.trim().length > 0 ? writingStyle.trim() : null,
        timezone,
        city: city.trim().length > 0 ? city.trim() : null,
        country: country.trim().length > 0 ? country.trim().toUpperCase() : null,
      });
      setSaved(true);
      navigate(nextPath, { replace: true });
    } catch (err) {
      setFieldErrors(readFieldErrors(err));
      setError(readErrorMessage(err));
    }
  }, [validate, updateMutation, displayName, avatarKey, interests, writingStyle, timezone, city, country, navigate, nextPath]);

  const timezoneOptions = useMemo(() => {
    const set = new Set<string>(COMMON_TIMEZONES);
    if (isValidIanaTimezone(timezone)) set.add(timezone);
    return Array.from(set);
  }, [timezone]);

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>配置你的身份</h1>
        <p className={styles.hint}>
          这些信息只用于让笔友认识你，以及解释信件的送达时间。我们不做照片头像，也不收集通讯录。
        </p>
      </header>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>昵称</h2>
        <input
          className={styles.input}
          value={displayName}
          maxLength={20}
          onChange={(event) => setDisplayName(event.target.value)}
          aria-label="昵称"
          aria-invalid={fieldErrors.displayName !== undefined}
          placeholder="别人怎么称呼你"
        />
        {fieldErrors.displayName !== undefined ? (
          <p className={styles.fieldError}>{fieldErrors.displayName}</p>
        ) : null}
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>插画头像</h2>
        <p className={styles.sectionHint}>只提供插画，不提供照片上传。</p>
        <div className={styles.avatarGrid} role="radiogroup" aria-label="选择插画头像">
          {AVATAR_PRESETS.map((preset) => {
            const active = preset.key === avatarKey;
            return (
              <button
                key={preset.key}
                type="button"
                role="radio"
                aria-checked={active}
                className={active ? `${styles.avatarOption} ${styles.avatarActive}` : styles.avatarOption}
                onClick={() => setAvatarKey(preset.key)}
                data-testid={`avatar-${preset.key}`}
              >
                <IllustrationAvatar avatarKey={preset.key} size={44} />
                <span className={styles.avatarLabel}>{preset.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>兴趣标签（1–{MAX_INTERESTS} 个）</h2>
        <div className={styles.chips} role="group" aria-label="选择兴趣标签">
          {INTEREST_TAGS.map((tag) => {
            const active = interests.includes(tag);
            const disabled = !active && interests.length >= MAX_INTERESTS;
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={active}
                disabled={disabled}
                className={active ? `${styles.chip} ${styles.chipActive}` : styles.chip}
                onClick={() => toggleInterest(tag)}
              >
                {tag}
              </button>
            );
          })}
        </div>
        {fieldErrors.interests !== undefined ? <p className={styles.fieldError}>{fieldErrors.interests}</p> : null}
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>时区</h2>
        <select
          className={styles.select}
          value={timezone}
          onChange={(event) => setTimezone(event.target.value)}
          aria-label="时区"
        >
          {timezoneOptions.map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </select>
        {fieldErrors.timezone !== undefined ? <p className={styles.fieldError}>{fieldErrors.timezone}</p> : null}
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>所在地（可选，用于解释送达时间）</h2>
        <input
          className={styles.input}
          value={city}
          maxLength={40}
          onChange={(event) => setCity(event.target.value)}
          aria-label="城市"
          placeholder="城市，例如 上海"
        />
        <input
          className={styles.input}
          value={country}
          maxLength={8}
          onChange={(event) => setCountry(event.target.value)}
          aria-label="国家代码"
          placeholder="国家代码，例如 CN"
        />
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>写作自述（可选）</h2>
        <textarea
          className={styles.textarea}
          value={writingStyle}
          maxLength={200}
          onChange={(event) => setWritingStyle(event.target.value)}
          aria-label="写作自述"
          placeholder="你习惯怎么写？长信、短句、夜里写……"
        />
      </section>

      {error !== null ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {saved ? <p className={styles.success}>已保存</p> : null}

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.primary}
          onClick={() => {
            void handleSave();
          }}
          disabled={updateMutation.isPending}
          data-testid="profile-save"
        >
          {updateMutation.isPending ? '正在保存…' : '保存并进入信箱'}
        </button>
        <button type="button" className={styles.ghost} onClick={() => navigate('/mailbox')}>
          稍后再填
        </button>
      </div>
    </div>
  );
}

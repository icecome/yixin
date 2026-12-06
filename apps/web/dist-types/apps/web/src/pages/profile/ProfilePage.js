import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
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
import { AVATAR_PRESETS, COMMON_TIMEZONES, INTEREST_TAGS, MAX_INTERESTS, isValidIanaTimezone, validateDisplayName, } from '@chisu/shared-types';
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
    const [avatarKey, setAvatarKey] = useState(AVATAR_PRESETS[0].key);
    const [interests, setInterests] = useState([]);
    const [writingStyle, setWritingStyle] = useState('');
    const [timezone, setTimezone] = useState('Asia/Shanghai');
    const [city, setCity] = useState('');
    const [country, setCountry] = useState('CN');
    const [error, setError] = useState(null);
    const [fieldErrors, setFieldErrors] = useState({});
    const [saved, setSaved] = useState(false);
    // 服务端资料回填（刷新后不丢）
    useEffect(() => {
        if (user === null)
            return;
        setDisplayName(user.displayName ?? '');
        setAvatarKey(user.avatarKey ?? AVATAR_PRESETS[0].key);
        setInterests(user.interests ?? []);
        setWritingStyle(user.writingStyle ?? '');
        setTimezone(isValidIanaTimezone(user.timezone) ? user.timezone : 'Asia/Shanghai');
        setCity(user.city ?? '');
        setCountry(user.country ?? 'CN');
    }, [user]);
    const toggleInterest = useCallback((tag) => {
        setInterests((prev) => {
            if (prev.includes(tag))
                return prev.filter((item) => item !== tag);
            if (prev.length >= MAX_INTERESTS)
                return prev;
            return [...prev, tag];
        });
    }, []);
    const validate = useCallback(() => {
        const errors = {};
        const nameProblem = validateDisplayName(displayName);
        if (nameProblem !== null)
            errors.displayName = nameProblem;
        if (interests.length === 0)
            errors.interests = '请至少选择一个兴趣标签';
        if (!isValidIanaTimezone(timezone))
            errors.timezone = '请选择有效的 IANA 时区';
        setFieldErrors(errors);
        return Object.keys(errors).length === 0;
    }, [displayName, interests, timezone]);
    const handleSave = useCallback(async () => {
        setError(null);
        setSaved(false);
        if (!validate())
            return;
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
        }
        catch (err) {
            setFieldErrors(readFieldErrors(err));
            setError(readErrorMessage(err));
        }
    }, [validate, updateMutation, displayName, avatarKey, interests, writingStyle, timezone, city, country, navigate, nextPath]);
    const timezoneOptions = useMemo(() => {
        const set = new Set(COMMON_TIMEZONES);
        if (isValidIanaTimezone(timezone))
            set.add(timezone);
        return Array.from(set);
    }, [timezone]);
    return (_jsxs("div", { className: styles.page, children: [_jsxs("header", { className: styles.head, children: [_jsx("h1", { className: styles.title, children: "\u914D\u7F6E\u4F60\u7684\u8EAB\u4EFD" }), _jsx("p", { className: styles.hint, children: "\u8FD9\u4E9B\u4FE1\u606F\u53EA\u7528\u4E8E\u8BA9\u7B14\u53CB\u8BA4\u8BC6\u4F60\uFF0C\u4EE5\u53CA\u89E3\u91CA\u4FE1\u4EF6\u7684\u9001\u8FBE\u65F6\u95F4\u3002\u6211\u4EEC\u4E0D\u505A\u7167\u7247\u5934\u50CF\uFF0C\u4E5F\u4E0D\u6536\u96C6\u901A\u8BAF\u5F55\u3002" })] }), _jsxs("section", { className: styles.section, children: [_jsx("h2", { className: styles.sectionTitle, children: "\u6635\u79F0" }), _jsx("input", { className: styles.input, value: displayName, maxLength: 20, onChange: (event) => setDisplayName(event.target.value), "aria-label": "\u6635\u79F0", "aria-invalid": fieldErrors.displayName !== undefined, placeholder: "\u522B\u4EBA\u600E\u4E48\u79F0\u547C\u4F60" }), fieldErrors.displayName !== undefined ? (_jsx("p", { className: styles.fieldError, children: fieldErrors.displayName })) : null] }), _jsxs("section", { className: styles.section, children: [_jsx("h2", { className: styles.sectionTitle, children: "\u63D2\u753B\u5934\u50CF" }), _jsx("p", { className: styles.sectionHint, children: "\u53EA\u63D0\u4F9B\u63D2\u753B\uFF0C\u4E0D\u63D0\u4F9B\u7167\u7247\u4E0A\u4F20\u3002" }), _jsx("div", { className: styles.avatarGrid, role: "radiogroup", "aria-label": "\u9009\u62E9\u63D2\u753B\u5934\u50CF", children: AVATAR_PRESETS.map((preset) => {
                            const active = preset.key === avatarKey;
                            return (_jsxs("button", { type: "button", role: "radio", "aria-checked": active, className: active ? `${styles.avatarOption} ${styles.avatarActive}` : styles.avatarOption, onClick: () => setAvatarKey(preset.key), "data-testid": `avatar-${preset.key}`, children: [_jsx(IllustrationAvatar, { avatarKey: preset.key, size: 44 }), _jsx("span", { className: styles.avatarLabel, children: preset.label })] }, preset.key));
                        }) })] }), _jsxs("section", { className: styles.section, children: [_jsxs("h2", { className: styles.sectionTitle, children: ["\u5174\u8DA3\u6807\u7B7E\uFF081\u2013", MAX_INTERESTS, " \u4E2A\uFF09"] }), _jsx("div", { className: styles.chips, role: "group", "aria-label": "\u9009\u62E9\u5174\u8DA3\u6807\u7B7E", children: INTEREST_TAGS.map((tag) => {
                            const active = interests.includes(tag);
                            const disabled = !active && interests.length >= MAX_INTERESTS;
                            return (_jsx("button", { type: "button", "aria-pressed": active, disabled: disabled, className: active ? `${styles.chip} ${styles.chipActive}` : styles.chip, onClick: () => toggleInterest(tag), children: tag }, tag));
                        }) }), fieldErrors.interests !== undefined ? _jsx("p", { className: styles.fieldError, children: fieldErrors.interests }) : null] }), _jsxs("section", { className: styles.section, children: [_jsx("h2", { className: styles.sectionTitle, children: "\u65F6\u533A" }), _jsx("select", { className: styles.select, value: timezone, onChange: (event) => setTimezone(event.target.value), "aria-label": "\u65F6\u533A", children: timezoneOptions.map((tz) => (_jsx("option", { value: tz, children: tz }, tz))) }), fieldErrors.timezone !== undefined ? _jsx("p", { className: styles.fieldError, children: fieldErrors.timezone }) : null] }), _jsxs("section", { className: styles.section, children: [_jsx("h2", { className: styles.sectionTitle, children: "\u6240\u5728\u5730\uFF08\u53EF\u9009\uFF0C\u7528\u4E8E\u89E3\u91CA\u9001\u8FBE\u65F6\u95F4\uFF09" }), _jsx("input", { className: styles.input, value: city, maxLength: 40, onChange: (event) => setCity(event.target.value), "aria-label": "\u57CE\u5E02", placeholder: "\u57CE\u5E02\uFF0C\u4F8B\u5982 \u4E0A\u6D77" }), _jsx("input", { className: styles.input, value: country, maxLength: 8, onChange: (event) => setCountry(event.target.value), "aria-label": "\u56FD\u5BB6\u4EE3\u7801", placeholder: "\u56FD\u5BB6\u4EE3\u7801\uFF0C\u4F8B\u5982 CN" })] }), _jsxs("section", { className: styles.section, children: [_jsx("h2", { className: styles.sectionTitle, children: "\u5199\u4F5C\u81EA\u8FF0\uFF08\u53EF\u9009\uFF09" }), _jsx("textarea", { className: styles.textarea, value: writingStyle, maxLength: 200, onChange: (event) => setWritingStyle(event.target.value), "aria-label": "\u5199\u4F5C\u81EA\u8FF0", placeholder: "\u4F60\u4E60\u60EF\u600E\u4E48\u5199\uFF1F\u957F\u4FE1\u3001\u77ED\u53E5\u3001\u591C\u91CC\u5199\u2026\u2026" })] }), error !== null ? (_jsx("p", { className: styles.error, role: "alert", children: error })) : null, saved ? _jsx("p", { className: styles.success, children: "\u5DF2\u4FDD\u5B58" }) : null, _jsxs("div", { className: styles.actions, children: [_jsx("button", { type: "button", className: styles.primary, onClick: () => {
                            void handleSave();
                        }, disabled: updateMutation.isPending, "data-testid": "profile-save", children: updateMutation.isPending ? '正在保存…' : '保存并进入信箱' }), _jsx("button", { type: "button", className: styles.ghost, onClick: () => navigate('/mailbox'), children: "\u7A0D\u540E\u518D\u586B" })] })] }));
}

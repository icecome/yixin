import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * EnvelopePicker：信封样式选择。
 *
 * 重要：信封类型**不参与** ETA，界面上明确标注这一点（F-05 验收点）。
 */
import { ENVELOPE_TYPES } from '@chisu/shared-types';
import { ENVELOPE_LABELS } from '../../lib/format';
import styles from './EnvelopePicker.module.css';
/**
 * 渲染三个信封选项。
 * @param props 见 {@link EnvelopePickerProps}。
 */
export function EnvelopePicker({ value, onChange, disabled = false }) {
    return (_jsxs("fieldset", { className: styles.fieldset, disabled: disabled, children: [_jsx("legend", { className: styles.legend, children: "\u4FE1\u5C01" }), _jsx("div", { className: styles.options, role: "radiogroup", "aria-label": "\u9009\u62E9\u4FE1\u5C01\u6837\u5F0F", children: ENVELOPE_TYPES.map((type) => {
                    const meta = ENVELOPE_LABELS[type] ?? { name: type, hint: '' };
                    const active = value === type;
                    return (_jsxs("button", { type: "button", role: "radio", "aria-checked": active, "data-envelope": type, className: active ? `${styles.option} ${styles.active}` : styles.option, onClick: () => onChange(type), disabled: disabled, children: [_jsx("span", { className: `${styles.swatch} ${styles[type.toLowerCase()] ?? ''}`, "aria-hidden": "true" }), _jsx("span", { className: styles.name, children: meta.name }), _jsx("span", { className: styles.hint, children: meta.hint })] }, type));
                }) }), _jsx("p", { className: styles.note, children: "\u4FE1\u5C01\u53EA\u8868\u8FBE\u5FC3\u610F\uFF0C\u4E0D\u5F71\u54CD\u6295\u9012\u65F6\u95F4\u3002" })] }));
}

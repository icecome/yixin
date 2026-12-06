/**
 * EnvelopePicker：信封样式选择。
 *
 * 重要：信封类型**不参与** ETA，界面上明确标注这一点（F-05 验收点）。
 */
import { ENVELOPE_TYPES, type EnvelopeType } from '@chisu/shared-types';

import { ENVELOPE_LABELS } from '../../lib/format';
import styles from './EnvelopePicker.module.css';

export interface EnvelopePickerProps {
  value: EnvelopeType | null;
  onChange: (value: EnvelopeType) => void;
  /** 是否禁用（已封装后不可改）。 */
  disabled?: boolean;
}

/**
 * 渲染三个信封选项。
 * @param props 见 {@link EnvelopePickerProps}。
 */
export function EnvelopePicker({ value, onChange, disabled = false }: EnvelopePickerProps) {
  return (
    <fieldset className={styles.fieldset} disabled={disabled}>
      <legend className={styles.legend}>信封</legend>
      <div className={styles.options} role="radiogroup" aria-label="选择信封样式">
        {ENVELOPE_TYPES.map((type: EnvelopeType) => {
          const meta = ENVELOPE_LABELS[type] ?? { name: type, hint: '' };
          const active = value === type;
          return (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={active}
              data-envelope={type}
              className={active ? `${styles.option} ${styles.active}` : styles.option}
              onClick={() => onChange(type)}
              disabled={disabled}
            >
              <span className={`${styles.swatch} ${styles[type.toLowerCase()] ?? ''}`} aria-hidden="true" />
              <span className={styles.name}>{meta.name}</span>
              <span className={styles.hint}>{meta.hint}</span>
            </button>
          );
        })}
      </div>
      <p className={styles.note}>信封只表达心意，不影响投递时间。</p>
    </fieldset>
  );
}

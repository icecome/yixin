/**
 * 焦点陷阱端点（PRD P0-16）。
 *
 * 这一层必须直接测 hook，而不是只测用了它的弹层：端点算错的后果是
 * 「Tab 到最后一个可聚焦元素时不循环，焦点掉到 BODY」，而掉出去之后
 * 任何只断言「焦点在弹层内」的用例都会继续绿——除非正好停在端点。
 *
 * 核心用例是 roving tabindex：容器里只有一个 `tabindex="0"`，其余全是 `-1`。
 * 旧选择器把 `button` 不加过滤地算进端点，`last` 落在 `-1` 的按钮上，
 * 浏览器 Tab 根本到不了那里，循环分支永不触发。
 */
import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useFocusTrap } from '../use-focus-trap';

interface HarnessProps {
  active?: boolean;
  onEscape?: (() => void) | null;
  children: React.ReactNode;
}

function Harness({ active = true, onEscape = null, children }: HarnessProps): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap({ active, containerRef: ref, onEscape });
  return (
    <div ref={ref} data-testid="trap">
      {children}
    </div>
  );
}

/** 造一次 Tab 按键；返回是否被 `preventDefault()`。 */
function pressTab(shiftKey = false): boolean {
  const event = new KeyboardEvent('keydown', {
    key: 'Tab',
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  document.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('useFocusTrap · 端点判定', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('roving tabindex：最后一个 tabindex=0 的按钮上按 Tab 会循环回首项', () => {
    render(
      <Harness>
        <input aria-label="搜索" />
        <button type="button" tabIndex={0}>
          活动项
        </button>
        <button type="button" tabIndex={-1}>
          非活动项一
        </button>
        <button type="button" tabIndex={-1}>
          非活动项二
        </button>
      </Harness>,
    );

    const active = document.querySelector<HTMLButtonElement>('button[tabindex="0"]');
    expect(active).not.toBeNull();
    active?.focus();
    expect(document.activeElement).toBe(active);

    // 端点应当是「活动项」，不是后面那两个 tabindex=-1 的按钮。
    expect(pressTab()).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('input'));
  });

  it('最后一个 tabindex=-1 的按钮上按 Tab 不拦截（它不在循环范围内）', () => {
    render(
      <Harness>
        <input aria-label="搜索" />
        <button type="button" tabIndex={0}>
          活动项
        </button>
        <button type="button" tabIndex={-1}>
          非活动项
        </button>
      </Harness>,
    );

    const inactive = document.querySelector<HTMLButtonElement>('button[tabindex="-1"]');
    inactive?.focus();

    // 浏览器会从 -1 元素继续往后走，此时不该由陷阱接管。
    expect(pressTab()).toBe(false);
  });

  it('禁用的按钮不算端点，循环落在最后一个可用按钮上', () => {
    render(
      <Harness>
        <input aria-label="搜索" />
        <button type="button" disabled>
          禁用
        </button>
        <button type="button">可用</button>
      </Harness>,
    );

    const usable = document.querySelector<HTMLButtonElement>('button:not([disabled])');
    usable?.focus();
    expect(pressTab()).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('input'));
  });

  it('首项上 Shift+Tab 跳到末项', () => {
    render(
      <Harness>
        <input aria-label="搜索" />
        <button type="button">甲</button>
        <button type="button">乙</button>
      </Harness>,
    );

    const input = document.querySelector('input');
    input?.focus();
    expect(pressTab(true)).toBe(true);
    expect(document.activeElement).toBe(screen_lastButton());
  });

  it('active 为 false 时不接管 Tab，也不搬动焦点', () => {
    render(
      <Harness active={false}>
        <input aria-label="搜索" />
        <button type="button">甲</button>
      </Harness>,
    );

    const button = document.querySelector('button');
    button?.focus();
    expect(pressTab()).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('Esc 先 preventDefault 再回调', () => {
    const onEscape = vi.fn();
    render(
      <Harness onEscape={onEscape}>
        <button type="button">甲</button>
      </Harness>,
    );

    const event = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(onEscape).toHaveBeenCalledTimes(1);
  });
});

/** 取容器里最后一个可用按钮，避免在断言里重复写选择器。 */
function screen_lastButton(): Element | null {
  const all = document.querySelectorAll('button');
  return all.length === 0 ? null : all[all.length - 1];
}

/**
 * 状态机单测：穷举 13 条合法跳转 + 6 条非法拒绝 + 版本/身份/事实优先级。
 */
import { describe, expect, it } from 'vitest';
import { TRANSITION_TABLE, SM_VERSION, type LetterAction, type LetterStatus } from '@chisu/shared-types';
import { assertTransition, isTransitionAllowed, type TransitionGuardCtx } from '../letter-state-machine';
import { DomainError } from '../../../core/errors/domain-error';

const SENDER = 'u_alice';
const RECIPIENT = 'u_bob';

function ctx(overrides: Partial<TransitionGuardCtx> = {}): TransitionGuardCtx {
  return {
    actorId: SENDER,
    senderId: SENDER,
    recipientId: RECIPIENT,
    currentVersion: 3,
    expectedVersion: 3,
    openedAt: null,
    deliveredAt: null,
    recallDeadlineAt: new Date(Date.now() + 60_000),
    contentLength: 10,
    now: new Date(),
    ...overrides,
  };
}

describe('letter-state-machine · 合法跳转（13 条）', () => {
  const legal: Array<{ id: number; from: LetterStatus; to: LetterStatus; action: LetterAction; patch?: Partial<TransitionGuardCtx>; actor?: string }> = [
    { id: 1, from: 'DRAFT', to: 'DRAFT', action: 'PATCH' },
    { id: 2, from: 'DRAFT', to: 'SEALED', action: 'SEAL' },
    { id: 3, from: 'SEALED', to: 'DRAFT', action: 'UNSEAL' },
    { id: 4, from: 'SEALED', to: 'SENT', action: 'SEND' },
    { id: 5, from: 'SENT', to: 'IN_TRANSIT', action: 'ADVANCE' },
    { id: 6, from: 'SENT', to: 'DELIVERED', action: 'ADVANCE', patch: { etaAt: new Date(Date.now() - 1000) } },
    { id: 7, from: 'IN_TRANSIT', to: 'DELIVERED', action: 'ADVANCE' },
    { id: 8, from: 'DELIVERED', to: 'OPENED', action: 'OPEN', actor: RECIPIENT, patch: { deliveredAt: new Date() } },
    { id: 9, from: 'OPENED', to: 'REPLIED', action: 'REPLY_SENT', actor: RECIPIENT, patch: { openedAt: new Date(), deliveredAt: new Date() } },
    { id: 10, from: 'DELIVERED', to: 'REPLIED', action: 'REPLY_SENT', actor: RECIPIENT, patch: { deliveredAt: new Date() } },
    { id: 11, from: 'SENT', to: 'RECALLED', action: 'RECALL' },
    { id: 12, from: 'IN_TRANSIT', to: 'RECALLED', action: 'RECALL' },
    { id: 13, from: 'OPENED', to: 'ARCHIVED', action: 'ARCHIVE', actor: RECIPIENT, patch: { openedAt: new Date(), deliveredAt: new Date() } },
  ];

  for (const c of legal) {
    it(`#${c.id} ${c.from} → ${c.to} (${c.action}) 允许`, () => {
      const result = assertTransition(c.from, c.to, c.action, ctx({ ...c.patch, actorId: c.actor ?? SENDER }));
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.nextStatus).toBe(c.to);
        expect(Array.isArray(result.sideEffects)).toBe(true);
      }
    });
  }

  it('TRANSITION_TABLE 行数总计 13', () => {
    const total = Object.values(TRANSITION_TABLE).reduce((sum, arr) => sum + arr.length, 0);
    expect(total).toBe(13);
  });

  it('SM_VERSION 常量存在', () => {
    expect(SM_VERSION).toBe('sm-v2-openedat-undelivered-guard');
  });
});

describe('letter-state-machine · 非法拒绝（6 条）', () => {
  it('X1 SENT→DRAFT 试图编辑已寄出：409 INVALID_STATE_TRANSITION', () => {
    const r = assertTransition('SENT', 'DRAFT', 'PATCH', ctx());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('INVALID_STATE_TRANSITION');
      expect(r.httpStatus).toBe(409);
      expect(r.message).toContain('已寄出');
    }
  });

  it('X2 SEALED→SEALED 重复封装：状态不可再封装', () => {
    const r = assertTransition('SEALED', 'SEALED', 'SEAL', ctx());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('INVALID_STATE_TRANSITION');
      expect(r.reason).toBe('STATE');
      expect(r.message).toContain('已封装');
    }
  });

  it('X3a DELIVERED→RECALLED 已送达未拆阅：reason=DELIVERED', () => {
    const r = assertTransition('DELIVERED', 'RECALLED', 'RECALL', ctx({ deliveredAt: new Date() }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('INVALID_STATE_TRANSITION');
      expect(r.reason).toBe('DELIVERED');
      expect(r.message).toBe('信件已送达，无法撤回');
    }
  });

  it('X3b OPENED→RECALLED 已拆阅（openedAt 优先于 deliveredAt）：reason=OPENED', () => {
    const r = assertTransition('OPENED', 'RECALLED', 'RECALL', ctx({ openedAt: new Date(), deliveredAt: new Date() }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('INVALID_STATE_TRANSITION');
      expect(r.reason).toBe('OPENED');
      expect(r.message).toBe('对方已拆阅，无法撤回');
    }
  });

  it('X4 RECALLED→IN_TRANSIT 撤回后又被推进：拒绝', () => {
    const r = assertTransition('RECALLED', 'IN_TRANSIT', 'ADVANCE', ctx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('X5 DRAFT→SENT 未封装直接寄出：reason=NOT_SEALED', () => {
    const r = assertTransition('DRAFT', 'SENT', 'SEND', ctx());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('INVALID_STATE_TRANSITION');
      expect(r.reason).toBe('NOT_SEALED');
      expect(r.message).toBe('请先封装信件');
    }
  });

  it('X6 OPENED 非收件人：FORBIDDEN', () => {
    const r = assertTransition('DELIVERED', 'OPENED', 'OPEN', ctx({ actorId: 'u_carol', deliveredAt: new Date() }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('FORBIDDEN');
  });
});

describe('letter-state-machine · 守卫优先级', () => {
  it('版本不匹配 → VERSION_CONFLICT（优先于状态判定）', () => {
    const r = assertTransition('DRAFT', 'DRAFT', 'PATCH', ctx({ expectedVersion: 2 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('VERSION_CONFLICT');
  });

  it('内容为空时封装 → CONTENT_EMPTY', () => {
    const r = assertTransition('DRAFT', 'SEALED', 'SEAL', ctx({ contentLength: 0 }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('CONTENT_EMPTY');
      expect(r.httpStatus).toBe(400);
    }
  });

  it('非寄件人封装 → FORBIDDEN', () => {
    const r = assertTransition('DRAFT', 'SEALED', 'SEAL', ctx({ actorId: RECIPIENT }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('FORBIDDEN');
  });

  it('未送达时 open → LETTER_NOT_DELIVERED', () => {
    const r = assertTransition('SENT', 'OPENED', 'OPEN', ctx({ actorId: RECIPIENT }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('LETTER_NOT_DELIVERED');
  });

  it('isTransitionAllowed 与 TRANSITION_TABLE 一致', () => {
    const statuses: LetterStatus[] = Object.keys(TRANSITION_TABLE) as LetterStatus[];
    for (const from of statuses) {
      for (const to of statuses) {
        expect(isTransitionAllowed(from, to)).toBe(TRANSITION_TABLE[from].includes(to));
      }
    }
  });

  it('DomainError.invalidTransition 带 reason/currentStatus', () => {
    const err = DomainError.invalidTransition('对方已拆阅，无法撤回', 'OPENED', 'DELIVERED');
    expect(err.code).toBe('INVALID_STATE_TRANSITION');
    expect(err.httpStatus).toBe(409);
    expect(err.details.reason).toBe('OPENED');
    expect(err.details.currentStatus).toBe('DELIVERED');
  });
});

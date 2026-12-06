/**
 * AuthService（F-01）：注册 / 登录 / 刷新 / 登出。
 *
 * 关键约定（对照规划 3.4 F-01 验收标准）：
 * - **幂等注册**：同邮箱 + 同密码重放 → 返回同一账号（`created=false`），不重复建号；
 *   同邮箱 + 不同密码 → 409 `EMAIL_ALREADY_REGISTERED`（不泄漏"账号存在"以外的信息）；
 *   并用 `Idempotency-Key` 头做请求级去重（`idempotency_records` 表）。
 * - **未勾选协议不可提交**：`acceptedTerms !== true` → 400 `TERMS_NOT_ACCEPTED`。
 * - **限流 429**：`/auth/register` 与 `/auth/login` 按 `IP + email` 维度滑动窗口计数。
 * - **登录失败统一文案**：`INVALID_CREDENTIALS`，且对不存在账号也跑一次哈希比较（时序防护）。
 * - **refresh 轮换**：旧 refresh 立即撤销，`replacedByTokenId` 留痕；重放已撤销 token → 401 并
 *   撤销该用户全部 refresh（判定为凭据泄漏）。
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma, User } from '@prisma/client';
import { createHash } from 'node:crypto';
import { ulid } from 'ulid';
import {
  isValidEmail,
  normalizeEmail,
  TERMS_VERSION,
  validateDisplayName,
  validatePasswordStrength,
  type AuthUser,
  type LoginResponse,
  type LogoutResponse,
  type RefreshResponse,
  type RegisterResponse,
} from '@chisu/shared-types';
import { CONFIG_TOKEN } from '../../core/config/config.tokens';
import type { AppEnv } from '../../core/config/env.schema';
import { ClockService } from '../../core/clock/clock.service';
import { PrismaService } from '../../core/prisma/prisma.service';
import { DomainError } from '../../core/errors/domain-error';
import { PasswordService } from '../../core/security/password.service';
import { RateLimiterService } from '../../core/security/rate-limiter.service';
import { TokenService } from '../../core/security/token.service';
import { toUserProfile } from '../identity/user.mapper';
import type { LoginDto, LogoutDto, RefreshDto, RegisterDto } from './dto/auth.dto';

/** 幂等记录有效期（注册重放窗口）。 */
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

/** 用于时序防护的固定哈希（对应一个随机密码，永不会匹配成功）。 */
const DUMMY_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8.U9z7lqvB7lQ0m0NQKf9zWJb1qQeO';

export interface RequestMeta {
  ip?: string;
  userAgent?: string | null;
  idempotencyKey?: string | null;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly limiter: RateLimiterService,
    @Inject(CONFIG_TOKEN) private readonly env: AppEnv,
  ) {}

  // ═══════════════════════════ 注册 ═══════════════════════════

  async register(dto: RegisterDto, meta: RequestMeta): Promise<RegisterResponse> {
    // 1) 协议勾选（合规硬要求，先于一切副作用）
    if (dto.acceptedTerms !== true) {
      throw new DomainError('TERMS_NOT_ACCEPTED');
    }

    // 2) 邮箱格式与密码强度
    if (!isValidEmail(dto.email)) {
      throw new DomainError('VALIDATION_ERROR', {
        details: { fields: [{ field: 'email', message: '请填写有效邮箱' }] },
      });
    }
    const email = normalizeEmail(dto.email);
    const passwordProblem = validatePasswordStrength(dto.password);
    if (passwordProblem !== null) {
      throw new DomainError('VALIDATION_ERROR', {
        details: { fields: [{ field: 'password', message: passwordProblem }] },
      });
    }

    // 3) 昵称（可选；给了就校验）
    const rawName = dto.displayName ?? null;
    if (rawName !== null) {
      const nameProblem = validateDisplayName(rawName);
      if (nameProblem !== null) {
        throw new DomainError('VALIDATION_ERROR', {
          details: { fields: [{ field: 'displayName', message: nameProblem }] },
        });
      }
    }

    // 4) 限流（IP + email 双维度）
    this.limiter.consume(`register:ip:${meta.ip ?? 'unknown'}`);
    this.limiter.consume(`register:email:${email}`);

    // 5) 幂等键：同 key + 同 payload → 复用上次结果
    const idempotencyKey = meta.idempotencyKey ?? null;
    const payloadHash = this.hashPayload({ email, password: dto.password, displayName: rawName });
    if (idempotencyKey !== null) {
      const cached = await this.readIdempotentResult(idempotencyKey, payloadHash);
      if (cached !== null) {
        const user = await this.prisma.user.findUnique({ where: { id: cached.userId } });
        if (user !== null) {
          const tokens = this.tokens.issueTokens(this.toAuthUser(user));
          await this.persistRefreshToken(user.id, tokens.refreshTokenId, tokens.refreshTokenHash, tokens.refreshExpiresAt, meta);
          return { user: toUserProfile(user), tokens: tokens.tokens, created: false };
        }
      }
    }

    // 6) 已存在账号：同密码视为幂等重放（返回已有账号），不同密码 409
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing !== null) {
      const samePassword = await this.passwords.verify(dto.password, existing.passwordHash);
      if (!samePassword) {
        throw new DomainError('EMAIL_ALREADY_REGISTERED');
      }
      if (existing.status !== 'ACTIVE') {
        throw new DomainError('ACCOUNT_DISABLED');
      }
      const tokens = this.tokens.issueTokens(this.toAuthUser(existing));
      await this.persistRefreshToken(existing.id, tokens.refreshTokenId, tokens.refreshTokenHash, tokens.refreshExpiresAt, meta);
      await this.writeIdempotentResult(idempotencyKey, payloadHash, existing.id);
      return { user: toUserProfile(existing), tokens: tokens.tokens, created: false };
    }

    // 7) 建号
    const now = this.clock.now();
    const passwordHash = await this.passwords.hash(dto.password);
    const id = ulid();
    const displayName = rawName !== null && rawName.trim().length > 0 ? rawName.trim() : this.deriveDisplayName(email);
    const handle = await this.allocateHandle(email);

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          id,
          handle,
          email,
          passwordHash,
          displayName,
          avatarKey: null, // F-02 身份配置页填写
          interests: '[]',
          writingStyle: null,
          timezone: 'Asia/Shanghai',
          isSystem: false,
          status: 'ACTIVE',
          termsAcceptedAt: now,
          termsVersion: dto.termsVersion ?? TERMS_VERSION,
          createdAt: now,
          updatedAt: now,
        },
      });
      return user;
    });

    const tokens = this.tokens.issueTokens(this.toAuthUser(created));
    await this.persistRefreshToken(created.id, tokens.refreshTokenId, tokens.refreshTokenHash, tokens.refreshExpiresAt, meta);
    await this.writeIdempotentResult(idempotencyKey, payloadHash, created.id);

    this.logger.log(`注册成功 userId=${created.id} handle=${created.handle}`);
    return { user: toUserProfile(created), tokens: tokens.tokens, created: true };
  }

  // ═══════════════════════════ 登录 ═══════════════════════════

  async login(dto: LoginDto, meta: RequestMeta): Promise<LoginResponse> {
    if (!isValidEmail(dto.email)) {
      throw new DomainError('VALIDATION_ERROR', {
        details: { fields: [{ field: 'email', message: '请填写有效邮箱' }] },
      });
    }
    const email = normalizeEmail(dto.email);

    this.limiter.consume(`login:ip:${meta.ip ?? 'unknown'}`);
    this.limiter.consume(`login:email:${email}`);

    const user = await this.prisma.user.findUnique({ where: { email } });
    // 时序防护：不存在账号也走一次哈希比较，避免"响应快 = 账号不存在"的枚举
    const ok = await this.passwords.verify(dto.password, user?.passwordHash ?? DUMMY_HASH);
    if (user === null || !ok) {
      throw new DomainError('INVALID_CREDENTIALS');
    }
    if (user.status !== 'ACTIVE') {
      throw new DomainError('ACCOUNT_DISABLED');
    }
    if (user.isSystem) {
      // 系统笔友不允许登录（无密码语义）
      throw new DomainError('INVALID_CREDENTIALS');
    }

    const now = this.clock.now();
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: now } });

    const tokens = this.tokens.issueTokens(this.toAuthUser(user));
    await this.persistRefreshToken(user.id, tokens.refreshTokenId, tokens.refreshTokenHash, tokens.refreshExpiresAt, meta);
    return { user: toUserProfile({ ...user, lastLoginAt: now }), tokens: tokens.tokens };
  }

  // ═══════════════════════════ 刷新（轮换） ═══════════════════════════

  async refresh(dto: RefreshDto, meta: RequestMeta): Promise<RefreshResponse> {
    const hash = this.tokens.hashRefreshToken(dto.refreshToken);
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hash } });

    if (row === null) {
      throw new DomainError('TOKEN_INVALID');
    }
    if (row.revokedAt !== null) {
      // 重放已撤销的 refresh → 判定凭据泄漏，撤销该用户全部会话
      await this.revokeAll(row.userId);
      throw new DomainError('TOKEN_INVALID', {
        message: '登录状态已失效，请重新登录',
        details: { reason: 'REFRESH_REPLAY' },
      });
    }
    const now = this.clock.now();
    if (row.expiresAt.getTime() <= now.getTime()) {
      throw new DomainError('TOKEN_EXPIRED');
    }

    const user = await this.prisma.user.findUnique({ where: { id: row.userId } });
    if (user === null || user.status !== 'ACTIVE') {
      throw new DomainError('ACCOUNT_DISABLED');
    }

    const next = this.tokens.issueTokens(this.toAuthUser(user));
    await this.prisma.$transaction(async (tx) => {
      // 撤销旧 token（条件更新，防并发双花）
      const revoked = await tx.refreshToken.updateMany({
        where: { id: row.id, revokedAt: null },
        data: { revokedAt: now, replacedByTokenId: next.refreshTokenId },
      });
      if (revoked.count === 0) {
        throw new DomainError('TOKEN_INVALID', { details: { reason: 'REFRESH_RACE' } });
      }
      await tx.refreshToken.create({
        data: {
          id: next.refreshTokenId,
          userId: user.id,
          tokenHash: next.refreshTokenHash,
          expiresAt: next.refreshExpiresAt,
          userAgent: meta.userAgent ?? null,
          createdAt: now,
        },
      });
    });

    return { user: toUserProfile(user), tokens: next.tokens };
  }

  // ═══════════════════════════ 登出 ═══════════════════════════

  async logout(user: AuthUser, dto: LogoutDto): Promise<LogoutResponse> {
    if (dto.allDevices === true) {
      const revoked = await this.revokeAll(user.id);
      return { ok: true, revoked };
    }
    if (typeof dto.refreshToken === 'string' && dto.refreshToken.length > 0) {
      const hash = this.tokens.hashRefreshToken(dto.refreshToken);
      const result = await this.prisma.refreshToken.updateMany({
        where: { tokenHash: hash, userId: user.id, revokedAt: null },
        data: { revokedAt: this.clock.now() },
      });
      return { ok: true, revoked: result.count };
    }
    // 未带 refreshToken：撤销该用户全部（保守但安全，避免"登出无效"）
    const revoked = await this.revokeAll(user.id);
    return { ok: true, revoked };
  }

  // ═══════════════════════════ 内部工具 ═══════════════════════════

  private toAuthUser(user: User): AuthUser {
    return { id: user.id, handle: user.handle, displayName: user.displayName };
  }

  private async persistRefreshToken(
    userId: string,
    id: string,
    tokenHash: string,
    expiresAt: Date,
    meta: RequestMeta,
  ): Promise<void> {
    await this.prisma.refreshToken.create({
      data: {
        id,
        userId,
        tokenHash,
        expiresAt,
        userAgent: meta.userAgent ?? null,
        createdAt: this.clock.now(),
      },
    });
  }

  private async revokeAll(userId: string): Promise<number> {
    const result = await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: this.clock.now() },
    });
    return result.count;
  }

  /** 从邮箱本地部分推导默认昵称（去掉非法字符，最长 20 字）。 */
  private deriveDisplayName(email: string): string {
    const local = email.split('@')[0] ?? '笔友';
    const cleaned = local.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_]/g, '');
    return (cleaned.length > 0 ? cleaned : '笔友').slice(0, 20);
  }

  /** handle 唯一化：`local` → `local2` → `local3` … */
  private async allocateHandle(email: string): Promise<string> {
    const local = email.split('@')[0] ?? 'user';
    const base = local.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase() || 'user';
    for (let i = 0; i < 50; i += 1) {
      const candidate = i === 0 ? base.slice(0, 24) : `${base.slice(0, 20)}${i + 1}`;
      const exists = await this.prisma.user.findUnique({ where: { handle: candidate } });
      if (exists === null) return candidate;
    }
    return `${base.slice(0, 12)}_${ulid().slice(-6).toLowerCase()}`;
  }

  private hashPayload(payload: Record<string, unknown>): string {
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  private async readIdempotentResult(
    key: string,
    payloadHash: string,
  ): Promise<{ userId: string } | null> {
    const row = await this.prisma.idempotencyRecord.findUnique({ where: { requestKey: key } });
    if (row === null) return null;
    if (row.expiresAt.getTime() <= this.clock.now().getTime()) return null;
    if (row.payloadHash !== payloadHash) {
      throw new DomainError('IDEMPOTENCY_CONFLICT');
    }
    if (row.resultRef === null) return null;
    try {
      const parsed = JSON.parse(row.resultRef) as { userId?: unknown };
      return typeof parsed.userId === 'string' ? { userId: parsed.userId } : null;
    } catch {
      return null;
    }
  }

  private async writeIdempotentResult(
    key: string | null,
    payloadHash: string,
    userId: string,
  ): Promise<void> {
    if (key === null) return;
    const now = this.clock.now();
    const data: Prisma.IdempotencyRecordCreateInput = {
      requestKey: key,
      payloadHash,
      resultRef: JSON.stringify({ userId }),
      scope: 'auth.register',
      expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
      createdAt: now,
    };
    try {
      await this.prisma.idempotencyRecord.upsert({
        where: { requestKey: key },
        create: data,
        update: { payloadHash, resultRef: data.resultRef, expiresAt: data.expiresAt },
      });
    } catch (error) {
      // 幂等表写失败不影响主流程（注册本身已成功）
      this.logger.warn(`幂等记录写入失败 key=${key}: ${String(error)}`);
    }
  }
}

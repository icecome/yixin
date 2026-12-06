/**
 * 令牌服务（F-01）。
 *
 * 双令牌设计：
 * - **access token**：JWT（HS256），短时效（默认 15min），无状态校验；
 * - **refresh token**：不透明随机串（256bit），**只存 sha256 哈希**，长时效（默认 30 天），
 *   每次刷新即轮换（旧 token 立即撤销，`replacedByTokenId` 留痕）——被窃取的旧 token
 *   一旦被使用即可发现「重放」。
 *
 * 为什么不用 refresh 也走 JWT：refresh 必须可撤销（登出/踢下线/异常重放），
 * JWT 无状态做不到「立即失效」，因此用 DB 行 + 哈希。
 */
import { Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ulid } from 'ulid';
import type { AuthTokens, AuthUser } from '@chisu/shared-types';
import { CONFIG_TOKEN } from '../config/config.tokens';
import type { AppEnv } from '../config/env.schema';
import { DomainError } from '../errors/domain-error';

/** JWT payload（与 `AuthUser` 同形 + 标准声明）。 */
export interface AccessTokenPayload {
  sub: string;
  handle: string;
  displayName: string;
  iat?: number;
  exp?: number;
}

export interface SignedTokens {
  tokens: AuthTokens;
  /** refresh token 的 sha256（入库用） */
  refreshTokenHash: string;
  refreshTokenId: string;
  refreshExpiresAt: Date;
}

@Injectable()
export class TokenService {
  constructor(@Inject(CONFIG_TOKEN) private readonly env: AppEnv) {}

  /** 签发 access token（JWT）。 */
  signAccessToken(user: AuthUser): { token: string; expiresAt: Date } {
    const ttlSeconds = this.env.ACCESS_TOKEN_TTL_SECONDS;
    const payload: AccessTokenPayload = {
      sub: user.id,
      handle: user.handle,
      displayName: user.displayName,
    };
    const token = jwt.sign(payload, this.env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: ttlSeconds,
    });
    return { token, expiresAt: new Date(Date.now() + ttlSeconds * 1000) };
  }

  /**
   * 校验 access token。
   * @throws DomainError TOKEN_EXPIRED / TOKEN_INVALID
   */
  verifyAccessToken(token: string): AuthUser {
    try {
      const decoded = jwt.verify(token, this.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (typeof decoded === 'string' || decoded === null) {
        throw new DomainError('TOKEN_INVALID');
      }
      const payload = decoded as AccessTokenPayload;
      if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
        throw new DomainError('TOKEN_INVALID');
      }
      return {
        id: payload.sub,
        handle: typeof payload.handle === 'string' ? payload.handle : '',
        displayName: typeof payload.displayName === 'string' ? payload.displayName : '',
      };
    } catch (error) {
      if (error instanceof DomainError) throw error;
      if (error instanceof jwt.TokenExpiredError) {
        throw new DomainError('TOKEN_EXPIRED');
      }
      throw new DomainError('TOKEN_INVALID');
    }
  }

  /** 生成 refresh token 明文（只回给客户端一次）。 */
  generateRefreshToken(): string {
    return randomBytes(32).toString('hex');
  }

  /** refresh token 的入库哈希（sha256 十六进制）。 */
  hashRefreshToken(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }

  /** 一次性签出双令牌。 */
  issueTokens(user: AuthUser): SignedTokens {
    const access = this.signAccessToken(user);
    const refreshToken = this.generateRefreshToken();
    const refreshExpiresAt = new Date(Date.now() + this.env.REFRESH_TOKEN_TTL_SECONDS * 1000);
    return {
      tokens: {
        tokenType: 'Bearer',
        accessToken: access.token,
        accessTokenExpiresAt: access.expiresAt.toISOString(),
        refreshToken,
        refreshTokenExpiresAt: refreshExpiresAt.toISOString(),
      },
      refreshTokenHash: this.hashRefreshToken(refreshToken),
      refreshTokenId: ulid(),
      refreshExpiresAt,
    };
  }
}

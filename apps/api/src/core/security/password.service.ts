/**
 * 密码哈希服务（bcryptjs，纯 JS 实现，无需原生编译）。
 *
 * 安全基线：
 * - 绝不落明文；哈希轮数走 env（`BCRYPT_ROUNDS`，默认 10，测试用 4 提速）；
 * - `compare` 对不存在的账号也要跑一次哈希比较（见 AuthService.login 的时序防护）。
 */
import { Inject, Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { CONFIG_TOKEN } from '../config/config.tokens';
import type { AppEnv } from '../config/env.schema';

@Injectable()
export class PasswordService {
  constructor(@Inject(CONFIG_TOKEN) private readonly env: AppEnv) {}

  /** 生成哈希。 */
  async hash(plain: string): Promise<string> {
    const rounds = this.env.BCRYPT_ROUNDS > 0 ? this.env.BCRYPT_ROUNDS : 10;
    return bcrypt.hash(plain, rounds);
  }

  /** 校验哈希（异常一律视为不匹配，避免脏数据导致 500）。 */
  async verify(plain: string, hash: string | null): Promise<boolean> {
    if (hash === null || hash.length === 0) return false;
    try {
      return await bcrypt.compare(plain, hash);
    } catch {
      return false;
    }
  }
}

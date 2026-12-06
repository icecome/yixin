/**
 * 通用随机/ID 工具（应用层生成 ULID，不用 uuid/cuid）。
 */
import { ulid } from 'ulid';

/** 生成新的 ULID（单调时间序）。 */
export function newId(): string {
  return ulid();
}

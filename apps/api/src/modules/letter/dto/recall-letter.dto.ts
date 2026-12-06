/**
 * 退回编辑 / 寄出 / 撤回 通用 DTO。
 */
import { IsInt, IsOptional, Min } from 'class-validator';

export class UnsealLetterDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class SendLetterDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class RecallLetterDto {
  // 服务端时间判定，不接受客户端时间字段
}

export class OpenLetterDto {
  // 空
}

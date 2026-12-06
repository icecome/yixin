/**
 * 保存草稿 DTO（乐观锁）。
 */
import { ENVELOPE_TYPES, type EnvelopeType } from '@chisu/shared-types';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class UpdateLetterDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  subject?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  contentMd?: string;

  @IsOptional()
  @IsIn([...ENVELOPE_TYPES])
  envelopeType?: EnvelopeType | null;
}

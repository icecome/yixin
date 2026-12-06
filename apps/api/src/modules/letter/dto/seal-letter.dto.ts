/**
 * 封装 DTO。
 */
import { ENVELOPE_TYPES, type EnvelopeType } from '@chisu/shared-types';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';

export class SealLetterDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsIn([...ENVELOPE_TYPES])
  envelopeType?: EnvelopeType | null;
}

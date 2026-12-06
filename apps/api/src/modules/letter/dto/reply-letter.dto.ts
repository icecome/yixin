/**
 * 带引用回信 DTO。
 */
import { ENVELOPE_TYPES, type EnvelopeType } from '@chisu/shared-types';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class ReplyLetterDto {
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  contentMd?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  subject?: string | null;

  @IsOptional()
  @IsIn([...ENVELOPE_TYPES])
  envelopeType?: EnvelopeType | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  quotedExcerpt?: string | null;
}

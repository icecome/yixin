/**
 * 新建草稿 DTO。
 */
import { ENVELOPE_TYPES, type EnvelopeType } from '@chisu/shared-types';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateLetterDto {
  @IsString()
  @MinLength(1)
  recipientId!: string;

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

  @IsOptional()
  @IsString()
  replyToId?: string | null;
}

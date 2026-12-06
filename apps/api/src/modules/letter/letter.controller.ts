/**
 * LetterController：12 个业务路由（前缀 /api/v1）。
 *
 * 认证由全局 `JwtAuthGuard`（APP_GUARD）统一处理，本控制器不再挂 DevAuthGuard
 * （设计 §1.5 R1 的替换目标：控制器零认证代码，仅通过 `@CurrentUser()` 取身份）。
 */
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type {
  AuthUser,
  LetterDetail,
  ListEventsResponse,
  ListLettersResponse,
  OpenResponse,
  RecallResponse,
  ReplyResponse,
  SealResponse,
  SendResponse,
  ThreadResponse,
} from '@chisu/shared-types';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { LetterService } from './letter.service';
import { CreateLetterDto } from './dto/create-letter.dto';
import { UpdateLetterDto } from './dto/update-letter.dto';
import { SealLetterDto } from './dto/seal-letter.dto';
import { ReplyLetterDto } from './dto/reply-letter.dto';
import { SendLetterDto, UnsealLetterDto } from './dto/recall-letter.dto';
import { ListEventsQueryDto, ListLettersQueryDto } from './dto/list-letters.query';

@Controller('letters')
export class LetterController {
  constructor(private readonly letters: LetterService) {}

  /** 2. 信箱列表 */
  @Get()
  async list(@Query() query: ListLettersQueryDto, @CurrentUser() user: AuthUser): Promise<ListLettersResponse> {
    return this.letters.list(query, user);
  }

  /** 3. 新建草稿（可指定 replyToId） */
  @Post()
  async create(@Body() dto: CreateLetterDto, @CurrentUser() user: AuthUser): Promise<LetterDetail> {
    return this.letters.create(dto, user);
  }

  /** 4. 信件详情（含 permissions） */
  @Get(':id')
  async detail(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<LetterDetail> {
    return this.letters.getDetail(id, user);
  }

  /** 5. 保存草稿（乐观锁） */
  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateLetterDto,
    @CurrentUser() user: AuthUser,
  ): Promise<LetterDetail> {
    return this.letters.updateDraft(id, dto, user);
  }

  /** 6. 封装（写快照 + 算 ETA） */
  @Post(':id/seal')
  @HttpCode(200)
  async seal(
    @Param('id') id: string,
    @Body() dto: SealLetterDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SealResponse> {
    return this.letters.seal(id, dto, user);
  }

  /** 7. 退回编辑（SEALED → DRAFT） */
  @Post(':id/unseal')
  @HttpCode(200)
  async unseal(
    @Param('id') id: string,
    @Body() _dto: UnsealLetterDto,
    @CurrentUser() user: AuthUser,
  ): Promise<LetterDetail> {
    return this.letters.unseal(id, user);
  }

  /** 8. 寄出（建 job） */
  @Post(':id/send')
  @HttpCode(200)
  async send(
    @Param('id') id: string,
    @Body() dto: SendLetterDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SendResponse> {
    return this.letters.send(id, dto.expectedVersion, user);
  }

  /** 9. 撤回 */
  @Post(':id/recall')
  @HttpCode(200)
  async recall(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<RecallResponse> {
    return this.letters.recall(id, user);
  }

  /** 10. 拆阅（回执幂等） */
  @Post(':id/open')
  @HttpCode(200)
  async open(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<OpenResponse> {
    return this.letters.open(id, user);
  }

  /** 11. 建回信草稿（带引用） */
  @Post(':id/reply')
  async reply(
    @Param('id') id: string,
    @Body() dto: ReplyLetterDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ReplyResponse> {
    return this.letters.reply(id, dto, user);
  }

  /** 12. 事件轨迹 */
  @Get(':id/events')
  async events(
    @Param('id') id: string,
    @Query() query: ListEventsQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ListEventsResponse> {
    return this.letters.listEvents(id, query, user);
  }

  /** 13. 对话串 */
  @Get(':id/thread')
  async thread(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<ThreadResponse> {
    return this.letters.getThread(id, user);
  }
}

/**
 * PanelController：`/api/v1/panel/*` 面板接口。
 *
 * 认证由全局 `JwtAuthGuard` 承担，本控制器零认证代码。
 * 路由声明顺序是硬约束：`items/reorder` 必须写在 `items/:id` 之前，
 * Nest 按声明顺序匹配，写反了 `reorder` 会被当成一个 id。
 */
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';

import type {
  AuthUser,
  PanelIconUploadResponse,
  PanelItem,
  PanelItemListResponse,
  PanelLayout,
} from '@chisu/shared-types';

import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { Public } from '../../core/decorators/public.decorator';
import { DomainError } from '../../core/errors/domain-error';
import { CreatePanelItemDto } from './dto/create-panel-item.dto';
import { ReorderPanelItemsDto } from './dto/reorder-panel-items.dto';
import { UpdatePanelItemDto } from './dto/update-panel-item.dto';
import { UpdatePanelLayoutDto } from './dto/update-panel-layout.dto';
import { UploadPanelIconDto } from './dto/upload-icon.dto';
import { PanelIconService, type UploadedIconFile } from './panel-icon.service';
import { PanelService } from './panel.service';

/**
 * multer 级硬上限。只用来兜住内存占用（缓冲在内存里，不能无界）；
 * 语义上限（ICON_MAX_BYTES，默认 512KB）在 service 里判，报错码才统一。
 */
const MULTER_HARD_LIMIT_BYTES = 4 * 1024 * 1024;

@Controller('panel')
export class PanelController {
  constructor(
    private readonly panel: PanelService,
    private readonly icons: PanelIconService,
  ) {}

  @Get('items')
  async list(@CurrentUser() user: AuthUser): Promise<PanelItemListResponse> {
    return this.panel.list(user);
  }

  @Post('items')
  async create(
    @Body() dto: CreatePanelItemDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PanelItem> {
    // kind 由服务端固定为 link：内置应用不落库，用户只能创建书签。
    return this.panel.create({ ...dto, kind: 'link' }, user);
  }

  /** 重排必须放在 :id 之前，否则 PATCH /panel/items/reorder 会被 :id 吃掉。 */
  @Patch('items/reorder')
  async reorder(
    @Body() dto: ReorderPanelItemsDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PanelItemListResponse> {
    return this.panel.reorder(dto, user);
  }

  @Patch('items/:id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdatePanelItemDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PanelItem> {
    return this.panel.update(id, dto, user);
  }

  @Delete('items/:id')
  @HttpCode(204)
  async remove(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<void> {
    return this.panel.remove(id, user);
  }

  /**
   * 上传图标。
   *
   * 必须写在 `icons/:id` 之前：Nest 按声明顺序匹配，写反了 `POST /panel/icons`
   * 不会被 `GET icons/:id` 吃掉（方法不同），但同路径的两个动作放在一起
   * 读起来更清楚谁先谁后。
   */
  @Post('icons')
  @UseInterceptors(
    // multer 级硬上限只用来兜住内存占用（缓冲在内存里，不能无界）；
    // 语义上限（ICON_MAX_BYTES，默认 512KB）在 service 里判，报错码才统一。
    FileInterceptor('file', { limits: { fileSize: MULTER_HARD_LIMIT_BYTES } }),
  )
  async uploadIcon(
    @UploadedFile() file: UploadedIconFile | undefined,
    @Body() dto: UploadPanelIconDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PanelIconUploadResponse> {
    if (file === undefined) {
      throw new DomainError('ICON_UPLOAD_FAILED', { message: '缺少图片文件' });
    }
    return this.icons.upload(
      { originalname: file.originalname, mimetype: file.mimetype, buffer: file.buffer },
      user,
      dto.sourceUrl,
    );
  }

  /**
   * 读取图标。
   *
   * 标 `@Public()`：`<img src>` 无法携带 Authorization 头，要求认证会让图标
   * 永远加载不出来。图标 id 是随机 24 位 hex，不可枚举，内容不含个人数据。
   *
   * 公开可读，安全性依赖 id 不可枚举；不得用于敏感资源。
   * 新增任何「带所有者语义」的资源时不要照抄这个模式——随机 id 挡不住
   * 拿到 URL 的人，凡是不能给陌生人看的内容都必须走认证。
   */
  @Public()
  @Get('icons/:id')
  async readIcon(@Param('id') id: string, @Res() res: Response): Promise<void> {
    const found = await this.icons.findForRead(id);
    if (found === null) {
      res.status(404).end();
      return;
    }
    const opened = await this.icons.open(found.storedName);
    if (opened === null) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', found.mimeType);
    res.setHeader('Content-Length', String(opened.byteSize));
    // 图标内容不可变（随机文件名与内容无关，删除即失效），可长缓存
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    opened.stream.pipe(res);
  }

  @Get('layout')
  async getLayout(@CurrentUser() user: AuthUser): Promise<PanelLayout> {
    return this.panel.getLayout(user);
  }

  @Patch('layout')
  async updateLayout(
    @Body() dto: UpdatePanelLayoutDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PanelLayout> {
    return this.panel.updateLayout(dto, user);
  }
}

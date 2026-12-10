/**
 * 图片附件上传与读取。
 *
 * 路由设计：
 * - `POST /public/attachments`：写信阶段上传，返回附件 id，寄出时通过 attachmentIds 绑定。
 *   匿名用户也可上传（匿名发信是核心能力），因此走公共路由，靠限流控频。
 * - `GET /public/attachments/:id`：读取图片。附件属于信件内容，
 *   只要知道 id 即可读取（与「凭编号查信」同一安全模型：id 是随机 24 位 hex，不可枚举）。
 *
 * 不使用 multer：只为单张图片服务，用 Express 原生 req 读取 buffer 更少依赖。
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';

import { Public } from '../../core/decorators/public.decorator';
import { AttachmentService } from './attachment.service';

/** 单文件上传响应。 */
interface UploadResponse {
  id: string;
  url: string;
}

/**
 * multer 的 File 形状。
 *
 * 仓库未安装 @types/multer，而 FileInterceptor 运行时由 platform-express 内置的
 * multer 提供，因此这里只声明用到的三个字段，不引入额外类型依赖。
 */
interface UploadedImageFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

@Controller('public/attachments')
export class AttachmentController {
  constructor(private readonly attachments: AttachmentService) {}

  @Public()
  @Post()
  @UseInterceptors(FileInterceptor('file'))
  async upload(@UploadedFile() file: UploadedImageFile | undefined): Promise<UploadResponse> {
    if (file === undefined) {
      throw new BadRequestException('缺少图片文件');
    }
    const saved = await this.attachments.save(
      {
        originalName: file.originalname,
        mimeType: file.mimetype,
        buffer: file.buffer,
      },
      null,
    );
    return { id: saved.id, url: saved.url };
  }

  @Public()
  @Get(':id')
  async read(@Param('id') id: string, @Res() res: Response): Promise<void> {
    const found = await this.attachments.findById(id);
    if (found === null) {
      res.status(404).end();
      return;
    }
    const path = this.attachments.diskPath(found.storedName);
    try {
      const info = await stat(path);
      res.setHeader('Content-Type', found.mimeType);
      res.setHeader('Content-Length', String(info.size));
      // 附件内容不可变（文件名是内容无关的随机串，删除即失效），可长缓存
      res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      createReadStream(path).pipe(res);
    } catch {
      res.status(404).end();
    }
  }
}

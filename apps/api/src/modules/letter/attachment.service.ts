/**
 * 图片附件服务。
 *
 * 设计取舍：
 * - 先上传后绑定：附件在写信阶段先落盘拿到 id，寄出时通过 attachmentIds 绑定到信。
 *   好处是用户在写信时能立刻看到缩略图；代价是未绑定的附件需要定期清理（见 cleanupOrphans）。
 * - 不内联 base64：一张 1MB 图 base64 后约 1.37M 字符，与 CHUNK_MAX_CHARS（20000）
 *   直接冲突，会把分块表撑爆。
 * - 文件名为随机 hash，不用原始名：避免路径穿越与可猜测 URL。
 * - 只接受 image/*，尺寸与体积在入口处校验，不做服务端转码（当前无 sharp 依赖）。
 */
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { Inject, Injectable, Logger } from '@nestjs/common';

import { CONFIG_TOKEN } from '../../core/config/config.tokens';
import type { AppEnv } from '../../core/config/env.schema';
import { DomainError } from '../../core/errors/domain-error';
import { PrismaService } from '../../core/prisma/prisma.service';
import type { LetterAttachmentView } from '@chisu/shared-types';

/** 允许的图片 MIME。不含 svg：svg 可内嵌脚本，作为用户内容风险过高。 */
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/** 扩展名映射：落盘名与 MIME 一致，避免同内容不同后缀。 */
const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export interface UploadedImage {
  originalName: string;
  mimeType: string;
  buffer: Buffer;
}

@Injectable()
export class AttachmentService {
  private readonly logger = new Logger(AttachmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONFIG_TOKEN) private readonly env: AppEnv,
  ) {}

  /** 落盘根目录（绝对路径）。 */
  private rootDir(): string {
    return resolve(process.cwd(), this.env.ATTACHMENT_DIR);
  }

  /** 单封信可挂载的附件数上限。 */
  get maxCount(): number {
    return this.env.ATTACHMENT_MAX_COUNT;
  }

  /** 单张体积上限（字节）。 */
  get maxBytes(): number {
    return this.env.ATTACHMENT_MAX_BYTES;
  }

  /**
   * 保存一张图片，返回附件记录。
   *
   * letterId 传 null 表示「待绑定」：写信阶段先上传，寄出时再绑定。
   */
  async save(file: UploadedImage, letterId: string | null): Promise<LetterAttachmentView> {
    if (!ALLOWED_MIME.has(file.mimeType)) {
      throw new DomainError('VALIDATION_ERROR', {
        message: '只支持 PNG / JPEG / WebP / GIF 图片',
      });
    }
    if (file.buffer.byteLength === 0) {
      throw new DomainError('VALIDATION_ERROR', { message: '图片内容为空' });
    }
    if (file.buffer.byteLength > this.maxBytes) {
      throw new DomainError('VALIDATION_ERROR', {
        message: `单张图片不超过 ${Math.round(this.maxBytes / 1024 / 1024)}MB`,
      });
    }

    const ext = EXT_BY_MIME[file.mimeType] ?? 'bin';
    const storedName = `${randomBytes(16).toString('hex')}.${ext}`;
    const dir = this.rootDir();
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, storedName), file.buffer);

    const id = randomBytes(12).toString('hex');
    const record = await this.prisma.letterAttachment.create({
      data: {
        id,
        letterId: letterId ?? null,
        storedName,
        originalName: file.originalName.slice(0, 200),
        mimeType: file.mimeType,
        byteSize: file.buffer.byteLength,
        width: 0,
        height: 0,
        seq: 0,
      },
    });

    return this.toView(record);
  }

  /**
   * 校验附件可绑定：存在、未被占用、数量不超限。
   *
   * 单独暴露给发信流程，让「寄出」在写库前就能失败，而不是事务回滚后才发现。
   */
  async assertBindable(attachmentIds: string[]): Promise<void> {
    if (attachmentIds.length > this.maxCount) {
      throw new DomainError('VALIDATION_ERROR', {
        message: `一封信最多 ${this.maxCount} 张图片`,
      });
    }
    const found = await this.prisma.letterAttachment.findMany({
      where: { id: { in: attachmentIds } },
      select: { id: true, letterId: true },
    });
    if (found.length !== attachmentIds.length) {
      throw new DomainError('VALIDATION_ERROR', { message: '部分图片不存在或已过期' });
    }
    if (found.some((row) => row.letterId !== null)) {
      throw new DomainError('VALIDATION_ERROR', { message: '图片已被其他信件使用' });
    }
  }

  /** 把已上传的待绑定附件挂到某封信上。 */
  async bindToLetter(attachmentIds: string[], letterId: string): Promise<void> {
    if (attachmentIds.length === 0) return;
    if (attachmentIds.length > this.maxCount) {
      throw new DomainError('VALIDATION_ERROR', {
        message: `一封信最多 ${this.maxCount} 张图片`,
      });
    }
    const found = await this.prisma.letterAttachment.findMany({
      where: { id: { in: attachmentIds } },
      select: { id: true, letterId: true },
    });
    if (found.length !== attachmentIds.length) {
      throw new DomainError('VALIDATION_ERROR', { message: '部分图片不存在或已过期' });
    }
    // 已被别的信占用：拒绝，避免跨信引用导致越权读取
    if (found.some((row) => row.letterId !== null && row.letterId !== letterId)) {
      throw new DomainError('VALIDATION_ERROR', { message: '图片已被其他信件使用' });
    }
    await this.prisma.letterAttachment.updateMany({
      where: { id: { in: attachmentIds } },
      data: { letterId },
    });
    // 按传入顺序写 seq，详情页据此稳定排序
    await Promise.all(
      attachmentIds.map((id, index) =>
        this.prisma.letterAttachment.update({ where: { id }, data: { seq: index } }),
      ),
    );
  }

  /** 读取某封信的附件列表。 */
  async listByLetter(letterId: string): Promise<LetterAttachmentView[]> {
    const rows = await this.prisma.letterAttachment.findMany({
      where: { letterId },
      orderBy: { seq: 'asc' },
    });
    return rows.map((row) => this.toView(row));
  }

  /** 按 id 取一条（供静态路由鉴权）。 */
  async findById(
    id: string,
  ): Promise<{ storedName: string; mimeType: string; letterId: string | null } | null> {
    const row = await this.prisma.letterAttachment.findUnique({ where: { id } });
    if (row === null) return null;
    return { storedName: row.storedName, mimeType: row.mimeType, letterId: row.letterId };
  }

  /** 磁盘绝对路径（已校验存在性由调用方负责）。 */
  diskPath(storedName: string): string {
    // 只允许本服务生成的 hex 文件名，阻断 ../ 之类的路径穿越
    if (!/^[a-f0-9]{32}\.[a-z]{3,4}$/.test(storedName)) {
      throw new DomainError('NOT_FOUND', { message: '附件不存在' });
    }
    return join(this.rootDir(), storedName);
  }

  /** 删除一张附件（文件 + 记录）。 */
  async remove(id: string): Promise<void> {
    const row = await this.prisma.letterAttachment.findUnique({ where: { id } });
    if (row === null) return;
    await this.prisma.letterAttachment.delete({ where: { id } });
    try {
      await unlink(this.diskPath(row.storedName));
    } catch {
      // 文件已不存在：记录删除即可，不影响一致性
    }
  }

  /**
   * 清理未绑定附件。
   *
   * 写信页先上传后寄出，用户放弃写信会留下孤儿文件。
   * 超过 24 小时仍未绑定的一律删除。
   */
  async cleanupOrphans(olderThanMs = 24 * 60 * 60 * 1000): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanMs);
    const orphans = await this.prisma.letterAttachment.findMany({
      where: { letterId: null, createdAt: { lt: cutoff } },
      select: { id: true, storedName: true },
    });
    for (const row of orphans) {
      await this.remove(row.id);
    }
    if (orphans.length > 0) {
      this.logger.log(`清理未绑定附件 ${orphans.length} 个`);
    }
    return orphans.length;
  }

  /** 数据库记录 → 对外视图。url 由前端拼 baseUrl。 */
  private toView(row: {
    id: string;
    originalName: string;
    mimeType: string;
    byteSize: number;
    width: number;
    height: number;
  }): LetterAttachmentView {
    return {
      id: row.id,
      url: `/public/attachments/${row.id}`,
      name: row.originalName,
      mimeType: row.mimeType,
      byteSize: row.byteSize,
      width: row.width,
      height: row.height,
    };
  }
}

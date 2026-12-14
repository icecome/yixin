/**
 * 面板图标服务：图标上传、原图尺寸探测与读取。
 *
 * 设计取舍：
 * - 原图存储，不做服务端转码（U1 假设）。图标在 64px 方块里显示，浏览器按
 *   `object-fit: contain` 缩放，质量与体积都能接受；引入 sharp 会带来约 8MB
 *   原生包，为两档尺寸付这个代价不划算。
 * - `width` / `height` 如实记录原图尺寸，不承诺 64/128 两档。前端用它们给
 *   `<img>` 写显式宽高，避免图片加载完成后跳布局。
 * - 文件名为随机 hex，不用原始名：原始名可能含路径分隔符与不可枚举字符，
 *   既是路径穿越入口，也会泄露用户本机目录结构。
 * - 只接受 PNG / JPEG / WebP / GIF。不含 svg：svg 可内嵌脚本，作为用户内容
 *   风险过高（与附件服务同一取舍）。
 */
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { Inject, Injectable, Logger } from '@nestjs/common';

import type { AuthUser, PanelIconUploadResponse } from '@chisu/shared-types';

import { CONFIG_TOKEN } from '../../core/config/config.tokens';
import type { AppEnv } from '../../core/config/env.schema';
import { DomainError } from '../../core/errors/domain-error';
import { PrismaService } from '../../core/prisma/prisma.service';
import { RateLimiterService } from '../../core/security/rate-limiter.service';

/** 允许的图片 MIME。不含 svg。 */
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/** 扩展名映射：落盘名与 MIME 一致，避免同内容不同后缀。 */
const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/** 上传限流：每用户每分钟 10 次。图标是低频操作，10 次足够正常使用。 */
const UPLOAD_LIMIT = 10;
const UPLOAD_WINDOW_MS = 60_000;

/** 图标可访问路径前缀。与 main.ts 的全局前缀 `api/v1` 保持一致。 */
const ICON_PATH_PREFIX = '/api/v1/panel/icons/';

/** 落盘文件名的形状。读取前用它阻断路径穿越。 */
const STORED_NAME_PATTERN = /^[a-f0-9]{32}\.[a-z]{3,4}$/;

/** multer 的 File 形状。仓库未装 @types/multer，只声明用到的三个字段。 */
export interface UploadedIconFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

/** 读取图标时的流式响应描述。 */
export interface IconStream {
  storedName: string;
  mimeType: string;
}

@Injectable()
export class PanelIconService {
  private readonly logger = new Logger(PanelIconService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimiter: RateLimiterService,
    @Inject(CONFIG_TOKEN) private readonly env: AppEnv,
  ) {}

  /** 落盘根目录（绝对路径）。 */
  private rootDir(): string {
    return resolve(process.cwd(), this.env.ICON_DIR);
  }

  /** 单张图标体积上限（字节）。 */
  get maxBytes(): number {
    return this.env.ICON_MAX_BYTES;
  }

  /**
   * 保存一张图标并落库，返回可直接渲染的 URL。
   *
   * `sourceUrl` 只做记录：用户手动上传时为 undefined，将来若做「获取图标」
   * 则写入抓取来源，排查「这张图哪来的」时用得上。
   */
  async upload(
    file: UploadedIconFile,
    user: AuthUser,
    sourceUrl?: string,
  ): Promise<PanelIconUploadResponse> {
    this.rateLimiter.consume(`panel:icon:${user.id}`, UPLOAD_LIMIT, UPLOAD_WINDOW_MS);

    if (!ALLOWED_MIME.has(file.mimetype)) {
      throw new DomainError('ICON_UPLOAD_FAILED', {
        message: '只支持 PNG / JPEG / WebP / GIF 图片',
      });
    }
    if (file.buffer.byteLength === 0) {
      throw new DomainError('ICON_UPLOAD_FAILED', { message: '图片内容为空' });
    }
    if (file.buffer.byteLength > this.maxBytes) {
      throw new DomainError('ICON_UPLOAD_FAILED', {
        message: `图标不超过 ${Math.round(this.maxBytes / 1024)}KB`,
      });
    }

    // 尺寸探测失败不拦上传：拿到 0 时前端仍能渲染，只是缺显式宽高。
    const size = readImageSize(file.buffer);
    if (size.width === 0 || size.height === 0) {
      this.logger.warn(`图标尺寸探测失败，按 0 记录：${file.originalname.slice(0, 64)}`);
    }

    const ext = EXT_BY_MIME[file.mimetype] ?? 'bin';
    const storedName = `${randomBytes(16).toString('hex')}.${ext}`;
    const dir = this.rootDir();
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, storedName), file.buffer);

    const id = randomBytes(12).toString('hex');
    const row = await this.prisma.panelIconAsset.create({
      data: {
        id,
        ownerId: user.id,
        mimeType: file.mimetype,
        storedName,
        width: size.width,
        height: size.height,
        sourceUrl: sourceUrl ?? null,
      },
    });

    return {
      iconId: row.id,
      iconUrl: `${ICON_PATH_PREFIX}${row.id}`,
      width: row.width,
      height: row.height,
    };
  }

  /**
   * 按 id 取图标记录。
   *
   * 不校验 owner：`<img src>` 无法携带 Authorization 头，校验会让图标永远
   * 加载不出来。id 是随机 24 位 hex，不可枚举；图标内容本身不含个人数据。
   * 这与附件读取是同一个安全模型。
   */
  async findForRead(id: string): Promise<IconStream | null> {
    const row = await this.prisma.panelIconAsset.findUnique({
      where: { id },
      select: { storedName: true, mimeType: true },
    });
    if (row === null) return null;
    return { storedName: row.storedName, mimeType: row.mimeType };
  }

  /** 磁盘绝对路径。只接受本服务生成的文件名形状。 */
  diskPath(storedName: string): string {
    if (!STORED_NAME_PATTERN.test(storedName)) {
      throw new DomainError('NOT_FOUND', { message: '图标不存在' });
    }
    return join(this.rootDir(), storedName);
  }

  /** 打开读取流。文件缺失时返回 null，由调用方决定响应码。 */
  async open(
    storedName: string,
  ): Promise<{ stream: ReturnType<typeof createReadStream>; byteSize: number } | null> {
    const path = this.diskPath(storedName);
    try {
      const info = await stat(path);
      return { stream: createReadStream(path), byteSize: info.size };
    } catch {
      return null;
    }
  }
}

/** 图片原始尺寸。解析不出来时返回 0，调用方按「未知」处理。 */
interface ImageSize {
  width: number;
  height: number;
}

const UNKNOWN_SIZE: ImageSize = { width: 0, height: 0 };

/**
 * 从图片字节头读出宽高，不依赖任何解码库。
 *
 * 四种格式的宽高都写在固定位置，读 30 字节以内即可，因此上传路径上不需要
 * 把整张图交给解码器。识别失败一律返回 0 而不是猜一个值。
 */
export function readImageSize(buffer: Buffer): ImageSize {
  if (buffer.length < 16) return UNKNOWN_SIZE;
  const png = readPngSize(buffer);
  if (png !== null) return png;
  const gif = readGifSize(buffer);
  if (gif !== null) return gif;
  const webp = readWebpSize(buffer);
  if (webp !== null) return webp;
  const jpeg = readJpegSize(buffer);
  if (jpeg !== null) return jpeg;
  return UNKNOWN_SIZE;
}

/** PNG：签名 8 字节 + IHDR 长度 4 + "IHDR" 4，随后 8 字节为大端宽高。 */
function readPngSize(buffer: Buffer): ImageSize | null {
  if (buffer.length < 24) return null;
  if (buffer.readUInt32BE(0) !== 0x89504e47) return null;
  if (buffer.readUInt32BE(4) !== 0x0d0a1a0a) return null;
  if (buffer.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** GIF：前 6 字节为版本串，随后 2 + 2 字节为小端宽高。 */
function readGifSize(buffer: Buffer): ImageSize | null {
  const signature = buffer.toString('latin1', 0, 6);
  if (signature !== 'GIF87a' && signature !== 'GIF89a') return null;
  return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
}

/**
 * WebP：三种子格式的宽高位置不同。
 *
 * VP8X 存的是「画布尺寸减一」的 24 位小端；VP8 的宽高在帧头里只占 14 位；
 * VP8L 用 28 位打包，宽高各 14 位。三者都要读，否则部分 WebP 会得到 0。
 */
function readWebpSize(buffer: Buffer): ImageSize | null {
  if (buffer.length < 30) return null;
  if (buffer.toString('latin1', 0, 4) !== 'RIFF') return null;
  if (buffer.toString('latin1', 8, 12) !== 'WEBP') return null;
  const chunk = buffer.toString('latin1', 12, 16);

  if (chunk === 'VP8X') {
    const width = buffer.readUIntLE(24, 3) + 1;
    const height = buffer.readUIntLE(27, 3) + 1;
    return { width, height };
  }

  if (chunk === 'VP8 ') {
    // 起始码 0x9d 0x01 0x2a 之后才是尺寸；没有起始码说明不是关键帧。
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) return null;
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }

  if (chunk === 'VP8L') {
    if (buffer[20] !== 0x2f) return null;
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }

  return null;
}

/** SOF 标记：排除 DHT(C4)、JPG(C8)、DAC(CC) 三个非 SOF 的 C 段标记。 */
function isStartOfFrame(marker: number): boolean {
  if (marker < 0xc0 || marker > 0xcf) return false;
  return marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

/**
 * JPEG：跳过每段的长度前缀直到遇到 SOF。
 *
 * SOF 段内：长度 2 字节、精度 1 字节、高 2 字节、宽 2 字节，
 * 因此高度在段起点 +5，宽度在 +7。
 */
function readJpegSize(buffer: Buffer): ImageSize | null {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    // 填充字节与无长度段：继续往后扫，不当作数据段跳过。
    if (marker === 0xff || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      offset += 2;
      continue;
    }
    if (marker === 0xda) return null;
    const segmentLength = buffer.readUInt16BE(offset + 2);
    if (segmentLength < 2) return null;
    if (isStartOfFrame(marker)) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + segmentLength;
  }
  return null;
}

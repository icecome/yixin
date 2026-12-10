/**
 * Canvas 渲染器。
 *
 * 点云的每个点带 `depth` 与 `grain` 两个附加通道（见 `shapes.ts`）：
 * - `depth` 控制点径与亮度，让形体有真实的体积感 ——
 *   靠近内部大而亮、靠近边界小而淡，这是 DSH 首页那只鲸的做法
 *   （它从图集的红通道读每颗粒子的半径）；
 * - `grain` 是固有随机相位，用来错开每颗粒子的呼吸节奏，
 *   整团云因此不会同步脉动，看起来才像雾而不像一块布。
 */
import { clamp01 } from './easing';
import { createFrameBuffer, creatureCloud, deformCreature, POINT_STRIDE } from './shapes';
import type { SceneFrame, SceneLayout } from './types';

/** 从 CSS 变量读到的调色板。 */
export interface ScenePalette {
  skyTop: string;
  skyBottom: string;
  sea: string;
  ink: string;
  glow: string;
  foam: string;
  dark: boolean;
}

const FALLBACK: ScenePalette = {
  skyTop: '#101018',
  skyBottom: '#1c1c28',
  sea: '#15151f',
  ink: '#d9d3e6',
  glow: '#c9ade0',
  foam: '#e8e2f2',
  dark: true,
};

/** 从元素的计算样式读 CSS 变量。 */
export function readPalette(element: Element): ScenePalette {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return FALLBACK;
  const style = window.getComputedStyle(element);
  const pick = (name: string, fallback: string): string => {
    const value = style.getPropertyValue(name).trim();
    return value.length > 0 ? value : fallback;
  };
  const root = typeof document === 'undefined' ? null : document.documentElement;
  return {
    skyTop: pick('--scene-sky-top', FALLBACK.skyTop),
    skyBottom: pick('--scene-sky-bottom', FALLBACK.skyBottom),
    sea: pick('--scene-sea', FALLBACK.sea),
    ink: pick('--scene-ink', FALLBACK.ink),
    glow: pick('--scene-glow', FALLBACK.glow),
    foam: pick('--scene-foam', FALLBACK.foam),
    dark: root?.dataset.theme !== 'light',
  };
}

/** 星点：固定分布，确定性生成一次。 */
const STARS: readonly { x: number; y: number; r: number; a: number }[] = (() => {
  const out: { x: number; y: number; r: number; a: number }[] = [];
  let seed = 0x2f6e2b1;
  const rand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  for (let i = 0; i < 90; i++) {
    out.push({ x: rand(), y: rand() * 0.55, r: 0.4 + rand() * 1.1, a: 0.15 + rand() * 0.5 });
  }
  return out;
})();

/** 水花粒子。 */
interface SplashParticle {
  angle: number;
  speed: number;
  size: number;
}

const SPLASH_CACHE = new Map<number, readonly SplashParticle[]>();

function splashFor(seed: number): readonly SplashParticle[] {
  const hit = SPLASH_CACHE.get(seed);
  if (hit !== undefined) return hit;
  let s = (seed >>> 0) || 1;
  const rand = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
  const made: SplashParticle[] = [];
  for (let i = 0; i < 150; i++) {
    made.push({
      angle: -Math.PI * (0.08 + rand() * 0.84),
      speed: 0.35 + rand() * 0.65,
      size: 0.6 + rand() * 1.9,
    });
  }
  SPLASH_CACHE.set(seed, made);
  return made;
}

/** 一次绘制所需的上下文。 */
export interface RenderTarget {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  palette: ScenePalette;
}

/** 画一帧。 */
export function renderScene(target: RenderTarget, frame: SceneFrame, layout: SceneLayout): void {
  const { ctx, width, height, palette } = target;
  ctx.clearRect(0, 0, width, height);

  drawSky(ctx, width, height, palette, frame);
  drawSea(ctx, width, height, palette, frame, layout);

  const cx = frame.subject.x * width;
  const cy = frame.subject.y * height;
  const unit = layout.unit * frame.subject.scale;

  drawCreature(ctx, palette, frame, layout, cx, cy, unit, 'reflection');
  drawCreature(ctx, palette, frame, layout, cx, cy, unit, 'trail');
  drawCreature(ctx, palette, frame, layout, cx, cy, unit, 'subject');
  drawSplashes(ctx, width, height, palette, frame, layout);
  drawFlare(ctx, width, height, palette, frame);
  drawOverlay(ctx, width, height, palette, frame);
}

function drawSky(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: ScenePalette,
  frame: SceneFrame,
): void {
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, palette.skyTop);
  gradient.addColorStop(1, palette.skyBottom);
  ctx.globalAlpha = 0.55 + 0.45 * frame.exposure;
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 1;

  ctx.fillStyle = palette.ink;
  for (const star of STARS) {
    ctx.globalAlpha = star.a * frame.exposure * 0.6;
    ctx.beginPath();
    ctx.arc(star.x * width, star.y * height, star.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawSea(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: ScenePalette,
  frame: SceneFrame,
  layout: SceneLayout,
): void {
  const line = layout.seaLine;
  const gradient = ctx.createLinearGradient(0, line, 0, height);
  gradient.addColorStop(0, palette.sea);
  gradient.addColorStop(1, palette.skyTop);
  ctx.fillStyle = gradient;
  ctx.globalAlpha = 0.92 * (0.3 + 0.7 * frame.exposure);
  ctx.fillRect(0, line, width, height - line);
  ctx.globalAlpha = 1;

  ctx.strokeStyle = palette.glow;
  ctx.lineWidth = 1;
  const rows = 7;
  for (let r = 0; r < rows; r++) {
    const baseY = line + ((r + 0.6) / rows) * (height - line) * 0.85;
    const amp = (1.2 + r * 1.6) * (0.4 + 0.6 * frame.sea.shimmer);
    ctx.globalAlpha = (0.06 + 0.1 * frame.sea.shimmer) * (1 - r / rows);
    ctx.beginPath();
    for (let x = 0; x <= width; x += 8) {
      const phase = frame.sea.ripple + r * 0.7;
      const y =
        baseY +
        Math.sin(x / 90 + phase) * amp +
        Math.sin(x / 37 - phase * 1.6) * amp * 0.45 +
        Math.sin(x / 210 + phase * 0.6) * amp * 0.8;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  ctx.strokeStyle = palette.glow;
  ctx.globalAlpha = 0.16 + 0.24 * frame.sea.shimmer;
  ctx.beginPath();
  ctx.moveTo(0, line);
  ctx.lineTo(width, line);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** 绘制模式。 */
type Pass = 'subject' | 'trail' | 'reflection';

/**
 * 绘制整只动物。
 *
 * 关键：点径与亮度都由 `depth` 驱动。
 * 内部点大而亮、边界点小而淡，形体才有厚度与「粒子感」；
 * 若所有点等大，轮廓再准也只会读成一块平面的马赛克。
 */
function drawCreature(
  ctx: CanvasRenderingContext2D,
  palette: ScenePalette,
  frame: SceneFrame,
  layout: SceneLayout,
  cx: number,
  cy: number,
  unit: number,
  pass: Pass,
): void {
  const count = layout.pointCount;
  const cloud = creatureCloud(frame.kind, count);
  const buf = frameBuffer(count);

  // 每帧解析变形：O(n) 纯算术，无路径解析、无采样、无命中测试。
  // 这是「流畅」的关键 —— 早期版本每帧重采样几万次，帧率被拖到 20~30。
  //
  // 注意：`frame.subject.wave` 是**累积相位**（随时间无限增长）。
  // 它可以直接喂给 `sin(phase + k)` 的行波（deformCreature 内部会取 sin），
  // 但绝不能直接当旋转角用 —— 那会让尾鳍与鳍转过几十圈、缩成一点。
  // 所有摆角都必须先过 sin 收敛到 ±0.35 弧度。
  const wave = frame.subject.wave;
  deformCreature(
    cloud,
    wave,
    Math.sin(wave * 0.9) * 0.34,
    Math.sin(wave * 1.35) * 0.36,
    -Math.sin(wave * 1.15) * 0.3,
    buf,
  );

  const cosR = Math.cos(frame.subject.rotation + frame.subject.bank);
  const sinR = Math.sin(frame.subject.rotation + frame.subject.bank);
  const flow = frame.subject.flow;
  const seaLine = layout.seaLine;
  const speed = Math.hypot(frame.velocity.x, frame.velocity.y);
  const reach = Math.min(0.05, speed * 0.04) * Math.min(layout.width, layout.height);
  const dirX = speed > 0 ? -frame.velocity.x / speed : 0;
  const dirY = speed > 0 ? -frame.velocity.y / speed : 0;

  const baseSize = Math.max(1.6, unit / 300);

  ctx.fillStyle = pass === 'subject' ? palette.ink : palette.glow;

  for (let i = 0; i < count; i++) {
    const base = i * POINT_STRIDE;
    const lx = buf[base];
    const ly = buf[base + 1];
    const depth = buf[base + 2];
    const grain = buf[base + 3];

    // 每颗粒子独立呼吸：相位由 grain 决定，整团云不会同步脉动。
    const breathe = 1 + Math.sin(flow * 1.6 + grain * 6.283) * 0.06;

    let sx = lx;
    let sy = ly;
    if (frame.scatter > 0.001) {
      const burst = 1 + frame.scatter * (0.4 + grain * 0.3);
      sx = 0.5 + (lx - 0.5) * burst;
      sy = 0.5 + (ly - 0.5) * burst;
    }

    const px0 = (sx - 0.5) * unit;
    const py0 = (sy - 0.5) * unit;
    const px = cx + px0 * cosR - py0 * sinR;
    const py = cy + px0 * sinR + py0 * cosR;

    if (pass === 'reflection') {
      if (py < seaLine - 2) continue;
      const mirrorY = seaLine + (seaLine - py) * 0.72;
      if (mirrorY > layout.height || mirrorY < seaLine) continue;
      const wobble = Math.sin(flow * 2.1 + grain * 6.283) * 2.2;
      ctx.globalAlpha =
        0.12 * frame.exposure * (1 - (mirrorY - seaLine) / Math.max(1, layout.height - seaLine));
      const s = baseSize * (0.5 + depth * 0.4);
      ctx.fillRect(px + wobble, mirrorY, s, s);
      continue;
    }
    if (pass === 'trail') {
      if (speed < 0.02) continue;
      ctx.globalAlpha = 0.07 * frame.exposure;
      const s = baseSize * (0.5 + depth * 0.35);
      ctx.fillRect(px + dirX * reach * 0.6, py + dirY * reach * 0.6, s, s);
      continue;
    }

    // 主体：点径与亮度只做轻微 depth 调制。
    // 内部点大 1.5 倍、完全不透明的做法会把中心烧成白斑、轮廓全糊。
    const shape = 0.8 + depth * 0.35;
    const size = baseSize * shape * breathe;
    ctx.globalAlpha = 0.55 + depth * 0.4;
    ctx.fillRect(px, py, size, size);
  }
  ctx.globalAlpha = 1;
}

/** 帧缓冲：按点数缓存，避免每帧分配。 */
const BUFFERS = new Map<number, Float32Array>();
function frameBuffer(count: number): Float32Array {
  const hit = BUFFERS.get(count);
  if (hit !== undefined) return hit;
  const made = createFrameBuffer(count);
  BUFFERS.set(count, made);
  return made;
}

function drawSplashes(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: ScenePalette,
  frame: SceneFrame,
  layout: SceneLayout,
): void {
  if (frame.bursts.length === 0) return;
  ctx.fillStyle = palette.foam;
  const gravity = 0.32;
  for (const burst of frame.bursts) {
    const bx = burst.x * width;
    const by = burst.y * height;
    const life = 1 - burst.age;
    if (life <= 0.001 || burst.strength <= 0.001) continue;
    for (const p of splashFor(burst.seed)) {
      const alpha = life * life * 0.85 * burst.strength;
      if (alpha < 0.01) continue;
      const speed = p.speed * layout.unit * 0.5 * burst.strength;
      const px = bx + Math.cos(p.angle) * speed * burst.age * 1.6;
      const py = by + Math.sin(p.angle) * speed * burst.age * 1.6 + gravity * layout.unit * burst.age * burst.age;
      if (py < -20 || py > height + 20) continue;
      ctx.globalAlpha = alpha;
      ctx.fillRect(px, py, p.size, p.size);
    }
  }
  ctx.globalAlpha = 1;
}

function drawFlare(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: ScenePalette,
  frame: SceneFrame,
): void {
  if (frame.flare <= 0.001) return;
  const cx = frame.subject.x * width;
  const cy = frame.subject.y * height;
  const radius = Math.max(width, height) * (0.25 + 0.5 * frame.flare);
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  gradient.addColorStop(0, palette.glow);
  gradient.addColorStop(0.45, palette.glow);
  gradient.addColorStop(1, 'transparent');
  ctx.globalAlpha = clamp01(frame.flare) * (palette.dark ? 0.5 : 0.22);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

function drawOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: ScenePalette,
  frame: SceneFrame,
): void {
  if (frame.overlay <= 0.001) return;
  ctx.globalAlpha = frame.overlay * 0.3;
  ctx.fillStyle = palette.skyTop;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 1;
}

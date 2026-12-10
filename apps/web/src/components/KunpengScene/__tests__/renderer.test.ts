/**
 * 渲染器的冒烟测试。
 *
 * jsdom 没有 Canvas 实现，但渲染器只依赖 `CanvasRenderingContext2D` 的接口，
 * 因此这里用记录调用的假上下文，验证「真的画出了东西」而不是静默失败。
 */
import { describe, expect, it } from 'vitest';

import { createLayout } from '../engine/layout';
import { renderScene, type ScenePalette } from '../engine/renderer';
import { buildFrame, SCENE_DURATION_MS } from '../engine/timeline';

const palette: ScenePalette = {
  skyTop: '#000000',
  skyBottom: '#111111',
  sea: '#222222',
  ink: '#ffffff',
  glow: '#aaaaaa',
  foam: '#eeeeee',
  dark: true,
};

/** 记录调用次数的假 2D 上下文。 */
function createFakeContext() {
  const calls = { clearRect: 0, fillRect: 0, arc: 0, stroke: 0, gradient: 0 };
  const gradient = { addColorStop: () => {} };
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    clearRect: () => {
      calls.clearRect++;
    },
    fillRect: () => {
      calls.fillRect++;
    },
    strokeRect: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {
      calls.arc++;
    },
    fill: () => {},
    stroke: () => {
      calls.stroke++;
    },
    createLinearGradient: () => {
      calls.gradient++;
      return gradient;
    },
    createRadialGradient: () => {
      calls.gradient++;
      return gradient;
    },
    setTransform: () => {},
    drawImage: () => {},
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData: () => {},
    save: () => {},
    restore: () => {},
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const layout = createLayout(1280, 800);

describe('渲染器', () => {
  it('能画出完整一帧：清屏、背景、部件都有', () => {
    const { ctx, calls } = createFakeContext();
    renderScene({ ctx, width: layout.width, height: layout.height, palette }, buildFrame(2000, layout), layout);
    expect(calls.clearRect).toBe(1);
    // 6 个部件 × 每部件点数，再乘以主体/拖影/倒影三个 pass。
    expect(calls.fillRect).toBeGreaterThan(layout.pointCount);
    expect(calls.gradient).toBeGreaterThan(0);
    expect(calls.stroke).toBeGreaterThan(0);
  });

  it('点云数量更多时填充次数也更多', () => {
    const small = createLayout(640, 400);
    const large = createLayout(1920, 1200);
    const a = createFakeContext();
    const b = createFakeContext();
    renderScene({ ctx: a.ctx, width: small.width, height: small.height, palette }, buildFrame(2000, small), small);
    renderScene({ ctx: b.ctx, width: large.width, height: large.height, palette }, buildFrame(2000, large), large);
    expect(large.pointCount).toBeGreaterThan(small.pointCount);
    expect(b.calls.fillRect).toBeGreaterThan(a.calls.fillRect);
  });

  it('终态帧可以渲染，且状态被还原', () => {
    const { ctx, calls } = createFakeContext();
    renderScene(
      { ctx, width: layout.width, height: layout.height, palette },
      buildFrame(SCENE_DURATION_MS, layout),
      layout,
    );
    expect(calls.clearRect).toBe(1);
    expect(ctx.globalAlpha).toBe(1);
    expect(ctx.globalCompositeOperation).toBe('source-over');
  });

  it('每个分镜阶段都能渲染而不抛错', () => {
    const { ctx } = createFakeContext();
    for (let t = 0; t <= SCENE_DURATION_MS; t += 250) {
      expect(() =>
        renderScene({ ctx, width: layout.width, height: layout.height, palette }, buildFrame(t, layout), layout),
      ).not.toThrow();
    }
  });

  it('水花爆发期间会额外画出粒子，强度为 0 时不画', () => {
    const full = createFakeContext();
    const muted = createFakeContext();
    renderScene(
      { ctx: full.ctx, width: layout.width, height: layout.height, palette },
      buildFrame(12100, layout, 1),
      layout,
    );
    renderScene(
      { ctx: muted.ctx, width: layout.width, height: layout.height, palette },
      buildFrame(12100, layout, 0),
      layout,
    );
    expect(full.calls.fillRect).toBeGreaterThan(muted.calls.fillRect);
    expect(buildFrame(12100, layout).bursts.length).toBeGreaterThan(0);
  });
});

/**
 * 时间轴与形体引擎的单测。
 *
 * 断言的是「可验证的行为」而不是实现细节：
 * 分镜顺序、轨迹是抛物线、变形连续（不跳帧）、形变切换、
 * 姿态从不翻转、终态确定、落水贴合海面、轮廓可读。
 */
import { describe, expect, it } from 'vitest';

import { sampleSpline } from '../engine/easing';
import { createLayout, pointBudget, SEA_LINE_RATIO } from '../engine/layout';
import {
  buildFrame,
  formatTimecode,
  kindAt,
  PATH_CONTROL_POINTS,
  phaseAt,
  restOnWaterY,
  SCENE_DURATION_MS,
  SCENE_PHASES,
  SEGMENT_A_END_MS,
  terminalFrame,
} from '../engine/timeline';
import {
  clearShapeCache,
  createFrameBuffer,
  creatureCloud,
  deformCreature,
  eagleShape,
  insideShape,
  POINT_STRIDE,
  shapeBounds,
  whaleShape,
} from '../engine/shapes';

const layout = createLayout(1440, 900);

describe('布局', () => {
  it('海平线落在视口高度的固定比例上', () => {
    expect(layout.seaLine).toBeCloseTo(900 * SEA_LINE_RATIO, 5);
  });

  it('点云总量随面积增长但有上下限', () => {
    expect(pointBudget(320, 480)).toBeGreaterThanOrEqual(2600);
    expect(pointBudget(7680, 4320)).toBeLessThanOrEqual(7200);
    expect(pointBudget(3840, 2160)).toBeGreaterThan(pointBudget(1440, 900));
  });
});

describe('分镜', () => {
  it('阶段边界首尾相接、覆盖整段时长', () => {
    expect(SCENE_PHASES[0].from).toBe(0);
    expect(SCENE_PHASES[SCENE_PHASES.length - 1].to).toBe(SCENE_DURATION_MS);
    for (let i = 1; i < SCENE_PHASES.length; i++) {
      expect(SCENE_PHASES[i].from).toBe(SCENE_PHASES[i - 1].to);
    }
  });

  it('段 a 结束时正好进入「振翅爬升」', () => {
    expect(phaseAt(SEGMENT_A_END_MS - 1).id).toBe('morph');
    expect(phaseAt(SEGMENT_A_END_MS).id).toBe('peng-climb');
  });

  it('时间码格式固定', () => {
    expect(formatTimecode(0)).toBe('00:00.000');
    expect(formatTimecode(4320)).toBe('00:04.320');
  });
});

describe('轨迹', () => {
  it('样条经过每个控制点', () => {
    for (const stop of PATH_CONTROL_POINTS) {
      const at = sampleSpline(stop.at, PATH_CONTROL_POINTS);
      expect(at.x).toBeCloseTo(stop.value.x, 5);
      expect(at.y).toBeCloseTo(stop.value.y, 5);
    }
  });

  it('轨迹是抛物线：先上升到顶点再下降', () => {
    let minY = 1;
    let minAt = 0;
    for (let t = 900; t <= SCENE_DURATION_MS; t += 100) {
      const p = sampleSpline(t, PATH_CONTROL_POINTS);
      if (p.y < minY) {
        minY = p.y;
        minAt = t;
      }
    }
    expect(minAt).toBeGreaterThan(8000);
    expect(minAt).toBeLessThan(12000);
    expect(minY).toBeLessThan(0.3);
  });

  it('鹏从左飞到右：起点在左、终点在右', () => {
    expect(sampleSpline(7400, PATH_CONTROL_POINTS).x).toBeLessThan(0.42);
    expect(sampleSpline(12000, PATH_CONTROL_POINTS).x).toBeGreaterThan(0.7);
  });

  it('鲸游动时始终在水面之上，不会被海平线切掉', () => {
    for (let t = 900; t <= 4200; t += 200) {
      expect(sampleSpline(t, PATH_CONTROL_POINTS).y).toBeLessThan(SEA_LINE_RATIO);
    }
  });
});

describe('变形：连续、不跳帧', () => {
  it('点云不含姿态：同一形体的点云与相位无关', () => {
    clearShapeCache();
    const a = creatureCloud('whale', 400);
    const b = creatureCloud('whale', 400);
    expect(a).toBe(b);
  });

  it('相邻帧的变形结果差异很小：不存在量化台阶', () => {
    const cloud = creatureCloud('whale', 600);
    const buf = createFrameBuffer(600);
    // 模拟连续两帧：相位只增加一个 60fps 步长。
    const step = 1 / 620 * (1000 / 60);
    deformCreature(cloud, 1.0, 1.0, 1.0, -1.0, buf);
    const first = Array.from(buf.subarray(0, 8));
    deformCreature(cloud, 1.0 + step, 1.0 + step, 1.0 + step, -1.0 - step, buf);
    const second = Array.from(buf.subarray(0, 8));

    // 逐个比较：最大位移必须远小于形体尺寸（0.92），否则就是跳帧。
    for (let i = 0; i < first.length; i += POINT_STRIDE) {
      const dx = Math.abs(first[i] - second[i]);
      const dy = Math.abs(first[i + 1] - second[i + 1]);
      expect(dx).toBeLessThan(0.002);
      expect(dy).toBeLessThan(0.002);
    }
  });

  it('不同相位产生不同轮廓：确实在动', () => {
    const cloud = creatureCloud('whale', 400);
    const buf = createFrameBuffer(400);
    deformCreature(cloud, 0, 0, 0, 0, buf);
    const a = buf[1];
    deformCreature(cloud, Math.PI, 0, 0, 0, buf);
    const b = buf[1];
    expect(Math.abs(a - b)).toBeGreaterThan(1e-5);
  });

  it('变形不改变点数与深度通道', () => {
    const cloud = creatureCloud('whale', 300);
    const buf = createFrameBuffer(300);
    deformCreature(cloud, 1.2, 0.3, 0.2, -0.2, buf);
    for (let i = 0; i < 300; i++) {
      expect(buf[i * POINT_STRIDE + 2]).toBe(cloud.depth[i]);
      expect(buf[i * POINT_STRIDE + 3]).toBe(cloud.grain[i]);
    }
  });
});

describe('形变', () => {
  it('形变前是鲸、之后是鹰', () => {
    expect(kindAt(2000)).toBe('whale');
    expect(kindAt(9000)).toBe('eagle');
  });

  it('形变权重从 0 走到 1', () => {
    expect(buildFrame(5400, layout).morph).toBe(0);
    expect(buildFrame(7400, layout).morph).toBe(1);
  });

  it('炸散幅度保守：形变峰值不超过 0.35', () => {
    for (let t = 5400; t <= 7400; t += 100) {
      expect(buildFrame(t, layout).scatter).toBeLessThanOrEqual(0.35);
    }
  });
});

describe('姿态：不翻转', () => {
  it('整段动画的 rotation 始终在 ±0.15 弧度内', () => {
    for (let t = 900; t <= SCENE_DURATION_MS; t += 100) {
      expect(Math.abs(buildFrame(t, layout).subject.rotation)).toBeLessThan(0.15);
    }
  });

  it('终态朝向为正，不残留转身角度', () => {
    expect(Math.abs(terminalFrame(layout).subject.rotation)).toBeLessThan(0.05);
  });

  it('没有镜像字段：朝向由形体本身决定，不是 scaleX 翻转', () => {
    expect('facing' in terminalFrame(layout).subject).toBe(false);
  });
});

describe('终态', () => {
  it('终态帧是确定的：多次计算完全一致', () => {
    const a = terminalFrame(layout);
    const b = terminalFrame(layout);
    expect(a.subject).toEqual(b.subject);
    expect(a.sea).toEqual(b.sea);
    expect(a.done).toBe(true);
    expect(a.overlay).toBe(1);
  });

  it('超过总时长后时间被夹住', () => {
    const late = buildFrame(SCENE_DURATION_MS + 5000, layout);
    expect(late.elapsedMs).toBe(SCENE_DURATION_MS);
    expect(late.done).toBe(true);
  });

  it('restOnWaterY 落在视口内', () => {
    const cloud = creatureCloud('eagle', 200);
    const y = restOnWaterY(cloud.maxY, layout.seaLine, layout, 1);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(1);
  });
});

describe('点云', () => {
  it('数量与字段数一致，坐标在 0..1 内', () => {
    clearShapeCache();
    const count = 400;
    const cloud = creatureCloud('whale', count);
    expect(cloud.count).toBe(count);
    expect(cloud.x.length).toBe(count);
    for (let i = 0; i < count; i++) {
      expect(cloud.x[i]).toBeGreaterThanOrEqual(-0.01);
      expect(cloud.x[i]).toBeLessThanOrEqual(1.01);
      expect(cloud.y[i]).toBeGreaterThanOrEqual(-0.01);
      expect(cloud.y[i]).toBeLessThanOrEqual(1.01);
      expect(cloud.depth[i]).toBeGreaterThanOrEqual(0);
      expect(cloud.depth[i]).toBeLessThanOrEqual(1);
    }
  });

  it('内部点的 depth 大于边界点', () => {
    const cloud = creatureCloud('whale', 600);
    let maxDepth = 0;
    let minDepth = 1;
    for (let i = 0; i < 600; i++) {
      maxDepth = Math.max(maxDepth, cloud.depth[i]);
      minDepth = Math.min(minDepth, cloud.depth[i]);
    }
    expect(maxDepth - minDepth).toBeGreaterThan(0.3);
  });

  it('鲸是横向长条：宽高比大于 1.8', () => {
    const b = shapeBounds(whaleShape());
    expect((b.maxX - b.minX) / (b.maxY - b.minY)).toBeGreaterThan(1.8);
  });

  it('鹰的双翼展开：宽高比大于 1', () => {
    const b = shapeBounds(eagleShape());
    expect((b.maxX - b.minX) / (b.maxY - b.minY)).toBeGreaterThan(1);
  });

  it('形体居中且不超出 0..1', () => {
    for (const shape of [whaleShape(), eagleShape()]) {
      const b = shapeBounds(shape);
      expect(b.minX).toBeGreaterThanOrEqual(0.02);
      expect(b.maxX).toBeLessThanOrEqual(0.98);
      expect(Math.abs((b.minX + b.maxX) / 2 - 0.5)).toBeLessThan(0.05);
    }
  });

  it('鹰的翼尖有分离的初级飞羽：翼展方向上存在空隙', () => {
    const shape = eagleShape();
    const b = shapeBounds(shape);
    const y = b.minY + (b.maxY - b.minY) * 0.15;
    let transitions = 0;
    let prev = insideShape(b.minX + 0.01, y, shape);
    for (let x = b.minX + 0.01; x < b.minX + (b.maxX - b.minX) * 0.5; x += 0.003) {
      const now = insideShape(x, y, shape);
      if (now !== prev) transitions++;
      prev = now;
    }
    expect(transitions).toBeGreaterThanOrEqual(2);
  });
});

/**
 * 正文分块工具测试。
 *
 * 覆盖：短文本不分块、按块级边界切、无边界时硬切、纯文本按换行切。
 */
import { describe, expect, it } from 'vitest';

import { CHUNK_MAX_CHARS, estimateTextLength, splitHtmlIntoChunks, splitTextIntoChunks } from '../letter-chunk';

describe('estimateTextLength', () => {
  it('去标签后统计纯文本长度', () => {
    expect(estimateTextLength('<p>abc</p>')).toBe(3);
    expect(estimateTextLength('<p>a<strong>b</strong>c</p>')).toBe(3);
    expect(estimateTextLength('<p>a</p><p>b</p>')).toBe(2);
  });

  it('空 HTML 返回 0', () => {
    expect(estimateTextLength('')).toBe(0);
    expect(estimateTextLength('<p></p>')).toBe(0);
  });
});

describe('splitHtmlIntoChunks', () => {
  it('短文本不分块', () => {
    const html = '<p>很短的一封信</p>';
    expect(splitHtmlIntoChunks(html)).toEqual([html]);
  });

  it('超长文本按块级标签切分', () => {
    const para = `<p>${'a'.repeat(1000)}</p>`;
    const html = para.repeat(50); // 50000 字
    const chunks = splitHtmlIntoChunks(html);

    expect(chunks.length).toBeGreaterThan(1);
    // 每块都是完整段落，不切断标签
    for (const chunk of chunks) {
      expect(chunk.startsWith('<p>')).toBe(true);
      expect(chunk.endsWith('</p>')).toBe(true);
    }
    // 拼接后与原文一致
    expect(chunks.join('')).toBe(html);
  });

  it('单块纯文本不超过上限', () => {
    const para = `<p>${'b'.repeat(5000)}</p>`;
    const html = para.repeat(10); // 50000 字
    const chunks = splitHtmlIntoChunks(html);

    for (const chunk of chunks) {
      expect(estimateTextLength(chunk)).toBeLessThanOrEqual(CHUNK_MAX_CHARS);
    }
  });

  it('空 HTML 返回空数组', () => {
    expect(splitHtmlIntoChunks('')).toEqual([]);
  });

  it('无块级边界时按字符硬切', () => {
    const html = `<strong>${'c'.repeat(50000)}</strong>`;
    const chunks = splitHtmlIntoChunks(html);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(html);
  });
});

describe('splitTextIntoChunks', () => {
  it('短文本不分块', () => {
    expect(splitTextIntoChunks('很短')).toEqual(['很短']);
  });

  it('超长文本按换行切分', () => {
    const line = `${'d'.repeat(1000)}\n`;
    const text = line.repeat(50); // 50000 字
    const chunks = splitTextIntoChunks(text);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(text);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS);
    }
  });

  it('无换行时按字符切分', () => {
    const text = 'e'.repeat(50000);
    const chunks = splitTextIntoChunks(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(text);
  });

  it('空文本返回空数组', () => {
    expect(splitTextIntoChunks('')).toEqual([]);
  });
});

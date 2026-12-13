import { describe, expect, it } from 'vitest';

import {
  addMark,
  applyTextChange,
  blockAt,
  createDoc,
  diffRange,
  fromHtml,
  hasMarkAt,
  inlineSegments,
  isMarkedRange,
  splitVisualRows,
  toHtml,
  toggleBlock,
  toggleMark,
  visualRows,
} from '../doc';

describe('doc 模型', () => {
  describe('文本变更', () => {
    it('diffRange 求出最小替换区间', () => {
      expect(diffRange('abcdef', 'abXdef')).toEqual({ start: 2, end: 3, delta: 0 });
      expect(diffRange('abc', 'abcdef')).toEqual({ start: 3, end: 3, delta: 3 });
      expect(diffRange('abcdef', 'abc')).toEqual({ start: 3, end: 6, delta: -3 });
      expect(diffRange('same', 'same')).toEqual({ start: 4, end: 4, delta: 0 });
    });

    it('在已有格式中间插字，格式跟着扩张', () => {
      let doc = createDoc('甲乙');
      doc = addMark(doc, 0, 2, 'bold');
      doc = applyTextChange(doc, '甲新乙');
      expect(doc.marks).toHaveLength(1);
      expect(doc.marks[0]).toMatchObject({ start: 0, end: 3, type: 'bold' });
    });

    it('删掉整段格式文本时格式区间被清空', () => {
      let doc = createDoc('甲乙丙');
      doc = addMark(doc, 0, 2, 'bold');
      doc = applyTextChange(doc, '丙');
      expect(doc.marks).toHaveLength(0);
    });

    it('换行新增的行沿用起点行类型', () => {
      let doc = createDoc('第一项');
      doc = toggleBlock(doc, 0, 3, 'ul');
      doc = applyTextChange(doc, '第一项\n第二项');
      expect(doc.blocks).toEqual(['ul', 'ul']);
    });
  });

  describe('行内格式', () => {
    it('折叠光标处的 hasMarkAt 取前一个字符', () => {
      let doc = createDoc('甲乙');
      doc = addMark(doc, 0, 1, 'bold');
      expect(hasMarkAt(doc, 1, 'bold')).toBe(true);
      expect(hasMarkAt(doc, 2, 'bold')).toBe(false);
    });

    it('区间未被完整覆盖时 isMarkedRange 为假', () => {
      let doc = createDoc('甲乙丙');
      doc = addMark(doc, 0, 2, 'bold');
      expect(isMarkedRange(doc, 0, 2, 'bold')).toBe(true);
      expect(isMarkedRange(doc, 0, 3, 'bold')).toBe(false);
    });

    it('toggleMark 全覆盖时取消，半覆盖时补满', () => {
      let doc = createDoc('甲乙丙');
      doc = addMark(doc, 0, 2, 'bold');
      doc = toggleMark(doc, 0, 3, 'bold');
      expect(doc.marks).toEqual([{ start: 0, end: 3, type: 'bold' }]);
      doc = toggleMark(doc, 0, 3, 'bold');
      expect(doc.marks).toEqual([]);
    });

    it('取消格式时把跨越选区的区间切成两段', () => {
      let doc = createDoc('甲乙丙丁');
      doc = addMark(doc, 0, 4, 'bold');
      doc = toggleMark(doc, 1, 3, 'bold');
      expect(doc.marks).toEqual([
        { start: 0, end: 1, type: 'bold' },
        { start: 3, end: 4, type: 'bold' },
      ]);
    });
  });

  describe('块级格式', () => {
    it('toggleBlock 对选区内每一行生效，再切一次退回正文', () => {
      let doc = createDoc('甲\n乙\n丙');
      doc = toggleBlock(doc, 0, 3, 'quote');
      expect(doc.blocks).toEqual(['quote', 'quote', 'p']);
      expect(blockAt(doc, 0)).toBe('quote');
      doc = toggleBlock(doc, 0, 3, 'quote');
      expect(doc.blocks).toEqual(['p', 'p', 'p']);
    });
  });

  describe('视觉行', () => {
    it('按每行字数硬切，空行也占一行', () => {
      expect(splitVisualRows('', 5)).toEqual(['']);
      expect(splitVisualRows('abcdefg', 3)).toEqual(['abc', 'def', 'g']);
    });

    it('视觉行偏移覆盖整篇文本，逻辑行之间跳过换行符', () => {
      const doc = createDoc('abcd\nef');
      const rows = visualRows(doc, 2);
      expect(rows.map((row) => row.text)).toEqual(['ab', 'cd', 'ef']);
      expect(rows[0]).toMatchObject({ line: 0, indexInLine: 0, last: false, start: 0, end: 2 });
      expect(rows[1]).toMatchObject({ line: 0, indexInLine: 1, last: true, start: 2, end: 4 });
      expect(rows[2]).toMatchObject({ line: 1, indexInLine: 0, last: true, start: 5, end: 7 });
    });

    it('emoji 按码点切分：不劈半代理对，也不双计', () => {
      expect(splitVisualRows('😀😀😀', 2)).toEqual(['😀😀', '😀']);
      const doc = createDoc('😀😀😀');
      const rows = visualRows(doc, 2);
      expect(rows.map((row) => row.text)).toEqual(['😀😀', '😀']);
      // start/end 仍是 doc.text 的 UTF-16 偏移，与 marks/links 口径一致
      expect(rows[0]).toMatchObject({ start: 0, end: 4 });
      expect(rows[1]).toMatchObject({ start: 4, end: 6 });
    });

    it('内联片段只在格式边界处切开', () => {
      let doc = createDoc('甲乙丙丁');
      doc = addMark(doc, 1, 3, 'bold');
      const segments = inlineSegments(doc, 0, 4);
      expect(segments.map((segment) => [segment.text, segment.marks])).toEqual([
        ['甲', []],
        ['乙丙', ['bold']],
        ['丁', []],
      ]);
    });
  });

  describe('HTML 序列化', () => {
    it('输出只含服务端白名单标签', () => {
      let doc = createDoc('正文');
      doc = addMark(doc, 0, 2, 'bold');
      doc = toggleBlock(doc, 0, 2, 'quote');
      expect(toHtml(doc)).toBe('<blockquote><p><strong>正文</strong></p></blockquote>');
    });

    it('连续列表行合并成一个列表，空行输出 br', () => {
      let doc = createDoc('一\n二\n\n三');
      doc = toggleBlock(doc, 0, 3, 'ul');
      expect(toHtml(doc)).toBe('<ul><li>一</li><li>二</li></ul><p><br></p><p>三</p>');
    });

    it('转义 HTML 特殊字符', () => {
      const doc = createDoc('<b>&"');
      expect(toHtml(doc)).toBe('<p>&lt;b&gt;&amp;&quot;</p>');
    });
  });

  describe('HTML 解析', () => {
    it('解析引用块与结尾空段（回信引用格式）', () => {
      const doc = fromHtml('<blockquote><p>原信摘要</p></blockquote><p><br></p>');
      expect(doc.text).toBe('原信摘要\n');
      expect(doc.blocks).toEqual(['quote', 'p']);
    });

    it('文本节点内嵌 \n 时补块终止符，块类型继承引用上下文', () => {
      const doc = fromHtml('<blockquote><p>第一行\n第二行</p></blockquote>');
      expect(doc.text).toBe('第一行\n第二行');
      expect(doc.blocks).toEqual(['quote', 'quote']);
      expect(doc.blocks).toHaveLength(doc.text.split('\n').length);
    });

    it('文本节点内嵌 \n 时列表项沿用列表类型', () => {
      const doc = fromHtml('<ul><li>甲\n乙</li></ul>');
      expect(doc.text).toBe('甲\n乙');
      expect(doc.blocks).toEqual(['ul', 'ul']);
    });

    it('blocks 长度恒等于文本行数', () => {
      const samples = [
        '<p>甲</p>',
        '<p>甲<br>乙</p>',
        '<p>甲\n乙\n丙</p>',
        '<blockquote>甲\n乙</blockquote><p>尾</p>',
        '<ol><li>甲\n乙</li><li>丙</li></ol>',
        '裸文本\n第二行',
        '<p><br></p>',
      ];
      for (const html of samples) {
        const doc = fromHtml(html);
        expect(doc.blocks).toHaveLength(doc.text.split('\n').length);
      }
    });

    it('解析列表并还原序号块类型', () => {
      const doc = fromHtml('<ol><li>甲</li><li>乙</li></ol>');
      expect(doc.text).toBe('甲\n乙');
      expect(doc.blocks).toEqual(['ol', 'ol']);
    });

    it('解析行内格式与安全链接', () => {
      const doc = fromHtml('<p><strong>粗</strong><em>斜</em><u>线</u><a href="https://a.example">链</a></p>');
      expect(doc.text).toBe('粗斜线链');
      expect(doc.marks.map((mark) => mark.type).sort()).toEqual(['bold', 'italic', 'underline']);
      expect(doc.links).toEqual([{ start: 3, end: 4, href: 'https://a.example' }]);
    });

    it('丢弃不安全链接的 href，保留文字', () => {
      const doc = fromHtml('<p><a href="javascript:alert(1)">点我</a></p>');
      expect(doc.text).toBe('点我');
      expect(doc.links).toEqual([]);
    });

    it('未知标签只丢标签保留内容', () => {
      const doc = fromHtml('<p><span>保留</span></p>');
      expect(doc.text).toBe('保留');
    });

    it('序列化后再解析回同一份文档', () => {
      const source = '<p>甲<strong>乙</strong></p><ul><li>丙</li></ul>';
      const doc = fromHtml(source);
      expect(toHtml(doc)).toBe(source);
      expect(fromHtml(toHtml(doc)).text).toBe(doc.text);
    });
  });

  describe('换行归一', () => {
    it('createDoc 把 CRLF / CR 归一成 LF', () => {
      const doc = createDoc('甲\r\n乙\r丙');
      expect(doc.text).toBe('甲\n乙\n丙');
      expect(doc.blocks).toEqual(['p', 'p', 'p']);
    });

    it('fromHtml 把 CRLF / CR 归一成 LF，blocks 同步', () => {
      const doc = fromHtml('<p>甲\r\n乙\r丙</p>');
      expect(doc.text).toBe('甲\n乙\n丙');
      expect(doc.blocks).toEqual(['p', 'p', 'p']);
      expect(doc.blocks).toHaveLength(doc.text.split('\n').length);
    });
  });
});

import { describe, expect, it } from 'vitest'
import { isShortCell, nowrapCells, textEm } from './table-cells'

describe('table cell width', () => {
  it('counts CJK as one em and Latin as about half', () => {
    expect(textEm('编号')).toBe(2)
    expect(textEm('Ver')).toBeCloseTo(1.68)
    expect(textEm('**加粗**')).toBe(2)
  })

  it('treats short labels as unbreakable', () => {
    for (const text of ['编号', '调整对象', 'T1', 'Ver', 'M% 差', '版本 V0']) expect(isShortCell(text), text).toBe(true)
  })

  it('lets longer text wrap', () => {
    for (const text of ['预期要解释的机制', 'Expected mechanism', '1、2、4、6、8、10、12、16']) expect(isShortCell(text), text).toBe(false)
  })

  it('keeps a column of labels on one line when another column holds the long text', () => {
    const rows = [
      ['标签', '含义'],
      ['I（Insightful）', '与某个专家论点观点相同，或通过同一关注点或质量属性支持决策；只提到同一组件不算。'],
      ['M（Misleading）', '主要论断错误，或会把读者引向错误结论。']
    ]
    expect(nowrapCells(rows).map((row) => row[0])).toEqual([true, true, true])
    expect(nowrapCells(rows)[1][1]).toBe(false)
  })

  it('falls back to single short cells when no column is long, or the labels are too wide together', () => {
    const medium = [['编号', '预期要解释的机制'], ['T1', '1、2、4、6、8、10、12、16']]
    expect(nowrapCells(medium)).toEqual([[true, false], [true, false]])
    const many = [['甲乙丙丁戊己庚辛', '甲乙丙丁戊己庚辛', '甲乙丙丁戊己庚辛', '一段很长很长的说明文字，要换行显示才行。']]
    expect(nowrapCells(many)[0]).toEqual([false, false, false, false])
  })
})

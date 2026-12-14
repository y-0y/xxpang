import { Text } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { filteredTasks, indexDocumentTasks } from './document-tasks'

const index = (...lines: string[]) => indexDocumentTasks(Text.of(lines))
describe('document checklist', () => {
  it('uses Markdown list tokens, not bracket-shaped substrings', () => {
    const rows = index('普通 [x] 文本', '', '- [ ] **复核样本**', '  1. [x] 记录来源', '', '> 1) [X] 对照', '', '- 自由文本 [x] 不算', '', '- [ ]')
    expect(rows.map(r => [r.line,r.done,r.title])).toEqual([[3,false,'复核样本'],[4,true,'记录来源'],[6,true,'对照']])
  })
  it('ignores fenced and indented code, math, YAML and HTML comments', () => {
    const rows = index('---', 'tasks:', '- [ ] 元数据', '---', '', '```md', '- [ ] 代码', '```', '', '    - [x] 缩进代码', '', '$$', '- [ ] 公式', '$$', '', '<!--', '- [ ] 注释', '-->', '', '- [X] 正文')
    expect(rows.map(r=>r.title)).toEqual(['正文'])
  })
  it('keeps source order, marker positions, and separate repeated heading groups', () => {
    const lines=['- [x] 序言', '', '# 第一节 #', '', '方法', '---', '- [ ] 同名', '', '## 方法', '', '- [X] 同名']
    const rows=index(...lines)
    expect(rows.map(r => r.section)).toEqual(['正文','方法','方法'])
    expect(rows[1].sectionAt).not.toBe(rows[2].sectionAt)
    const text=lines.join('\n')
    expect(rows.map(r=>text.slice(r.marker,r.marker+3))).toEqual(['[x]','[ ]','[X]'])
    expect(filteredTasks(rows,'all')).toBe(rows)
    expect(filteredTasks(rows,'done').map(r=>r.line)).toEqual([1,11])
    expect(filteredTasks(rows,'open').map(r=>r.line)).toEqual([7])
  })
})

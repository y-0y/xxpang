import { describe, expect, it } from 'vitest'
import { extractHeadings } from './outline'
import { headingChoices } from './heading-choices'
import { fuzzyMatchAliases } from './fuzzy'

describe('heading jump choices', () => {
  it('shows source lines, level, and the correct parent branch for duplicates and skipped levels', () => {
    const headings = extractHeadings('# 第一章\n\n#### 例题\n\n第二章\n====\n\n### 例题\n\n### 例题\n\n```\n# 答案\n```')
    const choices = headingChoices(headings)
    expect(choices.map(({ group, detail, label, hint }) => [group, detail, label, hint])).toEqual([
      ['H1','','第一章','L1'], ['H4','第一章','例题','L3'], ['H1','','第二章','L5'],
      ['H3','第二章','例题','L8'], ['H3','第二章','例题','L10']
    ])
    expect(new Set(choices.map(c => c.id)).size).toBe(5)
    expect(choices.filter(c => fuzzyMatchAliases('第二例', c.label, c.aliases)).map(c => c.hint)).toEqual(['L8','L10'])
  })
  it('searches beyond the initially displayed 200 rows and retains buffer offsets', () => {
    const text = Array.from({ length: 301 }, (_, i) => '## 小节 ' + i).join('\n')
    const choices = headingChoices(extractHeadings(text))
    expect(choices).toHaveLength(301)
    const match = choices.find(c => c.label === '小节 300')!
    expect(text.slice(Number(match.id))).toBe('## 小节 300')
    expect(fuzzyMatchAliases('L301', match.label, match.aliases)).not.toBeNull()
    expect(headingChoices([])).toEqual([])
  })
})

import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { editorPhrases } from './phrases'

describe('editor phrases', () => {
  it('labels the find / replace panel in Chinese', () => {
    const state = EditorState.create({ extensions: editorPhrases })
    const labels = ['Find', 'Replace', 'next', 'previous', 'all', 'match case', 'regexp', 'by word', 'replace', 'replace all', 'close']
    expect(labels.map((l) => state.phrase(l))).toEqual(['查找', '替换为', '下一个', '上一个', '全部', '区分大小写', '正则', '全词匹配', '替换', '全部替换', '关闭'])
    expect(state.phrase('replaced $ matches', 3)).toBe('已替换 3 处')
  })
})

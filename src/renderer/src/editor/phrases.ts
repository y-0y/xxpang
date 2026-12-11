/** Chinese labels for CodeMirror's built-in UI (the find / replace panel, go to line, folding). */
import { EditorState } from '@codemirror/state'

export const editorPhrases = EditorState.phrases.of({
  Find: '查找',
  Replace: '替换为',
  next: '下一个',
  previous: '上一个',
  all: '全部',
  'match case': '区分大小写',
  regexp: '正则',
  'by word': '全词匹配',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭',
  'current match': '当前匹配',
  'on line': '位于第',
  'replaced $ matches': '已替换 $ 处',
  'replaced match on line $': '已替换第 $ 行的匹配',
  'Go to line': '跳到行',
  go: '跳转',
  'folded code': '已折叠的代码',
  unfold: '展开',
  'Control character': '控制字符'
})

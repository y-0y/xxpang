const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/** One filesystem component, checked both while typing and at the IPC boundary. */
export function entryNameError(name: string, windows: boolean): string {
  const value = name.trim()
  if (!value || value === '.' || value === '..') return '请输入有效名称。'
  if (/[\\/]/.test(value)) return '名称不能包含斜杠或反斜杠。'
  if (windows) {
    if (/[<>:"|?*\u0000-\u001f]/.test(value)) return '名称不能包含 < > : " | ? * 或控制字符。'
    if (WINDOWS_RESERVED.test(value)) return '这是 Windows 保留名称，请换一个名称。'
    if (value.endsWith('.')) return '名称不能以句点结尾。'
  }
  return ''
}

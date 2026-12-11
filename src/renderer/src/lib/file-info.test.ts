import { describe, expect, it } from 'vitest'
import { fileInfoText } from './file-info'

const at = (s: string) => new Date(s).getTime()

// The same two lines as Obsidian's file explorer tooltip.
describe('fileInfoText', () => {
  it('shows the modified and created times in local time, on two lines', () => {
    expect(fileInfoText({ kind: 'file', mtimeMs: at('2026-11-20T19:28:05'), birthtimeMs: at('2026-11-20T19:10:00'), size: 12_345 })).toBe(
      '最后修改于 2026-11-20 19:28\n创建于 2026-11-20 19:10'
    )
  })

  it('works for folders too', () => {
    expect(fileInfoText({ kind: 'dir', mtimeMs: at('2026-01-02T03:04:00'), birthtimeMs: at('2025-12-31T23:59:00'), size: 0 })).toBe(
      '最后修改于 2026-01-02 03:04\n创建于 2025-12-31 23:59'
    )
  })

  it('skips a creation time the file system does not record', () => {
    expect(fileInfoText({ kind: 'file', mtimeMs: at('2026-11-20T19:28:00'), birthtimeMs: 0, size: 5 })).toBe('最后修改于 2026-11-20 19:28')
  })
})

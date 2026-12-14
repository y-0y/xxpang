import { describe, expect, it } from 'vitest'
import { openFileOptions } from './open-file-dialog'

describe('native open-file entry points', () => {
  it.each([
    ['pdf', ['pdf']], ['html', ['html', 'htm']], ['data', ['csv', 'tsv', 'json']]
  ] as const)('starts %s in the requested directory with its own formats visible', (kind, formats) => {
    const options = openFileOptions('/notes/research', kind)
    expect(options.defaultPath).toBe('/notes/research')
    expect(options.properties).toContain('multiSelections')
    expect(options.filters?.map((f) => f.extensions)).toEqual([formats, ['*']])
  })
  it('does not hide data files in the general open dialog', () => {
    expect(openFileOptions(null).filters?.[0].extensions).toEqual(expect.arrayContaining(['md','txt','pdf','html','htm','csv','tsv','json']))
  })
})

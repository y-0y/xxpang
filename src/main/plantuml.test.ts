import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findJava, PlantUmlService, transparentBackground, wrapSource } from './plantuml'

const JAR = join(__dirname, '..', '..', 'resources', 'plantuml', 'plantuml.jar')
const hasJava = spawnSync(findJava(), ['-version']).status === 0

describe('wrapSource', () => {
  it('adds @startuml/@enduml only when missing', () => {
    expect(wrapSource('A -> B')).toBe('@startuml\nA -> B\n@enduml\n')
    expect(wrapSource('@startuml\nA -> B\n@enduml')).toBe('@startuml\nA -> B\n@enduml\n')
    expect(wrapSource('@startmindmap\n* a\n@endmindmap')).toBe('@startmindmap\n* a\n@endmindmap\n')
  })
})

describe('transparentBackground', () => {
  it('drops the root background only', () => {
    const svg = '<svg style="width:10px;background:#FFFFFF;" width="10"><rect style="background:#000;"/></svg>'
    expect(transparentBackground(svg)).toBe('<svg style="width:10px;" width="10"><rect style="background:#000;"/></svg>')
  })
})

describe('PlantUmlService', () => {
  it('reports a missing Java clearly', async () => {
    const service = new PlantUmlService(JAR, () => 'xxpang-no-such-java')
    await expect(service.render('A -> B', false)).rejects.toMatchObject({ code: 'ENOJAVA' })
  })

  it('rejects oversized sources', async () => {
    const service = new PlantUmlService(JAR)
    await expect(service.render('x'.repeat(300 * 1024), false)).rejects.toMatchObject({ code: 'EINVAL' })
  })

  it.skipIf(!hasJava)(
    'renders SVG with the local Java, sandboxed and cached',
    async () => {
      const service = new PlantUmlService(JAR)
      const svg = await service.render('Alice -> Bob: 你好', false)
      expect(svg.startsWith('<svg')).toBe(true)
      expect(svg).toContain('你好')
      // The same source and look resolve from the cache.
      expect(service.render('Alice -> Bob: 你好', false)).toBe(service.render('Alice -> Bob: 你好', false))
      // The sandbox blocks reading local files.
      const blocked = await service.render('!include C:/Windows/win.ini\nA -> B', false)
      expect(blocked).toMatch(/cannot include/i)
    },
    60_000
  )
})

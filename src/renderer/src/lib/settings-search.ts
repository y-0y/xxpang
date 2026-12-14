/** Search settings by the words people use, not by internal configuration keys. */
export interface SettingsSearchEntry<Section extends string = string> {
  section: Section
  anchor: string
  label: string
  aliases?: readonly string[]
}

function normalized(text: string): string {
  return text.normalize('NFKC').trim().toLowerCase().replace(/[\s\p{P}]+/gu, ' ').trim()
}

/** Rank visible terms first, followed by aliases. Multiword queries can cross fields. */
export function searchSettings<Section extends string>(
  query: string,
  entries: readonly SettingsSearchEntry<Section>[],
  limit = 12
): SettingsSearchEntry<Section>[] {
  const phrase = normalized(query)
  if (!phrase || limit <= 0) return []
  const tokens = [...new Set(phrase.split(' '))].slice(0, 16)
  const hits: { entry: SettingsSearchEntry<Section>; score: number; index: number }[] = []
  entries.forEach((entry, index) => {
    const label = normalized(entry.label)
    const aliases = (entry.aliases ?? []).map(normalized)
    if (!tokens.every(token => label.includes(token) || aliases.some(alias => alias.includes(token)))) return
    const score = (label === phrase ? 150 : label.startsWith(phrase) ? 90 : label.includes(phrase) ? 65 : 0)
      + (aliases.includes(phrase) ? 45 : 0)
      + tokens.reduce((sum, token) => sum + (label.startsWith(token) ? 10 : label.includes(token) ? 7 : 2), 0)
    hits.push({ entry, score, index })
  })
  return hits.sort((a, b) => b.score - a.score || a.index - b.index).slice(0, limit).map(hit => hit.entry)
}

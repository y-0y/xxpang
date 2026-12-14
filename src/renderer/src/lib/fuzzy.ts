/**
 * Small fuzzy matcher for the command palette and quick open. Matches are
 * case-insensitive subsequences; contiguous runs and word starts score higher.
 */
export interface FuzzyMatch {
  score: number
  /** Indices of matched characters in the target, for highlighting. */
  indices: number[]
}

function isWordStart(text: string, index: number): boolean {
  if (index === 0) return true
  const prev = text[index - 1]
  const char = text[index]
  if (/[\s/\\_\-.:()[\]]/.test(prev)) return true
  return prev === prev.toLowerCase() && char !== char.toLowerCase()
}

function match(query: string, target: string, preferWordStarts: boolean): FuzzyMatch | null {
  const lower = target.toLowerCase()
  const indices: number[] = []
  let score = 0
  let from = 0
  let previous = -1
  let run = 0
  for (const char of query) {
    if (char === ' ') continue
    let index: number
    if (previous >= 0 && lower[previous + 1] === char) {
      index = previous + 1
    } else {
      index = lower.indexOf(char, from)
      if (index === -1) return null
      if (preferWordStarts) {
        for (let i = index; i !== -1; i = lower.indexOf(char, i + 1)) {
          if (isWordStart(target, i)) {
            index = i
            break
          }
        }
      }
    }
    // Contiguous runs build up, so "save" inside "Save As" beats the
    // scattered acronym S·A·v·e across four words.
    run = index === previous + 1 ? run + 1 : 0
    score += 1 + 2 * run
    if (run > 0) score += 6
    if (isWordStart(target, index)) score += 6
    if (index === 0) score += 4
    score -= Math.min(3, (index - from) * 0.25)
    indices.push(index)
    previous = index
    from = index + 1
  }
  // Shorter targets rank above longer ones with the same match quality.
  return { score: score - target.length * 0.01, indices }
}

export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase()
  if (!q) return { score: 0, indices: [] }
  // Jumping to word starts can strand later characters; fall back to greedy.
  return match(q, target, true) ?? match(q, target, false)
}

/** Matches a path, preferring hits in the file name over the folder part. */
export function fuzzyMatchPath(query: string, name: string, detail: string): FuzzyMatch | null {
  const inName = fuzzyMatch(query, name)
  if (inName) return { score: inName.score + 20, indices: inName.indices }
  const full = detail ? `${detail}/${name}` : name
  const inFull = fuzzyMatch(query, full)
  if (!inFull) return null
  const offset = full.length - name.length
  return { score: inFull.score, indices: inFull.indices.filter((i) => i >= offset).map((i) => i - offset) }
}

/** Prefer the visible label. Alias matches must not mark unrelated label characters. */
export function fuzzyMatchAliases(query: string, label: string, aliases: readonly string[] = []): FuzzyMatch | null {
  const direct = fuzzyMatch(query, label)
  if (direct) return direct
  let best: FuzzyMatch | null = null
  for (const alias of aliases) {
    const hit = fuzzyMatch(query, alias)
    if (hit && (!best || hit.score > best.score)) best = { score: hit.score, indices: [] }
  }
  return best
}

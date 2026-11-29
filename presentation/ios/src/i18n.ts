import es from './locales/es.json'
import ca from './locales/ca.json'
import en from './locales/en.json'
import fr from './locales/fr.json'
import pt from './locales/pt.json'
import type { Lang } from './types'

type DictNode = string | { [key: string]: DictNode }

const DICTS: Record<Lang, DictNode> = {
  es: es as DictNode,
  ca: ca as DictNode,
  en: en as DictNode,
  fr: fr as DictNode,
  pt: pt as DictNode,
}

function lookup(root: DictNode | undefined, dottedKey: string): string | undefined {
  if (!root || typeof root !== 'object') return undefined
  const parts = dottedKey.split('.')
  let cur: DictNode | undefined = root
  for (const part of parts) {
    if (!cur || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, DictNode | undefined>)[part]
  }
  return typeof cur === 'string' ? cur : undefined
}

function resolveWithPlurals(
  dict: DictNode | undefined,
  key: string,
  count?: number,
): string | undefined {
  const direct = lookup(dict, key)
  if (direct !== undefined) return direct
  if (typeof count === 'number' && !Number.isNaN(count)) {
    const suffix = count === 1 ? 'one' : 'other'
    const plural = lookup(dict, `${key}_${suffix}`)
    if (plural !== undefined) return plural
  }
  return undefined
}

export function translate(
  lang: Lang,
  key: string,
  vars?: Record<string, string | number | undefined>,
): string {
  const count = typeof vars?.count === 'number' ? vars.count : undefined
  const dict = DICTS[lang] ?? DICTS.es
  let template = resolveWithPlurals(dict, key, count)
  if (template === undefined && lang !== 'es') {
    template = resolveWithPlurals(DICTS.es, key, count)
  }
  if (template === undefined) {
    return vars?.defaultValue ? String(vars.defaultValue) : key
  }
  if (!vars) return template
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, token: string) => {
    const val = vars[token]
    return val === undefined ? '' : String(val)
  })
}

export type Kind = 'note' | 'link' | 'code' | 'image' | 'file' | 'color'

const languages: [string, RegExp][] = [
  ['Python', /^(?:async\s+)?def\s+\w+\s*\(|^from\s+[\w.]+\s+import\s+\w|^import\s+[\w.]+(?:\s+as\s+\w+)?\s*$|^print\s*\(|^(?:if|for|while|class)\s+.+:\s*$/m],
  ['SQL', /^(?:select\s+.+?\s+from\s+[\w.]+(?:\s*(?:;|$)|\s+(?:where|join|order|group|limit|as)\b)|insert\s+into\s+\w+\s*(?:\(|values)|update\s+\w+\s+set\s+\w+\s*=|delete\s+from\s+\w+\s*(?:where|;|$)|create\s+table\s+\w+\s*\()/is],
  ['HTML', /^<(?:!doctype\s+html|[a-z][\w-]*(?:\s+[^>]*)?\/?)>/i],
  ['Shell', /^(?:#!.*\b(?:ba|z|k)?sh\b|(?:\$\s+)?(?:npm|pnpm|yarn|npx|git|curl|docker|pip3?)\s+\S)/],
  ['Rust', /^(?:pub\s+)?fn\s+\w+\s*\(|^use\s+\w+::/],
  ['Go', /^(?:package\s+\w+\s+)?func\s+\w+\s*\(|^fmt\.Print\w*\(/],
  ['C++', /^(?:#include\s*[<"]|std::|using namespace std;)/],
  ['C#', /^(?:using System[.;]|Console\.Write\w*\()/],
  ['Java', /^(?:public\s+(?:static\s+)?(?:class|void)\s+\w+|System\.out\.print\w*\()/],
  ['TypeScript', /^(?:export\s+)?(?:interface\s+\w+\s*\{|type\s+\w+\s*=|(?:let|const|var)\s+[\w$]+\s*:|(?:async\s+)?function\s+\w+\s*\([^)]*:\s*\w)/],
  ['JavaScript', /^(?:(?:export\s+(?:default\s+)?)?(?:(?:const|let|var)\s+[\w${\[][^\n;]*=|(?:async\s+)?function\s*[\w$]*\s*\()|import\s+.*['"]|(?:console|document|window)\.\w+\s*\(|(?:async\s+)?(?:\([^)]*\)|\w+)\s*=>|(?:if|for|while)\s*\(.*\)\s*\{)/],
  ['CSS', /^[.#:@\w\[*-][^{}]*\{\s*[\w-]+\s*:\s*[^{}]+\}/],
]

function detectLanguage(value: string): string {
  if (/^[[{]/.test(value)) {
    try {
      JSON.parse(value)
      return 'JSON'
    } catch {
      // A block of code may also begin with a brace.
    }
  }
  const start = value.slice(0, 2000).replace(/^(?:(?:\/\/|# ).*\r?\n\s*)+/, '')
  return languages.find(([, pattern]) => pattern.test(start))?.[0] ?? ''
}

function shortTitle(value: string): string {
  const line = value.split(/\r?\n/, 1)[0].trim()
  return line.length <= 72 ? line : line.slice(0, 71).trimEnd() + '…'
}

export function classify(text: string): { kind: Kind, title: string, detail: string } {
  const value = text.trim()
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)) {
    return { kind: 'color', title: value.toUpperCase(), detail: '' }
  }

  if (/^https?:\/\/[^\s/\\][^\s\\]*$/i.test(value)) {
    try {
      const url = new URL(value)
      const host = url.hostname.replace(/^www\./, '')
      const youtube = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host)
      const title = youtube ? 'YouTube' : host + (url.pathname === '/' ? '' : url.pathname)
      return { kind: 'link', title: shortTitle(title), detail: host }
    } catch {
      // Keep malformed links as plain text.
    }
  }

  const fence = /^```([\w+#.-]*)[ \t]*\r?\n([\s\S]*?)\r?\n```$/.exec(value)
  const body = fence ? fence[2].trim() : value
  const language = detectLanguage(body) || fence?.[1] || ''
  return {
    kind: language || fence ? 'code' : 'note',
    title: shortTitle(body || value),
    detail: language,
  }
}

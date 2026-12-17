import { memo, type ReactNode } from 'react'
import { CodeXml } from 'lucide-react'
import Prism, { type TokenStream } from 'prismjs'
import 'prismjs/components/prism-python'
import 'prismjs/components/prism-typescript'
import 'prismjs/components/prism-sql'
import 'prismjs/components/prism-json'
import 'prismjs/components/prism-bash'
import 'prismjs/components/prism-rust'
import 'prismjs/components/prism-go'
import 'prismjs/components/prism-c'
import 'prismjs/components/prism-cpp'
import 'prismjs/components/prism-csharp'
import 'prismjs/components/prism-java'
import './code-view.css'

const aliases = new Map([['c++','cpp'], ['c#','csharp'], ['shell','bash']])

// Keep pasted text in React text nodes, including when highlighting HTML.
function renderTokens(tokens: TokenStream, key = 0): ReactNode {
  if (typeof tokens === 'string') return tokens
  if (Array.isArray(tokens)) return tokens.map(renderTokens)
  return <span key={key} className={'syntax-' + tokens.type}>{renderTokens(tokens.content)}</span>
}

const highlightLimit = 64 * 1024
export const CodeText = memo(function CodeText({text, language}: {text:string, language:string}) {
  const name = language.toLowerCase()
  const grammar = Prism.languages[aliases.get(name) ?? name]
  if (!grammar || typeof grammar !== 'object' || text.length > highlightLimit) return text
  try {
    return renderTokens(Prism.tokenize(text, grammar))
  } catch {
    return text
  }
})

export function CodeView({text, language, en}: {text:string, language:string, en:boolean}) {
  const label = language || (en ? 'Code' : 'Код')
  const lines = text.length <= highlightLimit ? text.split(/\r\n?|\n/).length : 0
  return <section className="code-panel">
    <div className="code-language"><CodeXml size={18} aria-hidden="true"/>{label}</div>
    <div className="code-scroll" role="region" aria-label={label} tabIndex={0}>
      {lines > 0 && lines <= 3000 && <div className="code-gutter" aria-hidden="true">
        {Array.from({length:lines}, (_,i)=><i key={i}/>)}
      </div>}
      <pre><code><CodeText text={text} language={language}/></code></pre>
    </div>
  </section>
}

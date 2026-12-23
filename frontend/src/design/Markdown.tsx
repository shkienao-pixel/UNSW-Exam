'use client'
import { memo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'

const safeHtml = {
  ...defaultSchema,
  strip: [
    ...(defaultSchema.strip ?? []),
    'style',
    'template',
    'form',
    'object',
    'embed',
    'iframe',
    'head',
    'noscript',
    'svg',
    'button',
    'textarea',
    'select',
  ],
  attributes: {
    ...defaultSchema.attributes,
    code: [['className', /^language-./, 'math-inline', 'math-display'] as [string, RegExp, string, string]],
  },
}
export function delimitMath(source: string) {
  return source.replace(
    /(\x60\x60\x60[\s\S]*?\x60\x60\x60|\x60[^\n\x60]*\x60)|\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/g,
    (_, code: string | undefined, inline: string | undefined, display: string | undefined) =>
      code ?? (inline !== undefined ? '$' + inline + '$' : '\n$$\n' + display + '\n$$\n'),
  )
}
export const Markdown = memo(function Markdown({
  children,
  highlight,
  html = false,
  className = '',
}: {
  children: string
  html?: boolean
  highlight?: typeof import('rehype-highlight').default
  className?: string
}) {
  return (
    <div className={'readable ' + className}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={
          html
            ? [rehypeRaw, [rehypeSanitize, safeHtml], rehypeKatex]
            : highlight
              ? [rehypeKatex, highlight]
              : [rehypeKatex]
        }
        components={{
          span: ({ node: _node, className, ...props }) => (
            <span
              {...props}
              className={className}
              tabIndex={className?.split(' ').includes('katex-display') ? 0 : props.tabIndex}
            />
          ),
          a: ({ href, children }) => (
            <a href={href} rel="noopener noreferrer" target={href?.startsWith('#') ? undefined : '_blank'}>
              {children}
            </a>
          ),
          img: ({ src, alt }) => (
            <img src={src} alt={alt ?? ''} loading="lazy" referrerPolicy="no-referrer" />
          ),
        }}
      >
        {delimitMath(children)}
      </ReactMarkdown>
    </div>
  )
})

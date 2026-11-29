import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkDirective from 'remark-directive'
import { Link } from 'react-router-dom'
import type { Experiment } from './registry'
import { Slot } from './slots'

interface DirectiveNode {
  type: string
  name?: string
  value?: string
  attributes?: Record<string, string | null | undefined> | null
  data?: { hName?: string; hProperties?: Record<string, unknown> }
  children?: DirectiveNode[]
}

/** Turn `::name{attrs}` into a slot placeholder. Inline `:name` stays as text,
so prose like "ratio 600:153" or "dose:dF" is never swallowed. */
function remarkSlots() {
  return (tree: DirectiveNode) => {
    const visit = (node: DirectiveNode) => {
      node.children?.forEach((child, index) => {
        if (child.type === 'leafDirective' || child.type === 'containerDirective') {
          child.data = {
            hName: 'div',
            hProperties: {
              'data-slot': child.name,
              'data-attrs': JSON.stringify(child.attributes ?? {}),
            },
          }
          child.children = []
        } else if (child.type === 'textDirective') {
          node.children![index] = { type: 'text', value: `:${child.name ?? ''}` }
        } else {
          visit(child)
        }
      })
    }
    visit(tree)
  }
}

interface Props {
  experiment: Experiment
  markdown: string
}

export default function PostBody({ experiment, markdown }: Props) {
  const components: Components = {
    div: ({ node: _node, ...props }) => {
      const name = (props as Record<string, unknown>)['data-slot']
      if (typeof name === 'string') {
        const raw = (props as Record<string, unknown>)['data-attrs']
        const attrs = typeof raw === 'string' ? (JSON.parse(raw) as Record<string, string>) : {}
        return <Slot name={name} experiment={experiment} attrs={attrs} />
      }
      return <div {...props} />
    },
    // In-app routes go through the router. Static files under public/ (a path
    // ending in an extension, such as a CSV download) and external URLs do not.
    a: ({ node: _node, href, ...props }) =>
      href?.startsWith('/') && !/\.[a-z0-9]+$/i.test(href)
        ? <Link to={href} {...props} />
        : <a href={href} target="_blank" rel="noreferrer" {...props} />,
  }

  return (
    <article className="prose prose-neutral dark:prose-invert max-w-3xl">
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkDirective, remarkSlots]} components={components}>
        {markdown}
      </ReactMarkdown>
    </article>
  )
}

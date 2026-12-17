/** Chat with the LUCID assistant.

`useChat` posts the whole conversation to /api/chat, where a pydantic-ai agent
runs the tools and streams back reasoning, tool calls, tool results and text
(the Vercel AI UI message stream). The server stores nothing; the history lives
in this page until it is reloaded. Tool results carry a `view` reference that
components/chat/views.tsx draws from the existing REST routes.

Dev only: when the server has CHAT_MODEL_SELECT on (GET /api/chat/config), a
model-name box above the input sends another model in the X-Chat-Model header. */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from 'ai'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { AlertCircle, Brain, Check, ChevronRight, RotateCcw, Search, SquarePen, X } from 'lucide-react'

import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputProvider,
  PromptInputSubmit,
  PromptInputTextarea,
  type PromptInputMessage,
} from '@/components/ai-elements/prompt-input'
import { ChatView } from '@/components/chat/views'
import { ChartKeyContext, ChatChartContext, type ChartState, type ChatChartApi } from '@/components/chat/chartContext'
import { viewOf } from '@/components/chat/viewRef'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { useHypothesisGraph, type HypothesisGraph } from '@/lib/hypotheses'

const SUGGESTIONS = [
  'What is the decisive test for H1c?',
  'How does CDKN1A respond to dose in RPE1?',
  'Compare MDM2 between the CDKN1A knockout and wild-type arms of Experiment 4.',
  'What does the literature say about adaptive response below 100 mGy?',
]

// One transport for the page's lifetime.
const transport = new DefaultChatTransport({ api: '/api/chat' })

// The model name typed in the dev-only box, kept across reloads.
const MODEL_KEY = 'lucid.chatModel'

// The conversation, kept for this browser tab so that following a chart's
// "Open in …" link and coming back does not lose it. Session storage: it ends
// with the tab, and nothing is stored on the server.
const HISTORY_KEY = 'lucid.chatHistory'

function loadHistory(): UIMessage[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(HISTORY_KEY) ?? '[]') as unknown
    return Array.isArray(saved) ? (saved as UIMessage[]) : []
  } catch {
    return []
  }
}

function saveHistory(messages: UIMessage[]) {
  try {
    if (messages.length) sessionStorage.setItem(HISTORY_KEY, JSON.stringify(messages))
    else sessionStorage.removeItem(HISTORY_KEY)
  } catch {
    // Storage full or blocked: the conversation still works, it just won't survive navigation.
  }
}

interface ChatConfig {
  model: string
  modelSelect: boolean
}

/** undefined while loading, null if the server could not say. */
function useChatConfig(): ChatConfig | null | undefined {
  const [config, setConfig] = useState<ChatConfig | null | undefined>(undefined)
  useEffect(() => {
    fetch('/api/chat/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: ChatConfig | null) => setConfig(json))
      .catch(() => setConfig(null))
  }, [])
  return config
}

type Part = UIMessage['parts'][number]
type ToolPart = Extract<Part, { toolCallId: string }>

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

/** Open and scroll to passage `n` in a sources list (components/chat/views.tsx). */
function showSource(n: string) {
  const el = document.getElementById(`source-${n}`)
  if (!el) return
  el.querySelector('details')?.setAttribute('open', '')
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

const markdownComponents: Components = {
  a: ({ node: _node, href, ...props }) => {
    // A citation such as [3], turned into a link by linkCitations.
    const cite = href?.match(/^#source-(\d+)$/)
    if (cite)
      return (
        <button type="button" onClick={() => showSource(cite[1])} className="text-primary no-underline hover:underline">
          {props.children}
        </button>
      )
    // In-app routes go through the router; everything else opens a new tab.
    return href?.startsWith('/') ? <Link to={href} {...props} /> : <a href={href} target="_blank" rel="noreferrer" {...props} />
  },
}

/** "[3]" and "[3, 5]" -> links to those passages. Leaves markdown links alone. */
function linkCitations(text: string): string {
  return text.replace(/\[(\d+(?:\s*,\s*\d+)*)\](?!\()/g, (_, nums: string) =>
    nums
      .split(',')
      .map((n) => `[\\[${n.trim()}\\]](#source-${n.trim()})`)
      .join(''),
  )
}

// Hypothesis codes as the site writes them: Aim 2, H1c (proposal), P5 (open
// problem), h8b (mechanistic). Not inside a word, a link or a path, so P53,
// gamma-H2AX and existing [links](…) are left alone.
const HYPOTHESIS_CODE = /(?<![\w[/#-])(Aim [1-3]|[Hh](?:10|[1-9])[a-e]|P(?:10|[1-9]))(?![\w\]-])/g

/** Words of a label for matching, without its "H1d · " code prefix. */
function labelWords(label: string): string {
  const i = label.indexOf(' · ')
  return (i > 0 ? label.slice(i + 3) : label).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

/** The node a code means. H1d (proposal) and h1d (mechanistic) are different
 * hypotheses, but the model sometimes capitalises a mechanistic one. When the
 * text right after the code starts that node's label ("H1d (Senescence-dominant
 * …)"), the label decides; otherwise the case does. */
function nodeIdFor(code: string, after: string, graph: HypothesisGraph): string | null {
  if (code.startsWith('Aim ')) return `aim${code.slice(4)}`
  if (code.startsWith('P')) return code.toLowerCase()
  const lower = code.toLowerCase()
  const candidates = code.startsWith('H') ? [`${lower}-p`, lower] : [lower, `${lower}-p`]
  const following = after.slice(0, 160).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const byLabel = candidates.find((id) => {
    const node = graph.byId.get(id)
    const words = node ? labelWords(node.label).split(' ').slice(0, 2).join(' ') : ''
    return words.length >= 4 && following.includes(words)
  })
  return byLabel ?? candidates.find((id) => graph.byId.has(id)) ?? null
}

/** Hypothesis codes in an answer -> links to their pages. Only codes the
 * graph knows, and never inside code or an existing link. */
function linkHypotheses(text: string, graph: HypothesisGraph | null): string {
  if (!graph) return text
  // Odd pieces are code spans, fenced blocks and markdown links: keep them.
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`|\[[^\]\n]*\]\([^)\n]*\))/)
    .map((piece, i) =>
      i % 2
        ? piece
        : piece.replace(HYPOTHESIS_CODE, (code: string, _c: string, offset: number) => {
            const id = nodeIdFor(code, piece.slice(offset + code.length), graph)
            return id ? `[${code}](/hypotheses/${id})` : code
          }),
    )
    .join('')
}

function Markdown({ text }: { text: string }) {
  const { graph } = useHypothesisGraph()
  return (
    <div className="prose prose-sm prose-neutral dark:prose-invert max-w-none">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {linkCitations(linkHypotheses(text, graph))}
      </ReactMarkdown>
    </div>
  )
}

function Thinking({ text, streaming }: { text: string; streaming: boolean }) {
  if (!text.trim()) return null
  return (
    <details className="group my-1 text-xs text-muted-foreground">
      <summary className="flex cursor-pointer list-none items-center gap-1 select-none hover:text-foreground">
        <ChevronRight className="h-3 w-3 transition-transform group-open:rotate-90" />
        <Brain className="h-3 w-3" />
        {streaming ? 'Thinking…' : 'Thinking'}
      </summary>
      <div className="mt-1 ml-4 border-l pl-3 whitespace-pre-wrap">{text.trim()}</div>
    </details>
  )
}

function str(input: unknown, key: string): string {
  const v = input && typeof input === 'object' ? (input as Record<string, unknown>)[key] : undefined
  return typeof v === 'string' ? v : ''
}

/** "Looking up CDKN1A expression…" while running, "Looked up …" when done. */
function toolLabel(name: string, input: unknown, done: boolean): string {
  const [ing, ed] = done ? ['Looked up', 'Ran'] : ['Looking up', 'Running']
  switch (name) {
    case 'search_literature':
      return done ? 'Searched the literature' : `Searching the literature for "${str(input, 'query')}"`
    case 'get_gene_expression':
      return `${ing} ${str(input, 'gene') || 'gene'} expression`
    case 'get_pathway_scores':
      return `${ing} ${str(input, 'term') || 'pathway'} scores`
    case 'get_scrna_gene':
      return `${ing} ${str(input, 'gene') || 'gene'} in the single-cell data`
    case 'get_scrna_pathway':
      return `${ing} ${str(input, 'pathway_name') || 'pathway'} in the single-cell data`
    case 'get_mutations':
      return `${ing} DNA mutation counts`
    case 'list_hypotheses':
      return done ? 'Listed the hypotheses' : 'Listing the hypotheses'
    case 'list_experiments':
      return done ? 'Listed the experiments' : 'Listing the experiments'
    case 'get_experiment':
      return `${done ? 'Read' : 'Reading'} the ${str(input, 'slug') || 'experiment'} write-up`
    case 'find_data_files':
      return done ? 'Searched the data files' : 'Searching the data files'
    case 'get_hypothesis':
      return `${ing} hypothesis ${str(input, 'id')}`.trim()
    default:
      return `${ed} ${name}`
  }
}

function ToolCall({ part, messageId }: { part: ToolPart; messageId: string }) {
  const name = getToolName(part as Parameters<typeof getToolName>[0])
  const done = part.state === 'output-available'
  const toolError =
    part.state === 'output-error'
      ? part.errorText
      : done && part.output && typeof part.output === 'object' && 'error' in part.output
        ? String((part.output as { error: unknown }).error)
        : null
  const view = done && !toolError ? viewOf(part.output) : null

  return (
    <div>
      <div
        className={cn(
          'my-1 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs',
          toolError ? 'border-amber-500/40 text-amber-700 dark:text-amber-400' : 'text-muted-foreground',
        )}
      >
        {toolError ? <X className="h-3 w-3" /> : done ? <Check className="h-3 w-3" /> : <Search className="h-3 w-3 animate-pulse" />}
        {toolLabel(name, part.input, done || !!toolError)}
        {toolError ? `: ${toolError}` : done ? '' : '…'}
      </div>
      {view && (
        <ChartKeyContext.Provider value={`${messageId}/${part.toolCallId}`}>
          <ChatView view={view} />
        </ChartKeyContext.Provider>
      )}
    </div>
  )
}

function AssistantMessage({ message, streaming }: { message: UIMessage; streaming: boolean }) {
  return (
    <div className="space-y-1">
      {message.parts.map((part, i) => {
        if (part.type === 'text') return <Markdown key={i} text={part.text} />
        if (part.type === 'reasoning') return <Thinking key={i} text={part.text} streaming={streaming && part.state === 'streaming'} />
        if (isToolUIPart(part)) return <ToolCall key={part.toolCallId} part={part as ToolPart} messageId={message.id} />
        return null
      })}
    </div>
  )
}

function UserMessage({ message }: { message: UIMessage }) {
  const text = message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl bg-muted px-4 py-2 text-sm whitespace-pre-wrap">{text}</div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

/** Set as router state by in-app links that should ask their question at once
 * ("Ask about this", the home prompt). A bare /chat?q= link from elsewhere only
 * fills in the box: a link must not spend a model turn by being opened. */
export interface ChatLinkState {
  autoSend?: boolean
}

function autoSendRequested(state: unknown): boolean {
  return !!state && typeof state === 'object' && (state as ChatLinkState).autoSend === true
}

/** The server answers refusals (rate limit, too long, log in) as JSON
 * {detail}; the transport passes the body through as the error message. */
function errorText(error: Error): string {
  // A proxy in front (Cloudflare, Vite) answers outages with an HTML page.
  if (/^\s*<(!doctype|html)/i.test(error.message)) {
    return 'The site could not be reached. Try again in a moment.'
  }
  try {
    const parsed = JSON.parse(error.message) as { detail?: unknown }
    if (typeof parsed.detail === 'string') return parsed.detail
  } catch {
    // not JSON: use the message as it is
  }
  return error.message || 'Something went wrong.'
}

export default function ChatPage() {
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const draft = autoSendRequested(location.state) ? '' : (searchParams.get('q') ?? '')
  return (
    <PromptInputProvider initialInput={draft}>
      <ChatConversation />
    </PromptInputProvider>
  )
}

function ChatConversation() {
  const location = useLocation()
  const [initialMessages] = useState(loadHistory)
  const { messages, setMessages, sendMessage, status, error, regenerate, stop, clearError } = useChat({
    transport,
    messages: initialMessages,
  })
  const busy = status === 'submitted' || status === 'streaming'

  // Save once a turn settles, not on every streamed chunk.
  useEffect(() => {
    if (!busy) saveHistory(messages)
  }, [messages, busy])

  const newChat = () => {
    stop()
    clearError()
    setMessages([])
    saveHistory([])
  }

  // Dev only: another model for the next requests. Empty means the server's default.
  const chatConfig = useChatConfig()
  const [modelName, setModelName] = useState(() => localStorage.getItem(MODEL_KEY) ?? '')
  const changeModel = (name: string) => {
    setModelName(name)
    if (name.trim()) localStorage.setItem(MODEL_KEY, name.trim())
    else localStorage.removeItem(MODEL_KEY)
  }
  const picked = chatConfig?.modelSelect ? modelName.trim() : ''
  const requestOptions = picked ? { headers: { 'X-Chat-Model': picked } } : undefined

  /** Send a question. Returns false when nothing was sent. */
  // What each chart in the conversation shows (study picked, bar selected),
  // keyed `${messageId}/${toolCallId}`. Sent with the next question so the
  // model knows what the reader is looking at (CHART_INTERACTION_PLAN.md, C).
  const chartStates = useRef(new Map<string, ChartState>())

  // The charts of the most recent answer that has any: an answer that is
  // text only (a reply to "Ask about this") leaves the charts above it as
  // the ones the reader means by "this".
  const chartsInView = (): ChartState[] => {
    for (const m of [...messages].reverse()) {
      if (m.role !== 'assistant') continue
      const states = [...chartStates.current.entries()].filter(([key]) => key.startsWith(`${m.id}/`)).map(([, state]) => state)
      if (states.length) return states.slice(-5)
    }
    return []
  }
  const withCharts = () => {
    const charts = chartsInView()
    return charts.length ? { ...requestOptions, body: { charts } } : requestOptions
  }

  const send = (text: string): boolean => {
    const t = text.trim()
    // One turn at a time: Enter while an answer streams must not start another.
    if (!t || busy) return false
    pinned.current = true // a new question: follow its answer
    void sendMessage({ text: t }, withCharts())
    return true
  }

  // Charts call ask() from their "Ask about this" button; it always reaches
  // the latest send (which sees the current busy state and messages).
  const sendRef = useRef(send)
  sendRef.current = send
  const chartApi = useMemo<ChatChartApi>(
    () => ({
      ask: (text) => void sendRef.current(text),
      report: (key, state) => {
        if (state) chartStates.current.set(key, state)
        else chartStates.current.delete(key)
      },
    }),
    [],
  )

  // "Ask about this" on hypothesis pages and the home prompt link here with ?q=
  // and router state {autoSend: true}. Send it once, then drop it from the URL
  // so a reload does not resend it. Without that state (a link from outside the
  // site), ChatPage has put q in the box for the reader to send or not.
  // The send waits a tick: React's StrictMode (dev) mounts, unmounts and remounts
  // the page, and useChat stops its request on unmount, which would abort a send
  // made during the first mount. The cleanup cancels that first, pending send.
  const [searchParams, setSearchParams] = useSearchParams()
  const sentQ = useRef<string | null>(null)
  useEffect(() => {
    const q = searchParams.get('q')
    if (!q || sentQ.current === q) return
    // Wait for the chat config: a question sent before it loads would skip
    // the model picked in the dev Model box.
    if (chatConfig === undefined) return
    const autoSend = autoSendRequested(location.state)
    const timer = setTimeout(() => {
      sentQ.current = q
      if (autoSend) send(q)
      setSearchParams(
        (p) => {
          p.delete('q')
          return p
        },
        { replace: true },
      )
    }, 0)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, chatConfig])

  // Follow the conversation as it grows: keep the page scrolled to the bottom
  // while the answer streams in, unless the reader has scrolled up to read.
  // Scrolling to the page bottom, not to the last message, keeps the newest
  // lines clear of the sticky input box. Instant scrolls: smooth ones restart
  // on every streamed chunk and judder.
  const mainRef = useRef<HTMLElement>(null)
  const pinned = useRef(true)
  const toBottom = () => window.scrollTo({ top: document.documentElement.scrollHeight })
  useEffect(() => {
    const onScroll = () => {
      const el = document.documentElement
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  // A conversation restored on arrival (back from "Open in …") grows for a
  // moment as its charts load: follow it to the bottom for that moment too.
  const [settling, setSettling] = useState(() => initialMessages.length > 0)
  useEffect(() => {
    if (!settling) return
    const timer = setTimeout(() => setSettling(false), 3000)
    return () => clearTimeout(timer)
  }, [settling])
  useEffect(() => {
    const el = mainRef.current
    if (!el || !(busy || settling)) return
    const observer = new ResizeObserver(() => {
      if (pinned.current) toBottom()
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [busy, settling])
  useEffect(() => {
    if (pinned.current) toBottom()
  }, [messages.length, status])

  // PromptInput empties the box after a submit unless the handler throws, so
  // throw when the question was not sent: text typed while an answer streams
  // stays in the box to send once it finishes.
  const handleSubmit = (m: PromptInputMessage) => {
    if (!send(m.text)) throw new Error('not sent')
  }

  return (
    <ChatChartContext.Provider value={chartApi}>
    <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-3xl flex-col px-4">
      <main ref={mainRef} className="flex-1 space-y-6 py-8">
        {messages.length === 0 ? (
          <div className="pt-10 text-center">
            <h1 className="text-2xl font-semibold tracking-tight">Ask the LUCID assistant</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              It searches the literature, reads the experiment write-ups, and looks up the hypotheses, RNA-seq and mutation data, and shows what it used.
            </p>
            <div className="mx-auto mt-8 grid max-w-2xl gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s)}
                  className="rounded-lg border p-3 text-left text-sm hover:border-foreground/30 hover:bg-muted/50"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={newChat}
              className="flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <SquarePen className="h-3.5 w-3.5" /> New chat
            </button>
          </div>
          {messages.map((m, i) =>
            m.role === 'user' ? (
              <UserMessage key={m.id} message={m} />
            ) : (
              <AssistantMessage key={m.id} message={m} streaming={busy && i === messages.length - 1} />
            ),
          )}
          </>
        )}

        {status === 'submitted' && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner /> Thinking…
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">{errorText(error)}</div>
            <button
              type="button"
              onClick={() => {
                clearError()
                void regenerate(withCharts())
              }}
              className="flex items-center gap-1 rounded border border-destructive/40 px-2 py-0.5 text-xs hover:bg-destructive/10"
            >
              <RotateCcw className="h-3 w-3" /> Retry
            </button>
          </div>
        )}
      </main>

      <div className="sticky bottom-0 bg-background pt-2 pb-4">
        {chatConfig?.modelSelect && (
          <label className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
            <span className="rounded border border-amber-500/40 px-1.5 py-0.5 text-amber-700 dark:text-amber-400">dev</span>
            Model
            <input
              value={modelName}
              onChange={(e) => changeModel(e.target.value)}
              placeholder={chatConfig.model}
              spellCheck={false}
              className="w-72 rounded border bg-background px-2 py-1 font-mono text-xs text-foreground placeholder:text-muted-foreground/70"
            />
            {picked && picked !== chatConfig.model && (
              <button type="button" onClick={() => changeModel('')} className="hover:text-foreground hover:underline">
                Use default
              </button>
            )}
          </label>
        )}
        <PromptInput onSubmit={handleSubmit}>
          <PromptInputBody>
            <PromptInputTextarea placeholder="Ask about the hypotheses or the data…" />
          </PromptInputBody>
          <PromptInputFooter className="justify-between">
            <span className="text-xs text-muted-foreground">
              Answers come from the site's data and can be wrong; check the charts.
            </span>
            <PromptInputSubmit status={status === 'error' ? 'ready' : status} onStop={stop} />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </div>
    </ChatChartContext.Provider>
  )
}

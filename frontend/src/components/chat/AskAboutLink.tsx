import { Link } from 'react-router-dom'
import { MessageSquare } from 'lucide-react'
import type { ChatLinkState } from '@/pages/ChatPage'
import { cn } from '@/lib/utils'

/** "Ask about this": opens the chat and asks `question` at once. The chat keeps
 * any conversation already open in this tab, so the question can build on it. */
export default function AskAboutLink({ question, className }: { question: string; className?: string }) {
  const state: ChatLinkState = { autoSend: true }
  return (
    <Link
      to={`/chat?q=${encodeURIComponent(question)}`}
      state={state}
      title={question}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground',
        className,
      )}
    >
      <MessageSquare className="h-3.5 w-3.5" /> Ask about this
    </Link>
  )
}

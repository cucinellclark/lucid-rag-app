import { useState, useRef, useEffect, useCallback } from 'react'
import { searchGenes } from '@/lib/api'

interface Props {
  onSelect: (gene: string) => void
  onSubmit: () => void
  value: string
  onChange: (value: string) => void
  search?: (query: string, limit: number, signal?: AbortSignal) => Promise<string[]>
  normalize?: (value: string) => string
  placeholder?: string
}

async function searchGeneNames(query: string, limit: number, signal?: AbortSignal): Promise<string[]> {
  const data = await searchGenes(query, limit, signal)
  return data.genes
}

export default function GeneSearch({
  onSelect,
  onSubmit,
  value,
  onChange,
  search = searchGeneNames,
  normalize = (next) => next.toUpperCase(),
  placeholder = 'Search for a gene (e.g., VIM, TP53, CDKN1A)',
}: Props) {
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [showDropdown, setShowDropdown] = useState(false)
  const [highlightIndex, setHighlightIndex] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const doSearch = useCallback((query: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    if (abortRef.current) abortRef.current.abort()

    if (query.length < 1) {
      setSuggestions([])
      setShowDropdown(false)
      return
    }

    debounceRef.current = setTimeout(async () => {
      const controller = new AbortController()
      abortRef.current = controller
      try {
        const names = await search(query, 15, controller.signal)
        setSuggestions(names)
        setShowDropdown(names.length > 0)
        setHighlightIndex(-1)
      } catch (err: unknown) {
        if (err instanceof Error && err.name !== 'AbortError') {
          setSuggestions([])
          setShowDropdown(false)
        }
      }
    }, 200)
  }, [search])

  // Cancel a pending lookup too: one that lands after a submit would reopen
  // the list over the results.
  const closeSuggestions = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    abortRef.current?.abort()
    setShowDropdown(false)
    setSuggestions([])
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = normalize(e.target.value)
    onChange(val)
    doSearch(val)
  }

  const selectGene = (gene: string) => {
    onChange(gene)
    onSelect(gene)
    closeSuggestions()
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showDropdown) {
      if (e.key === 'Enter' && value) {
        closeSuggestions()
        onSubmit()
      }
      return
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlightIndex((prev) => Math.min(prev + 1, suggestions.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlightIndex((prev) => Math.max(prev - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (highlightIndex >= 0 && highlightIndex < suggestions.length) {
        selectGene(suggestions[highlightIndex])
      } else if (value) {
        closeSuggestions()
        onSubmit()
      }
    } else if (e.key === 'Escape') {
      setShowDropdown(false)
    }
  }

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        inputRef.current &&
        !inputRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  return (
    <div className="relative flex-1 min-w-[200px]">
      <div className="flex gap-2">
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onFocus={() => suggestions.length > 0 && setShowDropdown(true)}
          placeholder={placeholder}
          className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm
                     ring-offset-background placeholder:text-muted-foreground
                     focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
        />
        <button
          onClick={onSubmit}
          disabled={!value}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground
                     hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed
                     transition-colors"
        >
          Plot
        </button>
      </div>

      {showDropdown && suggestions.length > 0 && (
        <div
          ref={dropdownRef}
          className="absolute z-50 mt-1 w-full max-h-60 overflow-auto rounded-md border
                     border-input bg-popover shadow-lg"
        >
          {suggestions.map((gene, i) => (
            <button
              key={gene}
              onClick={() => selectGene(gene)}
              className={`w-full text-left px-3 py-2 text-sm hover:bg-accent
                         hover:text-accent-foreground cursor-pointer
                         ${i === highlightIndex ? 'bg-accent text-accent-foreground' : ''}`}
            >
              {gene}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

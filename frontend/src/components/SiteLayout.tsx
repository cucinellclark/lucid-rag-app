import { useEffect } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

/** Data explorers, grouped under the Data menu. */
const DATA_TOOLS = [
  { label: 'Gene Explorer', to: '/expression', hint: 'Bulk RNA-seq by gene or pathway' },
  { label: 'Single Cell', to: '/single-cell', hint: 'RPE1 Exp 4 scRNA-seq, week 9' },
  { label: 'DNA Mutations', to: '/mutations', hint: 'RPE1 SNP and indel counts' },
  { label: 'Cell Painting', to: '/cellpainting', hint: 'H2AX and 53BP1 nuclei' },
]

const NAV = [
  { label: 'Chat', to: '/chat' },
  { label: 'Hypotheses', to: '/hypotheses' },
  { label: 'Experiments', to: '/experiments' },
]

/** Browser-tab titles by path prefix, most specific first. */
const TITLES: [prefix: string, title: string][] = [
  ['/chat', 'Chat'],
  ['/hypotheses', 'Hypotheses'],
  ['/experiments', 'Experiments'],
  ['/expression', 'Gene Explorer'],
  ['/single-cell', 'Single Cell'],
  ['/mutations', 'DNA Mutations'],
  ['/cellpainting/53bp1', '53BP1 Classification'],
  ['/cellpainting', 'Cell Painting'],
  ['/files', 'Files'],
  ['/library', 'Library'],
]

function pageTitle(pathname: string): string {
  if (pathname === '/') return 'LDKB · LUCID Knowledge Base'
  const hit = TITLES.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`))
  return hit ? `${hit[1]} · LDKB` : 'Page not found · LDKB'
}

const linkClass = (active: boolean) =>
  cn(
    'rounded-md px-3 py-1.5 text-sm transition-colors',
    active ? 'bg-muted text-foreground font-medium' : 'text-muted-foreground hover:text-foreground',
  )

export default function SiteLayout() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const dataActive = DATA_TOOLS.some((t) => pathname.startsWith(t.to))

  useEffect(() => {
    document.title = pageTitle(pathname)
  }, [pathname])

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
        <nav className="mx-auto flex h-12 max-w-[88rem] items-center gap-1 px-4">
          <NavLink to="/" className="mr-3 flex items-center gap-2 text-sm font-semibold">
            <img src="/ldkb_network.png?v=1" alt="" className="h-6 w-6" />
            LDKB
          </NavLink>
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => linkClass(isActive)}>
              {item.label}
            </NavLink>
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger className={cn(linkClass(dataActive), 'flex items-center gap-1')}>
              Data <ChevronDown className="h-3.5 w-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-64">
              {DATA_TOOLS.map((t) => (
                <DropdownMenuItem key={t.to} onClick={() => navigate(t.to)} className="flex flex-col items-start gap-0">
                  <span className="text-sm">{t.label}</span>
                  <span className="text-xs text-muted-foreground">{t.hint}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <NavLink to="/files" className={({ isActive }) => linkClass(isActive)}>
            Files
          </NavLink>
          <NavLink to="/library" className={({ isActive }) => linkClass(isActive)}>
            Library
          </NavLink>
        </nav>
      </header>
      <Outlet />
    </div>
  )
}

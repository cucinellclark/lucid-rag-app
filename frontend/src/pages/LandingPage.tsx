import { Link } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { FileText, Search } from 'lucide-react'
import { useConfig } from '@/hooks/useConfig'

export default function LandingPage() {
  const config = useConfig()
  const ragEnabled = config?.ragEnabled ?? true

  const ragCard = (
    <Card className={`h-full transition-all ${ragEnabled ? 'hover:shadow-lg hover:border-primary/50 cursor-pointer' : 'opacity-60 cursor-default'}`}>
      <CardHeader className="text-center pb-4">
        <div className={`mx-auto mb-4 p-4 rounded-full bg-primary/10 w-fit ${ragEnabled ? 'group-hover:bg-primary/20' : ''} transition-colors`}>
          <Search className="h-12 w-12 text-primary" />
        </div>
        <CardTitle className="text-2xl">
          LUCID RAG
          {!ragEnabled && (
            <Badge variant="secondary" className="ml-2 align-middle text-xs">
              Coming Soon
            </Badge>
          )}
        </CardTitle>
        <CardDescription className="text-base">
          AI-powered search and question answering
        </CardDescription>
      </CardHeader>
      <CardContent className="text-center">
        <p className="text-sm text-muted-foreground">
          Search the knowledge base with intelligent retrieval
        </p>
      </CardContent>
    </Card>
  )

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-b from-background to-muted/20 p-4">
      <div className="w-full max-w-4xl space-y-8">
        {/* Header */}
        <div className="text-center space-y-2">
          <h1 className="text-6xl font-bold tracking-tight">LDKB</h1>
          <p className="text-xl text-muted-foreground">LUCID Knowledge Base</p>
        </div>

        {/* Navigation Cards */}
        <div className="grid md:grid-cols-2 gap-6 mt-12">
          {/* Documents Card */}
          <Link to="/library" className="group">
            <Card className="h-full transition-all hover:shadow-lg hover:border-primary/50 cursor-pointer">
              <CardHeader className="text-center pb-4">
                <div className="mx-auto mb-4 p-4 rounded-full bg-primary/10 w-fit group-hover:bg-primary/20 transition-colors">
                  <FileText className="h-12 w-12 text-primary" />
                </div>
                <CardTitle className="text-2xl">LUCID Library</CardTitle>
                <CardDescription className="text-base">
                  Browse scientific papers, program reports, and open problems
                </CardDescription>
              </CardHeader>
              <CardContent className="text-center">
                <p className="text-sm text-muted-foreground">
                  Access organized documentation and research materials
                </p>
              </CardContent>
            </Card>
          </Link>

          {/* RAG Card */}
          {ragEnabled ? (
            <Link to="/rag" className="group">
              {ragCard}
            </Link>
          ) : (
            <div>{ragCard}</div>
          )}
        </div>

        {/* Footer */}
        <div className="text-center text-sm text-muted-foreground pt-8">
          <p>Select an option above to get started</p>
        </div>
      </div>
    </div>
  )
}

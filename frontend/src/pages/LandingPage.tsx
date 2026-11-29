import { Link } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { FileText, Search, Network, BarChart3, ScatterChart, Dna, Microscope, FlaskConical } from 'lucide-react'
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
    <div className="min-h-screen flex flex-col items-center bg-gradient-to-b from-background to-muted/20 pt-2 px-4 pb-4">
      <div className="w-full max-w-4xl space-y-2">
        {/* Header */}
        <div className="flex justify-center">
          <img src="/ldkb.png?v=2" alt="LDKB — LUCID Knowledge Base" className="h-80" />
        </div>

        {/* Navigation Cards */}
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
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

          {/* Open Problems Graph Card */}
          <a href="/graph" className="group">
            <Card className="h-full transition-all hover:shadow-lg hover:border-primary/50 cursor-pointer">
              <CardHeader className="text-center pb-4">
                <div className="mx-auto mb-4 p-4 rounded-full bg-primary/10 w-fit group-hover:bg-primary/20 transition-colors">
                  <Network className="h-12 w-12 text-primary" />
                </div>
                <CardTitle className="text-2xl">Open Problems Graph</CardTitle>
                <CardDescription className="text-base">
                  Interactive knowledge graph of ten open problems in low-dose radiation biology
                </CardDescription>
              </CardHeader>
              <CardContent className="text-center">
                <p className="text-sm text-muted-foreground">
                  Explore hypotheses, approaches, datasets, and LUCID Aims
                </p>
              </CardContent>
            </Card>
          </a>

          {/* Experiments Card */}
          <Link to="/experiments" className="group">
            <Card className="h-full transition-all hover:shadow-lg hover:border-primary/50 cursor-pointer">
              <CardHeader className="text-center pb-4">
                <div className="mx-auto mb-4 p-4 rounded-full bg-primary/10 w-fit group-hover:bg-primary/20 transition-colors">
                  <FlaskConical className="h-12 w-12 text-primary" />
                </div>
                <CardTitle className="text-2xl">Experiments</CardTitle>
                <CardDescription className="text-base">
                  Write-ups of each experiment and the analyses that join them
                </CardDescription>
              </CardHeader>
              <CardContent className="text-center">
                <p className="text-sm text-muted-foreground">
                  RPE1 experiments 1–4 and Recovery, plus HUVEC and Fibroblast
                </p>
              </CardContent>
            </Card>
          </Link>

          {/* Gene Explorer Card */}
          <Link to="/expression" className="group">
            <Card className="h-full transition-all hover:shadow-lg hover:border-primary/50 cursor-pointer">
              <CardHeader className="text-center pb-4">
                <div className="mx-auto mb-4 p-4 rounded-full bg-primary/10 w-fit group-hover:bg-primary/20 transition-colors">
                  <BarChart3 className="h-12 w-12 text-primary" />
                </div>
                <CardTitle className="text-2xl">Gene Explorer</CardTitle>
                <CardDescription className="text-base">
                  Plot differential expression for any gene across studies
                </CardDescription>
              </CardHeader>
              <CardContent className="text-center">
                <p className="text-sm text-muted-foreground">
                  Search genes, compare timepoints, and export statistics
                </p>
              </CardContent>
            </Card>
          </Link>

          {/* Single-cell Card */}
          <Link to="/single-cell" className="group">
            <Card className="h-full transition-all hover:shadow-lg hover:border-primary/50 cursor-pointer">
              <CardHeader className="text-center pb-4">
                <div className="mx-auto mb-4 p-4 rounded-full bg-primary/10 w-fit group-hover:bg-primary/20 transition-colors">
                  <ScatterChart className="h-12 w-12 text-primary" />
                </div>
                <CardTitle className="text-2xl">Single Cell</CardTitle>
                <CardDescription className="text-base">
                  RPE1 Experiment 4 PARSE 3′ scRNA-seq, week 9, KO versus WT
                </CardDescription>
              </CardHeader>
              <CardContent className="text-center">
                <p className="text-sm text-muted-foreground">
                  Search genes and pathways across dose and cell-cycle phase
                </p>
              </CardContent>
            </Card>
          </Link>

          {/* DNA mutations Card */}
          <Link to="/mutations" className="group">
            <Card className="h-full transition-all hover:shadow-lg hover:border-primary/50 cursor-pointer">
              <CardHeader className="text-center pb-4">
                <div className="mx-auto mb-4 p-4 rounded-full bg-primary/10 w-fit group-hover:bg-primary/20 transition-colors">
                  <Dna className="h-12 w-12 text-primary" />
                </div>
                <CardTitle className="text-2xl">DNA Mutations</CardTitle>
                <CardDescription className="text-base">
                  Four-experiment RPE1 mutation counts by week
                </CardDescription>
              </CardHeader>
              <CardContent className="text-center">
                <p className="text-sm text-muted-foreground">
                  SNP and indel bars for experiments 1–4, with the library table
                </p>
              </CardContent>
            </Card>
          </Link>

          {/* Cell Painting Card */}
          <Link to="/cellpainting" className="group">
            <Card className="h-full transition-all hover:shadow-lg hover:border-primary/50 cursor-pointer">
              <CardHeader className="text-center pb-4">
                <div className="mx-auto mb-4 p-4 rounded-full bg-primary/10 w-fit group-hover:bg-primary/20 transition-colors">
                  <Microscope className="h-12 w-12 text-primary" />
                </div>
                <CardTitle className="text-2xl">Cell Painting</CardTitle>
                <CardDescription className="text-base">
                  Label H2AX nuclei as pan-nuclear or punctate
                </CardDescription>
              </CardHeader>
              <CardContent className="text-center">
                <p className="text-sm text-muted-foreground">
                  September 2026 RPE-1 dose plates, plate 3 H2AX and 53BP1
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
        <div className="text-center text-sm text-muted-foreground pt-4">
          <p>Select an option above to get started</p>
        </div>
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Home, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DocumentCard } from '@/components/DocumentCard'
import { DocumentViewer } from '@/components/DocumentViewer'
import { fetchDocumentsCatalog, type Document, type DocumentsCatalog } from '@/lib/api'

export default function DocumentsPage() {
  const [catalog, setCatalog] = useState<DocumentsCatalog | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedDocument, setSelectedDocument] = useState<Document | null>(null)
  const [viewerOpen, setViewerOpen] = useState(false)

  useEffect(() => {
    const ac = new AbortController()
    
    fetchDocumentsCatalog(ac.signal)
      .then((data) => {
        setCatalog(data)
        setLoading(false)
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setError(err.message)
          setLoading(false)
        }
      })

    return () => ac.abort()
  }, [])

  const handleViewDocument = (doc: Document) => {
    setSelectedDocument(doc)
    setViewerOpen(true)
  }

  const handleCloseViewer = () => {
    setViewerOpen(false)
    setSelectedDocument(null)
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-2">
          <FileText className="h-12 w-12 mx-auto text-muted-foreground animate-pulse" />
          <p className="text-muted-foreground">Loading documents...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="text-center space-y-4 max-w-md">
          <div className="text-destructive text-sm">
            Failed to load documents: {error}
          </div>
          <Link to="/">
            <Button variant="outline">
              <Home className="h-4 w-4 mr-2" />
              Back to Home
            </Button>
          </Link>
        </div>
      </div>
    )
  }

  if (!catalog || catalog.categories.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">No documents available.</p>
          <Link to="/">
            <Button variant="outline">
              <Home className="h-4 w-4 mr-2" />
              Back to Home
            </Button>
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 sticky top-0 z-10">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">LUCID Library</h1>
              <p className="text-sm text-muted-foreground">
                Browse scientific papers, reports, and documentation
              </p>
            </div>
            <Link to="/">
              <Button variant="ghost" size="icon">
                <Home className="h-5 w-5" />
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Content */}
      <div className="container mx-auto px-4 py-8">
        <Tabs defaultValue={catalog.categories[0]?.id} className="w-full">
          <TabsList className="grid w-full grid-cols-3 mb-8">
            {catalog.categories.map((category) => (
              <TabsTrigger key={category.id} value={category.id}>
                {category.name}
                <span className="ml-2 text-xs text-muted-foreground">
                  ({category.documents.length})
                </span>
              </TabsTrigger>
            ))}
          </TabsList>

          {catalog.categories.map((category) => (
            <TabsContent key={category.id} value={category.id} className="space-y-4">
              <div className="mb-4">
                <h2 className="text-lg font-semibold">{category.name}</h2>
                <p className="text-sm text-muted-foreground">{category.description}</p>
              </div>

              {category.documents.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No documents in this category.
                </p>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {category.documents.map((doc) => (
                    <DocumentCard
                      key={doc.id}
                      document={doc}
                      onView={handleViewDocument}
                    />
                  ))}
                </div>
              )}
            </TabsContent>
          ))}
        </Tabs>
      </div>

      {/* Document Viewer Modal */}
      <DocumentViewer
        document={selectedDocument}
        open={viewerOpen}
        onClose={handleCloseViewer}
      />
    </div>
  )
}

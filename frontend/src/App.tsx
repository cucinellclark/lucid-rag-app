import type { ReactNode } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import LandingPage from '@/pages/LandingPage'
import DocumentsPage from '@/pages/DocumentsPage'
import ChatPage from '@/pages/ChatPage'
import GeneExplorerPage from '@/pages/GeneExplorerPage'
import SingleCellPage from '@/pages/SingleCellPage'
import DnaMutationsPage from '@/pages/DnaMutationsPage'
import CellPaintingPage from '@/pages/CellPaintingPage'
import CellPaintingClassifyPage from '@/pages/CellPaintingClassifyPage'
import ExperimentsPage from '@/pages/ExperimentsPage'
import ExperimentPostPage from '@/pages/ExperimentPostPage'
import HypothesesPage from '@/pages/HypothesesPage'
import HypothesisDetailPage from '@/pages/HypothesisDetailPage'
import FilesPage from '@/pages/FilesPage'
import FilesHomePage from '@/pages/files/FilesHomePage'
import ExperimentPage from '@/pages/files/ExperimentPage'
import PlatePage from '@/pages/files/PlatePage'
import LoginPage from '@/pages/LoginPage'
import NotFoundPage from '@/pages/NotFoundPage'
import SiteLayout from '@/components/SiteLayout'
import { useAuth } from '@/hooks/useAuth'

/** /rag was the retrieval page that /chat replaced. Keep old links, and ?q=, working. */
function RagRedirect() {
  const { search } = useLocation()
  return <Navigate to={`/chat${search}`} replace />
}

/** /files/<path> was the folder browser before the catalog pages; it now lives at /files/browse. */
function FilesLegacyRedirect() {
  const { pathname, search } = useLocation()
  return <Navigate to={`/files/browse${pathname.slice('/files'.length)}${search}`} replace />
}

export default function App() {
  const { isAuthenticated, mode, login } = useAuth()

  // Wait for the server to say what the login protects.
  if (mode === null) {
    return null
  }

  if (mode === 'all' && !isAuthenticated) {
    return <LoginPage onLogin={login} />
  }

  // AUTH_MODE=writes: browsing stays open, but the pages that send changes or
  // run the chat model ask for the password first. The server enforces it.
  const needsLogin = (page: ReactNode) =>
    mode === 'writes' && !isAuthenticated ? <LoginPage onLogin={login} /> : page

  return (
    <Routes>
      <Route element={<SiteLayout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/hypotheses" element={<HypothesesPage />} />
        <Route path="/hypotheses/:id" element={<HypothesisDetailPage />} />
        <Route path="/library" element={<DocumentsPage />} />
        <Route path="/rag" element={<RagRedirect />} />
        <Route path="/chat" element={needsLogin(<ChatPage />)} />
        <Route path="/experiments" element={<ExperimentsPage />} />
        <Route path="/experiments/:slug" element={<ExperimentPostPage />} />
        <Route path="/experiments/:slug/:page" element={<ExperimentPostPage />} />
        <Route path="/expression" element={<GeneExplorerPage />} />
        <Route path="/single-cell" element={<SingleCellPage />} />
        <Route path="/mutations" element={<DnaMutationsPage />} />
        <Route path="/cellpainting" element={<CellPaintingPage />} />
        <Route path="/cellpainting/53bp1" element={needsLogin(<CellPaintingClassifyPage />)} />
        <Route path="/files" element={<FilesHomePage />} />
        <Route path="/files/browse/*" element={<FilesPage />} />
        <Route path="/files/e/:id" element={<ExperimentPage />} />
        <Route path="/files/p/*" element={<PlatePage />} />
        <Route path="/files/*" element={<FilesLegacyRedirect />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

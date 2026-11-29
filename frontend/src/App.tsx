import { Routes, Route } from 'react-router-dom'
import LandingPage from '@/pages/LandingPage'
import DocumentsPage from '@/pages/DocumentsPage'
import RagPage from '@/pages/RagPage'
import GeneExplorerPage from '@/pages/GeneExplorerPage'
import SingleCellPage from '@/pages/SingleCellPage'
import DnaMutationsPage from '@/pages/DnaMutationsPage'
import CellPaintingPage from '@/pages/CellPaintingPage'
import CellPaintingClassifyPage from '@/pages/CellPaintingClassifyPage'
import ExperimentsPage from '@/pages/ExperimentsPage'
import ExperimentPostPage from '@/pages/ExperimentPostPage'
import LoginPage from '@/pages/LoginPage'
import { useAuth } from '@/hooks/useAuth'

export default function App() {
  const { isAuthenticated, authEnabled, login } = useAuth()

  // Wait for config to load before rendering
  if (authEnabled === null) {
    return null
  }

  if (authEnabled && !isAuthenticated) {
    return <LoginPage onLogin={login} />
  }

  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/library" element={<DocumentsPage />} />
      <Route path="/rag" element={<RagPage />} />
      <Route path="/experiments" element={<ExperimentsPage />} />
      <Route path="/experiments/:slug" element={<ExperimentPostPage />} />
      <Route path="/experiments/:slug/:page" element={<ExperimentPostPage />} />
      <Route path="/expression" element={<GeneExplorerPage />} />
      <Route path="/single-cell" element={<SingleCellPage />} />
      <Route path="/mutations" element={<DnaMutationsPage />} />
      <Route path="/cellpainting" element={<CellPaintingPage />} />
      <Route path="/cellpainting/53bp1" element={<CellPaintingClassifyPage />} />
    </Routes>
  )
}

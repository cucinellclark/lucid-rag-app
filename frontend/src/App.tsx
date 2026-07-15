import { Routes, Route } from 'react-router-dom'
import LandingPage from '@/pages/LandingPage'
import DocumentsPage from '@/pages/DocumentsPage'
import RagPage from '@/pages/RagPage'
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
    </Routes>
  )
}

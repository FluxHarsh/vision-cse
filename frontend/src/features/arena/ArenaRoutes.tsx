import { Navigate, Route, Routes } from 'react-router-dom'
import { ArenaLoader } from './components/ArenaLoader'
import { ArenaAuthProvider } from './context/ArenaAuthContext'
import { ArenaThemeProvider } from './context/ArenaThemeContext'
import ArenaAssessmentRoomPage from './pages/ArenaAssessmentRoomPage'
import ArenaAssessmentsPage from './pages/ArenaAssessmentsPage'
import ArenaContestPage from './pages/ArenaContestPage'
import ArenaLeaderboardPage from './pages/ArenaLeaderboardPage'
import ArenaLobbyPage from './pages/ArenaLobbyPage'
import ArenaLoginPage from './pages/ArenaLoginPage'
import ArenaProfilePage from './pages/ArenaProfilePage'
import ArenaWorkspacePage from './pages/ArenaWorkspacePage'
import ArenaAdminAssessmentsPage from './pages/admin/ArenaAdminAssessmentsPage'
import ArenaAdminContestsPage from './pages/admin/ArenaAdminContestsPage'
import ArenaAdminIntegrityPage from './pages/admin/ArenaAdminIntegrityPage'
import ArenaAdminLayout from './pages/admin/ArenaAdminLayout'
import ArenaAdminOverviewPage from './pages/admin/ArenaAdminOverviewPage'
import ArenaAdminProblemsPage from './pages/admin/ArenaAdminProblemsPage'
import './styles/arena.css'

export default function ArenaRoutes() {
  return (
    <ArenaThemeProvider>
      <ArenaAuthProvider>
        <ArenaLoader />
        <Routes>
          <Route index element={<ArenaLobbyPage />} />
          <Route path="login" element={<ArenaLoginPage />} />
          <Route path="profile" element={<ArenaProfilePage />} />
          <Route path="assessments" element={<ArenaAssessmentsPage />} />
          <Route path="assessments/:assessmentId" element={<ArenaAssessmentRoomPage />} />
          <Route path="contests/:contestId" element={<ArenaContestPage />} />
          <Route path="contests/:contestId/leaderboard" element={<ArenaLeaderboardPage />} />
          <Route path="contests/:contestId/problems/:label" element={<ArenaWorkspacePage />} />

          <Route path="admin" element={<ArenaAdminLayout />}>
            <Route index element={<ArenaAdminOverviewPage />} />
            <Route path="contests" element={<ArenaAdminContestsPage />} />
            <Route path="problems" element={<ArenaAdminProblemsPage />} />
            <Route path="assessments" element={<ArenaAdminAssessmentsPage />} />
            <Route path="integrity" element={<ArenaAdminIntegrityPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/arena" replace />} />
        </Routes>
      </ArenaAuthProvider>
    </ArenaThemeProvider>
  )
}

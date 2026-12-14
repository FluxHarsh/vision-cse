import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import RecruitmentPage from '../features/recruitment/pages/RecruitmentPage'
import AdminLoginPage from '../features/recruitment/pages/AdminLoginPage'
import AdminDashboardPage from '../features/recruitment/pages/AdminDashboardPage'

function HomePage() {
  return <main className="home-page"><p className="eyebrow">VISION CSE · MANIT BHOPAL</p><h1>Hello world</h1><p>Your existing home page is preserved.</p><Link className="text-link" to="/recruitment">Open recruitment preview ↗</Link></main>
}
export default function AppRoutes() {
  return <BrowserRouter><Routes>
    <Route path="/" element={<HomePage />} />
    <Route path="/recruitment" element={<RecruitmentPage />} />
    <Route path="/recruitment/admin/login" element={<AdminLoginPage />} />
    <Route path="/recruitment/admin" element={<AdminDashboardPage />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></BrowserRouter>
}

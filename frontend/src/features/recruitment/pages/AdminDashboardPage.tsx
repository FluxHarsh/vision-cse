import { Navigate } from 'react-router-dom'

export default function AdminDashboardPage() {
  // Keep student records unavailable until authentication is implemented.
  return <Navigate to="/recruitment/admin/login" replace />
}

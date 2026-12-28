import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import RecruitmentPage from '../features/recruitment/pages/RecruitmentPage'
import AdminLoginPage from '../features/recruitment/pages/AdminLoginPage'
import AdminDashboardPage from '../features/recruitment/pages/AdminDashboardPage'
import { RealmAuthProvider, RealmGuard, RealmLogin } from '../features/events/auth/RealmAuth'
import EventsShell from '../features/events/components/EventsShell'
import { EventDetail, GalleryPage, PublicHome, RegisterPage, StatusPage } from '../features/events/pages/PublicPages'
import { ParticipantDashboardPage, ParticipantPassesPage, ParticipantResourcesPage } from '../features/events/pages/ParticipantPages'
import { AnnouncementsPage, AttendancePage, FeedbackPage, PaymentsPage, RegistrationsPage, StaffOverviewPage, StaffResourcesPage, TeamsPage } from '../features/events/pages/StaffPages'

function HomePage() {
  return <main className="home-page"><p className="eyebrow">VISION CSE · MANIT BHOPAL</p><h1>Hello world</h1><p>Your existing home page is preserved.</p><Link className="text-link" to="/recruitment">Open recruitment preview ↗</Link><Link className="text-link" to="/events">Explore events ↗</Link></main>
}
function RealmWorkspace({realm}:{realm:'admin'|'moderator'|'user'}){
 const title=realm==='admin'?'Admin workspace':realm==='moderator'?'Moderator workspace':'Participant dashboard'
 return <section className="events-content"><p className="events-eyebrow">VISION CSE EVENTS</p><h1>{title}</h1><p>This workspace is ready for the next Events phase.</p></section>
}
function ProtectedRealm({realm}:{realm:'admin'|'moderator'|'user'}){
 return <RealmAuthProvider realm={realm}><RealmGuard><EventsShell realm={realm}/></RealmGuard></RealmAuthProvider>
}
export default function AppRoutes() {
 return <BrowserRouter><Routes>
  <Route path="/" element={<HomePage />} />
  <Route path="/recruitment" element={<RecruitmentPage />} />
  <Route path="/recruitment/admin/login" element={<AdminLoginPage />} />
  <Route path="/recruitment/admin" element={<AdminDashboardPage />} />
  <Route path="/events" element={<PublicHome/>}/>
  <Route path="/events/:eventId" element={<EventDetail/>}/>
  <Route path="/events/:eventId/register" element={<RegisterPage/>}/>
  <Route path="/gallery" element={<GalleryPage/>}/>
  <Route path="/status" element={<StatusPage/>}/>
  <Route path="/login" element={<Navigate to="/user/login" replace/>}/>
  <Route path="/admin/login" element={<RealmAuthProvider realm="admin"><RealmLogin realm="admin" label="Admin"/></RealmAuthProvider>}/>
  <Route path="/moderator/login" element={<RealmAuthProvider realm="moderator"><RealmLogin realm="moderator" label="Moderator"/></RealmAuthProvider>}/>
  <Route path="/user/login" element={<RealmAuthProvider realm="user"><RealmLogin realm="user" label="Participant"/></RealmAuthProvider>}/>
  <Route element={<ProtectedRealm realm="admin"/>}>
   <Route path="/admin" element={<RealmWorkspace realm="admin"/>}/><Route path="/admin/events" element={<RealmWorkspace realm="admin"/>}/><Route path="/admin/registrations" element={<RealmWorkspace realm="admin"/>}/><Route path="/admin/payments" element={<RealmWorkspace realm="admin"/>}/><Route path="/admin/settings" element={<RealmWorkspace realm="admin"/>}/>
  </Route>
  <Route element={<ProtectedRealm realm="moderator"/>}>
   <Route path="/moderator" element={<RealmWorkspace realm="moderator"/>}/><Route path="/moderator/teams" element={<RealmWorkspace realm="moderator"/>}/><Route path="/moderator/registrations" element={<RealmWorkspace realm="moderator"/>}/><Route path="/moderator/payments" element={<RealmWorkspace realm="moderator"/>}/><Route path="/moderator/attendance" element={<RealmWorkspace realm="moderator"/>}/><Route path="/moderator/resources" element={<RealmWorkspace realm="moderator"/>}/>
  </Route>
  <Route element={<ProtectedRealm realm="user"/>}>
   <Route path="/dashboard" element={<ParticipantDashboardPage/>}/><Route path="/dashboard/passes" element={<ParticipantPassesPage/>}/><Route path="/dashboard/resources" element={<ParticipantResourcesPage/>}/>
  </Route>
  <Route path="*" element={<Navigate to="/" replace />} />
 </Routes></BrowserRouter>
}


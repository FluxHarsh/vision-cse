import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { RECRUITMENT_OPEN } from '../config/siteConfig'
import HomePage from '../features/home/pages/HomePage'
import GalleryPage from '../features/home/pages/GalleryPage'
import PastEventsPage from '../features/home/pages/PastEventsPage'
import TeamPage from '../features/home/pages/TeamPage'
import AdminLoginPortalPage from '../features/admin/pages/AdminLoginPortalPage'
import { EventsStaffAuthProvider } from '../features/events/context/EventsAuthContext'
import { EventsUserAuthProvider } from '../features/events/context/EventsUserAuthContext'
import UserLoginPage from '../features/events/pages/UserLoginPage'
import ResetPasswordPage from '../features/events/pages/ResetPasswordPage'
import UserPortalPage from '../features/events/pages/UserPortalPage'
import RegistrationStatusPage from '../features/events/pages/RegistrationStatusPage'
import EventAdminLayout from '../features/events/components/EventAdminLayout'
import EventsOverviewPage from '../features/events/pages/EventsOverviewPage'
import EventsManagePage from '../features/events/pages/EventsManagePage'
import EventsStaffPage from '../features/events/pages/EventsStaffPage'
import EventsTeamsPage from '../features/events/pages/EventsTeamsPage'
import EventsCouponsPage from '../features/events/pages/EventsCouponsPage'
import EventsRegistrationsPage from '../features/events/pages/EventsRegistrationsPage'
import EventsPaymentsPage from '../features/events/pages/EventsPaymentsPage'
import EventsAttendancePage from '../features/events/pages/EventsAttendancePage'
import EventsResourcesPage from '../features/events/pages/EventsResourcesPage'
import EventsCertificatesPage from '../features/events/pages/EventsCertificatesPage'
import EventsGalleryPage from '../features/events/pages/EventsGalleryPage'
import EventsFeedbackPage from '../features/events/pages/EventsFeedbackPage'
import EventsEmailsPage from '../features/events/pages/EventsEmailsPage'
import EventRegisterPage from '../features/events/pages/EventRegisterPage'
import EventGalleryPage from '../features/events/pages/EventGalleryPage'
import ManitRegisterPage from '../features/events/pages/ManitRegisterPage'
import RecruitmentClosedPage from '../features/recruitment/pages/RecruitmentClosedPage'
import RecruitmentPage from '../features/recruitment/pages/RecruitmentPage'
import AdminLoginPage from '../features/recruitment/pages/AdminLoginPage'
import AdminDashboardPage from '../features/recruitment/pages/AdminDashboardPage'
import ArenaRoutes from '../features/arena/ArenaRoutes'

function ScrollManager() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (hash) {
      const id = hash.slice(1)
      window.setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
      }, 40)
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
  }, [pathname, hash])
  return null
}

export default function AppRoutes() {
  // Option A subdomain routing: on arena.visioncse.in (or arena.localhost), mount Arena at /.
  const isArenaHost =
    typeof window !== 'undefined' && window.location.hostname.startsWith('arena.')

  return (
    <EventsStaffAuthProvider>
      <EventsUserAuthProvider>
        <BrowserRouter>
          <ScrollManager />
          <Routes>
            {isArenaHost ? (
              <>
                <Route path="/arena/*" element={<ArenaRoutes />} />
                <Route path="/*" element={<ArenaRoutes />} />
              </>
            ) : (
              <>
            <Route path="/" element={<HomePage />} />
            <Route path="/gallery" element={<GalleryPage />} />
            <Route path="/past-events" element={<PastEventsPage />} />
            <Route path="/team" element={<TeamPage />} />
            <Route path="/admin" element={<AdminLoginPortalPage />} />

            {/* Participant Login & Portal (for registered event attendees) */}
            <Route path="/login" element={<UserLoginPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/portal" element={<UserPortalPage />} />
            <Route path="/status" element={<RegistrationStatusPage />} />

          {/* Dedicated event registration pages (MANIT vs Outside Single vs Outside Team) */}
          <Route path="/events/register" element={<EventRegisterPage />} />
          <Route path="/events/manit" element={<ManitRegisterPage />} />
          <Route path="/events/:eventId/register" element={<EventRegisterPage />} />
          <Route path="/events/:eventId/register/outside" element={<EventRegisterPage forceMode="outside" />} />
          <Route path="/events/:eventId/register/outside/team" element={<EventRegisterPage forceMode="team" />} />
          <Route path="/events/:eventId/register/manit" element={<ManitRegisterPage />} />
          <Route path="/events/:eventId/gallery" element={<EventGalleryPage />} />

          {/* Event Admin Panel (direct /admin login required; no public links) */}
          <Route path="/event/admin" element={<EventAdminLayout />}>
            <Route index element={<EventsOverviewPage />} />
            <Route path="events" element={<EventsManagePage />} />
            <Route path="staff" element={<EventsStaffPage />} />
            <Route path="teams" element={<EventsTeamsPage />} />
            <Route path="coupons" element={<EventsCouponsPage />} />
            <Route path="registrations" element={<EventsRegistrationsPage />} />
            <Route path="payments" element={<EventsPaymentsPage />} />
            <Route path="attendance" element={<EventsAttendancePage />} />
            <Route path="resources" element={<EventsResourcesPage />} />
            <Route path="certificates" element={<EventsCertificatesPage />} />
            <Route path="gallery" element={<EventsGalleryPage />} />
            <Route path="feedback" element={<EventsFeedbackPage />} />
            <Route path="emails" element={<EventsEmailsPage />} />
          </Route>
          <Route path="/events/admin/*" element={<Navigate to="/event/admin" replace />} />
          <Route path="/events/admin" element={<Navigate to="/event/admin" replace />} />

          <Route
            path="/recruitment"
            element={RECRUITMENT_OPEN ? <RecruitmentPage /> : <RecruitmentClosedPage />}
          />
          {/* Direct preview of the live recruitment form anytime (before launch) */}
          <Route path="/recruitment/form" element={<RecruitmentPage />} />
          <Route path="/recruitment/admin/login" element={<AdminLoginPage />} />
          <Route path="/recruitment/admin" element={<AdminDashboardPage />} />
            {/* Vision Arena (coding contests, workspace, leaderboard & /arena/admin) */}
            <Route path="/arena/*" element={<ArenaRoutes />} />
            <Route path="*" element={<Navigate to="/" replace />} />
              </>
            )}
          </Routes>
        </BrowserRouter>
      </EventsUserAuthProvider>
    </EventsStaffAuthProvider>
  )
}

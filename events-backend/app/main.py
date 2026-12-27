from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.auth.routers import (
    admin_auth_router,
    moderator_auth_router,
    rbac_router,
    user_auth_router,
)
from app.core.config import settings
from app.core.database import Base, engine, ensure_schema_migrations
from app.models import (  # noqa: F401
    AttendanceRecord,
    AuthSession,
    Certificate,
    CertificateTemplate,
    Coupon,
    EmailLog,
    Event,
    EventAnnouncement,
    EventTeam,
    EventTeamMember,
    PasswordResetToken,
    PaymentSubmission,
    Registration,
    EventResource,
    FeedbackResponse,
    FeedbackSubmissionLock,
    GalleryItem,
    ManitEmailVerification,
    StaffUser,
    TeamTask,
    User,
)
from app.modules.attendance.router import staff_attendance_router, user_passes_router
from app.modules.certificates.router import admin_certs_router, user_certs_router
from app.modules.coupons.router import admin_coupons_router, public_coupons_router
from app.modules.emails.router import (
    admin_emails_router,
    public_announcements_router,
    public_contact_router,
    staff_emails_router,
    user_announcements_router,
)
from app.modules.events.router import admin_events_router, public_router as public_events_router
from app.modules.feedback.router import staff_feedback_router, user_feedback_router
from app.modules.gallery.router import public_gallery_router, staff_gallery_router
from app.modules.payments.router import staff_payments_router
from app.modules.registrations.router import public_reg_router, staff_reg_router
from app.modules.resources.router import (
    public_resource_dl_router,
    public_resources_router,
    staff_resources_router,
    user_resources_router,
)
from app.modules.teams.router import admin_teams_router, moderator_teams_router
from app.modules.staff.router import superadmin_staff_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Ensure tables exist for local dev; in production use SQL migrations (sql/001_schema_postgres.sql)
    Base.metadata.create_all(bind=engine)
    ensure_schema_migrations(engine)
    yield


app = FastAPI(
    title="Vision CSE Events API",
    version="0.1.0",
    docs_url="/docs" if settings.enable_docs else None,
    redoc_url="/redoc" if settings.enable_docs else None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Requested-With"],
)


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


@app.get("/api/v1/health", tags=["Health"])
def health_check():
    return {"status": "ok", "service": "vision-cse-events-api"}


app.include_router(public_events_router)
app.include_router(public_contact_router)
app.include_router(public_announcements_router)
app.include_router(public_gallery_router)
app.include_router(public_resources_router)
app.include_router(public_resource_dl_router)
app.include_router(public_coupons_router)
app.include_router(public_reg_router)
app.include_router(admin_events_router)
app.include_router(admin_coupons_router)
app.include_router(admin_teams_router)
app.include_router(moderator_teams_router)
app.include_router(superadmin_staff_router)
app.include_router(staff_reg_router)
app.include_router(staff_payments_router)
app.include_router(staff_attendance_router)
app.include_router(staff_resources_router)
app.include_router(staff_feedback_router)
app.include_router(staff_gallery_router)
app.include_router(admin_certs_router)
app.include_router(admin_emails_router)
app.include_router(staff_emails_router)
app.include_router(user_passes_router)
app.include_router(user_announcements_router)
app.include_router(user_resources_router)
app.include_router(user_feedback_router)
app.include_router(user_certs_router)
app.include_router(admin_auth_router)
app.include_router(moderator_auth_router)
app.include_router(user_auth_router)
app.include_router(rbac_router)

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
from app.core.database import Base, engine
from app.models import AuthSession, Event, EventTeam, EventTeamMember, StaffUser, TeamTask, User  # noqa: F401
from app.modules.events.router import admin_events_router, public_router as public_events_router
from app.modules.teams.router import admin_teams_router, moderator_teams_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Ensure tables exist for local dev; in production use SQL migrations (sql/001_schema_postgres.sql)
    Base.metadata.create_all(bind=engine)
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
app.include_router(admin_events_router)
app.include_router(admin_teams_router)
app.include_router(moderator_teams_router)
app.include_router(admin_auth_router)
app.include_router(moderator_auth_router)
app.include_router(user_auth_router)
app.include_router(rbac_router)

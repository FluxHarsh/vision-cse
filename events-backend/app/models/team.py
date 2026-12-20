import uuid
from datetime import datetime, timezone
from sqlalchemy import DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class EventTeam(Base):
    """Simplified work-based team: name, work description, and EXACTLY ONE leader.
    No progress tracking, no sponsor tracker, no team-based permissions.
    """

    __tablename__ = "event_teams"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String(36), ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    work_description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    leader_id: Mapped[str] = mapped_column(String(36), ForeignKey("staff_users.id", ondelete="RESTRICT"), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class EventTeamMember(Base):
    """Join table linking staff users to a team (leader is always included)."""

    __tablename__ = "event_team_members"
    __table_args__ = (UniqueConstraint("team_id", "staff_user_id", name="uq_team_member"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    team_id: Mapped[str] = mapped_column(String(36), ForeignKey("event_teams.id", ondelete="CASCADE"), nullable=False, index=True)
    staff_user_id: Mapped[str] = mapped_column(String(36), ForeignKey("staff_users.id", ondelete="CASCADE"), nullable=False, index=True)


class TeamTask(Base):
    """Simple assigned work item given by Admin to a team (NO status/progress tracking)."""

    __tablename__ = "team_tasks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    team_id: Mapped[str] = mapped_column(String(36), ForeignKey("event_teams.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    instructions: Mapped[str] = mapped_column(Text, default="", nullable=False)
    assigned_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)

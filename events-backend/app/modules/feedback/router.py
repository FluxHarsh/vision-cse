import csv
import io

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_admin, require_staff, require_user
from app.core.database import get_db
from app.models.engagement import FeedbackResponse, FeedbackSubmissionLock
from app.models.event import Event
from app.models.registration import Registration
from app.services.event_lifecycle import is_feedback_open
from app.schemas.engagement import (
    FeedbackAnalyticsOut,
    FeedbackEligibilityOut,
    FeedbackItemOut,
    FeedbackSubmitRequest,
)


def _to_item_out(
    db: Session,
    f: FeedbackResponse,
    *,
    event_title: str | None = None,
) -> FeedbackItemOut:
    if event_title is None:
        ev = db.scalar(select(Event).where(Event.id == f.event_id))
        event_title = ev.title if ev else "Event"
    return FeedbackItemOut(
        id=f.id,
        event_id=f.event_id,
        event_title=event_title,
        is_anonymous=f.is_anonymous,
        participant_name=None if f.is_anonymous else f.participant_name,
        overall_rating=f.overall_rating,
        speaker_rating=f.speaker_rating,
        content_rating=f.content_rating,
        organization_rating=f.organization_rating,
        comments=f.comments,
        submitted_at=f.submitted_at,
    )


# ==================== USER FEEDBACK (/api/v1/user/feedback) ====================
user_feedback_router = APIRouter(prefix="/api/v1/user/feedback", tags=["User Feedback"])


@user_feedback_router.get("/eligibility", response_model=list[FeedbackEligibilityOut])
def user_feedback_eligibility(
    user: AuthenticatedPrincipal = Depends(require_user),
    db: Session = Depends(get_db),
):
    regs = db.scalars(
        select(Registration).where(
            Registration.email == user.email.lower(),
            Registration.status == "confirmed",
        )
    ).all()
    locks = db.scalars(
        select(FeedbackSubmissionLock).where(
            FeedbackSubmissionLock.registration_id.in_([r.id for r in regs])
        )
    ).all() if regs else []
    locked_keys = {(l.event_id, l.registration_id) for l in locks}

    out: list[FeedbackEligibilityOut] = []
    for r in regs:
        ev = db.scalar(select(Event).where(Event.id == r.event_id))
        already = (r.event_id, r.id) in locked_keys
        open_now = is_feedback_open(ev) if ev else False
        blocked_reason = ""
        if not already and not open_now:
            when = f" after {ev.event_date}" if (ev and ev.event_date) else " after the event ends"
            blocked_reason = f"Feedback opens{when} (or once enabled by organizers)."
        out.append(
            FeedbackEligibilityOut(
                registration_id=r.id,
                event_id=r.event_id,
                event_title=ev.title if ev else "Event",
                already_submitted=already,
                can_submit=(not already) and open_now,
                feedback_open=open_now,
                blocked_reason=blocked_reason,
            )
        )
    return out


@user_feedback_router.post("", status_code=status.HTTP_201_CREATED)
def user_submit_feedback(
    body: FeedbackSubmitRequest,
    user: AuthenticatedPrincipal = Depends(require_user),
    db: Session = Depends(get_db),
):
    reg = db.scalar(
        select(Registration).where(
            Registration.id == body.registration_id,
            Registration.email == user.email.lower(),
        )
    )
    if not reg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Registration not found.")
    if reg.status != "confirmed":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only confirmed participants can submit feedback.")

    ev = db.scalar(select(Event).where(Event.id == reg.event_id))
    if not ev or not is_feedback_open(ev):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Feedback opens after the event ends (or once enabled by organizers).",
        )

    existing_lock = db.scalar(
        select(FeedbackSubmissionLock).where(
            FeedbackSubmissionLock.event_id == reg.event_id,
            FeedbackSubmissionLock.registration_id == reg.id,
        )
    )
    if existing_lock:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Feedback already submitted for this event.")

    # Separate lock + unlinkable response (participant_name = None if anonymous)
    db.add(FeedbackSubmissionLock(event_id=reg.event_id, registration_id=reg.id))
    db.add(
        FeedbackResponse(
            event_id=reg.event_id,
            is_anonymous=body.is_anonymous,
            participant_name=None if body.is_anonymous else reg.full_name,
            overall_rating=body.overall_rating,
            speaker_rating=body.speaker_rating,
            content_rating=body.content_rating,
            organization_rating=body.organization_rating,
            comments=body.comments.strip(),
        )
    )
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Feedback already submitted.") from exc

    return {"message": "Thank you for your feedback!" if not body.is_anonymous else "Anonymous feedback submitted!"}


# ==================== STAFF FEEDBACK ANALYTICS (/api/v1/staff/feedback) ====================
staff_feedback_router = APIRouter(prefix="/api/v1/staff/feedback", tags=["Staff Feedback Analytics"])


@staff_feedback_router.get("", response_model=FeedbackAnalyticsOut)
def staff_feedback_analytics(
    event_id: str | None = Query(default=None),
    _staff: AuthenticatedPrincipal = Depends(require_staff),
    db: Session = Depends(get_db),
):
    stmt = select(FeedbackResponse).order_by(FeedbackResponse.submitted_at.desc())
    if event_id:
        stmt = stmt.where(FeedbackResponse.event_id == event_id)
    rows = db.scalars(stmt).all()
    total = len(rows)

    def avg(attr: str) -> float:
        return round(sum(getattr(r, attr) for r in rows) / total, 2) if total > 0 else 0.0

    dist = {str(star): sum(1 for r in rows if r.overall_rating == star) for star in (5, 4, 3, 2, 1)}
    events_map = (
        {e.id: e.title for e in db.scalars(select(Event).where(Event.id.in_({r.event_id for r in rows}))).all()}
        if rows else {}
    )
    return FeedbackAnalyticsOut(
        total_responses=total,
        avg_overall=avg("overall_rating"),
        avg_speaker=avg("speaker_rating"),
        avg_content=avg("content_rating"),
        avg_organization=avg("organization_rating"),
        overall_distribution=dist,
        responses=[_to_item_out(db, r, event_title=events_map.get(r.event_id, "Event")) for r in rows],
    )


@staff_feedback_router.get("/export")
def admin_export_feedback_csv(
    event_id: str | None = Query(default=None),
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    stmt = select(FeedbackResponse).order_by(FeedbackResponse.submitted_at.desc())
    if event_id:
        stmt = stmt.where(FeedbackResponse.event_id == event_id)
    rows = db.scalars(stmt).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Event", "Identity", "Overall", "Speaker", "Content", "Organization", "Comments", "Submitted At"])
    for r in rows:
        ev = db.scalar(select(Event).where(Event.id == r.event_id))
        writer.writerow([
            ev.title if ev else r.event_id,
            "Anonymous" if r.is_anonymous else (r.participant_name or ""),
            r.overall_rating,
            r.speaker_rating,
            r.content_rating,
            r.organization_rating,
            r.comments,
            r.submitted_at.isoformat(),
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=vision-cse-feedback.csv"},
    )

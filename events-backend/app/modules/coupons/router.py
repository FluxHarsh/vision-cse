from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_admin
from app.core.database import get_db
from app.models.event import Event
from app.models.registration import Coupon
from app.schemas.registration import (
    CouponCreateRequest,
    CouponOut,
    CouponUpdateRequest,
    CouponValidateRequest,
    CouponValidateResponse,
)
from app.services.pricing import evaluate_coupon, get_base_fee_inr


def _to_out(db: Session, c: Coupon) -> CouponOut:
    ev = db.scalar(select(Event).where(Event.id == c.event_id))
    return CouponOut(
        id=c.id,
        event_id=c.event_id,
        event_title=ev.title if ev else "Unknown Event",
        code=c.code,
        discount_type=c.discount_type,
        discount_value=c.discount_value,
        max_discount_inr=c.max_discount_inr,
        usage_limit=c.usage_limit,
        used_count=c.used_count,
        valid_from=c.valid_from,
        valid_until=c.valid_until,
        rule_note=c.rule_note,
        is_active=c.is_active,
        created_at=c.created_at,
    )


# ==================== PUBLIC COUPON PREVIEW ====================
public_coupons_router = APIRouter(prefix="/api/v1/public/coupons", tags=["Public Coupons"])


@public_coupons_router.post("/validate", response_model=CouponValidateResponse)
def validate_coupon_public(body: CouponValidateRequest, db: Session = Depends(get_db)):
    event = db.scalar(select(Event).where(Event.id == body.event_id, Event.is_published.is_(True)))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    valid, coupon, discount, final_amt, msg = evaluate_coupon(db, event, body.code, body.registration_type)
    base_amt = get_base_fee_inr(event, body.registration_type)
    return CouponValidateResponse(
        valid=valid,
        code=coupon.code if coupon else None,
        base_amount_inr=base_amt,
        discount_amount_inr=discount,
        final_amount_inr=final_amt,
        message=msg,
    )


# ==================== ADMIN COUPON CRUD (ADMIN ONLY) ====================
admin_coupons_router = APIRouter(prefix="/api/v1/admin/coupons", tags=["Admin Coupons"])


@admin_coupons_router.get("", response_model=list[CouponOut])
def admin_list_coupons(
    event_id: str | None = Query(default=None),
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    stmt = select(Coupon).order_by(Coupon.created_at.desc())
    if event_id:
        stmt = stmt.where(Coupon.event_id == event_id)
    rows = db.scalars(stmt).all()
    return [_to_out(db, c) for c in rows]


@admin_coupons_router.post("", response_model=CouponOut, status_code=status.HTTP_201_CREATED)
def admin_create_coupon(
    body: CouponCreateRequest,
    admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == body.event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    code = body.code.strip().upper()
    if db.scalar(select(Coupon).where(Coupon.event_id == body.event_id, Coupon.code == code)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Coupon '{code}' already exists for this event.")
    if body.discount_type == "percentage" and body.discount_value > 100:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Percentage discount cannot exceed 100.")

    coupon = Coupon(
        event_id=body.event_id,
        code=code,
        discount_type=body.discount_type,
        discount_value=body.discount_value,
        max_discount_inr=body.max_discount_inr if body.discount_type == "percentage" else body.discount_value,
        usage_limit=body.usage_limit,
        valid_from=body.valid_from.strip(),
        valid_until=body.valid_until.strip(),
        rule_note=body.rule_note.strip(),
        is_active=body.is_active,
        created_by=admin.id,
    )
    db.add(coupon)
    db.commit()
    db.refresh(coupon)
    return _to_out(db, coupon)


@admin_coupons_router.patch("/{coupon_id}", response_model=CouponOut)
def admin_update_coupon(
    coupon_id: str,
    body: CouponUpdateRequest,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    coupon = db.scalar(select(Coupon).where(Coupon.id == coupon_id))
    if not coupon:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Coupon not found.")
    patch = body.model_dump(exclude_unset=True)
    for k, v in patch.items():
        setattr(coupon, k, v)
    if coupon.discount_type == "percentage" and coupon.discount_value > 100:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Percentage discount cannot exceed 100.")
    db.commit()
    db.refresh(coupon)
    return _to_out(db, coupon)


@admin_coupons_router.delete("/{coupon_id}")
def admin_delete_coupon(
    coupon_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    coupon = db.scalar(select(Coupon).where(Coupon.id == coupon_id))
    if not coupon:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Coupon not found.")
    db.delete(coupon)
    db.commit()
    return {"message": "Coupon deleted.", "id": coupon_id}

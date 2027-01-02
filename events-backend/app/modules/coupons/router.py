import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import AuthenticatedPrincipal, require_admin
from app.core.database import get_db
from app.models.event import Event
from app.models.registration import Coupon
from app.modules.events.router import _delete_file_quietly, _save_image_upload
from app.schemas.registration import (
    CouponCreateRequest,
    CouponOut,
    CouponUpdateRequest,
    CouponValidateRequest,
    CouponValidateResponse,
)
from app.services.pricing import (
    compute_discount_for_amount,
    evaluate_coupon,
    get_base_fee_inr,
    get_coupon_qr_url,
    get_effective_tiers,
    get_tier_upi_id,
    media_url,
    resolve_tier,
)


def _missing_qr_tiers(event: Event, coupon: Coupon) -> list[dict]:
    if not event.is_paid:
        return []
    tiers = get_effective_tiers(event)
    target_tiers = [t for t in tiers if (not coupon.tier_key or t["key"] == coupon.tier_key)]
    tier_map = dict(coupon.tier_qr_filenames or {})
    missing: list[dict] = []
    for t in target_tiers:
        base = int(t["fee_inr"])
        if base <= 0:
            continue
        _disc, final_amt = compute_discount_for_amount(
            coupon.discount_type,
            coupon.discount_value,
            coupon.max_discount_inr,
            base,
        )
        if final_amt > 0 and not (tier_map.get(t["key"]) or coupon.qr_filename):
            missing.append({**t, "final_inr": final_amt})
    return missing


def _to_out(db: Session, c: Coupon, *, ev: Event | None = None) -> CouponOut:
    event = ev or db.scalar(select(Event).where(Event.id == c.event_id))
    tier_label = "All Tiers"
    if c.tier_key and event:
        matched = next((t for t in get_effective_tiers(event) if t["key"] == c.tier_key), None)
        tier_label = matched["label"] if matched else c.tier_key
    elif c.tier_key:
        tier_label = c.tier_key
    raw_map = dict(c.tier_qr_filenames or {})
    tier_qr_urls = {k: url for k, v in raw_map.items() if (url := media_url(v))}
    return CouponOut(
        id=c.id,
        event_id=c.event_id,
        event_title=event.title if event else "Unknown Event",
        code=c.code,
        discount_type=c.discount_type,
        discount_value=c.discount_value,
        max_discount_inr=c.max_discount_inr,
        usage_limit=c.usage_limit,
        used_count=c.used_count,
        valid_from=c.valid_from,
        valid_until=c.valid_until,
        rule_note=c.rule_note,
        tier_key=c.tier_key,
        tier_label=tier_label,
        qr_url=media_url(c.qr_filename),
        tier_qr_urls=tier_qr_urls,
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
    tier = resolve_tier(event, tier_key=body.tier_key, registration_type=body.registration_type)
    resolved_tier_key = tier["key"] if tier else None
    valid, coupon, discount, final_amt, msg = evaluate_coupon(
        db,
        event,
        body.code,
        body.registration_type,
        resolved_tier_key,
    )
    base_amt = get_base_fee_inr(event, body.registration_type, resolved_tier_key)
    qr_url = get_coupon_qr_url(coupon, resolved_tier_key) if (valid and coupon and final_amt > 0) else None
    return CouponValidateResponse(
        valid=valid,
        code=coupon.code if coupon else None,
        tier_key=resolved_tier_key,
        base_amount_inr=base_amt,
        discount_amount_inr=discount,
        final_amount_inr=final_amt,
        qr_url=qr_url,
        upi_id=get_tier_upi_id(event, tier) if final_amt > 0 else "",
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
    if not rows:
        return []
    events_map = {e.id: e for e in db.scalars(select(Event).where(Event.id.in_({c.event_id for c in rows}))).all()}
    return [_to_out(db, c, ev=events_map.get(c.event_id)) for c in rows]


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
    tier_key = (body.tier_key or "").strip() or None
    if tier_key and not any(t["key"] == tier_key for t in get_effective_tiers(event)):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Tier '{tier_key}' not found on this event.")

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
        tier_key=tier_key,
        is_active=body.is_active,
        created_by=admin.id,
    )
    if coupon.is_active:
        missing = _missing_qr_tiers(event, coupon)
        if missing:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Coupon QR upload is required for every applicable discounted price > ₹0. Use the Create Coupon form (with QR upload) or create as inactive and upload QR first.",
            )
    db.add(coupon)
    db.commit()
    db.refresh(coupon)
    return _to_out(db, coupon, ev=event)


@admin_coupons_router.post("/with-qr", response_model=CouponOut, status_code=status.HTTP_201_CREATED)
def admin_create_coupon_with_qr(
    event_id: str = Form(...),
    code: str = Form(...),
    discount_type: str = Form(...),
    discount_value: int = Form(...),
    max_discount_inr: int = Form(0),
    usage_limit: int = Form(50),
    valid_from: str = Form(""),
    valid_until: str = Form(""),
    rule_note: str = Form(""),
    tier_key: str = Form(""),
    is_active: bool = Form(True),
    qr_file: UploadFile | None = File(default=None),
    tier_qr_keys_json: str = Form("[]"),
    tier_qr_files: list[UploadFile] = File(default=[]),
    admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    event = db.scalar(select(Event).where(Event.id == event_id))
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    norm_code = code.strip().upper()
    if len(norm_code) < 2 or len(norm_code) > 40:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Coupon code must be 2–40 characters.")
    if db.scalar(select(Coupon).where(Coupon.event_id == event_id, Coupon.code == norm_code)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Coupon '{norm_code}' already exists for this event.")
    if discount_type not in ("percentage", "fixed"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid discount type.")
    if discount_value < 1:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Discount value must be at least 1.")
    if discount_type == "percentage" and discount_value > 100:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Percentage discount cannot exceed 100.")
    clean_tier_key = tier_key.strip() or None
    if clean_tier_key and not any(t["key"] == clean_tier_key for t in get_effective_tiers(event)):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Tier '{clean_tier_key}' not found on this event.")

    try:
        tier_qr_keys = json.loads(tier_qr_keys_json) if tier_qr_keys_json else []
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid tier_qr_keys_json.") from exc
    if not isinstance(tier_qr_keys, list) or len(tier_qr_keys) != len(tier_qr_files):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Mismatched tier QR keys and files.")

    # Save uploaded QR files
    saved_default: str | None = None
    saved_tier_map: dict[str, str] = {}
    uploaded_all: list[str] = []
    try:
        if qr_file is not None and qr_file.filename:
            saved_default = _save_image_upload(qr_file, "couponqr")
            uploaded_all.append(saved_default)
        for tkey, fobj in zip(tier_qr_keys, tier_qr_files):
            if fobj is not None and fobj.filename:
                fname = _save_image_upload(fobj, "couponqr")
                saved_tier_map[str(tkey)] = fname
                uploaded_all.append(fname)

        coupon = Coupon(
            event_id=event_id,
            code=norm_code,
            discount_type=discount_type,
            discount_value=discount_value,
            max_discount_inr=max_discount_inr if discount_type == "percentage" else discount_value,
            usage_limit=max(1, usage_limit),
            valid_from=valid_from.strip(),
            valid_until=valid_until.strip(),
            rule_note=rule_note.strip(),
            tier_key=clean_tier_key,
            qr_filename=saved_default,
            tier_qr_filenames=saved_tier_map,
            is_active=is_active,
            created_by=admin.id,
        )
        missing = _missing_qr_tiers(event, coupon)
        if missing:
            names = ", ".join(f"{m['label']} (₹{m['final_inr']})" for m in missing)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Please upload a UPI QR code for discounted price(s): {names}.",
            )
    except Exception:
        for fn in uploaded_all:
            _delete_file_quietly(fn)
        raise

    db.add(coupon)
    db.commit()
    db.refresh(coupon)
    return _to_out(db, coupon, ev=event)


@admin_coupons_router.post("/{coupon_id}/qr", response_model=CouponOut)
def admin_upload_coupon_qr(
    coupon_id: str,
    tier_key: str = Form(""),
    file: UploadFile = File(...),
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    coupon = db.scalar(select(Coupon).where(Coupon.id == coupon_id))
    if not coupon:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Coupon not found.")
    event = db.scalar(select(Event).where(Event.id == coupon.event_id))
    clean_tier = tier_key.strip() or None
    if clean_tier and event and not any(t["key"] == clean_tier for t in get_effective_tiers(event)):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Tier '{clean_tier}' not found.")

    new_name = _save_image_upload(file, "couponqr")
    if clean_tier:
        tmap = dict(coupon.tier_qr_filenames or {})
        old_name = tmap.get(clean_tier)
        tmap[clean_tier] = new_name
        coupon.tier_qr_filenames = tmap
    else:
        old_name = coupon.qr_filename
        coupon.qr_filename = new_name

    db.commit()
    db.refresh(coupon)
    _delete_file_quietly(old_name)
    return _to_out(db, coupon, ev=event)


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
    event = db.scalar(select(Event).where(Event.id == coupon.event_id))
    patch = body.model_dump(exclude_unset=True)
    for k, v in patch.items():
        setattr(coupon, k, v)
    if coupon.discount_type == "percentage" and coupon.discount_value > 100:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Percentage discount cannot exceed 100.")
    if coupon.is_active and event:
        missing = _missing_qr_tiers(event, coupon)
        if missing:
            names = ", ".join(f"{m['label']} (₹{m['final_inr']})" for m in missing)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Upload QR code(s) before enabling coupon: {names}.",
            )
    db.commit()
    db.refresh(coupon)
    return _to_out(db, coupon, ev=event)


@admin_coupons_router.delete("/{coupon_id}")
def admin_delete_coupon(
    coupon_id: str,
    _admin: AuthenticatedPrincipal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    coupon = db.scalar(select(Coupon).where(Coupon.id == coupon_id))
    if not coupon:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Coupon not found.")
    default_qr = coupon.qr_filename
    tier_qrs = list((coupon.tier_qr_filenames or {}).values())
    db.delete(coupon)
    db.commit()
    _delete_file_quietly(default_qr)
    for tq in tier_qrs:
        _delete_file_quietly(tq)
    return {"message": "Coupon deleted.", "id": coupon_id}

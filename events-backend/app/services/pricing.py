from datetime import date
import secrets
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.event import Event
from app.models.registration import Coupon


def generate_temp_password() -> str:
    chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"
    body = "".join(secrets.choice(chars) for _ in range(9))
    return f"Vc@{body}"


def generate_registration_code() -> str:
    chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    suffix = "".join(secrets.choice(chars) for _ in range(6))
    return f"VCSE-{date.today().year}-{suffix}"


def generate_qr_token(reg_code: str) -> str:
    return f"QR-{reg_code}-{secrets.token_hex(4).upper()}"


def get_base_fee_inr(event: Event, registration_type: str = "individual") -> int:
    if not event.is_paid:
        return 0
    if registration_type == "team" and bool(getattr(event, "team_registration_enabled", False)):
        team_fee = int(getattr(event, "team_fee_inr", 0) or 0)
        return team_fee if team_fee > 0 else event.fee_inr
    return event.fee_inr


def evaluate_coupon(
    db: Session,
    event: Event,
    raw_code: str,
    registration_type: str = "individual",
) -> tuple[bool, Coupon | None, int, int, str]:
    """Server-side coupon calculation. Returns (valid, coupon, discount_inr, final_inr, message)."""
    base = get_base_fee_inr(event, registration_type)
    code = raw_code.strip().upper()
    if not code:
        return False, None, 0, base, "Enter a coupon code."
    if not event.is_paid or base == 0:
        return False, None, 0, base, "Coupons do not apply to free events."

    coupon = db.scalar(select(Coupon).where(Coupon.event_id == event.id, Coupon.code == code))
    if not coupon:
        return False, None, 0, base, f"Coupon '{code}' not found for this event."
    if not coupon.is_active:
        return False, None, 0, base, "This coupon is disabled."

    today = date.today().isoformat()
    if coupon.valid_from and today < coupon.valid_from:
        return False, None, 0, base, f"Coupon starts on {coupon.valid_from}."
    if coupon.valid_until and today > coupon.valid_until:
        return False, None, 0, base, f"Coupon expired on {coupon.valid_until}."
    if coupon.used_count >= coupon.usage_limit:
        return False, None, 0, base, "Coupon usage limit has been reached."

    if coupon.discount_type == "percentage":
        raw_disc = round((base * coupon.discount_value) / 100)
        cap = coupon.max_discount_inr if coupon.max_discount_inr > 0 else raw_disc
        discount = min(raw_disc, cap, base)
        msg = f"{coupon.discount_value}% off applied" + (f" (max ₹{coupon.max_discount_inr})." if coupon.max_discount_inr > 0 else ".")
    else:
        discount = min(coupon.discount_value, base)
        msg = f"Flat ₹{coupon.discount_value} off applied."

    return True, coupon, discount, max(0, base - discount), msg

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


def media_url(filename: str | None) -> str | None:
    return f"/api/v1/public/media/{filename}" if filename else None


def normalize_tier_key(team_size: int) -> str:
    return f"size_{max(1, int(team_size))}"


def default_tier_label(team_size: int) -> str:
    s = max(1, int(team_size))
    return "Individual" if s == 1 else f"Team of {s}"


def get_effective_tiers(event: Event) -> list[dict]:
    """Return normalized registration tiers sorted by team_size ascending.

    Falls back to legacy single/team fields when `event.registration_tiers` is empty.
    """
    raw = getattr(event, "registration_tiers", None) or []
    tiers: list[dict] = []
    if isinstance(raw, list) and len(raw) > 0:
        for item in raw:
            if not isinstance(item, dict):
                continue
            size = max(1, min(20, int(item.get("team_size") or 1)))
            key = str(item.get("key") or normalize_tier_key(size)).strip()
            label = str(item.get("label") or default_tier_label(size)).strip() or default_tier_label(size)
            fee = int(item.get("fee_inr") or 0) if event.is_paid else 0
            qr_filename = item.get("qr_filename") or None
            upi_id = str(item.get("upi_id") or "").strip()
            tiers.append(
                {
                    "key": key,
                    "label": label,
                    "team_size": size,
                    "fee_inr": max(0, fee),
                    "qr_filename": qr_filename,
                    "upi_id": upi_id,
                }
            )
        tiers.sort(key=lambda t: t["team_size"])
        return tiers

    # Legacy fallback
    single_fee = max(0, int(event.fee_inr or 0)) if event.is_paid else 0
    tiers.append(
        {
            "key": normalize_tier_key(1),
            "label": "Individual",
            "team_size": 1,
            "fee_inr": single_fee,
            "qr_filename": event.upi_qr_filename or None,
            "upi_id": (event.upi_id or "").strip(),
        }
    )
    if bool(getattr(event, "team_registration_enabled", False)):
        t_size = max(2, int(event.max_team_size or 3))
        t_fee = int(getattr(event, "team_fee_inr", 0) or 0)
        if event.is_paid:
            t_fee = t_fee if t_fee > 0 else single_fee
        else:
            t_fee = 0
        tiers.append(
            {
                "key": normalize_tier_key(t_size),
                "label": default_tier_label(t_size),
                "team_size": t_size,
                "fee_inr": max(0, t_fee),
                "qr_filename": event.upi_qr_filename or None,
                "upi_id": (event.upi_id or "").strip(),
            }
        )
    return tiers


def resolve_tier(
    event: Event,
    *,
    tier_key: str | None = None,
    registration_type: str = "individual",
) -> dict | None:
    tiers = get_effective_tiers(event)
    if not tiers:
        return None
    wanted = (tier_key or "").strip()
    if wanted:
        for t in tiers:
            if t["key"] == wanted:
                return t
        return None
    if (registration_type or "individual").strip().lower() == "team":
        for t in tiers:
            if t["team_size"] >= 2:
                return t
    for t in tiers:
        if t["team_size"] == 1:
            return t
    return tiers[0]


def get_tier_qr_url(event: Event, tier: dict | None) -> str | None:
    if tier and tier.get("qr_filename"):
        return media_url(tier["qr_filename"])
    return media_url(event.upi_qr_filename)


def get_tier_upi_id(event: Event, tier: dict | None) -> str:
    if tier and str(tier.get("upi_id") or "").strip():
        return str(tier.get("upi_id")).strip()
    return str(event.upi_id or "").strip()


def get_coupon_qr_url(coupon: Coupon | None, tier_key: str | None = None) -> str | None:
    if not coupon:
        return None
    tier_map = getattr(coupon, "tier_qr_filenames", None) or {}
    if tier_key and isinstance(tier_map, dict) and tier_map.get(tier_key):
        return media_url(tier_map[tier_key])
    if getattr(coupon, "qr_filename", None):
        return media_url(coupon.qr_filename)
    return None


def get_base_fee_inr(
    event: Event,
    registration_type: str = "individual",
    tier_key: str | None = None,
) -> int:
    if not event.is_paid:
        return 0
    tier = resolve_tier(event, tier_key=tier_key, registration_type=registration_type)
    if tier is not None:
        return max(0, int(tier["fee_inr"]))
    return max(0, int(event.fee_inr or 0))


def compute_discount_for_amount(coupon_type: str, coupon_value: int, max_discount_inr: int, base: int) -> tuple[int, int]:
    if base <= 0:
        return 0, 0
    if coupon_type == "percentage":
        raw_disc = round((base * coupon_value) / 100)
        cap = max_discount_inr if max_discount_inr > 0 else raw_disc
        discount = min(raw_disc, cap, base)
    else:
        discount = min(coupon_value, base)
    return discount, max(0, base - discount)


def evaluate_coupon(
    db: Session,
    event: Event,
    raw_code: str,
    registration_type: str = "individual",
    tier_key: str | None = None,
) -> tuple[bool, Coupon | None, int, int, str]:
    """Server-side coupon calculation. Returns (valid, coupon, discount_inr, final_inr, message)."""
    tier = resolve_tier(event, tier_key=tier_key, registration_type=registration_type)
    base = max(0, int(tier["fee_inr"])) if (event.is_paid and tier) else get_base_fee_inr(event, registration_type, tier_key)
    code = raw_code.strip().upper()
    if not code:
        return False, None, 0, base, "Enter a coupon code."
    if not event.is_paid or base == 0:
        return False, None, 0, base, "Coupons do not apply to free events or free tiers."

    coupon = db.scalar(select(Coupon).where(Coupon.event_id == event.id, Coupon.code == code))
    if not coupon:
        return False, None, 0, base, f"Coupon '{code}' not found for this event."
    if not coupon.is_active:
        return False, None, 0, base, "This coupon is disabled."

    scoped_tier = getattr(coupon, "tier_key", None)
    if scoped_tier and tier and scoped_tier != tier["key"]:
        target = next((t for t in get_effective_tiers(event) if t["key"] == scoped_tier), None)
        target_label = target["label"] if target else scoped_tier
        return False, None, 0, base, f"Coupon '{code}' is only valid for {target_label}."

    today = date.today().isoformat()
    if coupon.valid_from and today < coupon.valid_from:
        return False, None, 0, base, f"Coupon starts on {coupon.valid_from}."
    if coupon.valid_until and today > coupon.valid_until:
        return False, None, 0, base, f"Coupon expired on {coupon.valid_until}."
    if coupon.used_count >= coupon.usage_limit:
        return False, None, 0, base, "Coupon usage limit has been reached."

    discount, final_amt = compute_discount_for_amount(
        coupon.discount_type,
        coupon.discount_value,
        coupon.max_discount_inr,
        base,
    )
    if coupon.discount_type == "percentage":
        msg = f"{coupon.discount_value}% off applied" + (
            f" (max ₹{coupon.max_discount_inr})." if coupon.max_discount_inr > 0 else "."
        )
    else:
        msg = f"Flat ₹{coupon.discount_value} off applied."

    return True, coupon, discount, final_amt, msg

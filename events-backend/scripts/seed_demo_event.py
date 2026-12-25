"""Idempotent local test seed for Vision CSE Events.

Seeds ONE rich event ("Vision CSE Buildathon 2027") with banner, UPI QR, coupon,
team + tasks, announcement, resources, gallery photo, 1 confirmed participant
(ready for QR attendance & feedback), and 1 pending payment screenshot
(ready to test Payment Verification + Resend email delivery).

Usage:
    python scripts/seed_demo_event.py          # seed (safe to re-run)
    python scripts/seed_demo_event.py --reset  # remove seeded event data cleanly
"""

import argparse
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from PIL import Image, ImageDraw
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.database import Base, SessionLocal, engine
from app.core.security import hash_password
from app.models import (  # noqa: F401
    Coupon,
    Event,
    EventAnnouncement,
    EventResource,
    EventTeam,
    EventTeamMember,
    GalleryItem,
    PaymentSubmission,
    Registration,
    StaffUser,
    TeamTask,
    User,
)
from app.services.pricing import generate_qr_token

SEED_EVENT_TITLE = "Vision CSE Buildathon 2027"
SEED_BANNER = "seed_buildathon_banner.png"
SEED_UPI_QR = "seed_buildathon_upi_qr.png"
SEED_PAYMENT_SS = "seed_pending_payment_ss.png"
SEED_GALLERY_PHOTO = "seed_gallery_stage.png"

EVENTS_DIR = ROOT / "uploads" / "events"
PAYMENTS_DIR = ROOT / "uploads" / "private_payments"
GALLERY_DIR = ROOT / "uploads" / "gallery"


def _make_banner(path: Path) -> None:
    img = Image.new("RGB", (1200, 500), (15, 23, 42))
    draw = ImageDraw.Draw(img)
    for y in range(500):
        c = int(15 + (y / 500) * 35)
        draw.line([(0, y), (1200, y)], fill=(c, 23 + int(y / 14), 62 + int(y / 5)))
    draw.rounded_rectangle([60, 60, 1140, 440], radius=24, outline=(59, 130, 246), width=3)
    draw.text((100, 150), "VISION CSE BUILDATHON 2027", fill=(255, 255, 255))
    draw.text((100, 210), "24-Hour Campus Hackathon  |  Sample Event for Local End-to-End Testing", fill=(191, 219, 254))
    draw.text((100, 270), "Teams of up to 4  •  Fee Rs. 199 (use VISION20 for 20% off)", fill=(147, 197, 253))
    img.save(path, format="PNG")


def _make_dummy_qr(path: Path) -> None:
    img = Image.new("RGB", (360, 360), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.rectangle([16, 16, 344, 344], outline=(15, 23, 42), width=4)
    # Finder-like squares
    for (x, y) in [(36, 36), (244, 36), (36, 244)]:
        draw.rectangle([x, y, x + 80, y + 80], outline=(15, 23, 42), width=8)
        draw.rectangle([x + 22, y + 22, x + 58, y + 58], fill=(15, 23, 42))
    # Checker pattern in center
    for row in range(6):
        for col in range(6):
            if (row + col) % 2 == 0:
                rx = 140 + col * 14
                ry = 140 + row * 14
                draw.rectangle([rx, ry, rx + 10, ry + 10], fill=(15, 23, 42))
    draw.text((88, 305), "TEST UPI QR — DO NOT PAY", fill=(185, 28, 28))
    img.save(path, format="PNG")


def _make_payment_ss(path: Path) -> None:
    img = Image.new("RGB", (540, 760), (248, 250, 252))
    draw = ImageDraw.Draw(img)
    draw.rectangle([24, 24, 516, 130], fill=(22, 163, 74))
    draw.text((48, 60), "PAYMENT SUCCESSFUL (TEST SCREENSHOT)", fill=(255, 255, 255))
    draw.rounded_rectangle([32, 160, 508, 420], radius=16, fill=(255, 255, 255), outline=(203, 213, 225), width=2)
    draw.text((56, 200), "Paid To: visioncse@upi (Test)", fill=(15, 23, 42))
    draw.text((56, 245), "Amount: Rs. 159 (with VISION20)", fill=(15, 23, 42))
    draw.text((56, 290), "Status: Completed (Local Seed Demo)", fill=(22, 163, 74))
    draw.text((56, 355), "Note: Screenshot-only verification (no UTR).", fill=(71, 85, 105))
    img.save(path, format="PNG")


def _make_gallery_photo(path: Path) -> None:
    img = Image.new("RGB", (900, 560), (30, 41, 59))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle([40, 40, 860, 520], radius=20, fill=(37, 99, 235), outline=(147, 197, 253), width=3)
    draw.text((90, 220), "VISION CSE — OPENING KEYNOTE (TEST PHOTO)", fill=(255, 255, 255))
    draw.text((90, 275), "Sample gallery image seeded for local end-to-end testing.", fill=(219, 234, 254))
    img.save(path, format="PNG")


def reset_seed() -> None:
    with SessionLocal() as db:
        ev = db.scalar(select(Event).where(Event.title == SEED_EVENT_TITLE))
        if ev:
            db.delete(ev)
        user = db.scalar(select(User).where(User.email == "student@visioncse.in"))
        if user:
            db.delete(user)
        db.commit()
    for p in [
        EVENTS_DIR / SEED_BANNER,
        EVENTS_DIR / SEED_UPI_QR,
        PAYMENTS_DIR / SEED_PAYMENT_SS,
        GALLERY_DIR / SEED_GALLERY_PHOTO,
    ]:
        if p.exists():
            p.unlink()
    print(f"Removed seeded event '{SEED_EVENT_TITLE}' and sample files.")


def seed() -> None:
    Base.metadata.create_all(bind=engine)
    EVENTS_DIR.mkdir(parents=True, exist_ok=True)
    PAYMENTS_DIR.mkdir(parents=True, exist_ok=True)
    GALLERY_DIR.mkdir(parents=True, exist_ok=True)

    _make_banner(EVENTS_DIR / SEED_BANNER)
    _make_dummy_qr(EVENTS_DIR / SEED_UPI_QR)
    _make_payment_ss(PAYMENTS_DIR / SEED_PAYMENT_SS)
    _make_gallery_photo(GALLERY_DIR / SEED_GALLERY_PHOTO)

    today = datetime.now(timezone.utc).date()
    ev_date = (today + timedelta(days=14)).isoformat()
    reg_open = (today - timedelta(days=1)).isoformat()
    reg_close = (today + timedelta(days=12)).isoformat()

    with SessionLocal() as db:
        existing = db.scalar(select(Event).where(Event.title == SEED_EVENT_TITLE))
        if existing:
            print(f"Seed event already exists (id={existing.id}). Re-run with --reset to recreate.")
            return

        # Clear active flag from any other event to keep single active invariant
        for other in db.scalars(select(Event).where(Event.is_active.is_(True))).all():
            other.is_active = False

        ev = Event(
            title=SEED_EVENT_TITLE,
            summary="A 24-hour campus hackathon for CSE students to build and ship real AI & web apps.",
            description=(
                "Join Vision CSE for our flagship Buildathon! Form teams of up to 4 students, "
                "pick a track (AI/ML, Full-Stack Web, or Developer Tools), and demo your working prototype.\n\n"
                "Includes mentorship sessions, starter kits, QR check-in, and participation certificates."
            ),
            banner_filename=SEED_BANNER,
            venue="CSE Seminar Hall & Lab Block B",
            event_date=ev_date,
            event_time="09:30 AM – 09:30 AM (+1 day)",
            reg_open_at=reg_open,
            reg_close_at=reg_close,
            max_capacity=120,
            is_paid=True,
            fee_inr=199,
            team_registration_enabled=True,
            team_fee_inr=699,
            free_for_manit=True,
            registration_mode="team",
            max_team_size=4,
            upi_id="visioncse@upi",
            upi_qr_filename=SEED_UPI_QR,
            coordinators=["Admin One", "Mod One"],
            custom_fields=[
                {"key": "branch_year", "label": "Branch & Year", "type": "text", "required": True, "options": []},
            ],
            status="open",
            is_active=True,
            is_published=True,
            is_archived=False,
            registrations_enabled=True,
            allow_cancellation=True,
            allow_payment_resubmit=True,
        )
        db.add(ev)
        db.flush()

        # Discount Code
        db.add(
            Coupon(
                event_id=ev.id,
                code="VISION20",
                discount_type="percentage",
                discount_value=20,
                max_discount_inr=100,
                usage_limit=50,
                used_count=1,
                valid_from=reg_open,
                valid_until=reg_close,
                rule_note="Early bird 20% off for local testing",
                is_active=True,
            )
        )

        # Team & Tasks (using existing SQL-inserted moderators if present)
        mod1 = db.scalar(select(StaffUser).where(StaffUser.role == "moderator").order_by(StaffUser.created_at))
        mods = db.scalars(select(StaffUser).where(StaffUser.role == "moderator").order_by(StaffUser.created_at)).all()
        if mod1:
            team = EventTeam(
                event_id=ev.id,
                name="Logistics & Check-in",
                work_description="Manage registration desk, QR attendance scanning, and hall seating.",
                leader_id=mod1.id,
            )
            db.add(team)
            db.flush()
            db.add(EventTeamMember(team_id=team.id, staff_user_id=mod1.id))
            for m in mods[1:]:
                db.add(EventTeamMember(team_id=team.id, staff_user_id=m.id))
            db.add(
                TeamTask(
                    team_id=team.id,
                    title="Prepare QR check-in desk",
                    instructions="Keep 2 laptops/phones charged and test camera scanning at 8:45 AM.",
                    assigned_by="Admin One",
                )
            )
            db.add(
                TeamTask(
                    team_id=team.id,
                    title="Verify participant ID cards",
                    instructions="Check college IDs alongside confirmed QR passes at entry.",
                    assigned_by="Admin One",
                )
            )

        # 1 Confirmed Participant (ready for User Login, QR Pass, Attendance, Certificates, Feedback)
        student = db.scalar(select(User).where(User.email == "student@visioncse.in"))
        if not student:
            student = User(
                full_name="Demo Student",
                email="student@visioncse.in",
                password_hash=hash_password("Student@2026"),
                is_active=True,
                must_change_password=False,
            )
            db.add(student)
            db.flush()

        confirmed_reg = Registration(
            registration_code="VCSE-SEED01",
            event_id=ev.id,
            user_id=student.id,
            full_name=student.full_name,
            email=student.email,
            phone="9876543210",
            registration_mode="team",
            team_name="Alpha Builders",
            team_members=[{"name": "Teammate Two", "email": "teammate2@visioncse.in"}],
            custom_answers={"branch_year": "CSE 3rd Year"},
            coupon_code="VISION20",
            base_amount_inr=199,
            discount_amount_inr=40,
            final_amount_inr=159,
            status="confirmed",
            qr_token=generate_qr_token("VCSE-SEED01"),
            confirmed_at=datetime.now(timezone.utc),
        )
        db.add(confirmed_reg)

        # 1 Pending Payment Registration (ready to test Approve -> Resend email!)
        pending_reg = Registration(
            registration_code="VCSE-SEED02",
            event_id=ev.id,
            user_id=None,
            full_name="Pending Tester",
            email="pending.demo@visioncse.in",
            phone="9999988888",
            registration_mode="team",
            team_name="Code Crew",
            team_members=[{"name": "Alex Member", "email": "alex@visioncse.in"}],
            custom_answers={"branch_year": "IT 2nd Year"},
            coupon_code="VISION20",
            base_amount_inr=199,
            discount_amount_inr=40,
            final_amount_inr=159,
            status="under_review",
            qr_token=generate_qr_token("VCSE-SEED02"),
        )
        db.add(pending_reg)
        db.flush()

        db.add(
            PaymentSubmission(
                registration_id=pending_reg.id,
                event_id=ev.id,
                amount_inr=159,
                screenshot_filename=SEED_PAYMENT_SS,
                original_filename="test_payment.png",
                attempt_number=1,
                status="submitted",
            )
        )

        # Announcement
        db.add(
            EventAnnouncement(
                event_id=ev.id,
                title="Reporting Time & Laptop Checklist",
                body="Please report by 9:00 AM with your college ID, laptop charger, and your QR pass on the Participant Dashboard.",
                audience="confirmed",
                is_published=True,
                created_by_name="Admin One",
            )
        )

        # Resources (1 public, 1 confirmed-only)
        db.add(
            EventResource(
                event_id=ev.id,
                title="Buildathon Rules & Judging Rubric",
                description="Public guideline doc for all participants.",
                category="Guidelines",
                resource_kind="link",
                external_url="https://example.com/vision-cse-buildathon-rules",
                confirmed_only=False,
                created_by_name="Admin One",
            )
        )
        db.add(
            EventResource(
                event_id=ev.id,
                title="Starter GitHub Template & API Keys Guide",
                description="Available exclusively to confirmed participants.",
                category="Starter Kit",
                resource_kind="link",
                external_url="https://github.com/FluxHarsh/vision-cse",
                confirmed_only=True,
                created_by_name="Admin One",
            )
        )

        # Published Gallery Photo
        db.add(
            GalleryItem(
                event_id=ev.id,
                album="Keynote & Kickoff",
                media_type="photo",
                stored_filename=SEED_GALLERY_PHOTO,
                original_filename="opening_keynote.png",
                caption="Kickoff moment — sample gallery image for local testing.",
                is_published=True,
            )
        )

        db.commit()
        print("Seeded 1 flagship event successfully!")
        print(f"  Event:       {ev.title} (id={ev.id})")
        print("  Coupon:      VISION20 (20% off, max Rs. 100)")
        print("  Student:     student@visioncse.in / Student@2026 (confirmed, QR pass ready)")
        print("  Pending Reg: VCSE-SEED02 (pending.demo@visioncse.in — approve in Payments to test Resend!)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--reset", action="store_true", help="Remove seeded demo event data and files")
    args = parser.parse_args()
    if args.reset:
        reset_seed()
    else:
        seed()

import html
import logging
import re
import smtplib
from datetime import datetime, timezone
from email.message import EmailMessage

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.registration import EmailLog

logger = logging.getLogger("vcse.mailer")

_URL_RE = re.compile(r"(https?://[^\s<>]+)")
_KV_HIGHLIGHT_KEYS = ("Registration ID:", "Scholar Number:", "Verification Code:", "Login Email:", "Password:", "Reason:")


def resolve_mail_provider() -> str:
    """Resolve the active delivery provider: 'resend' | 'smtp' | 'console_dev'."""
    pref = (settings.mail_provider or "auto").strip().lower()
    if pref == "console":
        return "console_dev"
    if pref == "resend":
        return "resend" if settings.resend_api_key.strip() else "console_dev"
    if pref == "smtp":
        return "smtp" if settings.smtp_host.strip() else "console_dev"
    # 'auto'
    if settings.resend_api_key.strip():
        return "resend"
    if settings.smtp_host.strip():
        return "smtp"
    return "console_dev"


def _escape_and_linkify(line: str) -> str:
    parts: list[str] = []
    pos = 0
    for match in _URL_RE.finditer(line):
        parts.append(html.escape(line[pos : match.start()]))
        url = match.group(1)
        safe_url = html.escape(url, quote=True)
        parts.append(f'<a href="{safe_url}" style="color:#2563eb;text-decoration:underline;">{safe_url}</a>')
        pos = match.end()
    parts.append(html.escape(line[pos:]))
    return "".join(parts)


def render_html_email(
    subject: str,
    body_text: str,
    *,
    test_redirected_from: str | None = None,
    action_url: str | None = None,
    action_label: str | None = None,
) -> str:
    """Render a clean, XSS-safe responsive HTML email matching plain-text content."""
    banner_html = ""
    if test_redirected_from:
        safe_orig = html.escape(test_redirected_from)
        banner_html = (
            '<div style="background:#fef3c7;border:1px solid #f59e0b;color:#92400e;'
            'padding:10px 14px;border-radius:8px;margin-bottom:18px;font-size:13px;">'
            f"<strong>TEST MODE REDIRECT:</strong> Originally addressed to <code>{safe_orig}</code>. "
            "Clear <code>MAIL_TEST_OVERRIDE_TO</code> in production after verifying your domain."
            "</div>"
        )

    kv_rows: list[str] = []
    blocks: list[str] = []
    for para in body_text.strip().split("\n\n"):
        lines = [ln.strip() for ln in para.splitlines() if ln.strip()]
        if not lines:
            continue
        for ln in lines:
            matched_key = next((k for k in _KV_HIGHLIGHT_KEYS if ln.startswith(k)), None)
            if matched_key:
                val = html.escape(ln[len(matched_key) :].strip())
                lbl = html.escape(matched_key.rstrip(":"))
                kv_rows.append(
                    "<tr>"
                    f'<td style="padding:6px 12px 6px 0;color:#475569;font-size:13px;white-space:nowrap;">{lbl}</td>'
                    f'<td style="padding:6px 0;color:#0f172a;font-size:14px;font-weight:600;font-family:monospace;">{val}</td>'
                    "</tr>"
                )
            else:
                blocks.append(f'<p style="margin:0 0 12px;color:#1e293b;font-size:14px;line-height:1.55;">{_escape_and_linkify(ln)}</p>')

        if kv_rows:
            blocks.append(
                '<table style="width:100%;border-collapse:collapse;background:#f8fafc;'
                'border:1px solid #e2e8f0;border-radius:8px;padding:12px 16px;margin:14px 0;">'
                + "".join(kv_rows)
                + "</table>"
            )
            kv_rows = []

    safe_subject = html.escape(subject)
    body_html = "\n".join(blocks)
    cta_url = html.escape(action_url or f"{settings.frontend_base_url.rstrip('/')}/login", quote=True)
    cta_label = html.escape(action_label or "Open Events Portal")

    return f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>{safe_subject}</title></head>
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
    <div style="background:#0f172a;color:#ffffff;padding:18px 24px;">
      <div style="font-size:16px;font-weight:700;letter-spacing:0.2px;">Vision CSE Events</div>
      <div style="font-size:12px;color:#94a3b8;margin-top:2px;">Official Event Notification</div>
    </div>
    <div style="padding:24px;">
      {banner_html}
      <h2 style="margin:0 0 16px;font-size:18px;color:#0f172a;">{safe_subject}</h2>
      {body_html}
      <div style="margin-top:22px;">
        <a href="{cta_url}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 18px;border-radius:8px;">{cta_label}</a>
      </div>
    </div>
    <div style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
      This is an automated message from Vision CSE Events. Please do not share your verification code or login password with anyone.
    </div>
  </div>
</body>
</html>"""


NOREPLY_EMAIL_TYPES = frozenset({
    "manit_email_verification",
    "certificate_ready",
    "password_reset",
})


def resolve_sender(email_type: str, from_email: str | None = None) -> str:
    """Route OTP, password reset, and certificate emails through the noreply sender."""
    if from_email and from_email.strip():
        return from_email.strip()
    default_from = settings.mail_from.strip() or "Vision CSE Events <event@visioncse.in>"
    if "onboarding@resend.dev" in default_from.lower():
        return default_from
    if email_type in NOREPLY_EMAIL_TYPES:
        return settings.mail_noreply_from.strip() or default_from
    return default_from


def _send_via_resend(
    *,
    to_email: str,
    subject: str,
    body_text: str,
    body_html: str,
    from_email: str,
    reply_to: str | None = None,
) -> tuple[str, str]:
    """Send email through Resend REST API using httpx. Returns (mode, error_message)."""
    payload: dict = {
        "from": from_email,
        "to": [to_email],
        "subject": subject,
        "text": body_text,
        "html": body_html,
    }
    resolved_reply_to = (reply_to or settings.mail_reply_to).strip()
    if resolved_reply_to:
        payload["reply_to"] = resolved_reply_to

    try:
        resp = httpx.post(
            settings.resend_api_url,
            headers={
                "Authorization": f"Bearer {settings.resend_api_key.strip()}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=15.0,
        )
        if 200 <= resp.status_code < 300:
            return "resend", ""
        try:
            err_json = resp.json()
            err_name = err_json.get("name", "")
            err_detail = err_json.get("message", "")
            err_msg = f"Resend HTTP {resp.status_code}: {err_name} {err_detail}".strip()
        except Exception:
            err_msg = f"Resend HTTP {resp.status_code}"
        return "failed", err_msg[:500]
    except Exception as exc:  # pragma: no cover - network dependent
        return "failed", f"Resend request error: {type(exc).__name__}"[:500]


def _send_via_smtp(
    *,
    to_email: str,
    subject: str,
    body_text: str,
    body_html: str,
    from_email: str,
    reply_to: str | None = None,
) -> tuple[str, str]:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = from_email or settings.smtp_from_email or settings.mail_from
    msg["To"] = to_email
    resolved_reply_to = (reply_to or settings.mail_reply_to).strip()
    if resolved_reply_to:
        msg["Reply-To"] = resolved_reply_to
    msg.set_content(body_text)
    msg.add_alternative(body_html, subtype="html")
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
            if settings.smtp_use_tls:
                server.starttls()
            if settings.smtp_username:
                server.login(settings.smtp_username, settings.smtp_password)
            server.send_message(msg)
        return "smtp", ""
    except Exception as exc:  # pragma: no cover - network dependent
        return "failed", str(exc)[:500]


def send_email(
    db: Session,
    *,
    recipient_email: str,
    subject: str,
    body_text: str,
    email_type: str,
    event_id: str | None = None,
    contains_secret: bool = False,
    action_url: str | None = None,
    action_label: str | None = None,
    from_email: str | None = None,
    reply_to: str | None = None,
) -> str:
    """Send an email via Resend (preferred), SMTP fallback, or safe console dev logger.

    NEVER stores plaintext passwords in `email_logs` or production logs.
    Returns delivery mode: 'resend', 'smtp', 'console_dev', or 'failed'.
    """
    provider = resolve_mail_provider()
    override = settings.mail_test_override_to.strip()
    redirected_from = recipient_email if (override and override.lower() != recipient_email.strip().lower()) else None
    actual_to = override if override else recipient_email.strip()
    wire_subject = f"[TEST -> {recipient_email}] {subject}" if redirected_from else subject
    wire_text = (
        f"[TEST MODE REDIRECT: Originally addressed to {recipient_email}]\n\n{body_text}"
        if redirected_from
        else body_text
    )
    wire_html = render_html_email(
        subject,
        body_text,
        test_redirected_from=redirected_from,
        action_url=action_url,
        action_label=action_label,
    )

    sender = resolve_sender(email_type, from_email)
    mode = "console_dev"
    error_msg = ""

    if provider == "resend":
        mode, error_msg = _send_via_resend(
            to_email=actual_to,
            subject=wire_subject,
            body_text=wire_text,
            body_html=wire_html,
            from_email=sender,
            reply_to=reply_to,
        )
        if mode == "failed":
            logger.error("Resend send failed for %s (%s): %s", recipient_email, email_type, error_msg)
    elif provider == "smtp":
        mode, error_msg = _send_via_smtp(
            to_email=actual_to,
            subject=wire_subject,
            body_text=wire_text,
            body_html=wire_html,
            from_email=sender,
            reply_to=reply_to,
        )
        if mode == "failed":
            logger.error("SMTP send failed for %s (%s): %s", recipient_email, email_type, error_msg)
    else:
        if settings.environment == "development" and not contains_secret:
            logger.info("[DEV MAIL] To=%s | Subject=%s\n%s", actual_to, wire_subject, wire_text)
        else:
            logger.info("[DEV MAIL] To=%s | Type=%s | Subject=%s (body redacted)", actual_to, email_type, wire_subject)

    db.add(
        EmailLog(
            event_id=event_id,
            recipient_email=recipient_email,
            email_type=email_type,
            subject=subject[:255],
            delivery_mode=mode,
            error_message=error_msg,
        )
    )
    db.commit()
    return mode


def get_mailer_status(db: Session) -> dict:
    """Return current mail provider configuration & UTC daily usage (no secrets)."""
    now_utc = datetime.now(timezone.utc)
    day_start = now_utc.replace(hour=0, minute=0, second=0, microsecond=0)
    sent_today = db.scalar(
        select(func.count(EmailLog.id)).where(
            EmailLog.created_at >= day_start,
            EmailLog.delivery_mode.in_(("resend", "smtp")),
        )
    ) or 0
    return {
        "provider": resolve_mail_provider(),
        "resend_configured": bool(settings.resend_api_key.strip()),
        "mail_from": settings.mail_from,
        "mail_noreply_from": settings.mail_noreply_from,
        "mail_reply_to": settings.mail_reply_to or None,
        "test_override_active": bool(settings.mail_test_override_to.strip()),
        "test_override_to": settings.mail_test_override_to.strip() or None,
        "sent_today_utc": int(sent_today),
        "daily_soft_limit": settings.mail_daily_soft_limit,
        "remaining_today": max(0, settings.mail_daily_soft_limit - int(sent_today)),
    }

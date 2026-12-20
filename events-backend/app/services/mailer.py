import logging
import smtplib
from email.message import EmailMessage
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.registration import EmailLog

logger = logging.getLogger("vcse.mailer")


def send_email(
    db: Session,
    *,
    recipient_email: str,
    subject: str,
    body_text: str,
    email_type: str,
    event_id: str | None = None,
    contains_secret: bool = False,
) -> str:
    """Send an email via SMTP when configured; otherwise log delivery safely in dev.

    NEVER stores plaintext passwords in `email_logs` or production logs.
    Returns delivery mode: 'smtp', 'console_dev', or 'failed'.
    """
    mode = "console_dev"
    error_msg = ""

    if settings.smtp_host:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = settings.smtp_from_email
        msg["To"] = recipient_email
        msg.set_content(body_text)
        try:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
                if settings.smtp_use_tls:
                    server.starttls()
                if settings.smtp_username:
                    server.login(settings.smtp_username, settings.smtp_password)
                server.send_message(msg)
            mode = "smtp"
        except Exception as exc:  # pragma: no cover - network dependent
            mode = "failed"
            error_msg = str(exc)[:500]
            logger.error("SMTP send failed for %s (%s): %s", recipient_email, email_type, error_msg)
    else:
        if settings.environment == "development" and not contains_secret:
            logger.info("[DEV MAIL] To=%s | Subject=%s\n%s", recipient_email, subject, body_text)
        else:
            logger.info("[DEV MAIL] To=%s | Type=%s | Subject=%s (body redacted)", recipient_email, email_type, subject)

    db.add(
        EmailLog(
            event_id=event_id,
            recipient_email=recipient_email,
            email_type=email_type,
            subject=subject,
            delivery_mode=mode,
            error_message=error_msg,
        )
    )
    db.commit()
    return mode

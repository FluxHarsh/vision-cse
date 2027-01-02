import secrets
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    environment: str = "development"
    database_url: str = "sqlite:///./events.db"

    # Three distinct JWT secrets — one per auth realm (admin, moderator, user).
    # In production, ALWAYS set explicit values in .env so secrets persist across restarts.
    admin_jwt_secret: str = secrets.token_urlsafe(48)
    moderator_jwt_secret: str = secrets.token_urlsafe(48)
    user_jwt_secret: str = secrets.token_urlsafe(48)

    jwt_issuer: str = "vcse-events-api"
    jwt_algorithm: str = "HS256"

    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 60

    cookie_secure: bool = False
    cookie_samesite: str = "lax"
    cookie_domain: str | None = None

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5175,http://127.0.0.1:5175"
    enable_docs: bool = True

    # Mail provider settings: 'auto' | 'resend' | 'smtp' | 'console'
    # 'auto' picks Resend if RESEND_API_KEY is set, else SMTP if SMTP_HOST is set, else console logging.
    mail_provider: str = "auto"
    resend_api_key: str = ""
    resend_api_url: str = "https://api.resend.com/emails"
    mail_from: str = "Vision CSE Events <event@visioncse.in>"
    mail_noreply_from: str = "Vision CSE <noreply@visioncse.in>"
    mail_reply_to: str = "event@visioncse.in"
    # Testing helper for Resend's onboarding@resend.dev sandbox sender:
    # When set, ALL outbound emails are delivered to this single verified email
    # with [TEST -> original@email] in the subject. Leave EMPTY in production!
    mail_test_override_to: str = ""
    mail_daily_soft_limit: int = 100

    # Optional SMTP fallback settings (used when MAIL_PROVIDER=smtp or auto without Resend key)
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from_email: str = "noreply@visioncse.in"
    smtp_use_tls: bool = True
    frontend_base_url: str = "http://localhost:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()

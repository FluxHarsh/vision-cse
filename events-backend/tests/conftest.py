import os

# Always isolate tests from production .env settings (e.g., Neon URL or COOKIE_SECURE=true)
os.environ["DATABASE_URL"] = "sqlite:///:memory:"
os.environ["ENVIRONMENT"] = "development"
os.environ["COOKIE_SECURE"] = "false"
os.environ["COOKIE_SAMESITE"] = "lax"
os.environ["ENABLE_DOCS"] = "true"
os.environ["MAIL_PROVIDER"] = "console"

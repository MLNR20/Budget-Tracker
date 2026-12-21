import logging
import smtplib
from email.message import EmailMessage
from html import escape

from config import (
    PASSWORD_RESET_EXPIRE_MINUTES,
    SMTP_FROM,
    SMTP_HOST,
    SMTP_PASSWORD,
    SMTP_PORT,
    SMTP_USER,
)

logger = logging.getLogger("uvicorn.error")


def send_password_reset_email(to: str, link: str) -> None:
    """Email a password-reset link.

    With no SMTP_HOST configured nothing is sent, and the link is not logged, since anyone who
    reads the log could take over the account. (Development without SMTP doesn't get here: see
    `config.RESET_WITHOUT_EMAIL`.) Failures are logged, never raised, so they can't leak whether an account exists.
    """
    if not SMTP_HOST:
        logger.error("SMTP is not configured: a password reset email was not sent.")
        return

    message = EmailMessage()
    message["Subject"] = "Reset your Budget Tracker password"
    message["From"] = SMTP_FROM
    message["To"] = to
    message.set_content(
        "Someone asked to reset the password for your Budget Tracker account.\n\n"
        f"Open this link to choose a new password (valid for {PASSWORD_RESET_EXPIRE_MINUTES} minutes, "
        f"one use only):\n\n{link}\n\n"
        "If this wasn't you, ignore this email. Your password has not been changed."
    )
    # The same message with a clickable button, for mail apps that show HTML.
    href = escape(link)
    message.add_alternative(
        f"""\
<!DOCTYPE html>
<html>
  <body style="font-family: Arial, sans-serif; color: #1e293b;">
    <p>Someone asked to reset the password for your Budget Tracker account.</p>
    <p>
      <a href="{href}" style="display: inline-block; padding: 10px 20px; border-radius: 8px;
         background: #2563eb; color: #ffffff; text-decoration: none; font-weight: bold;">
        Choose a new password
      </a>
    </p>
    <p style="font-size: 13px; color: #64748b;">
      The link is valid for {PASSWORD_RESET_EXPIRE_MINUTES} minutes and works once. If the button
      doesn't work, copy this address into your browser:<br />
      <a href="{href}">{href}</a>
    </p>
    <p style="font-size: 13px; color: #64748b;">
      If this wasn't you, ignore this email. Your password has not been changed.
    </p>
  </body>
</html>
""",
        subtype="html",
    )
    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as server:
            server.starttls()
            if SMTP_USER:
                server.login(SMTP_USER, SMTP_PASSWORD)
            server.send_message(message)
    except Exception:
        logger.exception("Could not send password reset email to %s", to)

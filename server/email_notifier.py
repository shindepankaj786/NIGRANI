"""
NIGRANI Email Alert Notifier
Sends alert emails (with optional snapshot frame attachment) via SMTP using
Python's standard library (zero external dependencies).
Reads JSON payload from stdin so credentials never appear in CLI args.
"""

import base64
import html
import json
import smtplib
import ssl
import sys
from email.message import EmailMessage


def infer_smtp_host(email_addr):
    domain = email_addr.split("@")[-1].lower() if "@" in email_addr else ""
    if domain in {"outlook.com", "hotmail.com", "live.com", "msn.com"}:
        return "smtp-mail.outlook.com"
    if domain == "yahoo.com":
        return "smtp.mail.yahoo.com"
    return "smtp.gmail.com"


def send_email(payload):
    sender_email = (payload.get("senderEmail") or "").strip()
    sender_password = payload.get("senderPassword") or ""
    recipient_email = (payload.get("recipientEmail") or "").strip() or sender_email
    smtp_host = (payload.get("smtpHost") or "").strip() or infer_smtp_host(sender_email)
    smtp_port = int(payload.get("smtpPort") or 587)
    alert = payload.get("alert") or {}
    image_b64 = payload.get("imageBase64") or ""

    if not sender_email or "@" not in sender_email:
        raise ValueError("Valid sender email address is required.")
    if not recipient_email or "@" not in recipient_email:
        raise ValueError("Valid recipient email address is required.")

    auth_hosts = {"smtp.gmail.com", "smtp-mail.outlook.com", "smtp.office365.com", "smtp.mail.yahoo.com"}
    if not sender_password and smtp_host.lower() in auth_hosts:
        if smtp_host.lower() == "smtp.gmail.com":
            raise ValueError("SMTP / App Password is required. Enter your 16-character Google App Password (not your regular Gmail password).")
        raise ValueError(f"SMTP password is required for {smtp_host}.")

    if smtp_host.lower() == "smtp.gmail.com":
        compact_pw = sender_password.replace(" ", "")
        if len(compact_pw) == 16:
            sender_password = compact_pw

    camera_name = str(alert.get("cameraName") or "NIGRANI Camera")
    alert_type = str(alert.get("type") or "security_alert").replace("_", " ").upper()
    severity = str(alert.get("severity") or "warning").upper()
    timestamp = str(alert.get("timestamp") or "")
    message_text = str(alert.get("message") or "Security alert triggered.")

    msg = EmailMessage()
    person = str(alert.get("personName") or "").strip()
    msg["Subject"] = (f"[NIGRANI {severity}] WANTED PERSON: possible {person} - {camera_name}" if person
                      else f"[NIGRANI {severity}] {alert_type} - {camera_name}")
    msg["From"] = f"NIGRANI Alerts <{sender_email}>"
    msg["To"] = recipient_email

    plain_body = (
        f"NIGRANI CCTV Security Alert\n"
        f"---------------------------\n"
        f"Camera   : {camera_name}\n"
        f"Type     : {alert_type}\n"
        f"Severity : {severity}\n"
        f"Time     : {timestamp}\n"
        f"Details  : {message_text}\n"
    )
    msg.set_content(plain_body)

    badge_color = "#dc2626" if severity == "CRITICAL" else "#d97706"
    html_body = f"""
    <html>
      <body style="font-family: Arial, sans-serif; background:#0b0c0a; color:#e4e6df; padding:20px;">
        <div style="max-width:560px; margin:0 auto; background:#141612; border:1px solid #262923; border-radius:4px; padding:18px;">
          <div style="font-size:12px; letter-spacing:1px; color:#a3b087; font-weight:bold; margin-bottom:6px;">NIGRANI CCTV INTELLIGENCE</div>
          <div style="display:inline-block; background:{badge_color}; color:#ffffff; font-size:11px; font-weight:bold; padding:3px 8px; border-radius:3px; margin-bottom:12px;">
            {html.escape(severity)} &middot; {html.escape(alert_type)}
          </div>
          <p style="margin:6px 0; font-size:14px; color:#f3f4ef;"><strong>{html.escape(message_text)}</strong></p>
          <table style="width:100%; border-collapse:collapse; margin-top:12px; font-size:13px; color:#9ca094;">
            <tr><td style="padding:4px 0; width:90px;">Camera:</td><td style="color:#e4e6df;">{html.escape(camera_name)}</td></tr>
            <tr><td style="padding:4px 0;">Time:</td><td style="color:#facc15;">{html.escape(timestamp)}</td></tr>
          </table>
        </div>
      </body>
    </html>
    """
    msg.add_alternative(html_body, subtype="html")

    if image_b64:
        raw_b64 = image_b64.split(",", 1)[-1]
        img_bytes = base64.b64decode(raw_b64)
        msg.add_attachment(img_bytes, maintype="image", subtype="jpeg", filename="nigrani_alert.jpg")
    face_b64 = str(alert.get("faceImage") or "")
    if face_b64:
        msg.add_attachment(base64.b64decode(face_b64.split(",", 1)[-1]), maintype="image", subtype="jpeg",
                           filename="nigrani_face.jpg")

    context = ssl.create_default_context()
    try:
        if smtp_port == 465:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=15, context=context) as server:
                if sender_password:
                    server.login(sender_email, sender_password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
                server.ehlo()
                server.starttls(context=context)
                server.ehlo()
                if sender_password:
                    server.login(sender_email, sender_password)
                server.send_message(msg)
    except smtplib.SMTPAuthenticationError as auth_err:
        if smtp_host.lower() == "smtp.gmail.com":
            raise ValueError(
                "Gmail authentication failed (530/535). Enable 2-Step Verification on your Google Account, "
                "generate a 16-character App Password, and enter it in 'SMTP / App Password'."
            ) from auth_err
        raise ValueError(f"SMTP authentication failed for {sender_email}: {auth_err}") from auth_err


def main():
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
        send_email(payload)
        sys.stdout.write(json.dumps({"ok": True}) + "\n")
        sys.stdout.flush()
    except Exception as exc:
        sys.stdout.write(json.dumps({"ok": False, "error": str(exc)}) + "\n")
        sys.stdout.flush()
        sys.exit(1)


if __name__ == "__main__":
    main()

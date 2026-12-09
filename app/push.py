import base64
import json
import os
import threading
from typing import Any

from app.database import get_connection, transaction, utc_now_iso

try:
    from cryptography.hazmat.primitives import serialization
    from py_vapid import Vapid
    from pywebpush import WebPushException, webpush
    PUSH_SUPPORTED = True
except Exception:
    PUSH_SUPPORTED = False
    WebPushException = Exception  # type: ignore

_vapid_cache: dict[str, str] = {}
_vapid_lock = threading.Lock()


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def get_vapid_keys() -> tuple[str, str]:
    """Return (public_key_b64url, private_pem) persisted in site_settings or env."""
    if not PUSH_SUPPORTED:
        return "", ""
    env_pub = (os.environ.get("VAPID_PUBLIC_KEY") or "").strip()
    env_priv = (os.environ.get("VAPID_PRIVATE_KEY") or "").strip()
    if env_pub and env_priv:
        return env_pub, env_priv

    with _vapid_lock:
        if _vapid_cache.get("public") and _vapid_cache.get("private"):
            return _vapid_cache["public"], _vapid_cache["private"]

        with transaction() as conn:
            pub_row = conn.execute("SELECT value FROM site_settings WHERE key = 'vapid_public_key'").fetchone()
            priv_row = conn.execute("SELECT value FROM site_settings WHERE key = 'vapid_private_pem'").fetchone()
            if pub_row and priv_row and pub_row["value"] and priv_row["value"]:
                _vapid_cache["public"] = pub_row["value"]
                _vapid_cache["private"] = priv_row["value"]
                return _vapid_cache["public"], _vapid_cache["private"]

            vapid = Vapid()
            vapid.generate_keys()
            raw_pub = vapid.public_key.public_bytes(
                serialization.Encoding.X962,
                serialization.PublicFormat.UncompressedPoint,
            )
            pub_b64 = _b64url_encode(raw_pub)
            priv_pem = vapid.private_pem().decode("utf-8")
            now = utc_now_iso()
            for k, v in (("vapid_public_key", pub_b64), ("vapid_private_pem", priv_pem)):
                conn.execute(
                    """
                    INSERT INTO site_settings (key, value, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                    """,
                    (k, v, now),
                )
            _vapid_cache["public"] = pub_b64
            _vapid_cache["private"] = priv_pem
            return pub_b64, priv_pem


def _dispatch_push_sync(subs: list[dict[str, Any]], payload_json: str, priv_pem: str) -> None:
    gone_endpoints: list[str] = []
    for sub in subs:
        try:
            webpush(
                subscription_info={
                    "endpoint": sub["endpoint"],
                    "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]},
                },
                data=payload_json,
                vapid_private_key=priv_pem,
                vapid_claims={"sub": "mailto:noreply@chaeon.local"},
                ttl=3600,
            )
        except WebPushException as exc:
            resp = getattr(exc, "response", None)
            code = getattr(resp, "status_code", None)
            if code in (404, 410):
                gone_endpoints.append(sub["endpoint"])
        except Exception:
            pass

    if gone_endpoints:
        try:
            with transaction() as conn:
                for ep in gone_endpoints:
                    conn.execute("DELETE FROM push_subscriptions WHERE endpoint = ?", (ep,))
        except Exception:
            pass


def send_push_notification(
    title: str,
    body: str,
    url: str = "/",
    category: str = "notice",
    user_ids: list[int] | None = None,
) -> None:
    """Send a Web Push notification in a background thread."""
    if not PUSH_SUPPORTED:
        return
    col = {
        "live": "notify_live",
        "notice": "notify_notice",
        "personal": "notify_personal",
    }.get(category, "notify_notice")

    conn = get_connection()
    try:
        if user_ids is not None:
            clean_ids = [int(u) for u in user_ids if u is not None]
            if not clean_ids:
                return
            placeholders = ",".join("?" for _ in clean_ids)
            rows = conn.execute(
                f"SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE {col} = 1 AND user_id IN ({placeholders})",
                tuple(clean_ids),
            ).fetchall()
        else:
            rows = conn.execute(
                f"SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE {col} = 1"
            ).fetchall()
        subs = [dict(r) for r in rows]
    finally:
        conn.close()

    if not subs:
        return

    _, priv_pem = get_vapid_keys()
    if not priv_pem:
        return

    payload_json = json.dumps(
        {
            "title": title,
            "body": body,
            "url": url,
            "icon": "/static/images/logo.jpg?v=20261120b",
        },
        ensure_ascii=False,
    )
    t = threading.Thread(target=_dispatch_push_sync, args=(subs, payload_json, priv_pem), daemon=True)
    t.start()

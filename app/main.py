import hmac
import html as html_lib
import json
import os
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.config import (
    ATTENDANCE_POINTS,
    BASE_DIR,
    CHAT_COOLDOWN_SECONDS,
    CHAT_DAILY_CAP_POINTS,
    CHAT_POINTS_PER_MSG,
    LIKE_MILESTONES,
    LIKE_RECEIVED_POINTS,
    POST_CREATE_POINTS,
    SESSION_COOKIE_NAME,
    SESSION_TTL_SECONDS,
    UPLOAD_DIR,
)
from app.database import (
    apply_point_delta,
    get_connection,
    init_db,
    is_double_points_active,
    today_kst_str,
    transaction,
    utc_now_iso,
)
from app.security import (
    clean_text,
    generate_session_tokens,
    generate_soop_verify_code,
    hash_password,
    hash_token,
    rate_limiter,
    verify_password,
    verify_soop_signature,
)
from app.push import PUSH_SUPPORTED, get_vapid_keys, send_push_notification
from app.soop_collector import collector_state, get_collector_status, start_collector


def _record_live_broadcast_day(
    conn: Any,
    channel_id: str,
    chat_no: str = "",
    title: str = "🔴 생방송",
    btime: int = 0,
) -> None:
    kst_now = datetime.now(timezone(timedelta(hours=9)))
    elapsed = max(0, int(btime or 0))
    start_dt = kst_now - timedelta(seconds=elapsed) if elapsed > 0 else kst_now
    d_str = start_dt.strftime("%Y-%m-%d")
    t_str = start_dt.strftime("%H:%M")
    row = conn.execute("SELECT value FROM site_settings WHERE key = 'soop_live_days'").fetchone()
    days: list[dict] = []
    if row and row["value"]:
        try:
            parsed = json.loads(row["value"])
            if isinstance(parsed, list):
                days = [x for x in parsed if isinstance(x, dict) and x.get("date")]
        except Exception:
            days = []
    chat_no_str = str(chat_no or "").strip()
    existing_by_chat = (
        next((x for x in days if chat_no_str and str(x.get("chat_no") or "") == chat_no_str), None)
        if chat_no_str
        else None
    )
    if existing_by_chat:
        return
    existing = next((x for x in days if x.get("date") == d_str), None)
    if not existing:
        days.insert(
            0,
            {
                "date": d_str,
                "start_time": t_str,
                "chat_no": chat_no_str,
                "title": clean_text(title, 80) or "🔴 생방송",
                "url": f"https://play.sooplive.com/{channel_id}/{chat_no_str}" if chat_no_str else f"https://ch.sooplive.com/{channel_id}",
            },
        )
        days = days[:60]
        conn.execute(
            """
            INSERT INTO site_settings (key, value, updated_at)
            VALUES ('soop_live_days', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (json.dumps(days, ensure_ascii=False), utc_now_iso()),
        )


def _merge_broadcast_days(vod_days: list[dict], conn: Any | None = None) -> list[dict]:
    live_days: list[dict] = []
    own_conn = False
    if conn is None:
        conn = get_connection()
        own_conn = True
    try:
        row = conn.execute("SELECT value FROM site_settings WHERE key = 'soop_live_days'").fetchone()
        if row and row["value"]:
            parsed = json.loads(row["value"])
            if isinstance(parsed, list):
                live_days = [x for x in parsed if isinstance(x, dict) and x.get("date")]
    except Exception:
        pass
    finally:
        if own_conn:
            conn.close()

    vod_dates = {vd.get("date") for vd in (vod_days or []) if vd.get("date")}
    by_date: dict[str, dict] = {}
    for ld in live_days:
        ld_date = ld.get("date") or ""
        ld_time = ld.get("start_time") or "00:00"
        ld_at = f"{ld_date} {ld_time}"
        # Skip false midnight-reconnect entry if an earlier VOD spans across this timestamp
        if ld_date not in vod_dates and any(
            (vd.get("date") or "") < ld_date
            and vd.get("end_at")
            and f"{vd.get('date')} {vd.get('start_time') or '00:00'}" <= ld_at <= str(vd.get("end_at"))
            for vd in (vod_days or [])
        ):
            continue
        by_date[ld_date] = dict(ld)
    for vd in vod_days or []:
        d = vd.get("date") or ""
        if not d:
            continue
        cur = by_date.get(d)
        if cur:
            # Prefer VOD title/url but keep start_time if VOD missed it
            st = vd.get("start_time") or cur.get("start_time") or ""
            by_date[d] = {**cur, **vd, "start_time": st}
        else:
            by_date[d] = dict(vd)
    merged = list(by_date.values())
    merged.sort(key=lambda b: f"{b.get('date', '')} {b.get('start_time', '')}", reverse=True)
    return merged


def _on_soop_live_started(channel_id: str, chat_no: str, btime: int = 0) -> None:
    now = utc_now_iso()
    with transaction() as conn:
        _record_live_broadcast_day(conn, channel_id, str(chat_no), btime=btime)
        row = conn.execute("SELECT value FROM site_settings WHERE key = 'last_live_push_chat_no'").fetchone()
        if row and row["value"] == str(chat_no):
            return
        conn.execute(
            """
            INSERT INTO site_settings (key, value, updated_at)
            VALUES ('last_live_push_chat_no', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (str(chat_no), now),
        )
    send_push_notification(
        title="🔴 체온 방송 시작!",
        body=f"체온({channel_id}) 생방송이 시작되었습니다. 지금 바로 시청해 보세요!",
        url="/",
        category="live",
    )


app = FastAPI(title="체온 공홈", docs_url=None, redoc_url=None)

STATIC_DIR = BASE_DIR / "static"
STATIC_DIR.mkdir(parents=True, exist_ok=True)


@app.on_event("startup")
async def on_startup() -> None:
    init_db()
    if not os.environ.get("VERCEL"):
        start_collector(
            lambda sid, msg: _process_soop_chat_event(sid, msg),
            on_live_started=_on_soop_live_started,
            on_balloon_donation=_process_soop_balloon_event,
        )
        threading.Thread(target=_warm_soop_caches, daemon=True).start()


def _warm_soop_caches() -> None:
    try:
        _refresh_soop_notices_sync(1)
    except Exception:
        pass
    try:
        _refresh_soop_vods_sync()
    except Exception:
        pass


def _is_https_request(request: Request) -> bool:
    proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    return request.url.scheme == "https" or proto == "https"


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if _is_https_request(request):
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self' https://static.sooplive.com; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com; "
        "img-src 'self' data: blob: https://*.sooplive.com https://*.sooplive.co.kr; "
        "media-src 'self' blob:; "
        "connect-src 'self' https://*.sooplive.com wss://*.sooplive.com; "
        "frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com https://vod.sooplive.com https://vod.sooplive.co.kr; "
        "frame-ancestors 'none';"
    )
    return response


# ---------------------------------------------------------------------------
# Auth & Security Dependencies
# ---------------------------------------------------------------------------

def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _check_user_ban(user_row: dict) -> str | None:
    if user_row.get("is_blacklisted"):
        reason = user_row.get("ban_reason") or "관리자 조치"
        return f"영구 활동정지(블랙) 처리된 계정입니다. (사유: {reason})"
    ban_until = user_row.get("ban_until")
    if ban_until:
        try:
            until_dt = datetime.fromisoformat(ban_until)
            if until_dt.tzinfo is None:
                until_dt = until_dt.replace(tzinfo=timezone.utc)
            if datetime.now(timezone.utc) < until_dt:
                kst_dt = until_dt + timedelta(hours=9)
                reason = user_row.get("ban_reason") or "관리자 조치"
                return f"기간 이용정지 중인 계정입니다. (해제: {kst_dt.strftime('%Y-%m-%d %H:%M')} · 사유: {reason})"
        except Exception:
            pass
    return None


def get_current_session(request: Request) -> dict | None:
    raw_token = request.cookies.get(SESSION_COOKIE_NAME)
    if not raw_token:
        return None
    token_hash = hash_token(raw_token)
    now_ts = int(time.time())
    conn = get_connection()
    try:
        row = conn.execute(
            """
            SELECT s.token_hash, s.csrf_token, s.expires_at,
                   u.id, u.username, u.nickname, u.role, u.points,
                   u.soop_id, u.soop_verified, u.soop_silent_link, u.soop_pending_id, u.soop_verify_code,
                   u.ban_until, u.is_blacklisted, u.ban_reason, u.double_points_until,
                   u.profile_level, u.profile_tickets
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ? AND s.expires_at > ?
            """,
            (token_hash, now_ts),
        ).fetchone()
        if not row:
            return None
        user_dict = dict(row)
        if _check_user_ban(user_dict):
            return None
        return user_dict
    finally:
        conn.close()


def require_user(session: dict | None = Depends(get_current_session)) -> dict:
    if not session:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="로그인이 필요합니다.")
    return session


def require_csrf(request: Request, session: dict = Depends(require_user)) -> dict:
    if request.method.upper() in ("POST", "PUT", "PATCH", "DELETE"):
        header_token = request.headers.get("X-CSRF-Token", "")
        if not header_token or not hmac.compare_digest(header_token, session["csrf_token"]):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CSRF 토큰 검증에 실패했습니다.")
    return session


def require_admin(session: dict = Depends(require_csrf)) -> dict:
    if session["role"] not in ("admin", "staff"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="관리자 권한이 필요합니다.")
    return session


def _serialize_user(row: dict) -> dict:
    is_silent_hidden = bool(row.get("soop_silent_link")) and row.get("role") not in ("admin", "staff")
    return {
        "id": row["id"],
        "username": row["username"],
        "nickname": row["nickname"],
        "role": row["role"],
        "points": row["points"],
        "soop_id": None if is_silent_hidden else row["soop_id"],
        "soop_verified": False if is_silent_hidden else bool(row["soop_verified"]),
        "soop_pending_id": row["soop_pending_id"],
        "soop_verify_code": row["soop_verify_code"],
        "double_points_until": row.get("double_points_until"),
        "profile_level": int(row.get("profile_level") or 0),
        "profile_tickets": int(row.get("profile_tickets") or 0),
        "avatar_url": row.get("avatar_url") or "",
    }


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------

class RegisterBody(BaseModel):
    username: str = Field(min_length=3, max_length=24)
    nickname: str = Field(min_length=2, max_length=20)
    password: str = Field(min_length=8, max_length=72)


class LoginBody(BaseModel):
    username: str = Field(min_length=1, max_length=32)
    password: str = Field(min_length=1, max_length=72)


class SoopLinkRequestBody(BaseModel):
    soop_id: str = Field(min_length=2, max_length=30)


class SoopChatEventBody(BaseModel):
    soop_id: str = Field(min_length=2, max_length=30)
    message: str = Field(min_length=1, max_length=300)
    event_id: str | None = Field(default=None, max_length=80)


class PostCreateBody(BaseModel):
    tab: str = Field(min_length=1, max_length=32)
    title: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=1, max_length=5000)
    is_pinned: bool = False
    is_anonymous: bool = False
    attachments: list[dict] = Field(default_factory=list, max_length=4)


class BoardTabCreateBody(BaseModel):
    label: str = Field(min_length=1, max_length=24)
    id: str = Field(default="", max_length=24)


class EmoticonCreateBody(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    pack_name: str = Field(default="체온이모티콘(1)", max_length=40)
    glyph: str = Field(default="", max_length=16)
    image_url: str = Field(default="", max_length=300)
    gift_cost: int = Field(default=1000, ge=0, le=1000000)


class EmoticonBatchBody(BaseModel):
    pack_name: str = Field(default="체온이모티콘(1)", max_length=40)
    gift_cost: int = Field(default=1000, ge=0, le=1000000)
    items: list[EmoticonCreateBody] = Field(min_length=1, max_length=100)


class EmoticonPackPurchaseBody(BaseModel):
    pack_name: str = Field(min_length=1, max_length=40)


class PushKeysBody(BaseModel):
    p256dh: str = Field(min_length=10, max_length=300)
    auth: str = Field(min_length=6, max_length=200)


class PushSubscribeBody(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)
    keys: PushKeysBody
    notify_live: bool = True
    notify_notice: bool = True
    notify_personal: bool = True


class PushUnsubscribeBody(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)


class MarqueeBody(BaseModel):
    label: str = Field(default="📢 공지", max_length=24)
    text: str = Field(default="", max_length=300)
    text_color: str = Field(default="#9d174d", max_length=24)
    font_family: str = Field(default="default", max_length=60)


class StreamerCareerFinishBody(BaseModel):
    streamer_name: str = Field(min_length=1, max_length=40)
    concept: str = Field(min_length=1, max_length=30)
    final_tier: str = Field(min_length=1, max_length=80)
    grade: str = Field(min_length=1, max_length=8)
    career_score: int = Field(ge=0, le=500000000)
    total_balloons: int = Field(ge=0, le=500000000000)
    peak_viewers: int = Field(ge=0, le=5000000)
    awards_count: int = Field(ge=0, le=500)
    years_played: int = Field(default=1, ge=1, le=100)
    summary_text: str = Field(default="", max_length=300)


class SoopSdkConfigBody(BaseModel):
    client_id: str = Field(min_length=1, max_length=120)
    client_secret: str = Field(default="", max_length=200)


class PlaylistTrackCreateBody(BaseModel):
    playlist_id: int | None = None
    title: str = Field(min_length=1, max_length=100)
    artist: str = Field(default="체온", max_length=60)
    source_type: Literal["audio", "youtube"] = "audio"
    audio_url: str = Field(default="", max_length=400)
    youtube_url: str = Field(default="", max_length=400)


class PlaylistMetaBody(BaseModel):
    title: str = Field(min_length=1, max_length=60)
    description: str = Field(default="", max_length=120)


class AdminBulkGiftBody(BaseModel):
    gift_type: Literal["point", "item", "emoticon"] = "point"
    amount: int | None = Field(default=None, ge=1, le=1000000)
    item_id: int | None = None
    emoticon_pack: str | None = Field(default=None, max_length=60)
    message: str = Field(default="", max_length=120)
    recipient_ids: list[int] = Field(default_factory=list)
    send_all: bool = False


class SoopSdkTokenBody(BaseModel):
    code: str = Field(default="", max_length=200)
    certification_number: str = Field(default="", max_length=20)
    redirect_uri: str = Field(default="", max_length=300)


class SoopSdkMessageBody(BaseModel):
    user_id: str = Field(min_length=1, max_length=40)
    nickname: str = Field(default="", max_length=40)
    message: str = Field(min_length=1, max_length=500)
    action: str = Field(default="MESSAGE", max_length=32)


class CommentCreateBody(BaseModel):
    content: str = Field(default="", max_length=1000)
    image_url: str = Field(default="", max_length=400)


class MeAvatarBody(BaseModel):
    avatar_url: str = Field(default="", max_length=400)


class MeNicknameBody(BaseModel):
    nickname: str = Field(min_length=2, max_length=16)


class SignatureCreateBody(BaseModel):
    title: str = Field(min_length=1, max_length=60)
    balloon_count: int = Field(gt=0, le=1000000)
    category: str = Field(default="시그니처", min_length=1, max_length=24)
    description: str = Field(default="", max_length=200)
    badge: str = Field(default="💖", min_length=1, max_length=8)
    clip_url: str = Field(default="", max_length=300)
    image_url: str = Field(default="", max_length=300)
    tags: str = Field(default="", max_length=80)


class CalendarCreateBody(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    event_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    start_time: str = Field(default="20:00", pattern=r"^\d{2}:\d{2}$")
    category: Literal["live", "event", "collab", "rest"]
    description: str = Field(default="", max_length=300)
    color: str = Field(default="#ec4899", pattern=r"^#[0-9a-fA-F]{6}$")


class RedeemBody(BaseModel):
    item_id: int
    quantity: int = Field(default=1, ge=1, le=100)
    note: str = Field(default="", max_length=150)


class AdminPointAdjustBody(BaseModel):
    username: str = Field(min_length=1, max_length=32)
    delta: int = Field(ne=0, ge=-100000, le=100000)
    reason: str = Field(min_length=1, max_length=120)


class AdminRedemptionStatusBody(BaseModel):
    status: Literal["approved", "rejected"]


class StreamStatusUpdateBody(BaseModel):
    is_live: bool
    title: str = Field(min_length=1, max_length=120)
    category: str = Field(min_length=1, max_length=40)
    notice_banner: str = Field(min_length=1, max_length=200)


class ShopItemBody(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    description: str = Field(min_length=1, max_length=200)
    cost: int = Field(gt=0, le=1000000)
    stock: int = Field(ge=0, le=100000)


class RoleUpdateBody(BaseModel):
    role: Literal["user", "staff"]


class SuikaStartBody(BaseModel):
    stake: int
    forfeit_existing: bool = False


class SuikaFinishBody(BaseModel):
    run_id: int
    score: int = Field(ge=0, le=50000)
    max_tier: int = Field(ge=1, le=11)
    merges_count: int = Field(ge=0, le=5000)
    duration_sec: int = Field(ge=0, le=86400)


class SuikaForfeitBody(BaseModel):
    run_id: int


class OmokStartBody(BaseModel):
    difficulty: Literal["easy", "normal", "hard"] = "normal"
    forfeit_existing: bool = False


class OmokFinishBody(BaseModel):
    run_id: int
    result: Literal["win", "lose", "draw"]
    moves_count: int = Field(ge=0, le=225)
    duration_sec: int = Field(ge=0, le=86400)


class OmokForfeitBody(BaseModel):
    run_id: int


class OmokRoomCreateBody(BaseModel):
    stake: int


class OmokRoomMoveBody(BaseModel):
    r: int = Field(ge=0, le=14)
    c: int = Field(ge=0, le=14)


class PredictionCreateBody(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    options: list[str] = Field(min_length=2, max_length=10)
    closes_at: str | None = Field(default=None, max_length=40)


class PredictionBetBody(BaseModel):
    choice: str = Field(min_length=1, max_length=10)
    amount: int = Field(gt=0, le=1000000)


class PredictionSettleBody(BaseModel):
    winner: str = Field(min_length=1, max_length=10)


class GiftSendBody(BaseModel):
    recipient: str = Field(min_length=1, max_length=32)
    gift_type: Literal["point", "item", "emoticon", "voucher"]
    amount: int | None = Field(default=None, ge=10, le=1000000)
    item_id: int | None = None
    emoticon_id: str | None = Field(default=None, max_length=64)
    voucher_value: int | None = None
    quantity: int = Field(default=1, ge=1, le=50)
    message: str = Field(default="", max_length=120)


class AdminGrantVoucherBody(BaseModel):
    recipient: str = Field(min_length=1, max_length=32)
    point_value: Literal[1000, 5000, 10000]
    quantity: int = Field(default=1, ge=1, le=100)
    message: str = Field(default="", max_length=120)


class OpenVoucherBody(BaseModel):
    point_value: Literal[1000, 5000, 10000]


# ---------------------------------------------------------------------------
# Auth Endpoints
# ---------------------------------------------------------------------------

@app.post("/api/auth/register")
def register(body: RegisterBody, request: Request, response: Response):
    ip = _client_ip(request)
    if not rate_limiter.allow(f"register:{ip}", limit=10, window_seconds=300):
        raise HTTPException(status_code=429, detail="요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.")

    username = body.username.strip()
    if not re.fullmatch(r"[a-zA-Z0-9_]{3,24}", username):
        raise HTTPException(status_code=400, detail="아이디는 영문, 숫자, 밑줄(_) 3~24자만 가능합니다.")

    nickname = clean_text(body.nickname, 20)
    if len(nickname) < 2:
        raise HTTPException(status_code=400, detail="닉네임은 2자 이상이어야 합니다.")

    pw_hash = hash_password(body.password)
    now = utc_now_iso()

    with transaction() as conn:
        exists = conn.execute(
            "SELECT id FROM users WHERE username = ? OR nickname = ?",
            (username, nickname),
        ).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="이미 사용 중인 아이디 또는 닉네임입니다.")

        cur = conn.execute(
            """
            INSERT INTO users (username, nickname, password_hash, role, points, created_at)
            VALUES (?, ?, ?, 'user', 2000, ?)
            """,
            (username, nickname, pw_hash, now),
        )
        user_id = cur.lastrowid
        conn.execute(
            """
            INSERT INTO point_ledger (user_id, delta, balance_after, reason, source, idempotency_key, created_at)
            VALUES (?, 2000, 2000, '신규 가입 환영 포인트', 'admin', ?, ?)
            """,
            (user_id, f"welcome:{user_id}", now),
        )

        raw_session, csrf_token = generate_session_tokens()
        conn.execute(
            """
            INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (hash_token(raw_session), user_id, csrf_token, int(time.time()) + SESSION_TTL_SECONDS, now),
        )

        user_row = dict(conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone())

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_session,
        httponly=True,
        samesite="lax",
        secure=_is_https_request(request),
        max_age=SESSION_TTL_SECONDS,
        path="/",
    )
    return {"user": _serialize_user(user_row), "csrf_token": csrf_token}


@app.post("/api/auth/login")
def login(body: LoginBody, request: Request, response: Response):
    ip = _client_ip(request)
    if not rate_limiter.allow(f"login:{ip}", limit=15, window_seconds=300):
        raise HTTPException(status_code=429, detail="로그인 시도가 너무 많습니다. 5분 후 다시 시도해 주세요.")

    conn = get_connection()
    try:
        user = conn.execute("SELECT * FROM users WHERE username = ?", (body.username.strip(),)).fetchone()
    finally:
        conn.close()

    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="아이디 또는 비밀번호가 올바르지 않습니다.")

    ban_msg = _check_user_ban(dict(user))
    if ban_msg:
        raise HTTPException(status_code=403, detail=ban_msg)

    raw_session, csrf_token = generate_session_tokens()
    now = utc_now_iso()
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (hash_token(raw_session), user["id"], csrf_token, int(time.time()) + SESSION_TTL_SECONDS, now),
        )

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_session,
        httponly=True,
        samesite="lax",
        secure=_is_https_request(request),
        max_age=SESSION_TTL_SECONDS,
        path="/",
    )
    return {"user": _serialize_user(dict(user)), "csrf_token": csrf_token}


@app.post("/api/auth/logout")
def logout(request: Request, response: Response, session: dict = Depends(require_csrf)):
    raw_token = request.cookies.get(SESSION_COOKIE_NAME)
    if raw_token:
        with transaction() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (hash_token(raw_token),))
    response.delete_cookie(SESSION_COOKIE_NAME, path="/")
    return {"ok": True}


@app.get("/api/auth/me")
def me(session: dict | None = Depends(get_current_session)):
    if not session:
        return {"user": None, "csrf_token": None}
    return {"user": _serialize_user(session), "csrf_token": session["csrf_token"]}


@app.post("/api/me/avatar")
def update_my_avatar(body: MeAvatarBody, session: dict = Depends(require_csrf)):
    avatar_url = (body.avatar_url or "").strip()[:400]
    if avatar_url and not avatar_url.startswith(("/uploads/", "http://", "https://")):
        raise HTTPException(status_code=400, detail="올바른 이미지 주소가 아닙니다.")
    with transaction() as conn:
        conn.execute("UPDATE users SET avatar_url = ? WHERE id = ?", (avatar_url, session["id"]))
        row = conn.execute("SELECT * FROM users WHERE id = ?", (session["id"],)).fetchone()
    return {"ok": True, "user": _serialize_user(dict(row))}


@app.post("/api/me/nickname")
def update_my_nickname(body: MeNicknameBody, session: dict = Depends(require_csrf)):
    nick = clean_text(body.nickname, 16)
    if len(nick) < 2:
        raise HTTPException(status_code=400, detail="닉네임은 2자 이상 입력해 주세요.")
    with transaction() as conn:
        dup = conn.execute(
            "SELECT id FROM users WHERE LOWER(nickname) = LOWER(?) AND id != ?",
            (nick, session["id"]),
        ).fetchone()
        if dup:
            raise HTTPException(status_code=409, detail="이미 사용 중인 닉네임입니다.")
        conn.execute("UPDATE users SET nickname = ? WHERE id = ?", (nick, session["id"]))
        row = conn.execute("SELECT * FROM users WHERE id = ?", (session["id"],)).fetchone()
    return {"ok": True, "user": _serialize_user(dict(row))}


@app.get("/api/me/activity")
def my_activity(session: dict = Depends(require_user)):
    conn = get_connection()
    try:
        posts = conn.execute(
            """
            SELECT p.id, p.tab, p.title, p.is_anonymous, p.is_hidden, p.views, p.created_at,
                   (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count,
                   (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS like_count
            FROM posts p
            WHERE p.author_id = ?
            ORDER BY p.id DESC LIMIT 50
            """,
            (session["id"],),
        ).fetchall()
        comments = conn.execute(
            """
            SELECT c.id, c.post_id, c.content, c.created_at,
                   p.title AS post_title, p.tab AS post_tab
            FROM comments c
            JOIN posts p ON p.id = c.post_id
            WHERE c.author_id = ?
            ORDER BY c.id DESC LIMIT 50
            """,
            (session["id"],),
        ).fetchall()
        return {
            "user": _serialize_user(session),
            "posts": [dict(p) for p in posts],
            "comments": [dict(c) for c in comments],
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# SOOP Account Link & Chat Point Integration
# ---------------------------------------------------------------------------

@app.post("/api/soop/link/request")
def request_soop_link(body: SoopLinkRequestBody, session: dict = Depends(require_csrf)):
    soop_id = body.soop_id.strip().lower()
    if not re.fullmatch(r"[a-z0-9_.-]{2,30}", soop_id):
        raise HTTPException(status_code=400, detail="SOOP 아이디 형식이 올바르지 않습니다.")

    code = generate_soop_verify_code()
    with transaction() as conn:
        owner = conn.execute(
            "SELECT id FROM users WHERE soop_id = ? AND soop_verified = 1 AND id != ?",
            (soop_id, session["id"]),
        ).fetchone()
        if owner:
            raise HTTPException(status_code=409, detail="이미 다른 계정에 연동된 SOOP 아이디입니다.")

        conn.execute(
            """
            UPDATE users
            SET soop_pending_id = ?, soop_verify_code = ?
            WHERE id = ?
            """,
            (soop_id, code, session["id"]),
        )
    return {"soop_pending_id": soop_id, "soop_verify_code": code}


@app.post("/api/soop/link/verify-station")
def verify_soop_station(session: dict = Depends(require_csrf)):
    pending_id = session.get("soop_pending_id")
    code = session.get("soop_verify_code")
    if not pending_id or not code:
        raise HTTPException(status_code=400, detail="먼저 SOOP 아이디를 입력하고 인증 코드를 발급해 주세요.")

    api_url = f"https://chapi.sooplive.com/api/{pending_id}/station"
    req = urllib.request.Request(
        api_url,
        headers={
            "User-Agent": "Mozilla/5.0",
            "Referer": f"https://www.sooplive.com/station/{pending_id}",
            "Origin": "https://www.sooplive.com",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=502, detail="SOOP 방송국 정보를 불러오지 못했습니다. 아이디를 확인해 주세요.")

    station = payload.get("station") or {}
    display = station.get("display") or {}
    profile_text = str(display.get("profile_text") or "")
    station_title = str(station.get("station_title") or "")
    combined = f"{profile_text}\n{station_title}".upper()

    if code.upper() not in combined:
        raise HTTPException(
            status_code=400,
            detail=f"SOOP 방송국({pending_id}) 소개글에서 인증 코드({code})를 찾지 못했습니다. 소개글 저장 후 다시 눌러주세요.",
        )

    with transaction() as conn:
        already = conn.execute(
            "SELECT id FROM users WHERE soop_id = ? AND soop_verified = 1 AND id != ?",
            (pending_id, session["id"]),
        ).fetchone()
        if already:
            raise HTTPException(status_code=409, detail="이미 다른 계정에 연동된 SOOP 아이디입니다.")
        conn.execute(
            """
            UPDATE users
            SET soop_id = ?, soop_verified = 1, soop_pending_id = NULL, soop_verify_code = NULL
            WHERE id = ?
            """,
            (pending_id, session["id"]),
        )
    return {"soop_id": pending_id, "message": f"SOOP 계정({pending_id}) 인증 및 연동이 완료되었습니다! 이제 소개글에서 코드를 지우셔도 계속 연동됩니다."}


@app.delete("/api/soop/link")
def unlink_soop(session: dict = Depends(require_csrf)):
    with transaction() as conn:
        conn.execute(
            """
            UPDATE users
            SET soop_id = NULL, soop_verified = 0, soop_pending_id = NULL, soop_verify_code = NULL
            WHERE id = ?
            """,
            (session["id"],),
        )
    return {"ok": True}


def _process_soop_chat_event(soop_id_raw: str, message_raw: str, event_id: str | None = None) -> dict:
    soop_id = soop_id_raw.strip().lower()
    msg = clean_text(message_raw, 300)
    now_ts = time.time()
    today = today_kst_str()

    with transaction() as conn:
        if any(k in msg for k in ("룰렛", "당첨", "🎰", "🎲")) and (re.search(r"\d+", msg) or any(sep in msg for sep in (":", "→", "->"))):
            _try_match_roulette_bot_chat(conn, msg)

        verify_match = re.match(r"^!인증\s+(PINK-\d{4})$", msg.strip(), re.IGNORECASE)
        if verify_match:
            code = verify_match.group(1).upper()
            pending_user = conn.execute(
                """
                SELECT id, nickname FROM users
                WHERE LOWER(TRIM(COALESCE(soop_pending_id, ''))) = ? AND UPPER(TRIM(COALESCE(soop_verify_code, ''))) = ?
                """,
                (soop_id, code),
            ).fetchone()
            if not pending_user:
                return {"status": "ignored", "reason": "일치하는 인증 대기 요청이 없습니다."}

            already = conn.execute(
                "SELECT id FROM users WHERE LOWER(TRIM(COALESCE(soop_id, ''))) = ? AND soop_verified = 1 AND id != ?",
                (soop_id, pending_user["id"]),
            ).fetchone()
            if already:
                return {"status": "rejected", "reason": "이미 다른 계정에 연동된 SOOP 아이디입니다."}

            conn.execute(
                """
                UPDATE users
                SET soop_id = ?, soop_verified = 1, soop_silent_link = 0, soop_pending_id = NULL, soop_verify_code = NULL
                WHERE id = ?
                """,
                (soop_id, pending_user["id"]),
            )
            return {
                "status": "verified",
                "soop_id": soop_id,
                "user_id": pending_user["id"],
                "message": f"SOOP 계정({soop_id}) 인증 및 연동이 완료되었습니다!",
            }

        user = conn.execute(
            "SELECT id, points FROM users WHERE LOWER(TRIM(COALESCE(soop_id, ''))) = ? AND soop_verified = 1",
            (soop_id,),
        ).fetchone()
        if not user:
            return {"status": "ignored", "reason": "연동(인증)된 SOOP 아이디가 아닙니다."}

        tracker = conn.execute(
            "SELECT last_awarded_ts, daily_date, daily_points FROM soop_chat_tracker WHERE soop_id = ?",
            (soop_id,),
        ).fetchone()

        last_ts = float(tracker["last_awarded_ts"]) if tracker else 0.0
        daily_points = int(tracker["daily_points"]) if (tracker and tracker["daily_date"] == today) else 0

        if CHAT_COOLDOWN_SECONDS > 0 and now_ts - last_ts < CHAT_COOLDOWN_SECONDS:
            remaining = round(CHAT_COOLDOWN_SECONDS - (now_ts - last_ts), 1)
            return {"status": "cooldown", "reason": f"도배 방지 쿨타임 중 ({remaining}초 남음)"}

        is_double = is_double_points_active(conn, user["id"])
        actual_award = CHAT_POINTS_PER_MSG * (2 if is_double else 1)
        effective_cap = CHAT_DAILY_CAP_POINTS * (2 if is_double else 1)
        if daily_points + actual_award > effective_cap:
            return {"status": "capped", "reason": f"일일 채팅 포인트 상한({effective_cap:,}P)에 도달했습니다."}

        idem_key = f"soop_chat:{event_id}" if event_id else None
        applied, new_balance = apply_point_delta(
            conn,
            user["id"],
            CHAT_POINTS_PER_MSG,
            f"SOOP 채팅 참여 적립 ({soop_id})",
            "soop_chat",
            idempotency_key=idem_key,
        )
        if not applied:
            return {"status": "duplicate", "balance": new_balance}

        conn.execute(
            """
            INSERT INTO soop_chat_tracker (soop_id, last_awarded_ts, daily_date, daily_points)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(soop_id) DO UPDATE SET
                last_awarded_ts = excluded.last_awarded_ts,
                daily_date = excluded.daily_date,
                daily_points = excluded.daily_points
            """,
            (soop_id, now_ts, today, daily_points + actual_award),
        )
        return {
            "status": "awarded",
            "awarded": actual_award,
            "balance": new_balance,
            "daily_points": daily_points + actual_award,
            "daily_cap": effective_cap,
        }


@app.get("/api/integrations/soop/collector/status")
def soop_collector_status(session: dict | None = Depends(get_current_session)):
    is_mgr = bool(session and session.get("role") in ("admin", "staff"))
    is_silent_hidden = bool(session and session.get("soop_silent_link") and not is_mgr)
    my_soop = (session.get("soop_id") or "") if (session and session.get("soop_verified") and not is_silent_hidden) else None
    st = get_collector_status(my_soop, include_all=False)
    if session:
        conn = get_connection()
        try:
            row = conn.execute(
                "SELECT COUNT(*) AS cnt, COALESCE(SUM(delta), 0) AS total FROM point_ledger WHERE user_id = ? AND source = 'soop_chat'",
                (session["id"],),
            ).fetchone()
            u_pt_row = conn.execute("SELECT points FROM users WHERE id = ?", (session["id"],)).fetchone()
            st["my_points"] = int(u_pt_row["points"] or 0) if u_pt_row else None
            st["messages_seen"] = int(row["cnt"] or 0)
            st["points_awarded"] = int(row["total"] or 0)
            st["my_chat_points"] = int(row["total"] or 0)
        finally:
            conn.close()
    else:
        st["messages_seen"] = 0
        st["points_awarded"] = 0
        st["my_chat_points"] = 0
        st["my_points"] = None
    return st


@app.post("/api/integrations/soop/chat-events")
async def ingest_soop_chat_event(
    body: SoopChatEventBody,
    request: Request,
    session: dict | None = Depends(get_current_session),
):
    """Receives SOOP chat events from an authorized Chat Collector (HMAC signed)
    OR from an authenticated user/admin using the built-in test simulator (with CSRF).
    """
    raw_body = await request.body()
    sig = request.headers.get("X-Soop-Signature")
    is_signed_collector = verify_soop_signature(raw_body, sig)

    if not is_signed_collector:
        if not session:
            raise HTTPException(status_code=401, detail="유효한 서명 또는 로그인이 필요합니다.")
        header_csrf = request.headers.get("X-CSRF-Token", "")
        if not header_csrf or not hmac.compare_digest(header_csrf, session["csrf_token"]):
            raise HTTPException(status_code=403, detail="CSRF 토큰이 유효하지 않습니다.")
        if not _has_broadcaster_power(session):
            raise HTTPException(status_code=403, detail="서명되지 않은 채팅 이벤트 전송 권한이 없습니다.")

    return _process_soop_chat_event(body.soop_id, body.message, body.event_id)


def _get_setting(conn, key: str) -> str:
    row = conn.execute("SELECT value FROM site_settings WHERE key = ?", (key,)).fetchone()
    return str(row["value"]) if row else ""


def _set_setting(conn, key: str, value: str) -> None:
    conn.execute(
        """
        INSERT INTO site_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        """,
        (key, value, utc_now_iso()),
    )


def _post_soop_form(url: str, params: dict[str, str]) -> dict:
    encoded = urllib.parse.urlencode(params).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=encoded,
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "*/*",
            "User-Agent": "Mozilla/5.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="ignore")
        raise HTTPException(status_code=502, detail=f"SOOP API 오류 ({exc.code}): {err_body or exc.reason}")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SOOP API 연결 실패: {exc}")


@app.get("/api/admin/soop-sdk/config")
def get_soop_sdk_config(admin: dict = Depends(require_admin)):
    if not _has_broadcaster_power(admin):
        raise HTTPException(status_code=403, detail="최고관리자만 SOOP API 키 설정을 조회할 수 있습니다.")
    conn = get_connection()
    try:
        client_id = _get_setting(conn, "soop_client_id")
        has_secret = bool(_get_setting(conn, "soop_client_secret"))
        access_token = _get_setting(conn, "soop_access_token")
        refresh_token = _get_setting(conn, "soop_refresh_token")
        expires_at = _get_setting(conn, "soop_token_expires_at")
        return {
            "client_id": client_id,
            "has_secret": has_secret,
            "has_token": bool(access_token),
            "has_refresh": bool(refresh_token),
            "access_token": access_token,
            "token_expires_at": int(expires_at) if expires_at.isdigit() else 0,
        }
    finally:
        conn.close()


@app.put("/api/admin/soop-sdk/config")
def save_soop_sdk_config(body: SoopSdkConfigBody, admin: dict = Depends(require_admin)):
    if not _has_broadcaster_power(admin):
        raise HTTPException(status_code=403, detail="최고관리자만 SOOP API 키 설정을 변경할 수 있습니다.")
    client_id = body.client_id.strip()
    client_secret = body.client_secret.strip()
    with transaction() as conn:
        _set_setting(conn, "soop_client_id", client_id)
        if client_secret:
            _set_setting(conn, "soop_client_secret", client_secret)
    return {"ok": True}


@app.post("/api/admin/soop-sdk/token")
def issue_soop_sdk_token(body: SoopSdkTokenBody, admin: dict = Depends(require_admin)):
    if not _has_broadcaster_power(admin):
        raise HTTPException(status_code=403, detail="최고관리자만 SOOP 토큰을 발급할 수 있습니다.")
    conn = get_connection()
    try:
        client_id = _get_setting(conn, "soop_client_id")
        client_secret = _get_setting(conn, "soop_client_secret")
    finally:
        conn.close()

    if not client_id or not client_secret:
        raise HTTPException(status_code=400, detail="먼저 SOOP Client ID와 Client Secret을 저장하세요.")

    auth_code = body.code.strip()
    if not auth_code and body.certification_number.strip():
        cert = body.certification_number.strip()
        if not cert.isdigit():
            raise HTTPException(status_code=400, detail="SOOP 앱 6자리 숫자 인증번호를 입력하세요.")
        code_resp = _post_soop_form(
            "https://openapi.sooplive.com/auth/code",
            {
                "client_id": client_id,
                "auth_type": "api",
                "certification_number": cert,
                "scope": "broad_access_chatinfo",
            },
        )
        auth_code = str(code_resp.get("code") or "").strip()
        if not auth_code:
            raise HTTPException(status_code=502, detail="SOOP 인증 코드(code)를 받지 못했습니다.")

    if not auth_code:
        raise HTTPException(status_code=400, detail="OAuth code 또는 6자리 인증번호가 필요합니다.")

    token_params = {
        "grant_type": "authorization_code",
        "client_id": client_id,
        "client_secret": client_secret,
        "code": auth_code,
    }
    if body.redirect_uri.strip():
        token_params["redirect_uri"] = body.redirect_uri.strip()

    token_resp = _post_soop_form("https://openapi.sooplive.com/auth/token", token_params)
    access_token = str(token_resp.get("access_token") or "").strip()
    refresh_token = str(token_resp.get("refresh_token") or "").strip()
    expires_in = int(token_resp.get("expires_in") or 28800)
    if not access_token:
        raise HTTPException(status_code=502, detail="SOOP access_token 발급에 실패했습니다.")

    expires_at = int(time.time()) + expires_in
    with transaction() as conn:
        _set_setting(conn, "soop_access_token", access_token)
        if refresh_token:
            _set_setting(conn, "soop_refresh_token", refresh_token)
        _set_setting(conn, "soop_token_expires_at", str(expires_at))

    return {"access_token": access_token, "expires_in": expires_in, "token_expires_at": expires_at}


@app.post("/api/admin/soop-sdk/refresh")
def refresh_soop_sdk_token(admin: dict = Depends(require_admin)):
    conn = get_connection()
    try:
        client_id = _get_setting(conn, "soop_client_id")
        client_secret = _get_setting(conn, "soop_client_secret")
        refresh_token = _get_setting(conn, "soop_refresh_token")
    finally:
        conn.close()

    if not (client_id and client_secret and refresh_token):
        raise HTTPException(status_code=400, detail="갱신할 SOOP refresh_token 또는 API 키가 없습니다.")

    token_resp = _post_soop_form(
        "https://openapi.sooplive.com/auth/token",
        {
            "grant_type": "refresh_token",
            "client_id": client_id,
            "client_secret": client_secret,
            "refresh_token": refresh_token,
        },
    )
    access_token = str(token_resp.get("access_token") or "").strip()
    new_refresh = str(token_resp.get("refresh_token") or refresh_token).strip()
    expires_in = int(token_resp.get("expires_in") or 28800)
    if not access_token:
        raise HTTPException(status_code=502, detail="SOOP 토큰 갱신에 실패했습니다.")

    expires_at = int(time.time()) + expires_in
    with transaction() as conn:
        _set_setting(conn, "soop_access_token", access_token)
        _set_setting(conn, "soop_refresh_token", new_refresh)
        _set_setting(conn, "soop_token_expires_at", str(expires_at))

    return {"access_token": access_token, "expires_in": expires_in, "token_expires_at": expires_at}


@app.post("/api/integrations/soop/sdk-message")
def ingest_soop_sdk_message(body: SoopSdkMessageBody, admin: dict = Depends(require_admin)):
    sender_id = body.user_id.strip().lower()
    msg = body.message.strip()
    collector_state["connected"] = True
    collector_state["status_text"] = f"🟢 공식 SOOP Chat SDK 연결됨 ({collector_state['channel_id']})"
    collector_state["messages_seen"] += 1
    collector_state["last_updated"] = time.time()

    res = _process_soop_chat_event(sender_id, msg)
    if res.get("status") == "awarded":
        collector_state["points_awarded"] += int(res.get("awarded", 0))
        collector_state["recent_logs"].appendleft(
            {"soop_id": sender_id, "text": f"+{res.get('awarded')}P 채팅 적립 ({sender_id})"}
        )
    elif res.get("status") == "verified":
        collector_state["recent_logs"].appendleft(
            {"soop_id": sender_id, "text": f"✅ 인증완료 · {sender_id}"}
        )
    return res


# ---------------------------------------------------------------------------
# SOOP Station Board Notices (Live Sync)
# ---------------------------------------------------------------------------

SOOP_NOTICE_STATION_ID = "leeso0403"
SOOP_NOTICE_BOARD_ID = "117677437"
SOOP_NOTICE_BOARD_URL = f"https://www.sooplive.com/station/{SOOP_NOTICE_STATION_ID}/board/{SOOP_NOTICE_BOARD_ID}"
_soop_notice_cache: dict = {"ts": 0.0, "posts": []}


def _strip_html(raw_html: str) -> str:
    text = re.sub(r"<[^>]+>", " ", raw_html or "")
    text = html_lib.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def _extract_soop_images(raw_html: str) -> list[str]:
    urls = re.findall(r'<img[^>]+src=["\']([^"\']+)["\']', raw_html or "", re.I)
    photos = []
    stickers = []
    seen = set()
    for u in urls:
        if u.startswith("//"):
            u = "https:" + u
        if not re.match(r"^https://[a-zA-Z0-9.-]+\.sooplive\.com/", u):
            continue
        if u in seen:
            continue
        seen.add(u)
        if "stimg.sooplive.com" in u:
            photos.append(u)
        else:
            stickers.append(u)
    return (photos + stickers)[:4]


_soop_notice_pages_cache: dict[int, dict] = {}


_soop_notice_refreshing: set[int] = set()


def _refresh_soop_notices_sync(page: int) -> dict:
    now = time.time()
    cached = _soop_notice_pages_cache.get(page)
    api_url = (
        f"https://chapi.sooplive.com/api/{SOOP_NOTICE_STATION_ID}/board/{SOOP_NOTICE_BOARD_ID}"
        f"?page={page}&per_page=20&field=title,contents,user_nick,user_id"
    )
    req = urllib.request.Request(
        api_url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "application/json, text/plain, */*",
            "Referer": SOOP_NOTICE_BOARD_URL,
            "Origin": "https://www.sooplive.com",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        items = payload.get("data") or []
        meta = payload.get("meta") or {}
        posts = []
        for item in items:
            title_no = item.get("title_no")
            if not title_no:
                continue
            counts = item.get("count") or {}
            content_obj = item.get("content") or {}
            raw_content = content_obj.get("content", "") if isinstance(content_obj, dict) else ""
            images = _extract_soop_images(raw_content)
            posts.append(
                {
                    "title_no": title_no,
                    "title": item.get("title_name") or "(제목 없음)",
                    "author": item.get("user_nick") or SOOP_NOTICE_STATION_ID,
                    "reg_date": item.get("reg_date") or "",
                    "read_cnt": counts.get("read_cnt", 0),
                    "comment_cnt": counts.get("comment_cnt", 0),
                    "like_cnt": counts.get("like_cnt", 0),
                    "is_pinned": int(item.get("notice_yn") or 0) > 0,
                    "preview": _strip_html(raw_content)[:120],
                    "images": images,
                    "thumbnail": images[0] if images else None,
                    "url": f"https://www.sooplive.com/station/{SOOP_NOTICE_STATION_ID}/post/{title_no}",
                }
            )
        out = {
            "posts": posts,
            "board_url": SOOP_NOTICE_BOARD_URL,
            "current_page": int(meta.get("current_page") or page),
            "last_page": int(meta.get("last_page") or page),
            "total": int(meta.get("total") or len(posts)),
        }
        _soop_notice_pages_cache[page] = {"ts": now, "payload": out}
        return out
    except Exception:
        if cached:
            return cached["payload"]
        return {
            "posts": [],
            "board_url": SOOP_NOTICE_BOARD_URL,
            "current_page": page,
            "last_page": page,
            "total": 0,
            "error": "SOOP 공지사항을 불러오는 중 일시적인 오류가 발생했습니다.",
        }
    finally:
        _soop_notice_refreshing.discard(page)


@app.get("/api/soop/notices")
def get_soop_notices(page: int = 1):
    page = max(1, min(page, 100))
    now = time.time()
    cached = _soop_notice_pages_cache.get(page)
    if cached:
        if now - cached["ts"] >= 180 and page not in _soop_notice_refreshing:
            _soop_notice_refreshing.add(page)
            threading.Thread(target=_refresh_soop_notices_sync, args=(page,), daemon=True).start()
        return cached["payload"]
    return _refresh_soop_notices_sync(page)


_soop_vod_cache: dict = {"ts": 0.0, "vods": []}
_soop_vod_refreshing = False


def _refresh_soop_vods_sync() -> dict:
    global _soop_vod_refreshing
    vod_page_url = f"https://www.sooplive.com/station/{SOOP_NOTICE_STATION_ID}/vod"
    now = time.time()
    try:
        items = []
        for ep in ("all", "review"):
            api_url = f"https://chapi.sooplive.com/api/{SOOP_NOTICE_STATION_ID}/vods/{ep}?page=1&per_page=30"
            req = urllib.request.Request(
                api_url,
                headers={
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                    "Accept": "application/json, text/plain, */*",
                    "Referer": vod_page_url,
                    "Origin": "https://www.sooplive.com",
                },
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            items = payload.get("data") or []
            if items:
                break
        vods = []
        broadcast_days = []
        for item in items:
            title_no = item.get("title_no")
            if not title_no:
                continue
            ucc = item.get("ucc") or {}
            thumb = str(ucc.get("thumb") or "")
            if thumb.startswith("//"):
                thumb = "https:" + thumb
            if not thumb.startswith("https://"):
                thumb = ""
            counts = item.get("count") or {}
            reg_date_str = str(item.get("reg_date") or "").strip()
            duration_ms = int(ucc.get("total_file_duration") or 0)
            started_date = reg_date_str[:10]
            started_time = reg_date_str[11:16] if len(reg_date_str) >= 16 else ""
            end_at = ""
            if reg_date_str:
                norm_dt = reg_date_str.replace(".", "-")[:19]
                for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"):
                    try:
                        reg_dt = datetime.strptime(norm_dt[: len("2026-12-28 01:20:00") if fmt.endswith("%S") else 16], fmt)
                        start_dt = reg_dt - timedelta(milliseconds=duration_ms) if duration_ms > 0 else reg_dt
                        started_date = start_dt.strftime("%Y-%m-%d")
                        started_time = start_dt.strftime("%H:%M")
                        end_at = reg_dt.strftime("%Y-%m-%d %H:%M")
                        break
                    except Exception:
                        continue
            title = item.get("title_name") or "(제목 없음)"
            vod_url = f"https://vod.sooplive.com/player/{title_no}"
            vods.append(
                {
                    "title_no": title_no,
                    "title": title,
                    "reg_date": reg_date_str,
                    "started_date": started_date,
                    "started_time": started_time,
                    "thumb": thumb,
                    "read_cnt": counts.get("read_cnt", 0),
                    "url": vod_url,
                }
            )
            if started_date:
                broadcast_days.append(
                    {
                        "date": started_date,
                        "start_time": started_time,
                        "end_at": end_at,
                        "title": title,
                        "url": vod_url,
                    }
                )
        vods.sort(key=lambda v: v["reg_date"], reverse=True)
        broadcast_days.sort(key=lambda b: f"{b['date']} {b['start_time']}", reverse=True)
        vods = vods[:8]
        _soop_vod_cache["ts"] = now
        _soop_vod_cache["vods"] = vods
        _soop_vod_cache["broadcast_days"] = broadcast_days
        if vods:
            try:
                with transaction() as conn:
                    conn.execute(
                        """
                        INSERT INTO site_settings (key, value, updated_at)
                        VALUES ('soop_vods_backup', ?, ?)
                        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                        """,
                        (json.dumps({"vods": vods, "broadcast_days": broadcast_days}, ensure_ascii=False), utc_now_iso()),
                    )
            except Exception:
                pass
        return {"vods": vods, "broadcast_days": broadcast_days, "vod_page_url": vod_page_url}
    except Exception:
        if not _soop_vod_cache["vods"]:
            try:
                conn = get_connection()
                try:
                    row = conn.execute("SELECT value FROM site_settings WHERE key = 'soop_vods_backup'").fetchone()
                    if row and row["value"]:
                        bk = json.loads(row["value"])
                        _soop_vod_cache["vods"] = bk.get("vods") or []
                        _soop_vod_cache["broadcast_days"] = bk.get("broadcast_days") or []
                finally:
                    conn.close()
            except Exception:
                pass
        return {
            "vods": _soop_vod_cache["vods"],
            "broadcast_days": _soop_vod_cache.get("broadcast_days", []),
            "vod_page_url": vod_page_url,
            "error": "SOOP 다시보기를 불러오는 중 일시적인 오류가 발생했습니다.",
        }
    finally:
        _soop_vod_refreshing = False


@app.get("/api/soop/vods")
def get_soop_vods():
    global _soop_vod_refreshing
    vod_page_url = f"https://www.sooplive.com/station/{SOOP_NOTICE_STATION_ID}/vod"
    now = time.time()
    if not _soop_vod_cache["vods"]:
        try:
            conn = get_connection()
            try:
                row = conn.execute("SELECT value FROM site_settings WHERE key = 'soop_vods_backup'").fetchone()
                if row and row["value"]:
                    bk = json.loads(row["value"])
                    _soop_vod_cache["vods"] = bk.get("vods") or []
                    _soop_vod_cache["broadcast_days"] = bk.get("broadcast_days") or []
            finally:
                conn.close()
        except Exception:
            pass
    if _soop_vod_cache["vods"]:
        if now - _soop_vod_cache["ts"] >= 180 and not _soop_vod_refreshing:
            _soop_vod_refreshing = True
            threading.Thread(target=_refresh_soop_vods_sync, daemon=True).start()
        return {
            "vods": _soop_vod_cache["vods"],
            "broadcast_days": _merge_broadcast_days(_soop_vod_cache.get("broadcast_days", [])),
            "vod_page_url": vod_page_url,
        }
    res = _refresh_soop_vods_sync()
    res["broadcast_days"] = _merge_broadcast_days(res.get("broadcast_days", []))
    return res


# ---------------------------------------------------------------------------
# Stream Status, Board, Signatures, Calendar
# ---------------------------------------------------------------------------

_stream_live_cache: dict = {"ts": 0.0, "data": None}


@app.get("/api/stream/status")
def get_stream_status():
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM stream_status WHERE id = 1").fetchone()
        base = dict(row) if row else {
            "streamer_name": "체온",
            "soop_channel_id": SOOP_NOTICE_STATION_ID,
            "is_live": 0,
            "title": "",
            "category": "",
            "notice_banner": "",
        }
    finally:
        conn.close()

    channel_id = base.get("soop_channel_id") or SOOP_NOTICE_STATION_ID
    now = time.time()
    if _stream_live_cache["data"] and now - _stream_live_cache["ts"] < 20:
        return _stream_live_cache["data"]

    station_url = f"https://www.sooplive.com/station/{channel_id}"
    api_url = f"https://chapi.sooplive.com/api/{channel_id}/station"
    req = urllib.request.Request(
        api_url,
        headers={
            "User-Agent": "Mozilla/5.0",
            "Referer": station_url,
            "Origin": "https://www.sooplive.com",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=3) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        broad = payload.get("broad")
        if isinstance(broad, dict) and broad.get("broad_no"):
            broad_no = broad["broad_no"]
            base["is_live"] = 1
            base["title"] = broad.get("broad_title") or base.get("title") or "생방송 중!"
            base["viewers"] = int(broad.get("current_sum_viewer") or 0)
            base["live_url"] = f"https://play.sooplive.com/{channel_id}/{broad_no}"
        else:
            base["is_live"] = 0
            base["viewers"] = 0
            base["live_url"] = station_url
        base["auto_synced"] = True
        _stream_live_cache["ts"] = now
        _stream_live_cache["data"] = base
    except Exception:
        base["live_url"] = station_url
        base["auto_synced"] = False
    return base


@app.put("/api/stream/status")
def update_stream_status(body: StreamStatusUpdateBody, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        conn.execute(
            """
            UPDATE stream_status
            SET is_live = ?, title = ?, category = ?, notice_banner = ?, updated_at = ?
            WHERE id = 1
            """,
            (
                1 if body.is_live else 0,
                clean_text(body.title, 120),
                clean_text(body.category, 40),
                clean_text(body.notice_banner, 200),
                utc_now_iso(),
            ),
        )
        row = conn.execute("SELECT * FROM stream_status WHERE id = 1").fetchone()
        return dict(row)


ALLOWED_IMAGE_EXTS = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp",
}
ALLOWED_VIDEO_EXTS = {
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
}
ALLOWED_AUDIO_EXTS = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
}


def _verify_magic_bytes(ext: str, head: bytes) -> bool:
    if ext in (".jpg", ".jpeg"):
        return head.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return head.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".gif":
        return head.startswith((b"GIF87a", b"GIF89a"))
    if ext == ".webp":
        return head.startswith(b"RIFF") and head[8:12] == b"WEBP"
    if ext in (".mp4", ".mov"):
        return b"ftyp" in head[:16]
    if ext == ".webm":
        return head.startswith(b"\x1a\x45\xdf\xa3")
    if ext == ".mp3":
        return head.startswith(b"ID3") or (len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0)
    if ext == ".wav":
        return head.startswith(b"RIFF") and head[8:12] == b"WAVE"
    return False


def _sanitize_attachments(raw_list: list[dict]) -> list[dict]:
    cleaned = []
    for item in raw_list[:4]:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url", ""))
        kind = str(item.get("kind", ""))
        name = clean_text(str(item.get("name", "file")), 80)
        if not re.fullmatch(r"/uploads/[a-f0-9]{32}\.[a-z0-9]{2,5}", url):
            continue
        if kind not in ("image", "video", "audio"):
            continue
        cleaned.append({"url": url, "kind": kind, "name": name})
    return cleaned


@app.post("/api/uploads")
async def upload_media(files: list[UploadFile] = File(...), session: dict = Depends(require_csrf)):
    if not rate_limiter.allow(f"upload:{session['id']}", limit=60, window_seconds=300):
        raise HTTPException(status_code=429, detail="파일 업로드 요청이 너무 많습니다.")
    if len(files) > 20:
        raise HTTPException(status_code=400, detail="파일은 한 번에 최대 20개까지 첨부할 수 있습니다.")

    saved = []
    for uf in files:
        orig_name = Path(uf.filename or "file").name
        ext = Path(orig_name).suffix.lower()
        if ext in ALLOWED_IMAGE_EXTS:
            kind = "image"
            max_bytes = 15 * 1024 * 1024
        elif ext in ALLOWED_VIDEO_EXTS:
            kind = "video"
            max_bytes = 60 * 1024 * 1024
        elif ext in ALLOWED_AUDIO_EXTS:
            kind = "audio"
            max_bytes = 300 * 1024 * 1024
        else:
            raise HTTPException(
                status_code=400,
                detail="허용되지 않는 파일 형식입니다. (이미지: jpg/png/gif/webp, 영상: mp4/webm/mov, 오디오: mp3/wav)",
            )

        data = await uf.read()
        if not data or len(data) > max_bytes:
            raise HTTPException(status_code=400, detail=f"파일 크기는 최대 {max_bytes // (1024 * 1024)}MB까지 가능합니다.")
        if not _verify_magic_bytes(ext, data[:32]):
            raise HTTPException(status_code=400, detail="파일 내용이 확장자와 일치하지 않습니다.")

        safe_filename = f"{uuid.uuid4().hex}{ext}"
        content_type = ALLOWED_IMAGE_EXTS.get(ext) or ALLOWED_VIDEO_EXTS.get(ext) or ALLOWED_AUDIO_EXTS.get(ext) or "application/octet-stream"
        (UPLOAD_DIR / safe_filename).write_bytes(data)
        with transaction() as conn:
            conn.execute(
                """
                INSERT INTO uploaded_files (filename, content_type, data, created_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(filename) DO UPDATE SET content_type = excluded.content_type, data = excluded.data
                """,
                (safe_filename, content_type, data, utc_now_iso()),
            )
        saved.append({"url": f"/uploads/{safe_filename}", "kind": kind, "name": clean_text(orig_name, 80)})

    return {"files": saved}


@app.get("/api/posts")
def list_posts(
    tab: str | None = None,
    q: str | None = None,
    sort: str = "latest",
    session: dict | None = Depends(get_current_session),
):
    conn = get_connection()
    try:
        uid = session["id"] if session else -1
        is_mod = bool(session and session["role"] in ("admin", "staff"))
        sql = """
            SELECT p.id, p.tab, p.title, p.content, p.author_id, p.is_pinned, p.is_anonymous, p.is_hidden, p.attachments, p.views, p.created_at,
                   u.nickname AS author_nickname, u.username AS author_username, u.soop_id AS author_soop_id, u.role AS author_role, u.profile_level AS author_profile_level, u.avatar_url AS author_avatar_url,
                   (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count,
                   (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS like_count,
                   (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me
            FROM posts p
            JOIN users u ON u.id = p.author_id
            WHERE 1=1
        """
        params: list = [uid]
        if not is_mod:
            sql += " AND p.is_hidden = 0"
        if tab and tab != "all":
            sql += " AND p.tab = ?"
            params.append(tab)
        if q:
            sql += " AND (p.title LIKE ? OR p.content LIKE ?)"
            like = f"%{q.strip()}%"
            params.extend([like, like])
        if sort == "popular":
            sql += " ORDER BY p.is_pinned DESC, like_count DESC, p.id DESC LIMIT 100"
        else:
            sql += " ORDER BY p.is_pinned DESC, p.id DESC LIMIT 100"
        rows = conn.execute(sql, params).fetchall()
        posts_out = []
        for r in rows:
            d = dict(r)
            d["liked_by_me"] = bool(d.get("liked_by_me"))
            real_nick = d.get("author_nickname") or ""
            real_user = d.pop("author_username", "")
            real_soop = d.pop("author_soop_id", None)
            if d.get("is_anonymous"):
                if is_mod:
                    soop_part = f" / SOOP:{real_soop}" if real_soop else ""
                    d["author_nickname"] = f"익명 (실제: {real_nick} / {real_user}{soop_part})"
                else:
                    d["author_nickname"] = "익명"
                    d["author_profile_level"] = None
                    d["author_role"] = "user"
                    d["author_avatar_url"] = ""
            try:
                d["attachments"] = json.loads(d.get("attachments") or "[]")
            except Exception:
                d["attachments"] = []
            posts_out.append(d)
        return {"posts": posts_out}
    finally:
        conn.close()


@app.get("/api/posts/{post_id}")
def get_post(post_id: int, session: dict | None = Depends(get_current_session)):
    uid = session["id"] if session else -1
    is_mod = bool(session and session["role"] in ("admin", "staff"))
    with transaction() as conn:
        conn.execute("UPDATE posts SET views = views + 1 WHERE id = ?", (post_id,))
        post = conn.execute(
            """
            SELECT p.*, u.nickname AS author_nickname, u.username AS author_username, u.soop_id AS author_soop_id, u.role AS author_role, u.profile_level AS author_profile_level, u.avatar_url AS author_avatar_url,
                   (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS like_count,
                   (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me
            FROM posts p
            JOIN users u ON u.id = p.author_id
            WHERE p.id = ?
            """,
            (uid, post_id),
        ).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="게시글을 찾을 수 없습니다.")
        post_dict = dict(post)
        if post_dict.get("is_hidden") and not is_mod:
            raise HTTPException(status_code=403, detail="비공개 처리된 게시글입니다.")
        post_dict["liked_by_me"] = bool(post_dict.get("liked_by_me"))
        real_nick = post_dict.get("author_nickname") or ""
        real_user = post_dict.pop("author_username", "")
        real_soop = post_dict.pop("author_soop_id", None)
        if post_dict.get("is_anonymous"):
            if is_mod:
                soop_part = f" / SOOP:{real_soop}" if real_soop else ""
                post_dict["author_nickname"] = f"익명 (실제: {real_nick} / {real_user}{soop_part})"
            else:
                post_dict["author_nickname"] = "익명"
                post_dict["author_profile_level"] = None
                post_dict["author_role"] = "user"
                post_dict["author_avatar_url"] = ""
        try:
            post_dict["attachments"] = json.loads(post_dict.get("attachments") or "[]")
        except Exception:
            post_dict["attachments"] = []

        comments = conn.execute(
            """
            SELECT c.*, u.nickname AS author_nickname, u.role AS author_role, u.profile_level AS author_profile_level, u.avatar_url AS author_avatar_url,
                   (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) AS like_count,
                   (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = ?) AS liked_by_me
            FROM comments c
            JOIN users u ON u.id = c.author_id
            WHERE c.post_id = ?
            ORDER BY c.id ASC
            """,
            (uid, post_id),
        ).fetchall()
        out_comments = []
        for c in comments:
            cd = dict(c)
            cd["like_count"] = int(cd.get("like_count") or 0)
            cd["liked_by_me"] = bool(cd.get("liked_by_me"))
            out_comments.append(cd)
        return {"post": post_dict, "comments": out_comments}


@app.post("/api/posts/{post_id}/like")
def toggle_post_like(post_id: int, session: dict = Depends(require_csrf)):
    with transaction() as conn:
        post = conn.execute("SELECT id, author_id, title FROM posts WHERE id = ?", (post_id,)).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="게시글을 찾을 수 없습니다.")
        already = conn.execute(
            "SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?",
            (post_id, session["id"]),
        ).fetchone()
        if already:
            conn.execute(
                "DELETE FROM post_likes WHERE post_id = ? AND user_id = ?",
                (post_id, session["id"]),
            )
            liked = False
        else:
            conn.execute(
                "INSERT INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)",
                (post_id, session["id"], utc_now_iso()),
            )
            liked = True
        cnt = int(
            conn.execute(
                "SELECT COUNT(*) AS cnt FROM post_likes WHERE post_id = ?",
                (post_id,),
            ).fetchone()["cnt"]
        )

        # Award points to post author for likes from other users (idempotent: no duplicate farming)
        if liked and post["author_id"] != session["id"]:
            apply_point_delta(
                conn,
                post["author_id"],
                LIKE_RECEIVED_POINTS,
                f"게시글 추천 받음 ({post['title'][:25]})",
                "board",
                idempotency_key=f"like_reward:{post_id}:{session['id']}",
            )
            for threshold, bonus in LIKE_MILESTONES.items():
                if cnt >= threshold:
                    apply_point_delta(
                        conn,
                        post["author_id"],
                        bonus,
                        f"인기글 추천 {threshold}개 달성 보너스 ({post['title'][:20]})",
                        "board",
                        idempotency_key=f"like_milestone:{post_id}:{threshold}",
                    )
            _create_user_notification(
                conn,
                int(post["author_id"]),
                "like",
                "❤️ 내 글에 좋아요가 눌렸어요!",
                f"{session['nickname']}님이 '{post['title'][:30]}' 글을 좋아합니다.",
                "board",
                post_id,
            )
        return {"liked": liked, "like_count": cnt}


def _validate_emoticon_usage(conn: Any, user_id: int, text_val: str) -> None:
    em_ids = sorted({int(m) for m in re.findall(r"\[\[이모티콘:(\d+)\]\]", text_val or "")})
    if not em_ids:
        return
    placeholders = ",".join("?" for _ in em_ids)
    rows = conn.execute(
        f"SELECT id, pack_name, gift_cost FROM emoticons WHERE id IN ({placeholders})",
        tuple(em_ids),
    ).fetchall()
    if not rows:
        return
    owned = {
        r["pack_name"]
        for r in conn.execute(
            "SELECT pack_name FROM user_emoticon_packs WHERE user_id = ?",
            (user_id,),
        ).fetchall()
    }
    for r in rows:
        cost = int(r["gift_cost"] if r["gift_cost"] is not None else 1000)
        if cost > 0 and r["pack_name"] not in owned:
            raise HTTPException(
                status_code=403,
                detail=f"보유하지 않은 이모티콘({r['pack_name']})이 포함되어 있습니다. 이모티콘 탭에서 구매 후 이용해 주세요.",
            )


DEFAULT_BOARD_TABS: list[dict[str, str]] = [
    {"id": "free", "label": "자유게시판"},
    {"id": "fanart", "label": "팬아트"},
    {"id": "clip", "label": "레전드 클립"},
    {"id": "qna", "label": "질문/건의"},
    {"id": "emoticon", "label": "😊 이모티콘"},
]


def _get_board_tabs(conn: Any) -> list[dict[str, str]]:
    row = conn.execute("SELECT value FROM site_settings WHERE key = 'board_tabs'").fetchone()
    if row and row["value"]:
        try:
            parsed = json.loads(row["value"])
            if isinstance(parsed, list) and parsed:
                cleaned: list[dict[str, str]] = []
                for it in parsed:
                    if isinstance(it, dict) and str(it.get("id", "")).strip() and str(it.get("label", "")).strip():
                        cleaned.append({"id": clean_text(str(it["id"]), 24), "label": clean_text(str(it["label"]), 24)})
                if cleaned:
                    return cleaned
        except Exception:
            pass
    return [dict(x) for x in DEFAULT_BOARD_TABS]


@app.get("/api/board-tabs")
def get_board_tabs():
    conn = get_connection()
    try:
        return {"tabs": _get_board_tabs(conn)}
    finally:
        conn.close()


@app.post("/api/admin/board-tabs")
def admin_add_board_tab(body: BoardTabCreateBody, admin: dict = Depends(require_admin)):
    label = clean_text(body.label, 24)
    if not label:
        raise HTTPException(status_code=400, detail="게시판 이름을 입력해 주세요.")
    raw_id = re.sub(r"[^a-zA-Z0-9_-]", "", (body.id or "").strip().lower())
    with transaction() as conn:
        tabs = _get_board_tabs(conn)
        existing_ids = {t["id"] for t in tabs}
        if not raw_id or raw_id in ("all", "notice") or raw_id in existing_ids:
            raw_id = f"b_{uuid.uuid4().hex[:6]}"
        tabs.append({"id": raw_id, "label": label})
        conn.execute(
            """
            INSERT INTO site_settings (key, value, updated_at)
            VALUES ('board_tabs', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (json.dumps(tabs, ensure_ascii=False), utc_now_iso()),
        )
    return {"ok": True, "id": raw_id, "tabs": tabs}


@app.delete("/api/admin/board-tabs/{tab_id}")
def admin_delete_board_tab(tab_id: str, admin: dict = Depends(require_admin)):
    tid = tab_id.strip()
    with transaction() as conn:
        tabs = _get_board_tabs(conn)
        new_tabs = [t for t in tabs if t["id"] != tid]
        if len(new_tabs) == len(tabs):
            raise HTTPException(status_code=404, detail="게시판을 찾을 수 없습니다.")
        if not new_tabs:
            raise HTTPException(status_code=400, detail="최소 1개의 게시판은 남겨두어야 합니다.")
        conn.execute(
            """
            INSERT INTO site_settings (key, value, updated_at)
            VALUES ('board_tabs', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (json.dumps(new_tabs, ensure_ascii=False), utc_now_iso()),
        )
    return {"ok": True, "tabs": new_tabs}


@app.post("/api/posts")
def create_post(body: PostCreateBody, session: dict = Depends(require_csrf)):
    if not rate_limiter.allow(f"post:{session['id']}", limit=10, window_seconds=300):
        raise HTTPException(status_code=429, detail="게시글 작성 속도가 너무 빠릅니다.")

    if body.tab == "notice" and session["role"] not in ("admin", "staff"):
        raise HTTPException(status_code=403, detail="공지사항은 관리자만 작성할 수 있습니다.")

    is_pinned = 1 if (body.is_pinned and session["role"] in ("admin", "staff")) else 0
    is_anonymous = 1 if body.is_anonymous else 0
    attachments_json = json.dumps(_sanitize_attachments(body.attachments), ensure_ascii=False)
    title = clean_text(body.title, 120)
    content = clean_text(body.content, 5000)
    if not title or not content:
        raise HTTPException(status_code=400, detail="제목과 내용을 입력해 주세요.")

    now = utc_now_iso()
    with transaction() as conn:
        valid_tabs = {t["id"] for t in _get_board_tabs(conn)} | {"notice"}
        if body.tab not in valid_tabs:
            raise HTTPException(status_code=400, detail="존재하지 않는 게시판입니다.")
        _validate_emoticon_usage(conn, session["id"], content)
        cur = conn.execute(
            """
            INSERT INTO posts (tab, title, content, author_id, is_pinned, is_anonymous, attachments, views, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
            """,
            (body.tab, title, content, session["id"], is_pinned, is_anonymous, attachments_json, now, now),
        )
        post_id = cur.lastrowid

        # Award small board activity point (max 3 times/day, counting only post rewards)
        today = today_kst_str()
        kst_tz = timezone(timedelta(hours=9))
        today_start_utc = datetime.strptime(today, "%Y-%m-%d").replace(tzinfo=kst_tz).astimezone(timezone.utc).isoformat()
        today_count = conn.execute(
            """
            SELECT COUNT(*) AS cnt FROM point_ledger
            WHERE user_id = ? AND idempotency_key LIKE 'post:%' AND created_at >= ?
            """,
            (session["id"], today_start_utc),
        ).fetchone()["cnt"]
        awarded = 0
        if today_count < 3:
            awarded = POST_CREATE_POINTS * (2 if is_double_points_active(conn, session["id"]) else 1)
            apply_point_delta(
                conn,
                session["id"],
                POST_CREATE_POINTS,
                "커뮤니티 게시글 작성 적립",
                "board",
                idempotency_key=f"post:{post_id}",
            )

        _maybe_notify_notice(body.tab, title)
        return {"id": post_id, "awarded": awarded}


def _maybe_notify_notice(tab: str, title: str) -> None:
    if tab == "notice":
        send_push_notification(
            title="📢 새 공지사항",
            body=title,
            url="/notice",
            category="notice",
        )


@app.put("/api/posts/{post_id}")
def update_post(post_id: int, body: PostCreateBody, admin: dict = Depends(require_admin)):
    title = clean_text(body.title, 120)
    content = clean_text(body.content, 5000)
    if not title or not content:
        raise HTTPException(status_code=400, detail="제목과 내용을 입력해 주세요.")

    with transaction() as conn:
        post = conn.execute("SELECT id, author_id FROM posts WHERE id = ?", (post_id,)).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="게시글을 찾을 수 없습니다.")
        if int(post["author_id"]) != int(admin["id"]):
            raise HTTPException(status_code=403, detail="본인이 작성한 글만 수정할 수 있습니다.")
        conn.execute(
            """
            UPDATE posts
            SET tab = ?, title = ?, content = ?, is_pinned = ?, updated_at = ?
            WHERE id = ?
            """,
            (body.tab, title, content, 1 if body.is_pinned else 0, utc_now_iso(), post_id),
        )
    return {"ok": True}


class PostMoveBody(BaseModel):
    tab: str = Field(min_length=1, max_length=32)


@app.post("/api/posts/{post_id}/move")
def move_post_board(post_id: int, body: PostMoveBody, admin: dict = Depends(require_admin)):
    next_tab = body.tab.strip()
    now = utc_now_iso()
    with transaction() as conn:
        valid_tabs = {t["id"] for t in _get_board_tabs(conn)} | {"notice"}
        if next_tab not in valid_tabs:
            raise HTTPException(status_code=400, detail="존재하지 않는 게시판입니다.")
        row = conn.execute("SELECT id FROM posts WHERE id = ?", (post_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="게시글을 찾을 수 없습니다.")
        conn.execute("UPDATE posts SET tab = ?, updated_at = ? WHERE id = ?", (next_tab, now, post_id))
    return {"ok": True, "id": post_id, "tab": next_tab}


@app.post("/api/posts/{post_id}/hide")
def toggle_post_hidden(post_id: int, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        post = conn.execute("SELECT id, is_hidden FROM posts WHERE id = ?", (post_id,)).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="게시글을 찾을 수 없습니다.")
        new_val = 0 if post["is_hidden"] else 1
        conn.execute("UPDATE posts SET is_hidden = ?, updated_at = ? WHERE id = ?", (new_val, utc_now_iso(), post_id))
        return {"is_hidden": bool(new_val)}


@app.delete("/api/posts/{post_id}")
def delete_post(post_id: int, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        post = conn.execute("SELECT id FROM posts WHERE id = ?", (post_id,)).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="게시글을 찾을 수 없습니다.")
        conn.execute("DELETE FROM posts WHERE id = ?", (post_id,))
    return {"ok": True}


@app.post("/api/posts/{post_id}/comments")
def create_comment(post_id: int, body: CommentCreateBody, session: dict = Depends(require_csrf)):
    if not rate_limiter.allow(f"comment:{session['id']}", limit=20, window_seconds=120):
        raise HTTPException(status_code=429, detail="댓글 작성 속도가 너무 빠릅니다.")

    content = clean_text(body.content, 1000)
    image_url = (body.image_url or "").strip()[:400]
    if image_url and not image_url.startswith(("/uploads/", "http://", "https://")):
        raise HTTPException(status_code=400, detail="올바른 이미지 주소가 아닙니다.")
    if not content and not image_url:
        raise HTTPException(status_code=400, detail="댓글 내용이나 사진을 입력해 주세요.")

    with transaction() as conn:
        exists = conn.execute("SELECT id, author_id, title FROM posts WHERE id = ?", (post_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="게시글이 존재하지 않습니다.")
        if content:
            _validate_emoticon_usage(conn, session["id"], content)
        cur = conn.execute(
            """
            INSERT INTO comments (post_id, author_id, content, image_url, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (post_id, session["id"], content, image_url, utc_now_iso()),
        )
        comment_id = cur.lastrowid
        if int(exists["author_id"]) != int(session["id"]):
            preview_txt = re.sub(r"\[\[이모티콘:\d+\]\]", "[이모티콘]", content)[:60] if content else "[사진]"
            _create_user_notification(
                conn,
                int(exists["author_id"]),
                "comment",
                "💬 내 글에 새 댓글이 달렸어요!",
                f"{session['nickname']}: {preview_txt}",
                "board",
                post_id,
            )
    if int(exists["author_id"]) != int(session["id"]):
        preview = re.sub(r"\[\[이모티콘:\d+\]\]", "[이모티콘]", content)[:60] if content else "[사진]"
        send_push_notification(
            title="💬 내 글에 새 댓글이 달렸어요!",
            body=f"{session['nickname']}: {preview}",
            url="/board",
            category="personal",
            user_ids=[int(exists["author_id"])],
        )
    return {"id": comment_id}


@app.put("/api/comments/{comment_id}")
def update_comment(comment_id: int, body: CommentCreateBody, admin: dict = Depends(require_admin)):
    content = clean_text(body.content, 1000)
    if not content:
        raise HTTPException(status_code=400, detail="댓글 내용을 입력해 주세요.")
    with transaction() as conn:
        row = conn.execute("SELECT id, author_id FROM comments WHERE id = ?", (comment_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="댓글을 찾을 수 없습니다.")
        if int(row["author_id"]) != int(admin["id"]):
            raise HTTPException(status_code=403, detail="본인이 작성한 댓글만 수정할 수 있습니다.")
        conn.execute("UPDATE comments SET content = ? WHERE id = ?", (content, comment_id))
    return {"ok": True}


@app.delete("/api/comments/{comment_id}")
def delete_comment(comment_id: int, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        row = conn.execute("SELECT id FROM comments WHERE id = ?", (comment_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="댓글을 찾을 수 없습니다.")
        conn.execute("DELETE FROM comments WHERE id = ?", (comment_id,))
    return {"ok": True}


@app.post("/api/comments/{comment_id}/like")
def toggle_comment_like(comment_id: int, session: dict = Depends(require_csrf)):
    with transaction() as conn:
        row = conn.execute("SELECT id, author_id FROM comments WHERE id = ?", (comment_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="댓글을 찾을 수 없습니다.")
        already = conn.execute(
            "SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?",
            (comment_id, session["id"]),
        ).fetchone()
        if already:
            conn.execute(
                "DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?",
                (comment_id, session["id"]),
            )
            liked = False
        else:
            conn.execute(
                "INSERT INTO comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)",
                (comment_id, session["id"], utc_now_iso()),
            )
            liked = True
        cnt = int(
            conn.execute("SELECT COUNT(*) AS cnt FROM comment_likes WHERE comment_id = ?", (comment_id,)).fetchone()["cnt"]
        )
    return {"liked": liked, "like_count": cnt}


@app.get("/api/signatures")
def list_signatures(category: str | None = None):
    conn = get_connection()
    try:
        if category and category != "전체":
            rows = conn.execute(
                "SELECT * FROM signatures WHERE category = ? ORDER BY balloon_count ASC",
                (category,),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM signatures ORDER BY balloon_count ASC").fetchall()
        return {"signatures": [dict(r) for r in rows]}
    finally:
        conn.close()


def _safe_clip_url(url: str) -> str:
    u = url.strip()
    if not u:
        return ""
    if re.match(r"^https://[a-zA-Z0-9.-]+/", u):
        return u[:300]
    return ""


def _safe_sig_image_url(url: str) -> str:
    u = url.strip()
    if not u:
        return ""
    if re.fullmatch(r"/uploads/[a-f0-9]{32}\.[a-z0-9]{2,5}", u) or re.match(r"^https://[a-zA-Z0-9.-]+/", u):
        return u[:300]
    return ""


@app.post("/api/signatures")
def create_signature(body: SignatureCreateBody, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO signatures (title, balloon_count, category, description, badge, clip_url, image_url, tags, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                clean_text(body.title, 60),
                body.balloon_count,
                clean_text(body.category, 24),
                clean_text(body.description, 200),
                clean_text(body.badge, 8) or "💖",
                _safe_clip_url(body.clip_url),
                _safe_sig_image_url(body.image_url),
                clean_text(body.tags, 80),
                utc_now_iso(),
            ),
        )
        return {"id": cur.lastrowid}


@app.put("/api/signatures/{sig_id}")
def update_signature(sig_id: int, body: SignatureCreateBody, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        row = conn.execute("SELECT id FROM signatures WHERE id = ?", (sig_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="시그니처를 찾을 수 없습니다.")
        conn.execute(
            """
            UPDATE signatures
            SET title = ?, balloon_count = ?, category = ?, description = ?, badge = ?, clip_url = ?, image_url = ?, tags = ?
            WHERE id = ?
            """,
            (
                clean_text(body.title, 60),
                body.balloon_count,
                clean_text(body.category, 24),
                clean_text(body.description, 200),
                clean_text(body.badge, 8) or "💖",
                _safe_clip_url(body.clip_url),
                _safe_sig_image_url(body.image_url),
                clean_text(body.tags, 80),
                sig_id,
            ),
        )
    return {"ok": True}


@app.delete("/api/signatures/{sig_id}")
def delete_signature(sig_id: int, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        conn.execute("DELETE FROM signatures WHERE id = ?", (sig_id,))
    return {"ok": True}


@app.get("/api/calendar")
def list_calendar(month: str | None = None):
    conn = get_connection()
    try:
        if month and re.fullmatch(r"\d{4}-\d{2}", month):
            rows = conn.execute(
                "SELECT * FROM calendar_events WHERE event_date LIKE ? ORDER BY event_date ASC, start_time ASC",
                (f"{month}%",),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM calendar_events ORDER BY event_date ASC, start_time ASC"
            ).fetchall()
        return {"events": [dict(r) for r in rows]}
    finally:
        conn.close()


@app.post("/api/calendar")
def create_calendar_event(body: CalendarCreateBody, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO calendar_events (title, event_date, start_time, category, description, color, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                clean_text(body.title, 80),
                body.event_date,
                body.start_time,
                body.category,
                clean_text(body.description, 300),
                body.color,
                utc_now_iso(),
            ),
        )
        event_id = cur.lastrowid
    send_push_notification(
        title="📅 새 방송일정 등록",
        body=f"{body.event_date} {body.start_time} · {clean_text(body.title, 80)}",
        url="/calendar",
        category="notice",
    )
    return {"id": event_id}


@app.put("/api/calendar/{event_id}")
def update_calendar_event(event_id: int, body: CalendarCreateBody, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        row = conn.execute("SELECT id FROM calendar_events WHERE id = ?", (event_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="일정을 찾을 수 없습니다.")
        conn.execute(
            """
            UPDATE calendar_events
            SET title = ?, event_date = ?, start_time = ?, category = ?, description = ?, color = ?
            WHERE id = ?
            """,
            (
                clean_text(body.title, 80),
                body.event_date,
                body.start_time,
                body.category,
                clean_text(body.description, 300),
                body.color,
                event_id,
            ),
        )
    return {"ok": True}


@app.delete("/api/calendar/{event_id}")
def delete_calendar_event(event_id: int, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        conn.execute("DELETE FROM calendar_events WHERE id = ?", (event_id,))
    return {"ok": True}


# ---------------------------------------------------------------------------
# Points, Attendance, Shop & Admin
# ---------------------------------------------------------------------------

@app.post("/api/points/attendance")
def daily_attendance(session: dict = Depends(require_csrf)):
    today = today_kst_str()
    idem_key = f"attendance:{session['id']}:{today}"
    with transaction() as conn:
        awarded = ATTENDANCE_POINTS * (2 if is_double_points_active(conn, session["id"]) else 1)
        applied, new_balance = apply_point_delta(
            conn,
            session["id"],
            ATTENDANCE_POINTS,
            f"일일 출석체크 ({today})",
            "attendance",
            idempotency_key=idem_key,
        )
        if not applied:
            raise HTTPException(status_code=409, detail="오늘 출석체크를 이미 완료했습니다.")
        return {"awarded": awarded, "balance": new_balance}


@app.get("/api/points/ledger")
def get_my_ledger(page: int = 1, per_page: int = 10, session: dict = Depends(require_user)):
    page = max(1, page)
    per_page = max(1, min(per_page, 50))
    offset = (page - 1) * per_page
    conn = get_connection()
    try:
        total = conn.execute(
            "SELECT COUNT(*) AS cnt FROM point_ledger WHERE user_id = ?",
            (session["id"],),
        ).fetchone()["cnt"]
        total_pages = max(1, (int(total) + per_page - 1) // per_page)
        if page > total_pages:
            page = total_pages
            offset = (page - 1) * per_page
        rows = conn.execute(
            """
            SELECT id, delta, balance_after, reason, source, created_at
            FROM point_ledger
            WHERE user_id = ?
            ORDER BY id DESC
            LIMIT ? OFFSET ?
            """,
            (session["id"], per_page, offset),
        ).fetchall()
        return {
            "ledger": [dict(r) for r in rows],
            "page": page,
            "per_page": per_page,
            "total": int(total),
            "total_pages": total_pages,
        }
    finally:
        conn.close()


def _parse_prediction_options(row: dict) -> list[str]:
    try:
        opts = json.loads(row.get("options_json") or "[]")
        if isinstance(opts, list) and len(opts) >= 2:
            return [str(o) for o in opts]
    except Exception:
        pass
    return [row.get("option_a") or "A", row.get("option_b") or "B"]


def _parse_closes_at_utc(raw: str | None) -> str | None:
    if not raw or not raw.strip():
        return None
    s = raw.strip()
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        raise HTTPException(status_code=400, detail="마감 시간 형식이 올바르지 않습니다.")
    if dt.tzinfo is None:
        # HTML datetime-local input has no timezone; treat as KST (UTC+9)
        dt = dt.replace(tzinfo=timezone(timedelta(hours=9)))
    dt_utc = dt.astimezone(timezone.utc)
    if dt_utc <= datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="마감 시간은 현재 시간 이후로 설정해야 합니다.")
    return dt_utc.isoformat()


def _auto_lock_expired_predictions(conn) -> None:
    now_utc = datetime.now(timezone.utc)
    open_rows = conn.execute(
        "SELECT id, closes_at FROM predictions WHERE status = 'open' AND closes_at IS NOT NULL"
    ).fetchall()
    for row in open_rows:
        try:
            dt = datetime.fromisoformat(row["closes_at"])
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            if now_utc >= dt:
                conn.execute("UPDATE predictions SET status = 'locked' WHERE id = ?", (row["id"],))
        except Exception:
            continue


@app.get("/api/predictions")
def list_predictions(session: dict | None = Depends(get_current_session)):
    uid = session["id"] if session else -1
    with transaction() as conn:
        _auto_lock_expired_predictions(conn)
        rows = conn.execute("SELECT * FROM predictions ORDER BY id DESC LIMIT 30").fetchall()
        out = []
        for r in rows:
            d = dict(r)
            opt_labels = _parse_prediction_options(d)
            agg = conn.execute(
                """
                SELECT choice, COALESCE(SUM(amount), 0) AS total_amount, COUNT(DISTINCT user_id) AS bettors
                FROM prediction_bets
                WHERE prediction_id = ?
                GROUP BY choice
                """,
                (d["id"],),
            ).fetchall()
            pool_map: dict[str, tuple[int, int]] = {}
            for a in agg:
                pool_map[str(a["choice"])] = (int(a["total_amount"]), int(a["bettors"]))

            total_pool = sum(v[0] for v in pool_map.values())
            options_out = []
            for idx, label in enumerate(opt_labels):
                key = str(idx)
                pool, cnt = pool_map.get(key, (0, 0))
                pct = round((pool / total_pool) * 100) if total_pool > 0 else round(100 / len(opt_labels))
                odds = round(total_pool / pool, 2) if pool > 0 else 1.0
                options_out.append(
                    {
                        "index": key,
                        "label": label,
                        "pool": pool,
                        "count": cnt,
                        "pct": pct,
                        "odds": f"{odds:.2f}",
                    }
                )

            my_rows = conn.execute(
                """
                SELECT choice, COALESCE(SUM(amount), 0) AS amount, COALESCE(SUM(payout), 0) AS payout
                FROM prediction_bets
                WHERE prediction_id = ? AND user_id = ?
                GROUP BY choice
                """,
                (d["id"], uid),
            ).fetchall()

            closes_kst = None
            if d.get("closes_at"):
                try:
                    dt = datetime.fromisoformat(d["closes_at"])
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                    closes_kst = (dt + timedelta(hours=9)).strftime("%Y-%m-%d %H:%M")
                except Exception:
                    closes_kst = None

            d["closes_at_kst"] = closes_kst
            d["options"] = options_out
            d["total_pool"] = total_pool
            d["my_bets"] = [dict(mb) for mb in my_rows]
            out.append(d)
        return {"predictions": out}


@app.post("/api/predictions")
def create_prediction(body: PredictionCreateBody, admin: dict = Depends(require_admin)):
    title = clean_text(body.title, 120)
    cleaned_opts = [clean_text(o, 40) for o in body.options if clean_text(o, 40)]
    if not title or len(cleaned_opts) < 2:
        raise HTTPException(status_code=400, detail="제목과 최소 2개 이상의 항목을 입력해 주세요.")
    cleaned_opts = cleaned_opts[:10]
    closes_utc = _parse_closes_at_utc(body.closes_at)
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO predictions (title, option_a, option_b, options_json, status, closes_at, created_by, created_at)
            VALUES (?, ?, ?, ?, 'open', ?, ?, ?)
            """,
            (
                title,
                cleaned_opts[0],
                cleaned_opts[1],
                json.dumps(cleaned_opts, ensure_ascii=False),
                closes_utc,
                admin["id"],
                utc_now_iso(),
            ),
        )
        return {"id": cur.lastrowid}


@app.post("/api/predictions/{pred_id}/bet")
def place_prediction_bet(pred_id: int, body: PredictionBetBody, session: dict = Depends(require_csrf)):
    if not rate_limiter.allow(f"pred_bet:{session['id']}", limit=20, window_seconds=60):
        raise HTTPException(status_code=429, detail="요청이 너무 빠릅니다. 잠시 후 다시 시도해 주세요.")

    with transaction() as conn:
        _auto_lock_expired_predictions(conn)
        pred = conn.execute("SELECT * FROM predictions WHERE id = ?", (pred_id,)).fetchone()
        if not pred:
            raise HTTPException(status_code=404, detail="승부예측을 찾을 수 없습니다.")
        if pred["status"] != "open":
            raise HTTPException(status_code=400, detail="마감되었거나 종료된 승부예측입니다.")

        opts = _parse_prediction_options(dict(pred))
        try:
            idx = int(body.choice)
        except ValueError:
            raise HTTPException(status_code=400, detail="올바르지 않은 선택지입니다.")
        if idx < 0 or idx >= len(opts):
            raise HTTPException(status_code=400, detail="존재하지 않는 선택지입니다.")

        try:
            _, new_balance = apply_point_delta(
                conn,
                session["id"],
                -int(body.amount),
                f"승부예측 참여 ({pred['title']} - {opts[idx]})",
                "prediction",
            )
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

        conn.execute(
            """
            INSERT INTO prediction_bets (prediction_id, user_id, choice, amount, payout, created_at)
            VALUES (?, ?, ?, ?, 0, ?)
            """,
            (pred_id, session["id"], str(idx), int(body.amount), utc_now_iso()),
        )
        return {"balance": new_balance}


@app.post("/api/predictions/{pred_id}/lock")
def lock_prediction(pred_id: int, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        pred = conn.execute("SELECT status FROM predictions WHERE id = ?", (pred_id,)).fetchone()
        if not pred:
            raise HTTPException(status_code=404, detail="승부예측을 찾을 수 없습니다.")
        if pred["status"] != "open":
            raise HTTPException(status_code=400, detail="진행 중인 승부예측만 마감할 수 있습니다.")
        conn.execute("UPDATE predictions SET status = 'locked' WHERE id = ?", (pred_id,))
    return {"ok": True}


@app.post("/api/predictions/{pred_id}/settle")
def settle_prediction(pred_id: int, body: PredictionSettleBody, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        pred = conn.execute("SELECT * FROM predictions WHERE id = ?", (pred_id,)).fetchone()
        if not pred:
            raise HTTPException(status_code=404, detail="승부예측을 찾을 수 없습니다.")
        if pred["status"] not in ("open", "locked"):
            raise HTTPException(status_code=400, detail="이미 정산되었거나 취소된 승부예측입니다.")

        opts = _parse_prediction_options(dict(pred))
        try:
            win_idx = int(body.winner)
        except ValueError:
            raise HTTPException(status_code=400, detail="올바르지 않은 승리 항목입니다.")
        if win_idx < 0 or win_idx >= len(opts):
            raise HTTPException(status_code=400, detail="존재하지 않는 승리 항목입니다.")
        winner_key = str(win_idx)

        bets = conn.execute("SELECT * FROM prediction_bets WHERE prediction_id = ?", (pred_id,)).fetchall()
        total_pool = sum(int(b["amount"]) for b in bets)
        win_pool = sum(int(b["amount"]) for b in bets if str(b["choice"]) == winner_key)

        if win_pool == 0:
            for b in bets:
                amt = int(b["amount"])
                conn.execute("UPDATE prediction_bets SET payout = ? WHERE id = ?", (amt, b["id"]))
                apply_point_delta(
                    conn,
                    b["user_id"],
                    amt,
                    f"승부예측 적중자 없음 환불 ({pred['title']})",
                    "prediction",
                    idempotency_key=f"pred_refund:{pred_id}:{b['id']}",
                )
        else:
            for b in bets:
                if str(b["choice"]) == winner_key:
                    payout = int((int(b["amount"]) * total_pool) / win_pool)
                    conn.execute("UPDATE prediction_bets SET payout = ? WHERE id = ?", (payout, b["id"]))
                    apply_point_delta(
                        conn,
                        b["user_id"],
                        payout,
                        f"승부예측 적중 배당 ({pred['title']} - {opts[win_idx]})",
                        "prediction",
                        idempotency_key=f"pred_win:{pred_id}:{b['id']}",
                    )

        conn.execute(
            "UPDATE predictions SET status = 'settled', winner = ?, settled_at = ? WHERE id = ?",
            (winner_key, utc_now_iso(), pred_id),
        )
    return {"ok": True}


@app.post("/api/predictions/{pred_id}/cancel")
def cancel_prediction(pred_id: int, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        pred = conn.execute("SELECT * FROM predictions WHERE id = ?", (pred_id,)).fetchone()
        if not pred:
            raise HTTPException(status_code=404, detail="승부예측을 찾을 수 없습니다.")
        if pred["status"] not in ("open", "locked"):
            raise HTTPException(status_code=400, detail="이미 종료된 승부예측입니다.")
        bets = conn.execute("SELECT * FROM prediction_bets WHERE prediction_id = ?", (pred_id,)).fetchall()
        for b in bets:
            amt = int(b["amount"])
            conn.execute("UPDATE prediction_bets SET payout = ? WHERE id = ?", (amt, b["id"]))
            apply_point_delta(
                conn,
                b["user_id"],
                amt,
                f"승부예측 취소 환불 ({pred['title']})",
                "prediction",
                idempotency_key=f"pred_cancel:{pred_id}:{b['id']}",
            )
        conn.execute("UPDATE predictions SET status = 'cancelled', settled_at = ? WHERE id = ?", (utc_now_iso(), pred_id))
    return {"ok": True}


@app.delete("/api/predictions/{pred_id}")
def delete_prediction(pred_id: int, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        pred = conn.execute("SELECT * FROM predictions WHERE id = ?", (pred_id,)).fetchone()
        if not pred:
            raise HTTPException(status_code=404, detail="승부예측을 찾을 수 없습니다.")
        if pred["status"] in ("open", "locked"):
            bets = conn.execute("SELECT * FROM prediction_bets WHERE prediction_id = ?", (pred_id,)).fetchall()
            for b in bets:
                apply_point_delta(
                    conn,
                    b["user_id"],
                    int(b["amount"]),
                    f"승부예측 삭제 환불 ({pred['title']})",
                    "prediction",
                    idempotency_key=f"pred_del:{pred_id}:{b['id']}",
                )
        conn.execute("DELETE FROM predictions WHERE id = ?", (pred_id,))
    return {"ok": True}


GIFT_EMOTICON_PACKS = []


@app.get("/api/gifts/options")
def get_gift_options():
    conn = get_connection()
    try:
        items = conn.execute("SELECT id, name, description, cost, stock FROM shop_items WHERE is_active = 1 AND stock > 0 ORDER BY cost ASC").fetchall()
        pack_rows = conn.execute(
            """
            SELECT pack_name, COUNT(*) AS item_count, MAX(gift_cost) AS gift_cost
            FROM emoticons
            GROUP BY pack_name
            ORDER BY MIN(id) ASC
            """
        ).fetchall()
        emoticons = [
            {
                "id": r["pack_name"],
                "name": f"{r['pack_name']} ({int(r['item_count'])}종)",
                "pack_name": r["pack_name"],
                "cost": int(r["gift_cost"] if r["gift_cost"] is not None else 1000),
            }
            for r in pack_rows
            if (r["pack_name"] or "").strip()
        ]
        if not emoticons and GIFT_EMOTICON_PACKS:
            emoticons = GIFT_EMOTICON_PACKS
        return {
            "emoticons": emoticons,
            "items": [dict(i) for i in items],
        }
    finally:
        conn.close()


@app.get("/api/gifts/me")
def get_my_gifts(session: dict = Depends(require_user)):
    conn = get_connection()
    try:
        received = conn.execute(
            """
            SELECT g.*, u.nickname AS sender_nickname, u.username AS sender_username
            FROM gifts g
            JOIN users u ON u.id = g.sender_id
            WHERE g.recipient_id = ?
            ORDER BY g.id DESC LIMIT 30
            """,
            (session["id"],),
        ).fetchall()
        sent = conn.execute(
            """
            SELECT g.*, u.nickname AS recipient_nickname, u.username AS recipient_username
            FROM gifts g
            JOIN users u ON u.id = g.recipient_id
            WHERE g.sender_id = ?
            ORDER BY g.id DESC LIMIT 30
            """,
            (session["id"],),
        ).fetchall()
        return {"received": [dict(r) for r in received], "sent": [dict(s) for s in sent]}
    finally:
        conn.close()


@app.post("/api/gifts/send")
def send_gift(body: GiftSendBody, session: dict = Depends(require_csrf)):
    if not rate_limiter.allow(f"gift:{session['id']}", limit=15, window_seconds=120):
        raise HTTPException(status_code=429, detail="선물 요청이 너무 빠릅니다. 잠시 후 다시 시도해 주세요.")

    target_key = body.recipient.strip()
    msg = clean_text(body.message, 120)

    with transaction() as conn:
        recipient = conn.execute(
            "SELECT id, username, nickname, is_blacklisted FROM users WHERE username = ? OR nickname = ?",
            (target_key, target_key),
        ).fetchone()
        if not recipient:
            raise HTTPException(status_code=404, detail="받는 회원을 찾을 수 없습니다. (아이디 또는 닉네임 확인)")
        if recipient["id"] == session["id"]:
            raise HTTPException(status_code=400, detail="자기 자신에게는 선물할 수 없습니다.")
        if recipient["is_blacklisted"]:
            raise HTTPException(status_code=400, detail="영구정지된 회원에게는 선물할 수 없습니다.")

        now = utc_now_iso()
        if body.gift_type == "point":
            if not body.amount or body.amount < 10:
                raise HTTPException(status_code=400, detail="포인트 선물은 최소 10P 이상부터 가능합니다.")
            cost = int(body.amount)
            title = f"{cost:,}P 포인트 선물"
            try:
                _, new_balance = apply_point_delta(
                    conn,
                    session["id"],
                    -cost,
                    f"포인트 선물 발송 (→ {recipient['nickname']})",
                    "gift",
                )
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))
            apply_point_delta(
                conn,
                recipient["id"],
                cost,
                f"포인트 선물 수신 ({session['nickname']}님으로부터)",
                "gift",
            )
        elif body.gift_type == "item":
            if not body.item_id:
                raise HTTPException(status_code=400, detail="선물할 아이템을 선택해 주세요.")
            item = conn.execute(
                "SELECT * FROM shop_items WHERE id = ? AND is_active = 1",
                (body.item_id,),
            ).fetchone()
            if not item or item["stock"] <= 0:
                raise HTTPException(status_code=404, detail="선택한 아이템의 재고가 없거나 존재하지 않습니다.")
            cost = int(item["cost"])
            title = f"아이템 선물: {item['name']}"
            try:
                _, new_balance = apply_point_delta(
                    conn,
                    session["id"],
                    -cost,
                    f"아이템 선물 ({item['name']} → {recipient['nickname']})",
                    "gift",
                )
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))
            conn.execute("UPDATE shop_items SET stock = stock - 1 WHERE id = ?", (item["id"],))
            conn.execute(
                """
                INSERT INTO redemptions (user_id, item_id, item_name, cost, note, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'pending', ?)
                """,
                (recipient["id"], item["id"], item["name"], cost, f"[{session['nickname']}님 선물] {msg}", now),
            )
        elif body.gift_type == "voucher":
            if body.voucher_value not in (1000, 5000, 10000):
                raise HTTPException(status_code=400, detail="유효한 선물권 금액(1000/5000/10000)을 선택하세요.")
            qty = int(body.quantity or 1)
            owned_rows = conn.execute(
                """
                SELECT id FROM gift_vouchers
                WHERE owner_id = ? AND point_value = ? AND status = 'owned'
                ORDER BY id ASC LIMIT ?
                """,
                (session["id"], body.voucher_value, qty),
            ).fetchall()
            if len(owned_rows) < qty:
                raise HTTPException(
                    status_code=400,
                    detail=f"보유한 +{body.voucher_value:,}P 선물권이 부족합니다. (보유: {len(owned_rows)}장)",
                )
            for vr in owned_rows:
                conn.execute(
                    "UPDATE gift_vouchers SET owner_id = ?, received_from = ? WHERE id = ?",
                    (recipient["id"], session["id"], vr["id"]),
                )
            cost = 0
            title = f"+{body.voucher_value:,}P 선물권 x{qty}장"
            new_balance = session["points"]
        else:  # emoticon
            pack_key = (body.emoticon_id or "").strip()
            pack_row = conn.execute(
                "SELECT pack_name, MAX(gift_cost) AS gift_cost FROM emoticons WHERE pack_name = ? GROUP BY pack_name",
                (pack_key,),
            ).fetchone()
            if pack_row:
                cost = int(pack_row["gift_cost"] if pack_row["gift_cost"] is not None else 1000)
                title = pack_row["pack_name"]
            else:
                pack = next((e for e in GIFT_EMOTICON_PACKS if e["id"] == pack_key), None)
                if not pack:
                    raise HTTPException(status_code=400, detail="선물할 이모티콘을 선택해 주세요.")
                cost = int(pack["cost"])
                title = pack["name"]
            if cost > 0:
                try:
                    _, new_balance = apply_point_delta(
                        conn,
                        session["id"],
                        -cost,
                        f"이모티콘 선물 ({title} → {recipient['nickname']})",
                        "gift",
                    )
                except ValueError as e:
                    raise HTTPException(status_code=400, detail=str(e))
            else:
                new_balance = session["points"]

        conn.execute(
            """
            INSERT INTO gifts (sender_id, recipient_id, gift_type, title, cost, message, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (session["id"], recipient["id"], body.gift_type, title, cost, msg, now),
        )
        if body.gift_type == "emoticon" and title:
            conn.execute(
                """
                INSERT INTO user_emoticon_packs (user_id, pack_name, purchased_at)
                VALUES (?, ?, ?)
                ON CONFLICT(user_id, pack_name) DO NOTHING
                """,
                (recipient["id"], title, now),
            )
        _create_user_notification(
            conn,
            int(recipient["id"]),
            "gift",
            "🎁 새 선물이 도착했어요!",
            f"{session['nickname']}님이 {title}을(를) 보냈습니다.",
            "gift",
            None,
        )
    send_push_notification(
        title="🎁 선물이 도착했어요!",
        body=f"{session['nickname']}님이 {title}을(를) 보냈습니다.",
        url="/gift",
        category="personal",
        user_ids=[int(recipient["id"])],
    )
    return {"balance": new_balance, "title": title, "recipient": recipient["nickname"]}


@app.get("/api/vouchers/me")
def get_my_vouchers(session: dict = Depends(require_user)):
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT v.id, v.point_value, v.created_at,
                   u_from.nickname AS from_nickname
            FROM gift_vouchers v
            LEFT JOIN users u_from ON u_from.id = COALESCE(v.received_from, v.issued_by)
            WHERE v.owner_id = ? AND v.status = 'owned'
            ORDER BY v.point_value ASC, v.id ASC
            """,
            (session["id"],),
        ).fetchall()
        counts = {"1000": 0, "5000": 0, "10000": 0}
        vouchers = []
        for r in rows:
            d = dict(r)
            counts[str(d["point_value"])] = counts.get(str(d["point_value"]), 0) + 1
            vouchers.append(d)
        return {"counts": counts, "vouchers": vouchers}
    finally:
        conn.close()


@app.post("/api/vouchers/open")
def open_voucher(body: OpenVoucherBody, session: dict = Depends(require_csrf)):
    now = utc_now_iso()
    with transaction() as conn:
        row = conn.execute(
            """
            SELECT id, point_value FROM gift_vouchers
            WHERE owner_id = ? AND point_value = ? AND status = 'owned'
            ORDER BY id ASC LIMIT 1
            """,
            (session["id"], body.point_value),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"보유한 +{body.point_value:,}P 선물권이 없습니다.")
        cur = conn.execute(
            "UPDATE gift_vouchers SET status = 'opened', opened_by = ?, opened_at = ? WHERE id = ? AND status = 'owned'",
            (session["id"], now, row["id"]),
        )
        if cur.rowcount != 1:
            raise HTTPException(status_code=409, detail="이미 사용된 선물권입니다.")
        _, new_balance = apply_point_delta(
            conn,
            session["id"],
            int(row["point_value"]),
            f"포인트 선물권 열기 (+{int(row['point_value']):,}P)",
            "voucher",
            idempotency_key=f"voucher_open:{row['id']}",
        )
        return {"ok": True, "awarded": int(row["point_value"]), "balance": new_balance}


@app.post("/api/admin/vouchers/grant")
def admin_grant_vouchers(body: AdminGrantVoucherBody, admin: dict = Depends(require_admin)):
    target_key = body.recipient.strip()
    msg = clean_text(body.message, 120)
    now = utc_now_iso()
    with transaction() as conn:
        recipient = conn.execute(
            "SELECT id, username, nickname, is_blacklisted FROM users WHERE username = ? OR nickname = ?",
            (target_key, target_key),
        ).fetchone()
        if not recipient:
            raise HTTPException(status_code=404, detail="받는 회원을 찾을 수 없습니다.")
        if recipient["is_blacklisted"]:
            raise HTTPException(status_code=400, detail="영구정지된 회원에게는 지급할 수 없습니다.")
        for _ in range(body.quantity):
            conn.execute(
                """
                INSERT INTO gift_vouchers (owner_id, point_value, status, issued_by, created_at)
                VALUES (?, ?, 'owned', ?, ?)
                """,
                (recipient["id"], body.point_value, admin["id"], now),
            )
        title = f"+{body.point_value:,}P 선물권 x{body.quantity}장 (관리자 지급)"
        conn.execute(
            """
            INSERT INTO gifts (sender_id, recipient_id, gift_type, title, cost, message, created_at)
            VALUES (?, ?, 'voucher', ?, 0, ?, ?)
            """,
            (admin["id"], recipient["id"], title, msg, now),
        )
        return {
            "ok": True,
            "recipient": recipient["nickname"],
            "point_value": body.point_value,
            "quantity": body.quantity,
        }


@app.get("/api/shop/items")
def list_shop_items():
    conn = get_connection()
    try:
        rows = conn.execute("SELECT * FROM shop_items WHERE is_active = 1 ORDER BY cost ASC").fetchall()
        return {"items": [dict(r) for r in rows]}
    finally:
        conn.close()


@app.post("/api/shop/items")
def create_shop_item(body: ShopItemBody, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO shop_items (name, description, cost, stock, is_active)
            VALUES (?, ?, ?, ?, 1)
            """,
            (clean_text(body.name, 60), clean_text(body.description, 200), body.cost, body.stock),
        )
        return {"id": cur.lastrowid}


@app.put("/api/shop/items/{item_id}")
def update_shop_item(item_id: int, body: ShopItemBody, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        row = conn.execute("SELECT id FROM shop_items WHERE id = ?", (item_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="상품을 찾을 수 없습니다.")
        conn.execute(
            """
            UPDATE shop_items
            SET name = ?, description = ?, cost = ?, stock = ?
            WHERE id = ?
            """,
            (clean_text(body.name, 60), clean_text(body.description, 200), body.cost, body.stock, item_id),
        )
    return {"ok": True}


@app.delete("/api/shop/items/{item_id}")
def delete_shop_item(item_id: int, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        conn.execute("UPDATE shop_items SET is_active = 0 WHERE id = ?", (item_id,))
    return {"ok": True}


@app.post("/api/shop/redeem")
def redeem_shop_item(body: RedeemBody, session: dict = Depends(require_csrf)):
    if not rate_limiter.allow(f"redeem:{session['id']}", limit=10, window_seconds=60):
        raise HTTPException(status_code=429, detail="요청이 너무 빠릅니다. 잠시 후 다시 시도해 주세요.")

    qty = int(body.quantity)
    note = clean_text(body.note, 150)
    with transaction() as conn:
        item = conn.execute(
            "SELECT * FROM shop_items WHERE id = ? AND is_active = 1",
            (body.item_id,),
        ).fetchone()
        if not item:
            raise HTTPException(status_code=404, detail="상품을 찾을 수 없습니다.")
        if item["stock"] < qty:
            raise HTTPException(status_code=409, detail="재고가 부족합니다.")

        total_cost = int(item["cost"]) * qty
        qty_suffix = f" x{qty}" if qty > 1 else ""
        try:
            _, new_balance = apply_point_delta(
                conn,
                session["id"],
                -total_cost,
                f"포인트 상점 교환: {item['name']}{qty_suffix}",
                "shop",
            )
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

        is_double_item = ("두배" in item["name"]) or ("2배" in item["name"])
        is_profile_ticket = ("프로필 강화" in item["name"]) or ("강화권" in item["name"])
        double_until_iso = None
        new_tickets = None
        redemption_status = "approved"
        if is_double_item:
            now_utc = datetime.now(timezone.utc)
            base_dt = now_utc
            u_row = conn.execute("SELECT double_points_until FROM users WHERE id = ?", (session["id"],)).fetchone()
            if u_row and u_row["double_points_until"]:
                try:
                    prev_dt = datetime.fromisoformat(u_row["double_points_until"])
                    if prev_dt.tzinfo is None:
                        prev_dt = prev_dt.replace(tzinfo=timezone.utc)
                    if prev_dt > now_utc:
                        base_dt = prev_dt
                except Exception:
                    pass
            double_until_iso = (base_dt + timedelta(days=7 * qty)).isoformat()
            conn.execute("UPDATE users SET double_points_until = ? WHERE id = ?", (double_until_iso, session["id"]))
            redemption_status = "approved"
            if not note:
                note = f"{7 * qty}일간 포인트 2배 부스터 자동 적용"
        elif is_profile_ticket:
            conn.execute(
                "UPDATE users SET profile_tickets = profile_tickets + ? WHERE id = ?",
                (qty, session["id"]),
            )
            t_row = conn.execute("SELECT profile_tickets FROM users WHERE id = ?", (session["id"],)).fetchone()
            new_tickets = int(t_row["profile_tickets"]) if t_row else qty
            if not note:
                note = f"프로필 강화권 {qty}장 지급 (보유 {new_tickets}장)"

        conn.execute("UPDATE shop_items SET stock = stock - ? WHERE id = ?", (qty, item["id"]))
        conn.execute(
            """
            INSERT INTO redemptions (user_id, item_id, item_name, cost, note, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (session["id"], item["id"], f"{item['name']}{qty_suffix}", total_cost, note, redemption_status, utc_now_iso()),
        )
        return {
            "balance": new_balance,
            "item_name": f"{item['name']}{qty_suffix}",
            "quantity": qty,
            "double_points_until": double_until_iso,
            "is_profile_ticket": is_profile_ticket,
            "profile_tickets": new_tickets,
        }


PROFILE_ENHANCE_MAX_LEVEL = 5
PROFILE_ENHANCE_NAMES = {
    0: "개돼지",
    1: "온딴섬",
    2: "죄수번호 486",
    3: "하녀",
    4: "공주",
    5: "여왕",
}
PROFILE_ENHANCE_RATES = {
    0: 60,
    1: 40,
    2: 25,
    3: 12,
    4: 5,
}


@app.get("/api/profile/enhance")
def get_profile_enhance_info(session: dict = Depends(require_user)):
    level = int(session.get("profile_level") or 0)
    tickets = int(session.get("profile_tickets") or 0)
    return {
        "profile_level": level,
        "profile_tickets": tickets,
        "max_level": PROFILE_ENHANCE_MAX_LEVEL,
        "rates": PROFILE_ENHANCE_RATES,
        "next_rate": PROFILE_ENHANCE_RATES.get(level),
    }


@app.post("/api/profile/enhance")
def enhance_profile(session: dict = Depends(require_csrf)):
    with transaction() as conn:
        row = conn.execute(
            "SELECT profile_level, profile_tickets FROM users WHERE id = ?",
            (session["id"],),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="사용자를 찾을 수 없습니다.")
        old_level = int(row["profile_level"] or 0)
        tickets = int(row["profile_tickets"] or 0)
        if old_level >= PROFILE_ENHANCE_MAX_LEVEL:
            raise HTTPException(status_code=400, detail=f"이미 최고 레벨(Lv.{PROFILE_ENHANCE_MAX_LEVEL})입니다!")
        if tickets <= 0:
            raise HTTPException(status_code=400, detail="보유한 프로필 강화권이 없습니다. 포인트 상점에서 구매해 주세요.")

        rate = PROFILE_ENHANCE_RATES[old_level]
        success = secrets.randbelow(100) < rate
        new_level = old_level + 1 if success else max(0, old_level - 1)
        new_tickets = tickets - 1

        conn.execute(
            "UPDATE users SET profile_level = ?, profile_tickets = ? WHERE id = ?",
            (new_level, new_tickets, session["id"]),
        )

    old_name = PROFILE_ENHANCE_NAMES.get(old_level, f"Lv.{old_level}")
    new_name = PROFILE_ENHANCE_NAMES.get(new_level, f"Lv.{new_level}")
    fail_msg = (
        f"💥 강화 실패... (성공 확률 {rate}%) · Lv.{old_level}({old_name}) → Lv.{new_level}({new_name})로 하락했습니다!"
        if new_level < old_level
        else f"💨 강화 실패... (성공 확률 {rate}%) · Lv.0({new_name}) 유지"
    )
    return {
        "ok": True,
        "success": success,
        "old_level": old_level,
        "new_level": new_level,
        "rate_percent": rate,
        "profile_tickets": new_tickets,
        "next_rate": PROFILE_ENHANCE_RATES.get(new_level),
        "message": (
            f"✨ 강화 성공! Lv.{new_level} [{new_name}] 등급으로 업그레이드되었습니다!"
            if success
            else fail_msg
        ),
    }


@app.get("/api/redemptions/me")
def my_redemptions(session: dict = Depends(require_user)):
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT * FROM redemptions WHERE user_id = ? ORDER BY id DESC LIMIT 30",
            (session["id"],),
        ).fetchall()
        return {"redemptions": [dict(r) for r in rows]}
    finally:
        conn.close()


@app.post("/api/admin/points/adjust")
def admin_adjust_points(body: AdminPointAdjustBody, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        target = conn.execute(
            "SELECT id, username, nickname FROM users WHERE username = ?",
            (body.username.strip(),),
        ).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="해당 아이디의 회원을 찾을 수 없습니다.")
        try:
            _, new_balance = apply_point_delta(
                conn,
                target["id"],
                body.delta,
                f"[관리자] {clean_text(body.reason, 120)}",
                "admin",
            )
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        return {"username": target["username"], "new_balance": new_balance}


@app.get("/api/admin/redemptions")
def admin_list_redemptions(admin: dict = Depends(require_admin)):
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT r.*, u.username, u.nickname
            FROM redemptions r
            JOIN users u ON u.id = r.user_id
            ORDER BY r.id DESC
            LIMIT 50
            """
        ).fetchall()
        return {"redemptions": [dict(r) for r in rows]}
    finally:
        conn.close()


@app.patch("/api/admin/redemptions/{redemption_id}")
def admin_update_redemption(
    redemption_id: int,
    body: AdminRedemptionStatusBody,
    admin: dict = Depends(require_admin),
):
    with transaction() as conn:
        red = conn.execute("SELECT * FROM redemptions WHERE id = ?", (redemption_id,)).fetchone()
        if not red:
            raise HTTPException(status_code=404, detail="교환 내역을 찾을 수 없습니다.")
        if red["status"] != "pending":
            raise HTTPException(status_code=400, detail="이미 처리된 내역입니다.")

        conn.execute("UPDATE redemptions SET status = ? WHERE id = ?", (body.status, redemption_id))
        if body.status == "rejected":
            apply_point_delta(
                conn,
                red["user_id"],
                int(red["cost"]),
                f"상점 교환 반려 환불: {red['item_name']}",
                "admin",
                idempotency_key=f"refund:{redemption_id}",
            )
        return {"ok": True}


def _has_broadcaster_power(user: dict) -> bool:
    return user.get("role") == "admin" or user.get("username") == "1234gung"


class UserBanBody(BaseModel):
    mode: Literal["temp", "black", "unban"]
    days: int = Field(default=7, ge=1, le=3650)
    hours: int | None = Field(default=None, ge=1, le=87600)
    reason: str = Field(default="", max_length=120)


class AdminSoopLinkBody(BaseModel):
    soop_id: str = Field(default="", max_length=40)


@app.post("/api/admin/users/{user_id}/soop-link")
def admin_link_soop_account(user_id: int, body: AdminSoopLinkBody, admin: dict = Depends(require_admin)):
    soop_id = clean_text(body.soop_id, 40).strip().lower()
    with transaction() as conn:
        target = conn.execute("SELECT id, nickname, username FROM users WHERE id = ?", (user_id,)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="회원을 찾을 수 없습니다.")

        if soop_id:
            if not re.fullmatch(r"[a-z0-9_.-]{2,40}", soop_id):
                raise HTTPException(status_code=400, detail="SOOP 아이디 형식이 올바르지 않습니다. (영문/숫자/._- 2~40자)")
            conflict = conn.execute(
                "SELECT id, nickname FROM users WHERE LOWER(TRIM(COALESCE(soop_id, ''))) = ? AND soop_verified = 1 AND id != ?",
                (soop_id, user_id),
            ).fetchone()
            if conflict:
                raise HTTPException(
                    status_code=409,
                    detail=f"이미 '{conflict['nickname']}' 회원에게 연동된 SOOP 아이디입니다.",
                )
            conn.execute(
                """
                UPDATE users
                SET soop_id = ?, soop_verified = 1, soop_silent_link = 1, soop_pending_id = NULL, soop_verify_code = NULL
                WHERE id = ?
                """,
                (soop_id, user_id),
            )
            return {"ok": True, "soop_id": soop_id, "soop_verified": True, "soop_silent_link": True}

        conn.execute(
            """
            UPDATE users
            SET soop_id = NULL, soop_verified = 0, soop_silent_link = 0, soop_pending_id = NULL, soop_verify_code = NULL
            WHERE id = ?
            """,
            (user_id,),
        )
        return {"ok": True, "soop_id": None, "soop_verified": False, "soop_silent_link": False}


@app.get("/api/admin/users")
def admin_list_users(admin: dict = Depends(require_admin)):
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT id, username, nickname, role, points, soop_id, soop_verified, soop_silent_link, soop_pending_id,
                   ban_until, is_blacklisted, ban_reason, double_points_until
            FROM users ORDER BY id ASC
            """
        ).fetchall()
        return {"users": [dict(r) for r in rows]}
    finally:
        conn.close()


@app.get("/api/admin/soop-lookup")
def admin_soop_lookup(q: str = "", admin: dict = Depends(require_admin)):
    kw = (q or "").strip()
    conn = get_connection()
    try:
        if kw:
            like = f"%{kw}%"
            rows = conn.execute(
                """
                SELECT id, username, nickname, role, points, profile_level, soop_id, soop_verified, soop_silent_link, soop_pending_id,
                       ban_until, is_blacklisted, ban_reason
                FROM users
                WHERE username LIKE ? OR nickname LIKE ? OR COALESCE(soop_id, '') LIKE ? OR COALESCE(soop_pending_id, '') LIKE ?
                ORDER BY soop_verified DESC, id ASC
                """,
                (like, like, like, like),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, username, nickname, role, points, profile_level, soop_id, soop_verified, soop_silent_link, soop_pending_id,
                       ban_until, is_blacklisted, ban_reason
                FROM users
                ORDER BY soop_verified DESC, id ASC
                """
            ).fetchall()
        results = []
        for r in rows:
            d = dict(r)
            sid = d.get("soop_id") or ""
            d["profile_level"] = int(d.get("profile_level") or 0)
            d["soop_station_url"] = f"https://www.sooplive.com/station/{sid}" if sid else ""
            results.append(d)
        return {"users": results}
    finally:
        conn.close()


@app.post("/api/admin/users/{user_id}/ban")
def admin_ban_user(user_id: int, body: UserBanBody, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        target = conn.execute("SELECT id, role, username FROM users WHERE id = ?", (user_id,)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="회원을 찾을 수 없습니다.")
        if target["role"] == "admin" or target["username"] == "1234gung":
            raise HTTPException(status_code=400, detail="방송인(최고관리자) 또는 제작자 계정은 정지할 수 없습니다.")
        if target["role"] == "staff" and not _has_broadcaster_power(admin):
            raise HTTPException(status_code=403, detail="다른 관리자는 방송인만 정지할 수 있습니다.")

        reason = clean_text(body.reason, 120) or "관리자 조치"
        if body.mode == "temp":
            delta = timedelta(hours=body.hours) if body.hours else timedelta(days=body.days)
            until_iso = (datetime.now(timezone.utc) + delta).isoformat()
            conn.execute(
                "UPDATE users SET ban_until = ?, is_blacklisted = 0, ban_reason = ? WHERE id = ?",
                (until_iso, reason, user_id),
            )
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
        elif body.mode == "black":
            conn.execute(
                "UPDATE users SET ban_until = NULL, is_blacklisted = 1, ban_reason = ? WHERE id = ?",
                (reason, user_id),
            )
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
        else:
            conn.execute(
                "UPDATE users SET ban_until = NULL, is_blacklisted = 0, ban_reason = '' WHERE id = ?",
                (user_id,),
            )
    return {"ok": True, "ban_until": None, "is_blacklisted": False}


@app.patch("/api/admin/users/{user_id}/role")
def admin_update_user_role(user_id: int, body: RoleUpdateBody, admin: dict = Depends(require_admin)):
    if not _has_broadcaster_power(admin):
        raise HTTPException(status_code=403, detail="매니저 임명/해제는 방송인(최고관리자)만 가능합니다.")
    with transaction() as conn:
        target = conn.execute("SELECT id, role, username FROM users WHERE id = ?", (user_id,)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="회원을 찾을 수 없습니다.")
        if target["username"] == "1234gung":
            raise HTTPException(status_code=400, detail="제작자(1234gung) 계정의 권한은 변경할 수 없습니다.")
        if target["role"] == "admin" and admin["username"] != "1234gung":
            raise HTTPException(status_code=400, detail="방송인(최고관리자) 권한은 변경할 수 없습니다.")
        conn.execute("UPDATE users SET role = ? WHERE id = ?", (body.role, user_id))
    return {"ok": True}


class RoleByNameBody(BaseModel):
    target: str = Field(min_length=1, max_length=32)
    role: Literal["user", "staff", "admin"]


@app.post("/api/admin/users/role-by-name")
def admin_update_role_by_name(body: RoleByNameBody, admin: dict = Depends(require_admin)):
    if not _has_broadcaster_power(admin):
        raise HTTPException(status_code=403, detail="권한 임명/변경은 방송인(최고관리자)만 가능합니다.")
    key = body.target.strip()
    with transaction() as conn:
        target = conn.execute(
            "SELECT id, username, nickname, role, is_blacklisted FROM users WHERE username = ? OR nickname = ?",
            (key, key),
        ).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="해당 아이디 또는 닉네임의 회원을 찾을 수 없습니다.")
        if target["username"] == "1234gung":
            raise HTTPException(status_code=400, detail="제작자(1234gung) 계정의 권한은 변경할 수 없습니다.")
        if target["id"] == admin["id"]:
            raise HTTPException(status_code=400, detail="본인 계정의 권한은 여기서 변경할 수 없습니다.")
        if target["role"] == "admin" and admin["username"] != "1234gung":
            raise HTTPException(status_code=400, detail="방송인(최고관리자) 권한은 변경할 수 없습니다.")
        if body.role == "admin":
            if target["is_blacklisted"]:
                raise HTTPException(status_code=400, detail="영구정지된 회원은 방송인으로 승격할 수 없습니다.")
            conn.execute("UPDATE users SET role = 'admin' WHERE id = ?", (target["id"],))
        else:
            conn.execute("UPDATE users SET role = ? WHERE id = ?", (body.role, target["id"]))
        return {"ok": True, "nickname": target["nickname"], "role": body.role}


@app.post("/api/admin/users/{user_id}/transfer-owner")
def admin_transfer_owner(user_id: int, admin: dict = Depends(require_admin)):
    if not _has_broadcaster_power(admin):
        raise HTTPException(status_code=403, detail="방송인 승격은 최고관리자만 가능합니다.")
    if user_id == admin["id"]:
        raise HTTPException(status_code=400, detail="이미 본인 계정입니다.")
    with transaction() as conn:
        target = conn.execute(
            "SELECT id, nickname, is_blacklisted FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="회원을 찾을 수 없습니다.")
        if target["is_blacklisted"]:
            raise HTTPException(status_code=400, detail="영구정지된 회원은 방송인으로 승격할 수 없습니다.")
        conn.execute("UPDATE users SET role = 'admin' WHERE id = ?", (user_id,))
    return {"ok": True, "new_owner": target["nickname"]}


@app.delete("/api/admin/users/{user_id}")
def admin_delete_user(user_id: int, admin: dict = Depends(require_admin)):
    if user_id == admin["id"]:
        raise HTTPException(status_code=400, detail="본인 계정은 삭제할 수 없습니다.")
    with transaction() as conn:
        target = conn.execute(
            "SELECT id, username, nickname, role, soop_id FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="회원을 찾을 수 없습니다.")
        if target["role"] == "admin" or target["username"] == "1234gung":
            raise HTTPException(status_code=403, detail="방송인 또는 제작자 계정은 삭제할 수 없습니다.")
        if not _has_broadcaster_power(admin) and target["role"] != "user":
            raise HTTPException(status_code=403, detail="일반팬 계정만 삭제할 수 있습니다.")

        # Delete all records tied to this user across the DB
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM post_likes WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM post_likes WHERE post_id IN (SELECT id FROM posts WHERE author_id = ?)", (user_id,))
        conn.execute("DELETE FROM comments WHERE author_id = ?", (user_id,))
        conn.execute("DELETE FROM comments WHERE post_id IN (SELECT id FROM posts WHERE author_id = ?)", (user_id,))
        conn.execute("DELETE FROM posts WHERE author_id = ?", (user_id,))
        conn.execute("DELETE FROM point_ledger WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM redemptions WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM prediction_bets WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM prediction_bets WHERE prediction_id IN (SELECT id FROM predictions WHERE created_by = ?)", (user_id,))
        conn.execute("DELETE FROM predictions WHERE created_by = ?", (user_id,))
        conn.execute("DELETE FROM gifts WHERE sender_id = ? OR recipient_id = ?", (user_id, user_id))
        conn.execute("DELETE FROM gift_vouchers WHERE owner_id = ?", (user_id,))
        conn.execute("UPDATE gift_vouchers SET issued_by = NULL WHERE issued_by = ?", (user_id,))
        conn.execute("UPDATE gift_vouchers SET received_from = NULL WHERE received_from = ?", (user_id,))
        conn.execute("UPDATE gift_vouchers SET opened_by = NULL WHERE opened_by = ?", (user_id,))
        conn.execute("UPDATE emoticons SET created_by = NULL WHERE created_by = ?", (user_id,))
        if target["soop_id"]:
            conn.execute("DELETE FROM soop_chat_tracker WHERE soop_id = ?", (target["soop_id"],))
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
    return {"ok": True, "deleted_username": target["username"]}


# ---------------------------------------------------------------------------
# Static Frontend
# ---------------------------------------------------------------------------

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/uploads/{filename}")
def serve_uploaded_file(filename: str):
    if not re.fullmatch(r"(?:music_\d+_[a-f0-9]{10}|[a-f0-9]{32})\.[a-z0-9]{2,5}", filename):
        raise HTTPException(status_code=404, detail="파일을 찾을 수 없습니다.")
    disk_path = UPLOAD_DIR / filename
    if disk_path.is_file():
        return FileResponse(str(disk_path), headers={"Cache-Control": "public, max-age=31536000"})
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT content_type, data FROM uploaded_files WHERE filename = ?",
            (filename,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="파일을 찾을 수 없습니다.")
        return Response(
            content=bytes(row["data"]),
            media_type=row["content_type"],
            headers={"Cache-Control": "public, max-age=31536000"},
        )
    finally:
        conn.close()


@app.get("/api/emoticons")
def list_emoticons(session: dict | None = Depends(get_current_session)):
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, name, pack_name, glyph, image_url, gift_cost, created_at FROM emoticons ORDER BY pack_name ASC, id ASC"
        ).fetchall()
        owned_packs: list[str] = []
        if session:
            owned_rows = conn.execute(
                "SELECT pack_name FROM user_emoticon_packs WHERE user_id = ?",
                (session["id"],),
            ).fetchall()
            owned_packs = [(r["pack_name"] or "").strip() for r in owned_rows if (r["pack_name"] or "").strip()]
        owned_set = set(owned_packs)
        packs_map: dict[str, dict] = {}
        for r in rows:
            pname = (r["pack_name"] or "체온이모티콘(1)").strip() or "체온이모티콘(1)"
            cost = int(r["gift_cost"] if r["gift_cost"] is not None else 1000)
            if pname not in packs_map:
                packs_map[pname] = {
                    "pack_name": pname,
                    "gift_cost": cost,
                    "item_count": 0,
                    "owned": (cost == 0 or pname in owned_set),
                }
            packs_map[pname]["item_count"] += 1
        return {
            "emoticons": [dict(r) for r in rows],
            "owned_packs": owned_packs,
            "packs": list(packs_map.values()),
        }
    finally:
        conn.close()


@app.post("/api/emoticons/packs/purchase")
def purchase_emoticon_pack(body: EmoticonPackPurchaseBody, session: dict = Depends(require_csrf)):
    pack_name = clean_text(body.pack_name, 40)
    if not pack_name:
        raise HTTPException(status_code=400, detail="구매할 이모티콘 묶음을 선택해 주세요.")
    now = utc_now_iso()
    with transaction() as conn:
        pack_row = conn.execute(
            "SELECT pack_name, MAX(gift_cost) AS gift_cost FROM emoticons WHERE pack_name = ? GROUP BY pack_name",
            (pack_name,),
        ).fetchone()
        if not pack_row:
            raise HTTPException(status_code=404, detail="존재하지 않는 이모티콘 묶음입니다.")
        already = conn.execute(
            "SELECT 1 FROM user_emoticon_packs WHERE user_id = ? AND pack_name = ?",
            (session["id"], pack_name),
        ).fetchone()
        if already:
            raise HTTPException(status_code=409, detail="이미 보유 중인 이모티콘입니다.")

        cost = int(pack_row["gift_cost"] if pack_row["gift_cost"] is not None else 1000)
        if cost > 0:
            try:
                _, new_balance = apply_point_delta(
                    conn,
                    session["id"],
                    -cost,
                    f"이모티콘 구매 ({pack_name})",
                    "shop",
                )
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))
        else:
            new_balance = session["points"]

        conn.execute(
            "INSERT INTO user_emoticon_packs (user_id, pack_name, purchased_at) VALUES (?, ?, ?)",
            (session["id"], pack_name, now),
        )
        return {"ok": True, "pack_name": pack_name, "cost": cost, "balance": new_balance}


@app.post("/api/emoticons", status_code=201)
def create_emoticon(body: EmoticonCreateBody, staff: dict = Depends(require_admin)):
    name = clean_text(body.name, 40)
    pack_name = clean_text(body.pack_name, 40) or "체온이모티콘(1)"
    glyph = clean_text(body.glyph, 16)
    image_url = (body.image_url or "").strip()
    gift_cost = max(0, int(body.gift_cost))
    if not name:
        raise HTTPException(status_code=400, detail="이모티콘 이름을 입력하세요.")
    if image_url and not (image_url.startswith("/uploads/") or image_url.startswith("https://") or image_url.startswith("http://")):
        raise HTTPException(status_code=400, detail="유효하지 않은 이미지 경로입니다.")
    if not glyph and not image_url:
        raise HTTPException(status_code=400, detail="이모티콘 이미지 또는 이모지 문자를 입력하세요.")
    now = utc_now_iso()
    with transaction() as conn:
        cur = conn.execute(
            "INSERT INTO emoticons (name, pack_name, glyph, image_url, gift_cost, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (name, pack_name, glyph, image_url, gift_cost, staff["id"], now),
        )
        conn.execute("UPDATE emoticons SET gift_cost = ? WHERE pack_name = ?", (gift_cost, pack_name))
        row = conn.execute(
            "SELECT id, name, pack_name, glyph, image_url, gift_cost, created_at FROM emoticons WHERE id = ?",
            (cur.lastrowid,),
        ).fetchone()
    return {"emoticon": dict(row)}


@app.post("/api/emoticons/batch", status_code=201)
def create_emoticons_batch(body: EmoticonBatchBody, staff: dict = Depends(require_admin)):
    pack_name = clean_text(body.pack_name, 40) or "체온이모티콘(1)"
    gift_cost = max(0, int(body.gift_cost))
    now = utc_now_iso()
    created = []
    with transaction() as conn:
        for item in body.items:
            name = clean_text(item.name, 40)
            glyph = clean_text(item.glyph, 16)
            image_url = (item.image_url or "").strip()
            if not name or (not glyph and not image_url):
                continue
            if image_url and not (image_url.startswith("/uploads/") or image_url.startswith("https://") or image_url.startswith("http://")):
                raise HTTPException(status_code=400, detail="유효하지 않은 이미지 경로입니다.")
            cur = conn.execute(
                "INSERT INTO emoticons (name, pack_name, glyph, image_url, gift_cost, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (name, pack_name, glyph, image_url, gift_cost, staff["id"], now),
            )
            row = conn.execute(
                "SELECT id, name, pack_name, glyph, image_url, gift_cost, created_at FROM emoticons WHERE id = ?",
                (cur.lastrowid,),
            ).fetchone()
            if row:
                created.append(dict(row))
        if created:
            conn.execute("UPDATE emoticons SET gift_cost = ? WHERE pack_name = ?", (gift_cost, pack_name))
    if not created:
        raise HTTPException(status_code=400, detail="등록할 이모티콘이 없습니다.")
    return {"emoticons": created, "pack_name": pack_name}


@app.delete("/api/emoticons/{emoticon_id}")
def delete_emoticon(emoticon_id: int, staff: dict = Depends(require_admin)):
    with transaction() as conn:
        cur = conn.execute("DELETE FROM emoticons WHERE id = ?", (emoticon_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="이모티콘을 찾을 수 없습니다.")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Mini-Game: Suika (수박게임) + Point Challenge
# ---------------------------------------------------------------------------

SUIKA_STAKES = (100,)
SUIKA_REWARD_TIERS = (
    {"min_score": 5000, "base_reward": 5000, "label": "5,000점 이상"},
    {"min_score": 2000, "base_reward": 1500, "label": "2,000점 이상"},
    {"min_score": 1000, "base_reward": 500, "label": "1,000점 이상"},
)
# First reward: 100% (0% cut), 2nd: -50%, 3rd: -70%, 4th+: -90%
SUIKA_DIMINISHING_CUTS = (0, 50, 70, 90)


def suika_cut_percent_for_count(prior_reward_count: int) -> int:
    idx = max(0, min(len(SUIKA_DIMINISHING_CUTS) - 1, prior_reward_count))
    return SUIKA_DIMINISHING_CUTS[idx]


def compute_suika_reward(score: int, prior_reward_count: int) -> tuple[int, int, int]:
    """Return (base_reward, cut_percent, final_reward)."""
    base_reward = 0
    for tier in SUIKA_REWARD_TIERS:
        if score >= tier["min_score"]:
            base_reward = int(tier["base_reward"])
            break
    cut_percent = suika_cut_percent_for_count(prior_reward_count)
    if base_reward <= 0:
        return 0, cut_percent, 0
    final_reward = int(round(base_reward * (100 - cut_percent) / 100))
    return base_reward, cut_percent, final_reward


def suika_rules_payload() -> dict:
    return {
        "stakes": list(SUIKA_STAKES),
        "tiers": list(SUIKA_REWARD_TIERS),
        "diminishing_cuts": list(SUIKA_DIMINISHING_CUTS),
    }


@app.get("/api/games/suika/leaderboard")
def get_suika_leaderboard():
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT u.id AS user_id,
                   u.nickname,
                   MAX(r.score) AS best_score,
                   MAX(r.max_tier) AS best_tier,
                   COUNT(*) AS games_played
            FROM suika_runs r
            JOIN users u ON u.id = r.user_id
            WHERE r.status = 'finished'
            GROUP BY u.id, u.nickname
            ORDER BY best_score DESC, games_played ASC
            LIMIT 10
            """
        ).fetchall()
        return {
            "rules": suika_rules_payload(),
            "leaderboard": [dict(row) for row in rows],
        }
    finally:
        conn.close()


@app.get("/api/games/suika/me")
def get_my_suika_stats(session: dict = Depends(require_user)):
    conn = get_connection()
    try:
        summary = conn.execute(
            """
            SELECT COALESCE(MAX(score), 0) AS best_score,
                   COUNT(*) AS total_runs,
                   COALESCE(SUM(reward), 0) AS total_reward,
                   COALESCE(SUM(stake), 0) AS total_stake,
                   SUM(CASE WHEN reward > 0 THEN 1 ELSE 0 END) AS reward_count
            FROM suika_runs
            WHERE user_id = ? AND status = 'finished'
            """,
            (session["id"],),
        ).fetchone()
        reward_count = int(summary["reward_count"] or 0) if summary else 0
        next_cut = suika_cut_percent_for_count(reward_count)
        active_row = conn.execute(
            """
            SELECT id, stake, created_at
            FROM suika_runs
            WHERE user_id = ? AND status = 'active'
            ORDER BY id DESC
            LIMIT 1
            """,
            (session["id"],),
        ).fetchone()
        recent_rows = conn.execute(
            """
            SELECT id, stake, score, max_tier, reward, status, created_at, finished_at
            FROM suika_runs
            WHERE user_id = ? AND status != 'active'
            ORDER BY id DESC
            LIMIT 10
            """,
            (session["id"],),
        ).fetchall()
        return {
            "rules": suika_rules_payload(),
            "best_score": int(summary["best_score"]) if summary else 0,
            "total_runs": int(summary["total_runs"]) if summary else 0,
            "total_reward": int(summary["total_reward"]) if summary else 0,
            "total_stake": int(summary["total_stake"]) if summary else 0,
            "reward_count": reward_count,
            "next_cut_percent": next_cut,
            "active_run": dict(active_row) if active_row else None,
            "recent_runs": [dict(r) for r in recent_rows],
        }
    finally:
        conn.close()


@app.post("/api/games/suika/start")
def start_suika_challenge(
    body: SuikaStartBody,
    request: Request,
    session: dict = Depends(require_csrf),
):
    if not rate_limiter.allow(
        f"suika_start:{session['id']}:{_client_ip(request)}",
        limit=20,
        window_seconds=60,
    ):
        raise HTTPException(status_code=429, detail="요청이 너무 많습니다. 잠시 후 다시 시도해주세요.")
    if body.stake not in SUIKA_STAKES:
        raise HTTPException(status_code=400, detail="유효하지 않은 참가비입니다. (100 P)")

    now = utc_now_iso()
    with transaction() as conn:
        active = conn.execute(
            "SELECT id, stake FROM suika_runs WHERE user_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1",
            (session["id"],),
        ).fetchone()
        if active:
            if not body.forfeit_existing:
                raise HTTPException(
                    status_code=409,
                    detail="이미 진행 중인 수박게임 도전이 있습니다. 기존 도전을 포기하고 새로 시작할 수 있습니다.",
                )
            conn.execute(
                "UPDATE suika_runs SET status = 'forfeited', finished_at = ? WHERE id = ? AND status = 'active'",
                (now, active["id"]),
            )

        try:
            _, new_balance = apply_point_delta(
                conn,
                session["id"],
                -body.stake,
                f"수박게임 포인트 도전 참가 (-{body.stake:,}P)",
                "suika_stake",
                idempotency_key=f"suika:stake:{session['id']}:{uuid.uuid4().hex}",
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        cur = conn.execute(
            """
            INSERT INTO suika_runs (user_id, mode, stake, score, max_tier, merges_count, duration_sec, reward, status, created_at)
            VALUES (?, 'challenge', ?, 0, 1, 0, 0, 0, 'active', ?)
            """,
            (session["id"], body.stake, now),
        )
        run_id = cur.lastrowid

    return {
        "run_id": run_id,
        "stake": body.stake,
        "points": new_balance,
        "rules": suika_rules_payload(),
    }


@app.post("/api/games/suika/finish")
def finish_suika_challenge(
    body: SuikaFinishBody,
    session: dict = Depends(require_csrf),
):
    now = utc_now_iso()
    with transaction() as conn:
        run = conn.execute(
            "SELECT id, user_id, stake, status, created_at FROM suika_runs WHERE id = ? AND user_id = ?",
            (body.run_id, session["id"]),
        ).fetchone()
        if not run:
            raise HTTPException(status_code=404, detail="수박게임 도전 기록을 찾을 수 없습니다.")
        if run["status"] != "active":
            raise HTTPException(status_code=409, detail="이미 정산되었거나 종료된 게임입니다.")

        # Server-side plausibility check to block trivial API spoofing
        elapsed_sec = 0
        try:
            started_dt = datetime.fromisoformat(run["created_at"])
            if started_dt.tzinfo is None:
                started_dt = started_dt.replace(tzinfo=timezone.utc)
            elapsed_sec = max(0, int((datetime.now(timezone.utc) - started_dt).total_seconds()))
        except Exception:
            elapsed_sec = body.duration_sec

        if body.score >= 1000 and (body.duration_sec < 5 or body.merges_count < 10 or elapsed_sec < 4):
            raise HTTPException(status_code=400, detail="비정상적인 게임 기록으로 판정되어 정산할 수 없습니다.")

        stake = int(run["stake"])
        prior_row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM suika_runs WHERE user_id = ? AND status = 'finished' AND reward > 0",
            (session["id"],),
        ).fetchone()
        prior_reward_count = int(prior_row["cnt"]) if prior_row else 0
        base_reward, cut_percent, reward = compute_suika_reward(body.score, prior_reward_count)

        cur = conn.execute(
            """
            UPDATE suika_runs
            SET score = ?, max_tier = ?, merges_count = ?, duration_sec = ?, reward = ?, status = 'finished', finished_at = ?
            WHERE id = ? AND user_id = ? AND status = 'active'
            """,
            (body.score, body.max_tier, body.merges_count, body.duration_sec, reward, now, body.run_id, session["id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=409, detail="이미 정산된 게임입니다.")

        if reward > 0:
            _, new_balance = apply_point_delta(
                conn,
                session["id"],
                reward,
                f"수박게임 {body.score:,}점 달성 보상 (+{reward:,}P)",
                "suika_reward",
                idempotency_key=f"suika:reward:{body.run_id}",
            )
        else:
            row = conn.execute("SELECT points FROM users WHERE id = ?", (session["id"],)).fetchone()
            new_balance = int(row["points"]) if row else 0

    return {
        "ok": True,
        "run_id": body.run_id,
        "score": body.score,
        "stake": stake,
        "base_reward": base_reward,
        "cut_percent": cut_percent,
        "reward": reward,
        "net": reward - stake,
        "next_cut_percent": suika_cut_percent_for_count(prior_reward_count + (1 if reward > 0 else 0)),
        "points": new_balance,
    }


@app.post("/api/games/suika/forfeit")
def forfeit_suika_challenge(
    body: SuikaForfeitBody,
    session: dict = Depends(require_csrf),
):
    with transaction() as conn:
        cur = conn.execute(
            """
            UPDATE suika_runs
            SET status = 'forfeited', finished_at = ?
            WHERE id = ? AND user_id = ? AND status = 'active'
            """,
            (utc_now_iso(), body.run_id, session["id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="진행 중인 도전을 찾을 수 없습니다.")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Mini-Game: Omok (오목) + AI Point Challenge
# ---------------------------------------------------------------------------

OMOK_STAKES = {
    "easy": 100,
    "normal": 300,
    "hard": 500,
}
OMOK_REWARDS = {
    "easy": 200,
    "normal": 700,
    "hard": 1500,
}
OMOK_DIFFICULTY_LABELS = {
    "easy": "쉬움",
    "normal": "보통",
    "hard": "어려움",
}


def omok_rules_payload() -> dict:
    return {
        "stakes": dict(OMOK_STAKES),
        "rewards": dict(OMOK_REWARDS),
        "labels": dict(OMOK_DIFFICULTY_LABELS),
    }


@app.get("/api/games/omok/leaderboard")
def get_omok_leaderboard():
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT u.id AS user_id,
                   u.nickname,
                   SUM(CASE WHEN r.result = 'win' THEN 1 ELSE 0 END) AS wins,
                   COUNT(*) AS games_played,
                   COALESCE(SUM(r.reward), 0) AS total_reward
            FROM omok_runs r
            JOIN users u ON u.id = r.user_id
            WHERE r.result IN ('win', 'lose', 'draw')
            GROUP BY u.id, u.nickname
            HAVING SUM(CASE WHEN r.result = 'win' THEN 1 ELSE 0 END) > 0
            ORDER BY wins DESC, total_reward DESC, games_played ASC
            LIMIT 10
            """
        ).fetchall()
        return {
            "rules": omok_rules_payload(),
            "leaderboard": [dict(row) for row in rows],
        }
    finally:
        conn.close()


@app.get("/api/games/omok/me")
def get_my_omok_stats(session: dict = Depends(require_user)):
    conn = get_connection()
    try:
        summary = conn.execute(
            """
            SELECT SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END) AS wins,
                   SUM(CASE WHEN result = 'lose' THEN 1 ELSE 0 END) AS losses,
                   SUM(CASE WHEN result = 'draw' THEN 1 ELSE 0 END) AS draws,
                   COALESCE(SUM(reward), 0) AS total_reward
            FROM omok_runs
            WHERE user_id = ? AND result IN ('win', 'lose', 'draw')
            """,
            (session["id"],),
        ).fetchone()
        active_row = conn.execute(
            """
            SELECT id, difficulty, stake, created_at
            FROM omok_runs
            WHERE user_id = ? AND result = 'active'
            ORDER BY id DESC
            LIMIT 1
            """,
            (session["id"],),
        ).fetchone()
        recent_rows = conn.execute(
            """
            SELECT id, difficulty, stake, result, moves_count, reward, created_at, finished_at
            FROM omok_runs
            WHERE user_id = ? AND result != 'active'
            ORDER BY id DESC
            LIMIT 10
            """,
            (session["id"],),
        ).fetchall()
        return {
            "rules": omok_rules_payload(),
            "wins": int(summary["wins"] or 0) if summary else 0,
            "losses": int(summary["losses"] or 0) if summary else 0,
            "draws": int(summary["draws"] or 0) if summary else 0,
            "total_reward": int(summary["total_reward"] or 0) if summary else 0,
            "active_run": dict(active_row) if active_row else None,
            "recent_runs": [dict(r) for r in recent_rows],
        }
    finally:
        conn.close()


@app.post("/api/games/omok/start")
def start_omok_challenge(
    body: OmokStartBody,
    request: Request,
    session: dict = Depends(require_csrf),
):
    if not rate_limiter.allow(
        f"omok_start:{session['id']}:{_client_ip(request)}",
        limit=20,
        window_seconds=60,
    ):
        raise HTTPException(status_code=429, detail="요청이 너무 많습니다. 잠시 후 다시 시도해주세요.")

    now = utc_now_iso()
    with transaction() as conn:
        active = conn.execute(
            "SELECT id, difficulty, stake FROM omok_runs WHERE user_id = ? AND result = 'active' ORDER BY id DESC LIMIT 1",
            (session["id"],),
        ).fetchone()
        if active:
            if not body.forfeit_existing:
                raise HTTPException(
                    status_code=409,
                    detail="이미 진행 중인 오목 대국이 있습니다. 기존 대국을 포기하고 새로 시작할 수 있습니다.",
                )
            conn.execute(
                "UPDATE omok_runs SET result = 'forfeited', finished_at = ? WHERE id = ? AND result = 'active'",
                (now, active["id"]),
            )

        diff_label = OMOK_DIFFICULTY_LABELS[body.difficulty]
        stake = OMOK_STAKES[body.difficulty]
        try:
            _, new_balance = apply_point_delta(
                conn,
                session["id"],
                -stake,
                f"오목 AI({diff_label}) 포인트 도전 (-{stake:,}P)",
                "omok_stake",
                idempotency_key=f"omok:stake:{session['id']}:{uuid.uuid4().hex}",
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        cur = conn.execute(
            """
            INSERT INTO omok_runs (user_id, difficulty, stake, result, moves_count, duration_sec, reward, created_at)
            VALUES (?, ?, ?, 'active', 0, 0, 0, ?)
            """,
            (session["id"], body.difficulty, stake, now),
        )
        run_id = cur.lastrowid

    return {
        "run_id": run_id,
        "difficulty": body.difficulty,
        "stake": stake,
        "points": new_balance,
        "rules": omok_rules_payload(),
    }


@app.post("/api/games/omok/finish")
def finish_omok_challenge(
    body: OmokFinishBody,
    session: dict = Depends(require_csrf),
):
    now = utc_now_iso()
    with transaction() as conn:
        run = conn.execute(
            "SELECT id, user_id, difficulty, stake, result, created_at FROM omok_runs WHERE id = ? AND user_id = ?",
            (body.run_id, session["id"]),
        ).fetchone()
        if not run:
            raise HTTPException(status_code=404, detail="오목 대국 기록을 찾을 수 없습니다.")
        if run["result"] != "active":
            raise HTTPException(status_code=409, detail="이미 정산되었거나 종료된 대국입니다.")

        elapsed_sec = 0
        try:
            started_dt = datetime.fromisoformat(run["created_at"])
            if started_dt.tzinfo is None:
                started_dt = started_dt.replace(tzinfo=timezone.utc)
            elapsed_sec = max(0, int((datetime.now(timezone.utc) - started_dt).total_seconds()))
        except Exception:
            elapsed_sec = body.duration_sec

        if body.result == "win" and (body.moves_count < 9 or elapsed_sec < 3):
            raise HTTPException(status_code=400, detail="비정상적인 대국 기록으로 판정되어 정산할 수 없습니다.")

        stake = int(run["stake"])
        difficulty = run["difficulty"]
        diff_label = OMOK_DIFFICULTY_LABELS.get(difficulty, difficulty)
        if body.result == "win":
            reward = OMOK_REWARDS.get(difficulty, 200)
            reason = f"오목 AI({diff_label}) 승리 보상 (+{reward:,}P)"
        elif body.result == "draw":
            reward = stake
            reason = f"오목 AI({diff_label}) 무승부 환급 (+{reward:,}P)"
        else:
            reward = 0
            reason = ""

        cur = conn.execute(
            """
            UPDATE omok_runs
            SET result = ?, moves_count = ?, duration_sec = ?, reward = ?, finished_at = ?
            WHERE id = ? AND user_id = ? AND result = 'active'
            """,
            (body.result, body.moves_count, body.duration_sec, reward, now, body.run_id, session["id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=409, detail="이미 정산된 대국입니다.")

        if reward > 0:
            _, new_balance = apply_point_delta(
                conn,
                session["id"],
                reward,
                reason,
                "omok_reward",
                idempotency_key=f"omok:reward:{body.run_id}",
            )
        else:
            row = conn.execute("SELECT points FROM users WHERE id = ?", (session["id"],)).fetchone()
            new_balance = int(row["points"]) if row else 0

    return {
        "ok": True,
        "run_id": body.run_id,
        "result": body.result,
        "difficulty": difficulty,
        "stake": stake,
        "reward": reward,
        "net": reward - stake,
        "points": new_balance,
    }


@app.post("/api/games/omok/forfeit")
def forfeit_omok_challenge(
    body: OmokForfeitBody,
    session: dict = Depends(require_csrf),
):
    with transaction() as conn:
        cur = conn.execute(
            """
            UPDATE omok_runs
            SET result = 'forfeited', finished_at = ?
            WHERE id = ? AND user_id = ? AND result = 'active'
            """,
            (utc_now_iso(), body.run_id, session["id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="진행 중인 대국을 찾을 수 없습니다.")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Mini-Game: Omok 1:1 PvP Rooms (유저 대전)
# ---------------------------------------------------------------------------

OMOK_PVP_STAKES = (1000, 3000, 5000, 10000)
OMOK_TURN_SECONDS = 45
_OMOK_DIRS = ((1, 0), (0, 1), (1, 1), (1, -1))


def _empty_omok_board() -> list[list[int]]:
    return [[0] * 15 for _ in range(15)]


def _check_omok_win(board: list[list[int]], r: int, c: int, player: int) -> list[list[int]] | None:
    for dr, dc in _OMOK_DIRS:
        line = [[r, c]]
        for step in range(1, 5):
            nr, nc = r + dr * step, c + dc * step
            if 0 <= nr < 15 and 0 <= nc < 15 and board[nr][nc] == player:
                line.append([nr, nc])
            else:
                break
        for step in range(1, 5):
            nr, nc = r - dr * step, c - dc * step
            if 0 <= nr < 15 and 0 <= nc < 15 and board[nr][nc] == player:
                line.insert(0, [nr, nc])
            else:
                break
        if len(line) >= 5:
            return line
    return None


def _omok_room_payload(conn, room_row, current_user_id: int | None = None) -> dict:
    r = dict(room_row)
    host = conn.execute("SELECT nickname FROM users WHERE id = ?", (r["host_user_id"],)).fetchone()
    guest = (
        conn.execute("SELECT nickname FROM users WHERE id = ?", (r["guest_user_id"],)).fetchone()
        if r.get("guest_user_id")
        else None
    )
    my_points = None
    if current_user_id is not None:
        u = conn.execute("SELECT points FROM users WHERE id = ?", (current_user_id,)).fetchone()
        my_points = int(u["points"]) if u else None
    return {
        "id": r["id"],
        "host_user_id": r["host_user_id"],
        "host_nickname": host["nickname"] if host else "호스트",
        "guest_user_id": r["guest_user_id"],
        "guest_nickname": guest["nickname"] if guest else None,
        "stake": int(r["stake"]),
        "status": r["status"],
        "board": json.loads(r["board_json"]),
        "turn": int(r["turn"]),
        "moves_count": int(r["moves_count"]),
        "last_move": json.loads(r["last_move_json"] or "null"),
        "win_line": json.loads(r["win_line_json"] or "null"),
        "winner_user_id": r["winner_user_id"],
        "end_reason": r["end_reason"] or "",
        "turn_deadline": r["turn_deadline"],
        "server_now": utc_now_iso(),
        "created_at": r["created_at"],
        "finished_at": r["finished_at"],
        "my_points": my_points,
    }


def _settle_omok_room(
    conn,
    room_row,
    winner_user_id: int | None,
    end_reason: str,
    win_line: list[list[int]] | None = None,
) -> bool:
    now = utc_now_iso()
    room_id = room_row["id"]
    cur = conn.execute(
        """
        UPDATE omok_rooms
        SET status = 'finished',
            winner_user_id = ?,
            end_reason = ?,
            win_line_json = ?,
            finished_at = ?
        WHERE id = ? AND status = 'playing'
        """,
        (winner_user_id, end_reason, json.dumps(win_line), now, room_id),
    )
    if cur.rowcount == 0:
        return False

    stake = int(room_row["stake"])
    if winner_user_id is not None:
        pot = stake * 2
        apply_point_delta(
            conn,
            winner_user_id,
            pot,
            f"오목 1:1 대국 승리 보상 (+{pot:,}P)",
            "omok_reward",
            idempotency_key=f"omok_pvp:win:{room_id}",
        )
    else:
        for uid in (room_row["host_user_id"], room_row["guest_user_id"]):
            if uid:
                apply_point_delta(
                    conn,
                    uid,
                    stake,
                    f"오목 1:1 무승부 환급 (+{stake:,}P)",
                    "omok_reward",
                    idempotency_key=f"omok_pvp:draw:{room_id}:{uid}",
                )
    return True


def _maybe_expire_omok_room(conn, room_row):
    if not room_row or room_row["status"] != "playing" or not room_row["turn_deadline"]:
        return room_row
    try:
        dl = datetime.fromisoformat(room_row["turn_deadline"])
        if dl.tzinfo is None:
            dl = dl.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) >= dl:
            turn = int(room_row["turn"])
            winner_id = room_row["guest_user_id"] if turn == 1 else room_row["host_user_id"]
            _settle_omok_room(conn, room_row, winner_id, "timeout")
            return conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_row["id"],)).fetchone()
    except Exception:
        pass
    return room_row


@app.get("/api/games/omok/rooms")
def list_omok_pvp_rooms(session: dict | None = Depends(get_current_session)):
    uid = session["id"] if session else None
    with transaction() as conn:
        waiting = conn.execute(
            """
            SELECT r.id, r.host_user_id, u.nickname AS host_nickname, r.stake, r.created_at
            FROM omok_rooms r
            JOIN users u ON u.id = r.host_user_id
            WHERE r.status = 'waiting'
            ORDER BY r.id DESC
            LIMIT 20
            """
        ).fetchall()

        my_room = None
        if uid is not None:
            row = conn.execute(
                """
                SELECT * FROM omok_rooms
                WHERE (host_user_id = ? OR guest_user_id = ?) AND status IN ('waiting', 'playing')
                ORDER BY id DESC
                LIMIT 1
                """,
                (uid, uid),
            ).fetchone()
            if row:
                row = _maybe_expire_omok_room(conn, row)
                if row and row["status"] in ("waiting", "playing"):
                    my_room = _omok_room_payload(conn, row, uid)

        lb = conn.execute(
            """
            SELECT u.id AS user_id,
                   u.nickname,
                   COUNT(*) AS wins,
                   COALESCE(SUM(r.stake * 2), 0) AS total_won
            FROM omok_rooms r
            JOIN users u ON u.id = r.winner_user_id
            WHERE r.status = 'finished' AND r.winner_user_id IS NOT NULL
            GROUP BY u.id, u.nickname
            ORDER BY wins DESC, total_won DESC
            LIMIT 10
            """
        ).fetchall()

        my_stats = None
        recent_matches = []
        if uid is not None:
            s_row = conn.execute(
                """
                SELECT SUM(CASE WHEN winner_user_id = ? THEN 1 ELSE 0 END) AS wins,
                       SUM(CASE WHEN winner_user_id IS NOT NULL AND winner_user_id != ? THEN 1 ELSE 0 END) AS losses,
                       SUM(CASE WHEN winner_user_id IS NULL THEN 1 ELSE 0 END) AS draws
                FROM omok_rooms
                WHERE status = 'finished' AND (host_user_id = ? OR guest_user_id = ?)
                """,
                (uid, uid, uid, uid),
            ).fetchone()
            my_stats = {
                "wins": int(s_row["wins"] or 0) if s_row else 0,
                "losses": int(s_row["losses"] or 0) if s_row else 0,
                "draws": int(s_row["draws"] or 0) if s_row else 0,
            }
            rec_rows = conn.execute(
                """
                SELECT r.id, r.stake, r.host_user_id, r.guest_user_id, r.winner_user_id, r.end_reason, r.moves_count, r.finished_at,
                       uh.nickname AS host_nickname, ug.nickname AS guest_nickname
                FROM omok_rooms r
                JOIN users uh ON uh.id = r.host_user_id
                LEFT JOIN users ug ON ug.id = r.guest_user_id
                WHERE r.status = 'finished' AND (r.host_user_id = ? OR r.guest_user_id = ?)
                ORDER BY r.id DESC
                LIMIT 10
                """,
                (uid, uid),
            ).fetchall()
            recent_matches = [dict(x) for x in rec_rows]

    return {
        "stakes": list(OMOK_PVP_STAKES),
        "turn_seconds": OMOK_TURN_SECONDS,
        "waiting_rooms": [dict(r) for r in waiting],
        "my_room": my_room,
        "leaderboard": [dict(r) for r in lb],
        "my_stats": my_stats,
        "recent_matches": recent_matches,
    }


@app.get("/api/games/omok/rooms/{room_id}")
def get_omok_pvp_room(room_id: int, session: dict | None = Depends(get_current_session)):
    uid = session["id"] if session else None
    with transaction() as conn:
        row = conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="대국실을 찾을 수 없습니다.")
        row = _maybe_expire_omok_room(conn, row)
        return _omok_room_payload(conn, row, uid)


@app.post("/api/games/omok/rooms")
def create_omok_pvp_room(
    body: OmokRoomCreateBody,
    request: Request,
    session: dict = Depends(require_csrf),
):
    if not rate_limiter.allow(
        f"omok_room_create:{session['id']}:{_client_ip(request)}",
        limit=15,
        window_seconds=60,
    ):
        raise HTTPException(status_code=429, detail="요청이 너무 많습니다. 잠시 후 다시 시도해주세요.")
    if body.stake not in OMOK_PVP_STAKES:
        raise HTTPException(status_code=400, detail="유효하지 않은 참가비입니다. (1,000 / 3,000 / 5,000 / 10,000 P)")

    now = utc_now_iso()
    with transaction() as conn:
        existing = conn.execute(
            "SELECT id FROM omok_rooms WHERE (host_user_id = ? OR guest_user_id = ?) AND status IN ('waiting', 'playing')",
            (session["id"], session["id"]),
        ).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="이미 참여 중인 오목 대국실이 있습니다.")

        try:
            apply_point_delta(
                conn,
                session["id"],
                -body.stake,
                f"오목 1:1 대국실 생성 (-{body.stake:,}P)",
                "omok_stake",
                idempotency_key=f"omok_pvp:create:{session['id']}:{uuid.uuid4().hex}",
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        cur = conn.execute(
            """
            INSERT INTO omok_rooms (host_user_id, stake, status, board_json, turn, moves_count, created_at)
            VALUES (?, ?, 'waiting', ?, 1, 0, ?)
            """,
            (session["id"], body.stake, json.dumps(_empty_omok_board()), now),
        )
        room_id = cur.lastrowid
        row = conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_id,)).fetchone()
        return _omok_room_payload(conn, row, session["id"])


@app.post("/api/games/omok/rooms/{room_id}/join")
def join_omok_pvp_room(room_id: int, session: dict = Depends(require_csrf)):
    with transaction() as conn:
        existing = conn.execute(
            "SELECT id FROM omok_rooms WHERE (host_user_id = ? OR guest_user_id = ?) AND status IN ('waiting', 'playing')",
            (session["id"], session["id"]),
        ).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="이미 참여 중인 오목 대국실이 있습니다.")

        row = conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="대국실을 찾을 수 없습니다.")
        if row["status"] != "waiting":
            raise HTTPException(status_code=409, detail="이미 시작되었거나 종료된 대국실입니다.")
        if int(row["host_user_id"]) == int(session["id"]):
            raise HTTPException(status_code=400, detail="본인이 만든 방에는 참가할 수 없습니다.")

        stake = int(row["stake"])
        try:
            apply_point_delta(
                conn,
                session["id"],
                -stake,
                f"오목 1:1 대국실 참가 (-{stake:,}P)",
                "omok_stake",
                idempotency_key=f"omok_pvp:join:{room_id}:{session['id']}",
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        deadline = (datetime.now(timezone.utc) + timedelta(seconds=OMOK_TURN_SECONDS)).isoformat()
        cur = conn.execute(
            """
            UPDATE omok_rooms
            SET guest_user_id = ?, status = 'playing', turn = 1, turn_deadline = ?
            WHERE id = ? AND status = 'waiting'
            """,
            (session["id"], deadline, room_id),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=409, detail="이미 다른 사용자가 참가했습니다.")
        updated = conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_id,)).fetchone()
        return _omok_room_payload(conn, updated, session["id"])


@app.post("/api/games/omok/rooms/{room_id}/cancel")
def cancel_omok_pvp_room(room_id: int, session: dict = Depends(require_csrf)):
    with transaction() as conn:
        row = conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="대국실을 찾을 수 없습니다.")
        if int(row["host_user_id"]) != int(session["id"]):
            raise HTTPException(status_code=403, detail="방장만 대국실을 취소할 수 있습니다.")
        if row["status"] != "waiting":
            raise HTTPException(status_code=409, detail="대기 중인 방만 취소할 수 있습니다.")

        cur = conn.execute(
            "UPDATE omok_rooms SET status = 'cancelled', end_reason = 'cancelled', finished_at = ? WHERE id = ? AND status = 'waiting'",
            (utc_now_iso(), room_id),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=409, detail="이미 시작되었거나 취소된 방입니다.")

        stake = int(row["stake"])
        _, new_balance = apply_point_delta(
            conn,
            session["id"],
            stake,
            f"오목 1:1 대기실 취소 환급 (+{stake:,}P)",
            "omok_reward",
            idempotency_key=f"omok_pvp:cancel:{room_id}",
        )
    return {"ok": True, "points": new_balance}


@app.post("/api/games/omok/rooms/{room_id}/move")
def play_omok_pvp_move(
    room_id: int,
    body: OmokRoomMoveBody,
    session: dict = Depends(require_csrf),
):
    with transaction() as conn:
        row = conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="대국실을 찾을 수 없습니다.")
        row = _maybe_expire_omok_room(conn, row)
        if row["status"] != "playing":
            return _omok_room_payload(conn, row, session["id"])

        turn = int(row["turn"])
        expected_uid = row["host_user_id"] if turn == 1 else row["guest_user_id"]
        if int(expected_uid or 0) != int(session["id"]):
            raise HTTPException(status_code=400, detail="지금은 상대방 차례입니다.")

        board = json.loads(row["board_json"])
        if board[body.r][body.c] != 0:
            raise HTTPException(status_code=400, detail="이미 돌이 놓인 자리입니다.")

        board[body.r][body.c] = turn
        moves_count = int(row["moves_count"]) + 1
        last_move = {"r": body.r, "c": body.c}
        win_line = _check_omok_win(board, body.r, body.c, turn)

        if win_line:
            conn.execute(
                "UPDATE omok_rooms SET board_json = ?, moves_count = ?, last_move_json = ? WHERE id = ?",
                (json.dumps(board), moves_count, json.dumps(last_move), room_id),
            )
            row = conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_id,)).fetchone()
            _settle_omok_room(conn, row, session["id"], "five", win_line)
        elif moves_count >= 225:
            conn.execute(
                "UPDATE omok_rooms SET board_json = ?, moves_count = ?, last_move_json = ? WHERE id = ?",
                (json.dumps(board), moves_count, json.dumps(last_move), room_id),
            )
            row = conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_id,)).fetchone()
            _settle_omok_room(conn, row, None, "draw")
        else:
            next_turn = 2 if turn == 1 else 1
            next_deadline = (datetime.now(timezone.utc) + timedelta(seconds=OMOK_TURN_SECONDS)).isoformat()
            conn.execute(
                """
                UPDATE omok_rooms
                SET board_json = ?, turn = ?, moves_count = ?, last_move_json = ?, turn_deadline = ?
                WHERE id = ? AND status = 'playing'
                """,
                (json.dumps(board), next_turn, moves_count, json.dumps(last_move), next_deadline, room_id),
            )

        updated = conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_id,)).fetchone()
        return _omok_room_payload(conn, updated, session["id"])


@app.post("/api/games/omok/rooms/{room_id}/resign")
def resign_omok_pvp_room(room_id: int, session: dict = Depends(require_csrf)):
    with transaction() as conn:
        row = conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="대국실을 찾을 수 없습니다.")
        if row["status"] != "playing":
            raise HTTPException(status_code=409, detail="진행 중인 대국이 아닙니다.")
        uid = int(session["id"])
        if uid not in (int(row["host_user_id"]), int(row["guest_user_id"] or 0)):
            raise HTTPException(status_code=403, detail="대국 참여자만 기권할 수 있습니다.")

        winner_id = row["guest_user_id"] if uid == int(row["host_user_id"]) else row["host_user_id"]
        _settle_omok_room(conn, row, winner_id, "resign")
        updated = conn.execute("SELECT * FROM omok_rooms WHERE id = ?", (room_id,)).fetchone()
        return _omok_room_payload(conn, updated, session["id"])


MEMORY_DAILY_REWARDS = [5000, 3500, 2500, 1750, 1250, 1000, 750, 600, 500, 400]
MEMORY_FALLBACK_CARDS = [
    {"id": "fb1", "name": "하트", "glyph": "💖", "image_url": ""},
    {"id": "fb2", "name": "토끼", "glyph": "🐰", "image_url": ""},
    {"id": "fb3", "name": "딸기", "glyph": "🍓", "image_url": ""},
    {"id": "fb4", "name": "리본", "glyph": "🎀", "image_url": ""},
    {"id": "fb5", "name": "체리", "glyph": "🍒", "image_url": ""},
    {"id": "fb6", "name": "별빛", "glyph": "✨", "image_url": ""},
    {"id": "fb7", "name": "왕관", "glyph": "👑", "image_url": ""},
    {"id": "fb8", "name": "케이크", "glyph": "🍰", "image_url": ""},
]


class MemoryFinishBody(BaseModel):
    run_id: int
    moves: int = Field(ge=8, le=300)
    elapsed_ms: int = Field(ge=2500, le=600000)


def _get_memory_cards(conn: Any) -> list[dict]:
    rows = conn.execute(
        "SELECT id, name, glyph, image_url FROM emoticons ORDER BY (CASE WHEN image_url != '' THEN 0 ELSE 1 END), id ASC LIMIT 8"
    ).fetchall()
    cards = [
        {
            "id": f"em_{r['id']}",
            "name": r["name"],
            "glyph": r["glyph"] or "",
            "image_url": r["image_url"] or "",
        }
        for r in rows
    ]
    idx = 0
    while len(cards) < 8 and idx < len(MEMORY_FALLBACK_CARDS):
        cards.append(MEMORY_FALLBACK_CARDS[idx])
        idx += 1
    return cards


def _build_memory_daily_top10(conn: Any, day_kst: str) -> list[dict]:
    rows = conn.execute(
        """
        SELECT r.id, r.user_id, r.elapsed_ms, r.moves, r.finished_at, u.nickname
        FROM memory_runs r
        JOIN users u ON u.id = r.user_id
        WHERE r.day_kst = ? AND r.status = 'finished'
        ORDER BY r.elapsed_ms ASC, r.moves ASC, r.finished_at ASC, r.id ASC
        """,
        (day_kst,),
    ).fetchall()
    best_by_user: dict[int, dict] = {}
    for r in rows:
        uid = int(r["user_id"])
        if uid not in best_by_user:
            best_by_user[uid] = {
                "user_id": uid,
                "nickname": r["nickname"],
                "elapsed_ms": int(r["elapsed_ms"]),
                "moves": int(r["moves"]),
                "finished_at": r["finished_at"],
            }
    ranked = sorted(
        best_by_user.values(),
        key=lambda x: (x["elapsed_ms"], x["moves"], x["finished_at"] or ""),
    )[:10]
    for idx, entry in enumerate(ranked):
        entry["rank"] = idx + 1
        entry["reward"] = MEMORY_DAILY_REWARDS[idx]
    return ranked


def _settle_memory_previous_days(conn: Any, today_kst: str) -> None:
    unsettled_rows = conn.execute(
        """
        SELECT DISTINCT r.day_kst
        FROM memory_runs r
        WHERE r.status = 'finished'
          AND r.day_kst < ?
          AND NOT EXISTS (
              SELECT 1 FROM memory_daily_settlements s WHERE s.day_kst = r.day_kst
          )
        ORDER BY r.day_kst ASC
        """,
        (today_kst,),
    ).fetchall()
    now = utc_now_iso()
    for drow in unsettled_rows:
        day_str = drow["day_kst"]
        top10 = _build_memory_daily_top10(conn, day_str)
        cur = conn.execute(
            """
            INSERT INTO memory_daily_settlements (day_kst, settled_at, winners_json)
            VALUES (?, ?, ?)
            ON CONFLICT(day_kst) DO NOTHING
            """,
            (day_str, now, json.dumps(top10, ensure_ascii=False)),
        )
        if cur.rowcount == 0:
            continue
        for winner in top10:
            apply_point_delta(
                conn,
                int(winner["user_id"]),
                int(winner["reward"]),
                f"카드 짝맞추기 일일 랭킹 {winner['rank']}위 ({day_str})",
                "game",
                idempotency_key=f"memory_daily:{day_str}:{winner['user_id']}",
            )


@app.get("/api/games/memory/cards")
def get_memory_cards():
    conn = get_connection()
    try:
        return {"cards": _get_memory_cards(conn)}
    finally:
        conn.close()


@app.get("/api/games/memory/leaderboard")
def get_memory_leaderboard():
    today_kst = today_kst_str()
    with transaction() as conn:
        _settle_memory_previous_days(conn, today_kst)
        top10 = _build_memory_daily_top10(conn, today_kst)
        latest_settled = conn.execute(
            "SELECT day_kst, winners_json FROM memory_daily_settlements ORDER BY day_kst DESC LIMIT 1"
        ).fetchone()
        yesterday_day = latest_settled["day_kst"] if latest_settled else ""
        yesterday_winners = json.loads(latest_settled["winners_json"]) if latest_settled else []
    return {
        "day_kst": today_kst,
        "rewards": MEMORY_DAILY_REWARDS,
        "leaderboard": top10,
        "yesterday_day": yesterday_day,
        "yesterday_winners": yesterday_winners,
    }


@app.get("/api/games/memory/me")
def get_my_memory_stats(session: dict = Depends(require_user)):
    today_kst = today_kst_str()
    with transaction() as conn:
        _settle_memory_previous_days(conn, today_kst)
        all_today = conn.execute(
            """
            SELECT user_id, MIN(elapsed_ms) AS best_ms
            FROM memory_runs
            WHERE day_kst = ? AND status = 'finished'
            GROUP BY user_id
            """,
            (today_kst,),
        ).fetchall()
        best_today_row = conn.execute(
            """
            SELECT elapsed_ms, moves, finished_at
            FROM memory_runs
            WHERE user_id = ? AND day_kst = ? AND status = 'finished'
            ORDER BY elapsed_ms ASC, moves ASC, finished_at ASC
            LIMIT 1
            """,
            (session["id"], today_kst),
        ).fetchone()
        my_rank = None
        if best_today_row:
            top_rows = conn.execute(
                """
                SELECT user_id, elapsed_ms, moves, finished_at
                FROM memory_runs
                WHERE day_kst = ? AND status = 'finished'
                ORDER BY elapsed_ms ASC, moves ASC, finished_at ASC, id ASC
                """,
                (today_kst,),
            ).fetchall()
            seen = set()
            ordered_uids = []
            for tr in top_rows:
                uid = int(tr["user_id"])
                if uid not in seen:
                    seen.add(uid)
                    ordered_uids.append(uid)
            if int(session["id"]) in ordered_uids:
                my_rank = ordered_uids.index(int(session["id"])) + 1
        history = conn.execute(
            """
            SELECT id, day_kst, elapsed_ms, moves, finished_at
            FROM memory_runs
            WHERE user_id = ? AND status = 'finished'
            ORDER BY id DESC
            LIMIT 10
            """,
            (session["id"],),
        ).fetchall()
    return {
        "day_kst": today_kst,
        "total_players_today": len(all_today),
        "my_best_today": dict(best_today_row) if best_today_row else None,
        "my_rank": my_rank,
        "history": [dict(h) for h in history],
    }


@app.post("/api/games/memory/start")
def start_memory_game(session: dict = Depends(require_csrf)):
    today_kst = today_kst_str()
    now = utc_now_iso()
    with transaction() as conn:
        _settle_memory_previous_days(conn, today_kst)
        conn.execute(
            "UPDATE memory_runs SET status = 'forfeited', finished_at = ? WHERE user_id = ? AND status = 'active'",
            (now, session["id"]),
        )
        cur = conn.execute(
            "INSERT INTO memory_runs (user_id, day_kst, status, created_at) VALUES (?, ?, 'active', ?)",
            (session["id"], today_kst, now),
        )
        run_id = cur.lastrowid
    return {"run_id": run_id, "day_kst": today_kst}


@app.post("/api/games/memory/finish")
def finish_memory_game(body: MemoryFinishBody, session: dict = Depends(require_csrf)):
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    with transaction() as conn:
        run = conn.execute(
            "SELECT id, user_id, day_kst, status, created_at FROM memory_runs WHERE id = ?",
            (body.run_id,),
        ).fetchone()
        if not run or int(run["user_id"]) != int(session["id"]):
            raise HTTPException(status_code=404, detail="진행 중인 게임을 찾을 수 없습니다.")
        if run["status"] != "active":
            raise HTTPException(status_code=409, detail="이미 종료된 게임입니다.")
        started_dt = datetime.fromisoformat(run["created_at"])
        server_ms = int((now_dt - started_dt).total_seconds() * 1000)
        if server_ms < 2500:
            raise HTTPException(status_code=400, detail="비정상적으로 빠른 클리어입니다. 정상 플레이만 인정됩니다.")
        if server_ms > 600000:
            conn.execute(
                "UPDATE memory_runs SET status = 'forfeited', finished_at = ? WHERE id = ?",
                (now_iso, body.run_id),
            )
            raise HTTPException(status_code=400, detail="제한 시간이 초과된 게임입니다.")

        # Use client timer if close to server elapsed; otherwise clamp to server elapsed
        final_ms = body.elapsed_ms if abs(server_ms - body.elapsed_ms) <= 3000 else max(2500, server_ms)
        conn.execute(
            """
            UPDATE memory_runs
            SET status = 'finished', elapsed_ms = ?, moves = ?, finished_at = ?
            WHERE id = ?
            """,
            (final_ms, body.moves, now_iso, body.run_id),
        )
        top10 = _build_memory_daily_top10(conn, run["day_kst"])
        my_rank = next((item["rank"] for item in top10 if int(item["user_id"]) == int(session["id"])), None)
    return {
        "ok": True,
        "elapsed_ms": final_ms,
        "moves": body.moves,
        "day_kst": run["day_kst"],
        "my_rank": my_rank,
    }


@app.get("/sw.js")
def serve_service_worker():
    return FileResponse(str(STATIC_DIR / "sw.js"), media_type="application/javascript")


@app.get("/api/push/vapid-public-key")
def push_vapid_public_key():
    pub, _ = get_vapid_keys()
    return {"public_key": pub, "supported": bool(PUSH_SUPPORTED and pub)}


@app.get("/api/push/me")
def get_my_push_status(endpoint: str = "", session: dict | None = Depends(get_current_session)):
    conn = get_connection()
    try:
        row = None
        if endpoint.strip():
            row = conn.execute(
                "SELECT notify_live, notify_notice, notify_personal FROM push_subscriptions WHERE endpoint = ?",
                (endpoint.strip(),),
            ).fetchone()
        elif session:
            row = conn.execute(
                "SELECT notify_live, notify_notice, notify_personal FROM push_subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT 1",
                (session["id"],),
            ).fetchone()
        if not row:
            return {"subscribed": False, "notify_live": True, "notify_notice": True, "notify_personal": True}
        return {
            "subscribed": True,
            "notify_live": bool(row["notify_live"]),
            "notify_notice": bool(row["notify_notice"]),
            "notify_personal": bool(row["notify_personal"]),
        }
    finally:
        conn.close()


@app.post("/api/push/subscribe")
def subscribe_push(body: PushSubscribeBody, session: dict | None = Depends(get_current_session)):
    now = utc_now_iso()
    user_id = session["id"] if session else None
    with transaction() as conn:
        existing = conn.execute("SELECT id FROM push_subscriptions WHERE endpoint = ?", (body.endpoint,)).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE push_subscriptions
                SET user_id = COALESCE(?, user_id), p256dh = ?, auth = ?,
                    notify_live = ?, notify_notice = ?, notify_personal = ?, updated_at = ?
                WHERE endpoint = ?
                """,
                (
                    user_id,
                    body.keys.p256dh,
                    body.keys.auth,
                    1 if body.notify_live else 0,
                    1 if body.notify_notice else 0,
                    1 if body.notify_personal else 0,
                    now,
                    body.endpoint,
                ),
            )
        else:
            conn.execute(
                """
                INSERT INTO push_subscriptions
                (user_id, endpoint, p256dh, auth, notify_live, notify_notice, notify_personal, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    body.endpoint,
                    body.keys.p256dh,
                    body.keys.auth,
                    1 if body.notify_live else 0,
                    1 if body.notify_notice else 0,
                    1 if body.notify_personal else 0,
                    now,
                    now,
                ),
            )
    return {"ok": True}


@app.post("/api/push/unsubscribe")
def unsubscribe_push(body: PushUnsubscribeBody):
    with transaction() as conn:
        conn.execute("DELETE FROM push_subscriptions WHERE endpoint = ?", (body.endpoint,))
    return {"ok": True}


@app.get("/api/marquee")
def get_marquee():
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT key, value FROM site_settings WHERE key IN ('marquee_label', 'marquee_text', 'marquee_color', 'marquee_font')"
        ).fetchall()
        vals = {r["key"]: r["value"] for r in rows}
        return {
            "label": (vals.get("marquee_label") or "📢 공지").strip() or "📢 공지",
            "text": (vals.get("marquee_text") or "").strip(),
            "text_color": (vals.get("marquee_color") or "#9d174d").strip() or "#9d174d",
            "font_family": (vals.get("marquee_font") or "default").strip() or "default",
        }
    finally:
        conn.close()


@app.put("/api/admin/marquee")
def update_marquee(body: MarqueeBody, admin: dict = Depends(require_admin)):
    label = clean_text(body.label, 24) or "📢 공지"
    text = clean_text(body.text, 300)
    raw_color = (body.text_color or "").strip()
    text_color = raw_color if re.match(r"^#[0-9a-fA-F]{3,8}$", raw_color) else "#9d174d"
    allowed_fonts = {"default", "Jua", "Gaegu", "Noto Sans KR", "Nanum Myeongjo"}
    font_family = body.font_family if body.font_family in allowed_fonts else "default"
    now = utc_now_iso()
    with transaction() as conn:
        for k, v in (
            ("marquee_label", label),
            ("marquee_text", text),
            ("marquee_color", text_color),
            ("marquee_font", font_family),
        ):
            conn.execute(
                """
                INSERT INTO site_settings (key, value, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                """,
                (k, v, now),
            )
    return {"ok": True, "label": label, "text": text, "text_color": text_color, "font_family": font_family}


@app.get("/api/games/streamer/leaderboard")
def get_streamer_leaderboard():
    today = today_kst_str()
    kst_tz = timezone(timedelta(hours=9))
    today_start_utc = datetime.strptime(today, "%Y-%m-%d").replace(tzinfo=kst_tz).astimezone(timezone.utc).isoformat()
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT c.id, c.user_id, u.nickname, c.streamer_name, c.concept, c.final_tier,
                   c.grade, c.career_score, c.total_balloons, c.peak_viewers, c.awards_count,
                   c.years_played, c.created_at
            FROM streamer_careers c
            JOIN users u ON u.id = c.user_id
            WHERE c.created_at >= ?
            ORDER BY c.career_score DESC, c.total_balloons DESC, c.id ASC
            LIMIT 10
            """,
            (today_start_utc,),
        ).fetchall()
        return {"leaderboard": [dict(r) for r in rows], "date": today}
    finally:
        conn.close()


@app.get("/api/games/streamer/me")
def get_my_streamer_careers(session: dict = Depends(require_user)):
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT id, streamer_name, concept, final_tier, grade, career_score,
                   total_balloons, peak_viewers, awards_count, years_played, reward, created_at
            FROM streamer_careers
            WHERE user_id = ?
            ORDER BY id DESC
            LIMIT 10
            """,
            (session["id"],),
        ).fetchall()
        return {"history": [dict(r) for r in rows]}
    finally:
        conn.close()


class ChaeonLandRewardsBody(BaseModel):
    rewards: list[str] = Field(min_length=10, max_length=10)


def _load_chaeonland_rewards(conn: Any) -> list[str]:
    row = conn.execute("SELECT value FROM site_settings WHERE key = 'chaeonland_rewards'").fetchone()
    items: list[str] = []
    if row and row["value"]:
        try:
            parsed = json.loads(row["value"])
            if isinstance(parsed, list):
                items = [clean_text(str(x or ""), 60) for x in parsed[:10]]
        except Exception:
            items = []
    while len(items) < 10:
        items.append("")
    return items[:10]


@app.get("/api/games/chaeonland/rewards")
def get_chaeonland_rewards():
    conn = get_connection()
    try:
        return {"rewards": _load_chaeonland_rewards(conn)}
    finally:
        conn.close()


@app.put("/api/games/chaeonland/rewards")
def update_chaeonland_rewards(body: ChaeonLandRewardsBody, admin: dict = Depends(require_admin)):
    cleaned = [clean_text(str(x or ""), 60) for x in body.rewards[:10]]
    while len(cleaned) < 10:
        cleaned.append("")
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO site_settings (key, value, updated_at)
            VALUES ('chaeonland_rewards', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (json.dumps(cleaned, ensure_ascii=False), utc_now_iso()),
        )
    return {"rewards": cleaned}


class ChaeonLandLogBody(BaseModel):
    nickname: str = Field(default="", max_length=40)
    dice_count: int = Field(ge=1, le=2)
    pick: Literal["odd", "even"]
    dice_values: list[int] = Field(min_length=1, max_length=2)
    total: int = Field(ge=1, le=12)
    outcome: Literal["win", "lose"]
    streak: int = Field(ge=0, le=999)


def _ensure_chaeonland_logs_table(conn: Any) -> None:
    from app.database import _is_postgres

    id_col = "id SERIAL PRIMARY KEY" if _is_postgres() else "id INTEGER PRIMARY KEY AUTOINCREMENT"
    conn.execute(
        f"""
        CREATE TABLE IF NOT EXISTS chaeonland_logs (
            {id_col},
            user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            nickname TEXT NOT NULL DEFAULT '비회원',
            username TEXT NOT NULL DEFAULT '',
            dice_count INTEGER NOT NULL DEFAULT 1,
            pick TEXT NOT NULL,
            dice_values TEXT NOT NULL,
            total INTEGER NOT NULL,
            outcome TEXT NOT NULL,
            streak INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        )
        """
    )


@app.post("/api/games/chaeonland/log")
def record_chaeonland_log(
    body: ChaeonLandLogBody,
    request: Request,
    session: dict | None = Depends(get_current_session),
):
    vals = [int(v) for v in body.dice_values[: body.dice_count]]
    if len(vals) != body.dice_count or any(v < 1 or v > 6 for v in vals):
        raise HTTPException(status_code=400, detail="유효하지 않은 주사위 값입니다.")

    client_key = str(session["id"]) if session else (request.client.host if request.client else "guest")
    if not rate_limiter.allow(f"chaeonland_log:{client_key}", limit=120, window_seconds=60):
        raise HTTPException(status_code=429, detail="요청이 너무 빠릅니다.")

    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    cutoff_iso = (now_dt - timedelta(hours=24)).isoformat()

    user_id = session["id"] if session else None
    entered_nick = clean_text(body.nickname, 40)
    nickname = entered_nick or (clean_text(session["nickname"], 40) if session else "비회원")
    username = clean_text(session["username"], 40) if session else ""

    with transaction() as conn:
        _ensure_chaeonland_logs_table(conn)
        conn.execute("DELETE FROM chaeonland_logs WHERE created_at < ?", (cutoff_iso,))
        conn.execute(
            """
            INSERT INTO chaeonland_logs
            (user_id, nickname, username, dice_count, pick, dice_values, total, outcome, streak, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                nickname,
                username,
                body.dice_count,
                body.pick,
                json.dumps(vals),
                sum(vals),
                body.outcome,
                body.streak,
                now_iso,
            ),
        )
    return {"ok": True}


@app.get("/api/admin/chaeonland/logs")
def get_admin_chaeonland_logs(
    q: str = "",
    outcome: str = "",
    admin: dict = Depends(require_admin),
):
    cutoff_iso = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
    with transaction() as conn:
        _ensure_chaeonland_logs_table(conn)
        conn.execute("DELETE FROM chaeonland_logs WHERE created_at < ?", (cutoff_iso,))
        rows = conn.execute(
            """
            SELECT id, user_id, nickname, username, dice_count, pick, dice_values, total, outcome, streak, created_at
            FROM chaeonland_logs
            WHERE created_at >= ?
            ORDER BY id DESC
            LIMIT 300
            """,
            (cutoff_iso,),
        ).fetchall()

    q_norm = q.strip().lower()
    out_norm = outcome.strip().lower()
    items = []
    wins = 0
    losses = 0
    max_streak = 0

    for r in rows:
        d = dict(r)
        try:
            d["dice_values"] = json.loads(d.get("dice_values") or "[]")
        except Exception:
            d["dice_values"] = []
        try:
            dt_utc = datetime.fromisoformat(str(d.get("created_at") or ""))
            if dt_utc.tzinfo is None:
                dt_utc = dt_utc.replace(tzinfo=timezone.utc)
            d["kst_time"] = dt_utc.astimezone(timezone(timedelta(hours=9))).strftime("%Y-%m-%d %H:%M:%S")
        except Exception:
            d["kst_time"] = str(d.get("created_at") or "")[:19].replace("T", " ")
        if d["outcome"] == "win":
            wins += 1
            if int(d.get("streak") or 0) > max_streak:
                max_streak = int(d["streak"])
        else:
            losses += 1

        if out_norm in ("win", "lose") and d["outcome"] != out_norm:
            continue
        if q_norm:
            hay = f"{d.get('nickname', '')} {d.get('username', '')}".lower()
            if q_norm not in hay:
                continue
        items.append(d)

    return {
        "logs": items,
        "summary": {
            "total": wins + losses,
            "wins": wins,
            "losses": losses,
            "max_streak": max_streak,
        },
    }


@app.delete("/api/admin/chaeonland/logs")
def clear_admin_chaeonland_logs(admin: dict = Depends(require_admin)):
    with transaction() as conn:
        _ensure_chaeonland_logs_table(conn)
        conn.execute("DELETE FROM chaeonland_logs")
    return {"ok": True}


@app.post("/api/games/streamer/finish")
def finish_streamer_career(body: StreamerCareerFinishBody, session: dict = Depends(require_csrf)):
    if not rate_limiter.allow(f"streamer_finish:{session['id']}", limit=10, window_seconds=120):
        raise HTTPException(status_code=429, detail="너무 빠르게 커리어를 저장하고 있습니다.")

    now = utc_now_iso()
    today = today_kst_str()
    kst_tz = timezone(timedelta(hours=9))
    today_start_utc = datetime.strptime(today, "%Y-%m-%d").replace(tzinfo=kst_tz).astimezone(timezone.utc).isoformat()

    streamer_name = clean_text(body.streamer_name, 24) or "체온"
    concept = clean_text(body.concept, 30)
    final_tier = clean_text(body.final_tier, 40)
    grade = clean_text(body.grade, 8)
    summary_text = clean_text(body.summary_text, 300)

    with transaction() as conn:
        reward = 0
        cur = conn.execute(
            """
            INSERT INTO streamer_careers
            (user_id, streamer_name, concept, final_tier, grade, career_score,
             total_balloons, peak_viewers, awards_count, years_played, reward, summary_text, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                session["id"],
                streamer_name,
                concept,
                final_tier,
                grade,
                body.career_score,
                body.total_balloons,
                body.peak_viewers,
                body.awards_count,
                body.years_played,
                reward,
                summary_text,
                now,
            ),
        )
        career_id = cur.lastrowid

        higher_cnt = conn.execute(
            "SELECT COUNT(*) AS cnt FROM streamer_careers WHERE created_at >= ? AND career_score > ?",
            (today_start_utc, body.career_score),
        ).fetchone()["cnt"]

    return {
        "ok": True,
        "id": career_id,
        "reward": 0,
        "balance": session["points"],
        "rank": int(higher_cnt) + 1,
    }


def _create_user_notification(
    conn: Any,
    user_id: int,
    kind: str,
    title: str,
    body: str = "",
    link_page: str = "home",
    link_id: int | None = None,
) -> None:
    conn.execute(
        """
        INSERT INTO user_notifications (user_id, kind, title, body, link_page, link_id, is_read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?)
        """,
        (user_id, kind, clean_text(title, 120), clean_text(body, 220), clean_text(link_page, 30), link_id, utc_now_iso()),
    )


@app.get("/api/search")
def unified_search(q: str = Query(default="", max_length=60)):
    kw = q.strip()
    if not kw:
        return {"signatures": [], "members": [], "posts": []}
    like_pat = f"%{kw.lower()}%"
    conn = get_connection()
    try:
        sigs = conn.execute(
            """
            SELECT id, balloon_count, title, description, image_url
            FROM signatures
            WHERE CAST(balloon_count AS TEXT) LIKE ?
               OR LOWER(title) LIKE ?
               OR LOWER(COALESCE(description, '')) LIKE ?
            ORDER BY balloon_count ASC
            LIMIT 6
            """,
            (like_pat, like_pat, like_pat),
        ).fetchall()
        members = conn.execute(
            """
            SELECT id, nickname, role, profile_level,
                   CASE WHEN COALESCE(soop_silent_link, 0) = 1 THEN NULL ELSE soop_id END AS soop_id
            FROM users
            WHERE is_blacklisted = 0
              AND (
                LOWER(nickname) LIKE ?
                OR (COALESCE(soop_silent_link, 0) = 0 AND LOWER(COALESCE(soop_id, '')) LIKE ?)
              )
            ORDER BY id ASC
            LIMIT 6
            """,
            (like_pat, like_pat),
        ).fetchall()
        posts = conn.execute(
            """
            SELECT p.id, p.tab, p.title, p.created_at,
                   CASE WHEN p.is_anonymous = 1 THEN '익명' ELSE u.nickname END AS author_nickname
            FROM posts p
            JOIN users u ON u.id = p.author_id
            WHERE p.is_hidden = 0
              AND (LOWER(p.title) LIKE ? OR LOWER(p.content) LIKE ?)
            ORDER BY p.id DESC
            LIMIT 6
            """,
            (like_pat, like_pat),
        ).fetchall()
        return {
            "signatures": [dict(r) for r in sigs],
            "members": [dict(r) for r in members],
            "posts": [dict(r) for r in posts],
        }
    finally:
        conn.close()


@app.get("/api/notifications")
def list_user_notifications(session: dict = Depends(require_user)):
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT id, kind, title, body, link_page, link_id, is_read, created_at
            FROM user_notifications
            WHERE user_id = ?
            ORDER BY id DESC
            LIMIT 25
            """,
            (session["id"],),
        ).fetchall()
        unread = conn.execute(
            "SELECT COUNT(*) AS cnt FROM user_notifications WHERE user_id = ? AND is_read = 0",
            (session["id"],),
        ).fetchone()["cnt"]
        return {"notifications": [dict(r) for r in rows], "unread_count": int(unread)}
    finally:
        conn.close()


@app.post("/api/notifications/read")
def mark_notifications_read(
    notification_id: int | None = Query(default=None),
    session: dict = Depends(require_csrf),
):
    with transaction() as conn:
        if notification_id is not None:
            conn.execute(
                "UPDATE user_notifications SET is_read = 1 WHERE id = ? AND user_id = ?",
                (notification_id, session["id"]),
            )
        else:
            conn.execute(
                "UPDATE user_notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0",
                (session["id"],),
            )
    return {"ok": True}


_ALLOWED_AUDIO_EXTS = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".aac": "audio/aac",
    ".webm": "audio/webm",
}
_MAX_AUDIO_BYTES = 30 * 1024 * 1024


def _extract_youtube_id(raw_url: str) -> str:
    val = (raw_url or "").strip()
    if not val:
        return ""
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", val):
        return val
    m = re.search(r"(?:youtu\.be/|youtube\.com/(?:watch\?(?:.*&)?v=|shorts/|embed/|live/))([A-Za-z0-9_-]{11})", val)
    return m.group(1) if m else ""


def _ensure_default_playlist(conn: Any) -> int:
    first = conn.execute("SELECT id FROM playlists ORDER BY sort_order ASC, id ASC LIMIT 1").fetchone()
    if first:
        pid = int(first["id"])
    else:
        title_row = conn.execute("SELECT value FROM site_settings WHERE key = 'playlist_title'").fetchone()
        def_title = (title_row["value"] if title_row and title_row["value"] else "🎵 체온 공홈 플레이리스트")
        cur = conn.execute(
            "INSERT INTO playlists (title, description, sort_order, created_at) VALUES (?, ?, 1, ?)",
            (def_title, "체온 공홈 기본 플레이리스트", utc_now_iso()),
        )
        pid = int(cur.lastrowid)
    conn.execute("UPDATE playlist_tracks SET playlist_id = ? WHERE playlist_id IS NULL", (pid,))
    return pid


@app.get("/api/playlist")
def get_playlist_tracks():
    with transaction() as conn:
        _ensure_default_playlist(conn)
        pls = conn.execute(
            """
            SELECT p.id, p.title, p.description, p.sort_order, p.created_at,
                   (SELECT COUNT(*) FROM playlist_tracks t WHERE t.playlist_id = p.id) AS track_count
            FROM playlists p
            ORDER BY p.sort_order ASC, p.id ASC
            """
        ).fetchall()
        rows = conn.execute(
            """
            SELECT id, playlist_id, title, artist, source_type, audio_url, youtube_id, sort_order, created_at
            FROM playlist_tracks
            ORDER BY sort_order ASC, id ASC
            """
        ).fetchall()
        pl_title = pls[0]["title"] if pls else "🎵 체온 공홈 플레이리스트"
        return {
            "playlists": [dict(p) for p in pls],
            "tracks": [dict(r) for r in rows],
            "playlist_title": pl_title,
        }


@app.post("/api/admin/playlists")
def create_playlist(body: PlaylistMetaBody, staff: dict = Depends(require_admin)):
    title = clean_text(body.title, 60)
    desc = clean_text(body.description, 120)
    if not title:
        raise HTTPException(status_code=400, detail="플레이리스트 제목을 입력해 주세요.")
    with transaction() as conn:
        max_order = conn.execute("SELECT COALESCE(MAX(sort_order), 0) AS m FROM playlists").fetchone()["m"]
        cur = conn.execute(
            "INSERT INTO playlists (title, description, sort_order, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
            (title, desc, int(max_order) + 1, staff["id"], utc_now_iso()),
        )
        pid = cur.lastrowid
    return {"ok": True, "id": pid}


@app.put("/api/admin/playlists/{playlist_id}")
def update_playlist(playlist_id: int, body: PlaylistMetaBody, staff: dict = Depends(require_admin)):
    title = clean_text(body.title, 60)
    desc = clean_text(body.description, 120)
    if not title:
        raise HTTPException(status_code=400, detail="플레이리스트 제목을 입력해 주세요.")
    with transaction() as conn:
        row = conn.execute("SELECT id FROM playlists WHERE id = ?", (playlist_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="플레이리스트를 찾을 수 없습니다.")
        conn.execute("UPDATE playlists SET title = ?, description = ? WHERE id = ?", (title, desc, playlist_id))
    return {"ok": True}


@app.delete("/api/admin/playlists/{playlist_id}")
def delete_playlist(playlist_id: int, staff: dict = Depends(require_admin)):
    with transaction() as conn:
        cnt = int(conn.execute("SELECT COUNT(*) AS c FROM playlists").fetchone()["c"])
        if cnt <= 1:
            raise HTTPException(status_code=400, detail="최소 1개의 플레이리스트는 유지해야 합니다.")
        row = conn.execute("SELECT id FROM playlists WHERE id = ?", (playlist_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="플레이리스트를 찾을 수 없습니다.")
        conn.execute("DELETE FROM playlist_tracks WHERE playlist_id = ?", (playlist_id,))
        conn.execute("DELETE FROM playlists WHERE id = ?", (playlist_id,))
    return {"ok": True}


@app.post("/api/admin/playlist/meta")
def update_playlist_meta(body: PlaylistMetaBody, staff: dict = Depends(require_admin)):
    title = clean_text(body.title, 60)
    if not title:
        raise HTTPException(status_code=400, detail="플레이리스트 제목을 입력해 주세요.")
    with transaction() as conn:
        pid = _ensure_default_playlist(conn)
        conn.execute("UPDATE playlists SET title = ? WHERE id = ?", (title, pid))
    return {"ok": True, "playlist_title": title}


@app.post("/api/admin/playlist/upload")
async def upload_playlist_audio(file: UploadFile = File(...), staff: dict = Depends(require_admin)):
    orig_name = Path(file.filename or "audio.mp3").name
    ext = Path(orig_name).suffix.lower()
    if ext not in _ALLOWED_AUDIO_EXTS:
        raise HTTPException(status_code=400, detail="지원하는 음원 형식: mp3, wav, m4a, ogg, aac, webm")
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="빈 파일은 업로드할 수 없습니다.")
    if len(data) > _MAX_AUDIO_BYTES:
        raise HTTPException(status_code=400, detail="음원 파일 크기는 최대 30MB까지 가능합니다.")

    safe_filename = f"{uuid.uuid4().hex}{ext}"
    content_type = _ALLOWED_AUDIO_EXTS[ext]
    (UPLOAD_DIR / safe_filename).write_bytes(data)
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO uploaded_files (filename, content_type, data, created_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(filename) DO UPDATE SET content_type = excluded.content_type, data = excluded.data
            """,
            (safe_filename, content_type, data, utc_now_iso()),
        )
    return {"url": f"/uploads/{safe_filename}", "name": clean_text(orig_name, 80)}


@app.post("/api/admin/playlist")
def add_playlist_track(body: PlaylistTrackCreateBody, staff: dict = Depends(require_admin)):
    title = clean_text(body.title, 100)
    artist = clean_text(body.artist, 60) or "체온"
    if not title:
        raise HTTPException(status_code=400, detail="곡 제목을 입력해 주세요.")

    audio_url = ""
    youtube_id = ""
    if body.source_type == "youtube":
        youtube_id = _extract_youtube_id(body.youtube_url)
        if not youtube_id:
            raise HTTPException(status_code=400, detail="올바른 유튜브 영상 링크를 입력해 주세요.")
    else:
        audio_url = body.audio_url.strip()
        if not audio_url.startswith(("/uploads/", "http://", "https://")):
            raise HTTPException(status_code=400, detail="음원 파일을 업로드하거나 올바른 음원 URL을 입력해 주세요.")

    with transaction() as conn:
        pid = body.playlist_id or _ensure_default_playlist(conn)
        exists_pl = conn.execute("SELECT id FROM playlists WHERE id = ?", (pid,)).fetchone()
        if not exists_pl:
            raise HTTPException(status_code=404, detail="플레이리스트를 찾을 수 없습니다.")
        max_order = conn.execute(
            "SELECT COALESCE(MAX(sort_order), 0) AS m FROM playlist_tracks WHERE playlist_id = ?",
            (pid,),
        ).fetchone()["m"]
        cur = conn.execute(
            """
            INSERT INTO playlist_tracks (playlist_id, title, artist, source_type, audio_url, youtube_id, sort_order, created_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (pid, title, artist, body.source_type, audio_url, youtube_id, int(max_order) + 1, staff["id"], utc_now_iso()),
        )
        track_id = cur.lastrowid
    return {"ok": True, "id": track_id}


@app.delete("/api/admin/playlist/{track_id}")
def delete_playlist_track(track_id: int, staff: dict = Depends(require_admin)):
    with transaction() as conn:
        row = conn.execute("SELECT id FROM playlist_tracks WHERE id = ?", (track_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="곡을 찾을 수 없습니다.")
        conn.execute("DELETE FROM playlist_tracks WHERE id = ?", (track_id,))
    return {"ok": True}


@app.post("/api/admin/gifts/bulk")
def admin_send_bulk_gift(body: AdminBulkGiftBody, staff: dict = Depends(require_admin)):
    msg = clean_text(body.message, 120) or "운영진 선물 이벤트 🎁"
    now = utc_now_iso()

    with transaction() as conn:
        if body.send_all:
            targets = conn.execute(
                "SELECT id, nickname FROM users WHERE is_blacklisted = 0 ORDER BY id ASC"
            ).fetchall()
        else:
            ids = sorted({int(uid) for uid in (body.recipient_ids or []) if int(uid) > 0})
            if not ids:
                raise HTTPException(status_code=400, detail="선물을 받을 회원을 1명 이상 선택해 주세요.")
            placeholders = ",".join("?" for _ in ids)
            targets = conn.execute(
                f"SELECT id, nickname FROM users WHERE is_blacklisted = 0 AND id IN ({placeholders}) ORDER BY id ASC",
                tuple(ids),
            ).fetchall()

        if not targets:
            raise HTTPException(status_code=404, detail="선물을 보낼 유효한 회원이 없습니다.")

        if body.gift_type == "point":
            if not body.amount or body.amount < 1:
                raise HTTPException(status_code=400, detail="선물할 포인트를 1P 이상 입력해 주세요.")
            amt = int(body.amount)
            title = f"{amt:,}P 운영진 선물"
            for t in targets:
                apply_point_delta(
                    conn,
                    int(t["id"]),
                    amt,
                    f"운영진 선물 ({staff['nickname']}): {msg[:40]}",
                    "gift",
                )
                conn.execute(
                    "INSERT INTO gifts (sender_id, recipient_id, gift_type, title, cost, message, created_at) VALUES (?, ?, 'point', ?, ?, ?, ?)",
                    (staff["id"], int(t["id"]), title, amt, msg, now),
                )
                _create_user_notification(
                    conn,
                    int(t["id"]),
                    "gift",
                    "🎁 운영진 선물이 도착했어요!",
                    f"{staff['nickname']}님이 {amt:,}P를 보냈습니다. ({msg})",
                    "gift",
                    None,
                )
        elif body.gift_type == "item":
            if not body.item_id:
                raise HTTPException(status_code=400, detail="선물할 아이템을 선택해 주세요.")
            item = conn.execute("SELECT * FROM shop_items WHERE id = ? AND is_active = 1", (body.item_id,)).fetchone()
            if not item:
                raise HTTPException(status_code=404, detail="선택한 아이템을 찾을 수 없습니다.")
            title = f"운영진 선물: {item['name']}"
            is_ticket = "프로필 강화권" in (item["name"] or "")
            for t in targets:
                if is_ticket:
                    conn.execute("UPDATE users SET profile_tickets = profile_tickets + 1 WHERE id = ?", (int(t["id"]),))
                else:
                    conn.execute(
                        "INSERT INTO redemptions (user_id, item_id, item_name, cost, note, status, created_at) VALUES (?, ?, ?, 0, ?, 'pending', ?)",
                        (int(t["id"]), item["id"], item["name"], f"[운영진 선물] {msg}", now),
                    )
                conn.execute(
                    "INSERT INTO gifts (sender_id, recipient_id, gift_type, title, cost, message, created_at) VALUES (?, ?, 'item', ?, 0, ?, ?)",
                    (staff["id"], int(t["id"]), title, msg, now),
                )
                _create_user_notification(
                    conn,
                    int(t["id"]),
                    "gift",
                    "🎁 운영진 선물이 도착했어요!",
                    f"{staff['nickname']}님이 {item['name']}을(를) 보냈습니다.",
                    "gift",
                    None,
                )
        else:
            pack_name = clean_text(body.emoticon_pack or "", 60)
            if not pack_name:
                raise HTTPException(status_code=400, detail="선물할 이모티콘 팩을 선택해 주세요.")
            title = pack_name
            for t in targets:
                conn.execute(
                    """
                    INSERT INTO user_emoticon_packs (user_id, pack_name, purchased_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(user_id, pack_name) DO NOTHING
                    """,
                    (int(t["id"]), pack_name, now),
                )
                conn.execute(
                    "INSERT INTO gifts (sender_id, recipient_id, gift_type, title, cost, message, created_at) VALUES (?, ?, 'emoticon', ?, 0, ?, ?)",
                    (staff["id"], int(t["id"]), title, msg, now),
                )
                _create_user_notification(
                    conn,
                    int(t["id"]),
                    "gift",
                    "🎁 운영진 선물이 도착했어요!",
                    f"{staff['nickname']}님이 '{pack_name}' 이모티콘을 보냈습니다.",
                    "gift",
                    None,
                )

    return {"ok": True, "sent_count": len(targets), "title": title}


# ---------------------------------------------------------------------------
# Admin Broadcast Roulette Tracker (Admin & Staff Only)
# ---------------------------------------------------------------------------

DEFAULT_ROULETTE_TARGETS = [33, 55, 100, 300, 500, 1000]


def _get_deterministic_wheel_result(wheels: dict[str, dict], balloon_count: int) -> tuple[str, str] | None:
    """Return (result_text, memo) if the wheel for balloon_count (or its divisor) has a 100% guaranteed item."""

    def _pick_100(w_obj: dict | None) -> str | None:
        if not w_obj:
            return None
        items = w_obj.get("items") or []
        if len(items) == 1 and str(items[0].get("label") or "").strip():
            return str(items[0]["label"]).strip()
        nonzero = [it for it in items if float(it.get("prob") or 0) > 0]
        if len(nonzero) == 1 and float(nonzero[0].get("prob") or 0) >= 100.0:
            lbl = str(nonzero[0].get("label") or "").strip()
            if lbl:
                return lbl
        return None

    cnt = int(balloon_count)
    w_exact = wheels.get(str(cnt))
    lbl = _pick_100(w_exact)
    if lbl:
        w_name = (w_exact or {}).get("name") or f"{cnt}개 룰렛"
        return lbl, f"{w_name} 100% 확정"

    div_keys = sorted(
        [int(k) for k in wheels.keys() if k.isdigit() and int(k) >= 1 and cnt > int(k) and cnt % int(k) == 0 and (cnt // int(k)) <= 100],
        reverse=True,
    )
    for wk in div_keys:
        sub_w = wheels.get(str(wk))
        sub_lbl = _pick_100(sub_w)
        if sub_lbl:
            repeat = cnt // wk
            w_name = (sub_w or {}).get("name") or f"{wk}개 룰렛"
            return f"{sub_lbl} X {repeat}", f"{w_name} 100% 확정 ({wk}개×{repeat}회)"
    return None


def _get_roulette_auto_spin(conn: Any) -> bool:
    row = conn.execute("SELECT value FROM site_settings WHERE key = 'roulette_auto_spin'").fetchone()
    return bool(row and str(row["value"]).strip().lower() in ("1", "true", "yes", "on"))


def _spin_wheel_for_count(wheels: dict[str, dict], balloon_count: int) -> list[tuple[str, str]] | None:
    import random

    cnt = int(balloon_count)
    w_exact = wheels.get(str(cnt))
    if w_exact and w_exact.get("items"):
        items = w_exact["items"]
        weights = [max(0.0, float(it.get("prob") or 0)) for it in items]
        picked = random.choices(items, weights=weights if sum(weights) > 0 else None, k=1)[0]
        lbl = str(picked.get("label") or "당첨")
        return [(lbl, f"{w_exact.get('name', '룰렛')} 자동추첨")]

    div_keys = sorted(
        [int(k) for k in wheels.keys() if k.isdigit() and int(k) >= 1 and cnt > int(k) and cnt % int(k) == 0 and (cnt // int(k)) <= 100],
        reverse=True,
    )
    for wk in div_keys:
        sub_w = wheels.get(str(wk))
        if not sub_w or not sub_w.get("items"):
            continue
        repeat = cnt // wk
        items = sub_w["items"]
        weights = [max(0.0, float(it.get("prob") or 0)) for it in items]
        picked_list = random.choices(items, weights=weights if sum(weights) > 0 else None, k=repeat)
        return [
            (str(p.get("label") or "당첨"), f"{sub_w.get('name', '룰렛')} 자동추첨 ({wk}개×{repeat}회)")
            for p in picked_list
        ]
    return None


def _process_soop_balloon_event(donor_id: str, donor_nick: str, balloon_count: int) -> None:
    now = utc_now_iso()
    nick = clean_text(donor_nick or donor_id, 40) or donor_id
    with transaction() as conn:
        targets, active_session = _get_roulette_settings(conn)
        if int(balloon_count) not in set(targets):
            return
        wheels = _get_roulette_wheels(conn)
        det = _get_deterministic_wheel_result(wheels, int(balloon_count))
        if det:
            res_txt, det_memo = det
            memo = clean_text(f"{det_memo} ({donor_id})", 160)
            conn.execute(
                """
                INSERT INTO broadcast_roulette_logs
                (session_name, donor_nick, balloon_count, result_text, memo, is_done, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, 0, NULL, ?)
                """,
                (active_session, nick, int(balloon_count), res_txt, memo, now),
            )
            return
        if _get_roulette_auto_spin(conn):
            spun = _spin_wheel_for_count(wheels, int(balloon_count))
            if spun:
                for res_txt, spin_memo in spun:
                    conn.execute(
                        """
                        INSERT INTO broadcast_roulette_logs
                        (session_name, donor_nick, balloon_count, result_text, memo, is_done, created_by, created_at)
                        VALUES (?, ?, ?, ?, ?, 0, NULL, ?)
                        """,
                        (active_session, nick, int(balloon_count), res_txt, clean_text(f"{spin_memo} ({donor_id})", 160), now),
                    )
                return
        conn.execute(
            """
            INSERT INTO broadcast_roulette_logs
            (session_name, donor_nick, balloon_count, result_text, memo, is_done, created_by, created_at)
            VALUES (?, ?, ?, ?, ?, 0, NULL, ?)
            """,
            (active_session, nick, int(balloon_count), "룰렛 결과 대기중", f"자동수집 ({donor_id})", now),
        )


def _try_match_roulette_bot_chat(conn: Any, msg: str) -> None:
    targets, active_session = _get_roulette_settings(conn)
    target_set = set(targets)
    if not target_set:
        return

    nick_hint = ""
    cnt: int | None = None
    res_txt = ""

    # Pattern A: "닉네임님(이/가) 2,222개 ... 당첨/결과[: - ->] 결과"
    m = (
        re.search(r"([^\s\[\]()]+?)님[이가]?\s*(\d[\d,]*)\s*개.*?(?:당첨|결과)\s*[:\-→>\[]?\s*([^\[\]\n]+)", msg)
        or re.search(r"(?:\[룰렛\]|🎰|🎲)\s*([^\s(]+)\s*\(?(\d[\d,]*)\s*개?\)?\s*[:\-→>]+\s*(.+)", msg)
        or re.search(r"([^\s\[\]()]+?)님[이가]?\s*(\d[\d,]*)\s*개[^\n]*?(?:→|->|:)\s*([^\n]+)", msg)
        or re.search(r"([^\s\[\]()]+?)님[이가]?\s*(\d[\d,]*)\s*개[^\n]*?\[([^\]]+)\]\s*(?:당첨|결과)?", msg)
    )
    if m:
        nick_hint = clean_text(m.group(1), 40)
        cnt = int(m.group(2).replace(",", ""))
        res_txt = clean_text(re.sub(r"\(\s*[\d.]+\s*%\s*\)\s*$", "", m.group(3)).strip("[] "), 80)
    else:
        # Pattern B (no balloon count in chat): "[룰렛] 닉네임 -> 결과" or "닉네임님 룰렛 결과 당첨"
        m2 = (
            re.search(r"([^\s\[\]()]+?)님[이가]?\s*(?:\[?룰렛\]?)?\s*[:\-→>\[]?\s*(.+?)\s*(?:당첨|결과)[^\n]*$", msg)
            or re.search(r"(?:\[룰렛\]|🎰|🎲)\s*([^\s(]+)\s*[:\-→>]+\s*(.+)", msg)
        )
        if m2:
            nick_hint = clean_text(m2.group(1), 40)
            res_txt = clean_text(re.sub(r"\(\s*[\d.]+\s*%\s*\)\s*$", "", m2.group(2)).strip("[] "), 80)
        else:
            # Pattern C (no nick, no balloon count): "룰렛 결과 : 쪽셀", "룰렛결과: 쪽셀", "[룰렛] 쪽셀"
            m3 = re.match(r"^(?:\[?룰렛\]?\s*(?:결과|당첨)?|당첨\s*(?:결과)?)\s*[:\-→>]+\s*(.+)$", msg.strip())
            if m3:
                res_txt = clean_text(re.sub(r"\(\s*[\d.]+\s*%\s*\)\s*$", "", m3.group(1)).strip("[] "), 80)

    if not res_txt:
        return
    if cnt is not None and cnt not in target_set:
        return

    pending = None
    if cnt is not None:
        if nick_hint:
            pending = conn.execute(
                """
                SELECT id FROM broadcast_roulette_logs
                WHERE balloon_count = ? AND result_text = '룰렛 결과 대기중' AND donor_nick = ?
                ORDER BY id ASC LIMIT 1
                """,
                (cnt, nick_hint),
            ).fetchone()
        if not pending:
            pending = conn.execute(
                """
                SELECT id FROM broadcast_roulette_logs
                WHERE balloon_count = ? AND result_text = '룰렛 결과 대기중'
                ORDER BY id ASC LIMIT 1
                """,
                (cnt,),
            ).fetchone()
    elif nick_hint:
        pending = conn.execute(
            """
            SELECT id FROM broadcast_roulette_logs
            WHERE result_text = '룰렛 결과 대기중' AND donor_nick = ?
            ORDER BY id ASC LIMIT 1
            """,
            (nick_hint,),
        ).fetchone()
    else:
        pending = conn.execute(
            """
            SELECT id FROM broadcast_roulette_logs
            WHERE result_text = '룰렛 결과 대기중'
            ORDER BY id ASC LIMIT 1
            """
        ).fetchone()

    if pending:
        conn.execute("UPDATE broadcast_roulette_logs SET result_text = ? WHERE id = ?", (res_txt, pending["id"]))
    elif nick_hint and cnt is not None:
        conn.execute(
            """
            INSERT INTO broadcast_roulette_logs
            (session_name, donor_nick, balloon_count, result_text, memo, is_done, created_by, created_at)
            VALUES (?, ?, ?, ?, '채팅봇 자동수집', 0, NULL, ?)
            """,
            (active_session, nick_hint, cnt, res_txt, utc_now_iso()),
        )


def _get_roulette_settings(conn: Any) -> tuple[list[int], str]:
    t_row = conn.execute("SELECT value FROM site_settings WHERE key = 'roulette_target_counts'").fetchone()
    s_row = conn.execute("SELECT value FROM site_settings WHERE key = 'roulette_active_session'").fetchone()
    targets: list[int] = list(DEFAULT_ROULETTE_TARGETS)
    if t_row and t_row["value"]:
        try:
            parsed = json.loads(t_row["value"])
            if isinstance(parsed, list):
                clean_nums = sorted({int(x) for x in parsed if int(x) >= 1})[:30]
                if clean_nums:
                    targets = clean_nums
        except Exception:
            pass
    active_session = clean_text(s_row["value"], 40) if (s_row and s_row["value"]) else "오늘 방송"
    return targets, active_session or "오늘 방송"


class RouletteSettingsBody(BaseModel):
    target_counts: list[int] = Field(min_length=1, max_length=30)
    active_session: str = Field(default="오늘 방송", min_length=1, max_length=40)
    auto_spin_on_live: bool = False


class RouletteLogCreateBody(BaseModel):
    donor_nick: str = Field(min_length=1, max_length=40)
    balloon_count: int = Field(ge=1, le=1000000)
    result_text: str = Field(min_length=1, max_length=80)
    memo: str = Field(default="", max_length=160)
    session_name: str = Field(default="", max_length=40)


class RouletteBulkCreateBody(BaseModel):
    raw_text: str = Field(min_length=1, max_length=20000)
    filter_to_targets: bool = True
    session_name: str = Field(default="", max_length=40)


class RouletteLogUpdateBody(BaseModel):
    is_done: bool | None = None
    result_text: str | None = Field(default=None, max_length=80)
    memo: str | None = Field(default=None, max_length=160)


class RouletteWheelSaveBody(BaseModel):
    balloon_count: int = Field(ge=1, le=1000000)
    wheel_name: str = Field(min_length=1, max_length=40)
    raw_items: str = Field(min_length=1, max_length=6000)


class RouletteCompleteResultBody(BaseModel):
    result_text: str = Field(min_length=1, max_length=80)
    is_done: bool = True
    session_name: str = Field(default="", max_length=40)


DEFAULT_ROULETTE_WHEELS: dict[str, dict] = {
    "33": {
        "name": "기본 룰렛",
        "items": [
            {"label": "꽝", "prob": 35.0},
            {"label": "쪽", "prob": 25.0},
            {"label": "노래 1곡", "prob": 15.0},
            {"label": "역팬 1개", "prob": 15.0},
            {"label": "방셀 1장", "prob": 10.0},
        ],
    },
    "100": {
        "name": "운동룰렛",
        "items": [
            {"label": "쪽", "prob": 20.0},
            {"label": "스쿼트 3회", "prob": 15.0},
            {"label": "팔벌려뛰기 3회", "prob": 15.0},
            {"label": "런지 3회", "prob": 15.0},
            {"label": "브릿지 3회", "prob": 10.0},
            {"label": "무릎 푸쉬업 2회", "prob": 8.0},
            {"label": "역팬 3개", "prob": 7.0},
            {"label": "플랭크 10초", "prob": 5.0},
            {"label": "투명의자 10초", "prob": 5.0},
        ],
    },
}


def _get_roulette_wheels(conn: Any) -> dict[str, dict]:
    row = conn.execute("SELECT value FROM site_settings WHERE key = 'roulette_wheels'").fetchone()
    if row and row["value"]:
        try:
            parsed = json.loads(row["value"])
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass
    return dict(DEFAULT_ROULETTE_WHEELS)


def _normalize_task_key(name: str) -> str:
    return re.sub(r"\s+", "", (name or "").strip()).lower()


def _extract_task_unit(result_text: str) -> tuple[str, int, str]:
    s = (result_text or "").strip()
    if not s:
        return "", 1, ""
    mult = 1
    trailing_unit = ""
    # Support multiplier suffix such as "스쿼트 X 10", "스쿼트 x10", "팔 벌려뛰기 3회 × 10", "쪽 X 10회"
    m_mul = re.match(r"^(.+?)\s*[xX×\*]\s*(\d[\d,]*)\s*(회|개|초|분|번|판|곡)?$", s)
    if m_mul:
        base = m_mul.group(1).strip()
        m_val = int(m_mul.group(2).replace(",", ""))
        if base and m_val >= 1:
            s = base
            mult = m_val
            trailing_unit = m_mul.group(3) or ""
    else:
        # Support prefix multiplier like "10x 팔벌려뛰기 3회" or "10× 쪽"
        m_pre = re.match(r"^(\d[\d,]*)\s*[xX×\*]\s*(.+)$", s)
        if m_pre:
            m_val = int(m_pre.group(1).replace(",", ""))
            base = m_pre.group(2).strip()
            if base and m_val >= 1:
                s = base
                mult = m_val

    m = re.match(r"^(.+?)\s+(\d[\d,]*)\s*(회|개|초|분|번|판|곡)$", s)
    if m:
        name = m.group(1).strip()
        qty = int(m.group(2).replace(",", ""))
        unit = m.group(3)
        if name and qty >= 1:
            return name, qty * mult, unit
    return s, mult, trailing_unit


_TS_COL_RE = re.compile(r"^\d{2,4}[-./]\d{1,2}(?:[-./]\d{1,2})?\s+\d{1,2}:\d{2}(?::\d{2})?$")


def _parse_roulette_line(line: str) -> tuple[str, int, str, str, str] | None:
    """Return (nick, count, result_text, memo, ts_str) or None."""
    s = line.strip()
    if not s:
        return None
    # Pattern 1: tab or pipe or slash separated:
    # e.g. "닉네임 | 33개 | 방셀" or "12-16 03:54\t조정간단발℃\t370개\t1068\t메모"
    parts = [p.strip() for p in re.split(r"[\t|/]+", s) if p.strip()]
    if len(parts) >= 3:
        ts_str = ""
        if _TS_COL_RE.match(parts[0]):
            ts_str = parts[0]
            parts = parts[1:]
        if len(parts) >= 3:
            for idx, part in enumerate(parts):
                m = re.fullmatch(r"(\d[\d,]*)\s*개?", part)
                if m:
                    cnt = int(m.group(1).replace(",", ""))
                    if cnt >= 1:
                        others = [p for j, p in enumerate(parts) if j != idx]
                        nick = clean_text(others[0], 40)
                        res = clean_text(others[1], 80) if len(others) >= 2 else ""
                        memo = clean_text(" · ".join(others[2:]), 160) if len(others) >= 3 else ""
                        if nick and res:
                            return nick, cnt, res, memo, ts_str
    # Pattern 2: "[33개] 닉네임 - 방셀" or "33개 닉네임 : 방셀"
    m_head = re.match(r"^\[?(\d[\d,]*)\s*개?\]?\s+([^\s:\-\[\]]+)\s*[:\-]?\s+(.+)$", s)
    if m_head:
        cnt = int(m_head.group(1).replace(",", ""))
        nick = clean_text(m_head.group(2), 40)
        res = clean_text(m_head.group(3), 80)
        if cnt >= 1 and nick and res:
            return nick, cnt, res, "", ""
    # Pattern 3: "닉네임 33개 방셀" or "닉네임(33개) : 방셀" or "닉네임 33 방셀"
    m_mid = re.match(r"^(.+?)\s*[\(\[]?\s*(\d[\d,]*)\s*개?\s*[\)\]]?\s*[:\-]?\s+(.+)$", s)
    if m_mid:
        nick = clean_text(m_mid.group(1), 40)
        cnt = int(m_mid.group(2).replace(",", ""))
        res = clean_text(m_mid.group(3), 80)
        if cnt >= 1 and nick and res:
            return nick, cnt, res, "", ""
    return None


_WEFLAB_TYPES = {"별풍선", "구독", "애드벌룬", "영상 풍선", "영상풍선", "시그니처", "선물"}
_WEFLAB_TS_RE = re.compile(r"^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$")
_WEFLAB_ID_RE = re.compile(r"^\([a-zA-Z0-9_\-]+\)$")
_WEFLAB_AMT_RE = re.compile(r"^(\d[\d,]*)\s*개$")
_WEFLAB_SUB_RE = re.compile(r"^(\d[\d,]*)\s*개월$")
_WEFLAB_ROULETTE_RE = re.compile(r"^\(\s*[\d.]+\s*%\s*\)\s*(.+)$")


def _parse_roulette_bulk(raw_text: str) -> tuple[list[tuple[str, int, str, str, str]], int]:
    """Parse either Weflab multi-line donation blocks or single-line roulette entries.
    Returns (entries[(nick, cnt, res, memo, ts_str)], unparsed_count).
    """
    lines = [ln.strip() for ln in raw_text.splitlines()[:5000] if ln.strip()]
    if not lines:
        return [], 0

    has_weflab_ts = any(_WEFLAB_TS_RE.match(ln) for ln in lines)
    type_hits = sum(1 for ln in lines if ln in _WEFLAB_TYPES)
    if not has_weflab_ts and type_hits < 2:
        entries: list[tuple[str, int, str, str, str]] = []
        unparsed = 0
        for ln in lines:
            parsed = _parse_roulette_line(ln)
            if parsed:
                entries.append(parsed)
            else:
                unparsed += 1
        return entries, unparsed

    # Group lines into Weflab donation blocks
    blocks: list[list[str]] = []
    cur: list[str] = []
    for ln in lines:
        is_type = ln in _WEFLAB_TYPES
        is_ts = bool(_WEFLAB_TS_RE.match(ln))
        if is_type:
            if cur:
                blocks.append(cur)
            cur = [ln]
        elif is_ts:
            # Start a new block if current already has a timestamp or non-type lines
            if cur and (any(_WEFLAB_TS_RE.match(x) for x in cur) or len(cur) > 1 or cur[0] not in _WEFLAB_TYPES):
                blocks.append(cur)
                cur = [ln]
            else:
                cur.append(ln)
        else:
            cur.append(ln)
    if cur:
        blocks.append(cur)

    entries = []
    unparsed = 0
    for blk in blocks:
        idx = 0
        kind = ""
        if idx < len(blk) and blk[idx] in _WEFLAB_TYPES:
            kind = blk[idx]
            idx += 1
        ts = ""
        if idx < len(blk) and _WEFLAB_TS_RE.match(blk[idx]):
            ts = blk[idx]
            idx += 1

        # Find amount line (preferring the one after nick/id)
        amt_idx = -1
        is_sub = False
        for j in range(idx, len(blk)):
            if _WEFLAB_SUB_RE.match(blk[j]):
                is_sub = True
                amt_idx = j
                break
            if _WEFLAB_AMT_RE.match(blk[j]):
                # Guard against a nickname like "100개" if the very next line is "(userid)"
                if j == idx and j + 1 < len(blk) and _WEFLAB_ID_RE.match(blk[j + 1]):
                    continue
                amt_idx = j
                break

        if is_sub or kind == "구독":
            # Subscription entries ("1개월") are not balloon roulette donations; skip cleanly
            continue
        if amt_idx == -1:
            unparsed += 1
            continue

        cnt_m = _WEFLAB_AMT_RE.match(blk[amt_idx])
        if not cnt_m:
            unparsed += 1
            continue
        cnt = int(cnt_m.group(1).replace(",", ""))
        if cnt < 1:
            unparsed += 1
            continue

        donor_id = ""
        nick_parts = []
        for j in range(idx, amt_idx):
            if _WEFLAB_ID_RE.match(blk[j]):
                if not donor_id:
                    donor_id = blk[j][1:-1]
            else:
                nick_parts.append(blk[j])
        nick = clean_text(" ".join(nick_parts), 40)
        if not nick:
            unparsed += 1
            continue

        roulette_results: list[str] = []
        chat_lines: list[str] = []
        for j in range(amt_idx + 1, len(blk)):
            rm = _WEFLAB_ROULETTE_RE.match(blk[j])
            if rm:
                res_txt = clean_text(rm.group(1), 80)
                if res_txt:
                    roulette_results.append(res_txt)
            else:
                chat_lines.append(blk[j])

        memo_parts: list[str] = []
        if donor_id:
            memo_parts.append(f"@{donor_id}")
        if kind and kind != "별풍선":
            memo_parts.append(kind)
        if chat_lines:
            memo_parts.append(" ".join(chat_lines))
        memo = clean_text(" · ".join(memo_parts), 160)

        if roulette_results:
            for res_txt in roulette_results:
                entries.append((nick, cnt, res_txt, memo, ts))
        else:
            entries.append((nick, cnt, "일반 후원", memo, ts))

    return entries, unparsed


def _extract_donor_id_from_memo(memo: str) -> str:
    s = (memo or "").strip()
    if not s:
        return ""
    m = re.search(r"@([A-Za-z0-9_\-]+)", s)
    if m:
        return m.group(1)
    m2 = re.search(r"\(([A-Za-z0-9_\-]+)\)", s)
    if m2:
        return m2.group(1)
    return ""


@app.get("/api/admin/roulette")
def admin_get_roulette(
    session_name: str = "",
    only_targets: bool = False,
    only_pending: bool = False,
    admin: dict = Depends(require_admin),
):
    conn = get_connection()
    try:
        targets, active_session = _get_roulette_settings(conn)
        target_set = set(targets)
        sql = "SELECT * FROM broadcast_roulette_logs WHERE 1=1"
        params: list = []
        if session_name.strip():
            sql += " AND session_name = ?"
            params.append(session_name.strip())
        if only_pending:
            sql += " AND is_done = 0"
        sql += " ORDER BY id DESC LIMIT 500"
        rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
        if only_targets and target_set:
            rows = [r for r in rows if int(r["balloon_count"]) in target_set]

        by_count_map: dict[int, dict] = {}
        by_donor_map: dict[str, dict] = {}
        by_result_map: dict[str, dict] = {}

        for r in rows:
            cnt = int(r["balloon_count"])
            nick = r["donor_nick"]
            did = _extract_donor_id_from_memo(r.get("memo") or "")
            r["donor_id"] = did
            res = r["result_text"]
            done = bool(r["is_done"])

            bc = by_count_map.setdefault(cnt, {"balloon_count": cnt, "total_spins": 0, "pending_count": 0, "results": {}})
            bc["total_spins"] += 1
            if not done:
                bc["pending_count"] += 1
            bc["results"][res] = bc["results"].get(res, 0) + 1

            bd = by_donor_map.setdefault(nick, {"donor_nick": nick, "donor_id": did, "total_spins": 0, "total_balloons": 0, "pending_count": 0, "results": {}})
            if did and not bd.get("donor_id"):
                bd["donor_id"] = did
            bd["total_spins"] += 1
            bd["total_balloons"] += cnt
            if not done:
                bd["pending_count"] += 1
            bd["results"][res] = bd["results"].get(res, 0) + 1

            br = by_result_map.setdefault(res, {"result_text": res, "total_count": 0, "pending_count": 0})
            br["total_count"] += 1
            if not done:
                br["pending_count"] += 1

        by_count = []
        for cnt in sorted(by_count_map.keys()):
            item = by_count_map[cnt]
            item["results_list"] = [
                {"result": k, "count": v}
                for k, v in sorted(item["results"].items(), key=lambda x: (-x[1], x[0]))
            ]
            del item["results"]
            by_count.append(item)

        by_donor = []
        for nick, item in sorted(by_donor_map.items(), key=lambda x: (-x[1]["total_spins"], -x[1]["total_balloons"], x[0])):
            item["results_list"] = [
                {"result": k, "count": v}
                for k, v in sorted(item["results"].items(), key=lambda x: (-x[1], x[0]))
            ]
            del item["results"]
            by_donor.append(item)

        by_result = sorted(by_result_map.values(), key=lambda x: (-x["total_count"], x["result_text"]))

        task_totals_map: dict[str, dict] = {}
        for r in rows:
            res_txt = r["result_text"]
            if res_txt in ("룰렛 결과 대기중", "일반 후원"):
                continue
            t_name, t_qty, t_unit = _extract_task_unit(res_txt)
            t_key = _normalize_task_key(t_name)
            entry = task_totals_map.get(t_key)
            if entry is None:
                entry = {
                    "result_text": res_txt,
                    "task_name": t_name,
                    "unit": t_unit,
                    "remaining_amount": 0,
                    "remaining_spins": 0,
                    "done_amount": 0,
                    "done_spins": 0,
                    "total_spins": 0,
                    "donors": {},
                }
                task_totals_map[t_key] = entry
            elif not entry["unit"] and t_unit:
                entry["unit"] = t_unit
            entry["total_spins"] += 1
            if bool(r["is_done"]):
                entry["done_amount"] += t_qty
                entry["done_spins"] += 1
            else:
                entry["remaining_amount"] += t_qty
                entry["remaining_spins"] += 1
                entry["donors"][r["donor_nick"]] = entry["donors"].get(r["donor_nick"], 0) + 1
                if r.get("donor_id"):
                    entry.setdefault("donor_ids", {})[r["donor_nick"]] = r["donor_id"]

        pending_totals = []
        for entry in sorted(
            task_totals_map.values(),
            key=lambda x: (x["remaining_spins"] == 0, -x["remaining_amount"], x["task_name"]),
        ):
            if not entry["unit"] and entry["remaining_amount"] > 1:
                entry["unit"] = "번"
            d_ids = entry.pop("donor_ids", {})
            entry["donors_list"] = [
                {"donor_nick": dn, "donor_id": d_ids.get(dn, ""), "spins": sp}
                for dn, sp in sorted(entry["donors"].items(), key=lambda kv: (-kv[1], kv[0]))
            ]
            del entry["donors"]
            pending_totals.append(entry)
        wheels = _get_roulette_wheels(conn)

        sess_rows = conn.execute(
            "SELECT DISTINCT session_name FROM broadcast_roulette_logs ORDER BY session_name ASC"
        ).fetchall()
        sessions = [r["session_name"] for r in sess_rows if r["session_name"]]
        if active_session not in sessions:
            sessions.insert(0, active_session)

        st_col = get_collector_status(None, include_all=False)
        auto_spin_live = _get_roulette_auto_spin(conn)
        return {
            "target_counts": targets,
            "active_session": active_session,
            "auto_spin_on_live": auto_spin_live,
            "sessions": sessions,
            "logs": rows,
            "by_count": by_count,
            "by_donor": by_donor,
            "by_result": by_result,
            "pending_totals": pending_totals,
            "wheels": wheels,
            "collector_connected": bool(st_col.get("connected")),
            "collector_status": st_col.get("status_text") or "",
        }
    finally:
        conn.close()


def _xlsx_col_name(idx: int) -> str:
    name = ""
    n = idx + 1
    while n > 0:
        n, rem = divmod(n - 1, 26)
        name = chr(65 + rem) + name
    return name


def _build_xlsx_bytes(sheets: list[tuple[str, list[list[Any]]]]) -> bytes:
    import io
    import zipfile
    from xml.sax.saxutils import escape as xml_esc

    def _clean_xml(val: Any) -> str:
        s = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(val if val is not None else ""))
        return xml_esc(s)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        ct_overrides = "\n".join(
            f'  <Override PartName="/xl/worksheets/sheet{i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(len(sheets))
        )
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
            '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
            '  <Default Extension="xml" ContentType="application/xml"/>\n'
            '  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>\n'
            f"{ct_overrides}\n"
            "</Types>",
        )
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
            '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>\n'
            "</Relationships>",
        )
        sheet_defs = "\n".join(
            f'    <sheet name="{_clean_xml(name[:31])}" sheetId="{i + 1}" r:id="rId{i + 1}"/>'
            for i, (name, _) in enumerate(sheets)
        )
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">\n'
            "  <sheets>\n"
            f"{sheet_defs}\n"
            "  </sheets>\n"
            "</workbook>",
        )
        rel_defs = "\n".join(
            f'  <Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i + 1}.xml"/>'
            for i in range(len(sheets))
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
            f"{rel_defs}\n"
            "</Relationships>",
        )
        for i, (_, rows_data) in enumerate(sheets):
            row_xmls: list[str] = []
            for r_idx, row_vals in enumerate(rows_data, start=1):
                cells: list[str] = []
                for c_idx, val in enumerate(row_vals):
                    ref = f"{_xlsx_col_name(c_idx)}{r_idx}"
                    if isinstance(val, (int, float)) and not isinstance(val, bool):
                        cells.append(f'<c r="{ref}"><v>{val}</v></c>')
                    else:
                        cells.append(f'<c r="{ref}" t="inlineStr"><is><t>{_clean_xml(val)}</t></is></c>')
                row_xmls.append(f'<row r="{r_idx}">{"".join(cells)}</row>')
            zf.writestr(
                f"xl/worksheets/sheet{i + 1}.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">\n'
                "  <sheetData>\n"
                + "\n".join(row_xmls)
                + "\n  </sheetData>\n"
                "</worksheet>",
            )
    return buf.getvalue()


@app.get("/api/admin/roulette/export.xlsx")
def admin_export_roulette_xlsx(
    session_name: str = "",
    only_targets: bool = False,
    only_pending: bool = False,
    admin: dict = Depends(require_admin),
):
    data = admin_get_roulette(
        session_name=session_name,
        only_targets=only_targets,
        only_pending=only_pending,
        admin=admin,
    )
    logs_rows: list[list[Any]] = [["회차", "닉네임", "아이디", "별풍선개수", "당첨항목", "메모", "완료여부", "기록시각"]]
    for r in data["logs"]:
        logs_rows.append(
            [
                r.get("session_name") or "",
                r.get("donor_nick") or "",
                r.get("donor_id") or "",
                int(r.get("balloon_count") or 0),
                r.get("result_text") or "",
                r.get("memo") or "",
                "완료" if r.get("is_done") else "대기",
                r.get("created_at") or "",
            ]
        )
    totals_rows: list[list[Any]] = [["항목", "남은 수량", "단위", "남은 건수", "완료 건수", "후원자 (닉네임/아이디)"]]
    for t in data["pending_totals"]:
        donors_txt = ", ".join(
            f"{d['donor_nick']}{'(' + d['donor_id'] + ')' if d.get('donor_id') else ''}{'×' + str(d['spins']) if d['spins'] > 1 else ''}"
            for d in (t.get("donors_list") or [])
        )
        totals_rows.append(
            [
                t.get("task_name") or "",
                int(t.get("remaining_amount") or 0),
                t.get("unit") or "번",
                int(t.get("remaining_spins") or 0),
                int(t.get("done_spins") or 0),
                donors_txt,
            ]
        )
    xlsx_bytes = _build_xlsx_bytes([("당첨 기록표", logs_rows), ("총 정리 합계", totals_rows)])
    fname = f"roulette_logs_{datetime.now(timezone(timedelta(hours=9))).strftime('%Y-%m-%d')}.xlsx"
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@app.put("/api/admin/roulette/settings")
def admin_update_roulette_settings(body: RouletteSettingsBody, admin: dict = Depends(require_admin)):
    targets = sorted({int(x) for x in body.target_counts if int(x) >= 1})[:30]
    if not targets:
        raise HTTPException(status_code=400, detail="1개 이상의 별풍선 개수를 입력해 주세요.")
    active_session = clean_text(body.active_session, 40) or "오늘 방송"
    now = utc_now_iso()
    with transaction() as conn:
        for k, v in (
            ("roulette_target_counts", json.dumps(targets)),
            ("roulette_active_session", active_session),
            ("roulette_auto_spin", "1" if body.auto_spin_on_live else "0"),
        ):
            conn.execute(
                """
                INSERT INTO site_settings (key, value, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                """,
                (k, v, now),
            )
    return {"ok": True, "target_counts": targets, "active_session": active_session, "auto_spin_on_live": body.auto_spin_on_live}


def _parse_roulette_wheel_items(lines: list[str], wheel_name: str = "") -> list[dict]:
    items: list[dict] = []
    for raw_line in lines:
        s = raw_line.strip()
        if not s or s.startswith("총 확률") or (wheel_name and s == wheel_name):
            continue
        m = re.match(r"^(.+?)\s+(\d+(?:\.\d+)?)\s*%?$", s)
        if m:
            label = clean_text(m.group(1), 60)
            prob = float(m.group(2))
        else:
            label = clean_text(s, 60)
            prob = 0.0
        if label:
            items.append({"label": label, "prob": prob})
    return items


class RouletteWheelsBulkBody(BaseModel):
    raw_text: str = Field(min_length=1, max_length=20000)


@app.put("/api/admin/roulette/wheels")
def admin_save_roulette_wheel(body: RouletteWheelSaveBody, admin: dict = Depends(require_admin)):
    wheel_name = clean_text(body.wheel_name, 40) or f"{body.balloon_count}개 룰렛"
    items = _parse_roulette_wheel_items(body.raw_items.splitlines(), wheel_name=wheel_name)
    if not items:
        raise HTTPException(status_code=400, detail="최소 1개 이상의 룰렛 항목을 입력해 주세요.")
    now = utc_now_iso()
    with transaction() as conn:
        wheels = _get_roulette_wheels(conn)
        wheels[str(int(body.balloon_count))] = {"name": wheel_name, "items": items}
        conn.execute(
            """
            INSERT INTO site_settings (key, value, updated_at)
            VALUES ('roulette_wheels', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (json.dumps(wheels, ensure_ascii=False), now),
        )
    return {"ok": True, "wheels": wheels}


@app.post("/api/admin/roulette/wheels/bulk")
def admin_bulk_save_roulette_wheels(body: RouletteWheelsBulkBody, admin: dict = Depends(require_admin)):
    parsed_wheels: dict[str, dict] = {}
    cur_cnt: str | None = None
    cur_name = ""
    cur_lines: list[str] = []

    def _flush() -> None:
        if not cur_cnt:
            return
        items = _parse_roulette_wheel_items(cur_lines, wheel_name=cur_name)
        if items:
            parsed_wheels[cur_cnt] = {"name": cur_name or f"{cur_cnt}개 룰렛", "items": items}

    for raw_line in body.raw_text.splitlines():
        s = raw_line.strip()
        if not s or s.startswith("총 확률"):
            continue
        # Header line: e.g. "222 역팬 룰렛", "1222개 냠냠룰렛" (must not end with %)
        hm = re.match(r"^(\d[\d,]*)\s*개?\s*[:\-]?\s+(.+)$", s) if not s.endswith("%") else None
        if hm:
            cnt_val = int(hm.group(1).replace(",", ""))
            name_val = clean_text(hm.group(2), 40)
            if cnt_val >= 1 and name_val:
                _flush()
                cur_cnt = str(cnt_val)
                cur_name = name_val
                cur_lines = []
                continue
        if cur_cnt is not None:
            cur_lines.append(s)
    _flush()

    if not parsed_wheels:
        raise HTTPException(
            status_code=400,
            detail="인식된 룰렛이 없습니다. '222 역팬 룰렛' 아래에 '항목 확률%' 형식으로 입력해 주세요.",
        )

    now = utc_now_iso()
    with transaction() as conn:
        wheels = _get_roulette_wheels(conn)
        wheels.update(parsed_wheels)
        conn.execute(
            """
            INSERT INTO site_settings (key, value, updated_at)
            VALUES ('roulette_wheels', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (json.dumps(wheels, ensure_ascii=False), now),
        )
    return {
        "ok": True,
        "saved_count": len(parsed_wheels),
        "saved_counts": sorted(parsed_wheels.keys(), key=lambda x: int(x)),
        "wheels": wheels,
    }


@app.delete("/api/admin/roulette/wheels/{balloon_count}")
def admin_delete_roulette_wheel(balloon_count: int, admin: dict = Depends(require_admin)):
    key = str(int(balloon_count))
    now = utc_now_iso()
    with transaction() as conn:
        wheels = _get_roulette_wheels(conn)
        if key not in wheels:
            raise HTTPException(status_code=404, detail="해당 개수의 룰렛 판을 찾을 수 없습니다.")
        del wheels[key]
        conn.execute(
            """
            INSERT INTO site_settings (key, value, updated_at)
            VALUES ('roulette_wheels', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (json.dumps(wheels, ensure_ascii=False), now),
        )
    return {"ok": True, "wheels": wheels}


class RouletteTestDonationBody(BaseModel):
    donor_nick: str = Field(default="테스트후원자", min_length=1, max_length=40)
    balloon_count: int = Field(ge=1, le=1000000)
    auto_spin: bool = True
    result_text: str = Field(default="", max_length=80)


@app.post("/api/admin/roulette/test-donation")
def admin_test_roulette_donation(body: RouletteTestDonationBody, admin: dict = Depends(require_admin)):
    import random

    nick = clean_text(body.donor_nick, 40) or "테스트후원자"
    cnt = int(body.balloon_count)
    custom_res = clean_text(body.result_text, 80)
    with transaction() as conn:
        targets, active_session = _get_roulette_settings(conn)
        if cnt not in set(targets):
            return {
                "ok": True,
                "recorded": False,
                "reason": f"{cnt:,}개는 추적 대상 개수({', '.join(map(str, targets))})에 없어 자동 제외되었습니다.",
            }
        wheels = _get_roulette_wheels(conn)
        w_obj = wheels.get(str(cnt))
        if custom_res:
            conn.execute(
                """
                INSERT INTO broadcast_roulette_logs
                (session_name, donor_nick, balloon_count, result_text, memo, is_done, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, 0, ?, ?)
                """,
                (active_session, nick, cnt, custom_res, "후원 테스트 (직접 지정)", admin["id"], utc_now_iso()),
            )
            return {"ok": True, "recorded": True, "donor_nick": nick, "balloon_count": cnt, "result_text": custom_res}

        if body.auto_spin and w_obj and w_obj.get("items"):
            items = w_obj["items"]
            weights = [max(0.0, float(it.get("prob") or 0)) for it in items]
            picked = random.choices(items, weights=weights if sum(weights) > 0 else None, k=1)[0]
            result_text = str(picked.get("label") or "당첨")
            memo = f"{w_obj.get('name', '룰렛')} 테스트"
            conn.execute(
                """
                INSERT INTO broadcast_roulette_logs
                (session_name, donor_nick, balloon_count, result_text, memo, is_done, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, 0, ?, ?)
                """,
                (active_session, nick, cnt, result_text, memo, admin["id"], utc_now_iso()),
            )
            return {"ok": True, "recorded": True, "donor_nick": nick, "balloon_count": cnt, "result_text": result_text}

        # If no exact wheel exists, check if cnt is a multiple of a configured wheel (e.g. 1000개 = 100개 × 10회)
        if body.auto_spin and wheels:
            div_keys = sorted(
                [int(k) for k in wheels.keys() if k.isdigit() and int(k) >= 1 and cnt > int(k) and cnt % int(k) == 0 and (cnt // int(k)) <= 100],
                reverse=True,
            )
            for wk in div_keys:
                sub_w = wheels.get(str(wk))
                if not sub_w or not sub_w.get("items"):
                    continue
                repeat = cnt // wk
                items = sub_w["items"]
                weights = [max(0.0, float(it.get("prob") or 0)) for it in items]
                picked_list = random.choices(items, weights=weights if sum(weights) > 0 else None, k=repeat)
                now_iso = utc_now_iso()
                summary_counts: dict[str, int] = {}
                for picked in picked_list:
                    r_lbl = str(picked.get("label") or "당첨")
                    summary_counts[r_lbl] = summary_counts.get(r_lbl, 0) + 1
                    conn.execute(
                        """
                        INSERT INTO broadcast_roulette_logs
                        (session_name, donor_nick, balloon_count, result_text, memo, is_done, created_by, created_at)
                        VALUES (?, ?, ?, ?, ?, 0, ?, ?)
                        """,
                        (active_session, nick, cnt, r_lbl, f"{sub_w.get('name', '룰렛')} ({wk}개×{repeat}회)", admin["id"], now_iso),
                    )
                summary_txt = ", ".join(f"{k}×{v}" if v > 1 else k for k, v in summary_counts.items())
                return {
                    "ok": True,
                    "recorded": True,
                    "donor_nick": nick,
                    "balloon_count": cnt,
                    "result_text": f"{summary_txt} (총 {repeat}회)",
                }

        conn.execute(
            """
            INSERT INTO broadcast_roulette_logs
            (session_name, donor_nick, balloon_count, result_text, memo, is_done, created_by, created_at)
            VALUES (?, ?, ?, ?, ?, 0, ?, ?)
            """,
            (active_session, nick, cnt, "룰렛 결과 대기중", "후원 테스트", admin["id"], utc_now_iso()),
        )
    return {"ok": True, "recorded": True, "donor_nick": nick, "balloon_count": cnt, "result_text": "룰렛 결과 대기중"}


@app.post("/api/admin/roulette/logs/complete-result")
def admin_complete_roulette_result(body: RouletteCompleteResultBody, admin: dict = Depends(require_admin)):
    res_txt = clean_text(body.result_text, 80)
    if not res_txt:
        raise HTTPException(status_code=400, detail="항목명을 입력해 주세요.")
    target_name, _, _ = _extract_task_unit(res_txt)
    target_key = _normalize_task_key(target_name)
    new_val = 1 if body.is_done else 0
    with transaction() as conn:
        if body.session_name.strip():
            rows = conn.execute(
                "SELECT id, result_text FROM broadcast_roulette_logs WHERE session_name = ?",
                (body.session_name.strip(),),
            ).fetchall()
        else:
            rows = conn.execute("SELECT id, result_text FROM broadcast_roulette_logs").fetchall()
        match_ids = [
            r["id"]
            for r in rows
            if r["result_text"] == res_txt or _normalize_task_key(_extract_task_unit(r["result_text"])[0]) == target_key
        ]
        if match_ids:
            placeholders = ",".join("?" for _ in match_ids)
            conn.execute(
                f"UPDATE broadcast_roulette_logs SET is_done = ? WHERE id IN ({placeholders})",
                [new_val, *match_ids],
            )
    return {"ok": True, "is_done": body.is_done}


@app.post("/api/admin/roulette/logs")
def admin_create_roulette_log(body: RouletteLogCreateBody, admin: dict = Depends(require_admin)):
    nick = clean_text(body.donor_nick, 40)
    res = clean_text(body.result_text, 80)
    memo = clean_text(body.memo, 160)
    if not nick or not res:
        raise HTTPException(status_code=400, detail="후원자 닉네임과 당첨 항목을 입력해 주세요.")
    now = utc_now_iso()
    with transaction() as conn:
        _, active_session = _get_roulette_settings(conn)
        sess = clean_text(body.session_name, 40) or active_session
        cur = conn.execute(
            """
            INSERT INTO broadcast_roulette_logs
            (session_name, donor_nick, balloon_count, result_text, memo, is_done, created_by, created_at)
            VALUES (?, ?, ?, ?, ?, 0, ?, ?)
            RETURNING id
            """,
            (sess, nick, int(body.balloon_count), res, memo, admin["id"], now),
        )
        row = cur.fetchone()
        new_id = row["id"] if row else None
    return {"ok": True, "id": new_id}


@app.post("/api/admin/roulette/logs/bulk")
def admin_bulk_create_roulette_logs(body: RouletteBulkCreateBody, admin: dict = Depends(require_admin)):
    now = utc_now_iso()
    inserted = 0
    updated_pending = 0
    skipped_non_target = 0
    skipped_duplicate = 0
    entries, unparsed = _parse_roulette_bulk(body.raw_text)
    with transaction() as conn:
        targets, active_session = _get_roulette_settings(conn)
        target_set = set(targets)
        wheels = _get_roulette_wheels(conn)
        sess = clean_text(body.session_name, 40) or active_session
        for nick, cnt, res, memo, ts_str in entries:
            if body.filter_to_targets and target_set and cnt not in target_set:
                skipped_non_target += 1
                continue
            if res == "일반 후원":
                det = _get_deterministic_wheel_result(wheels, cnt)
                if det:
                    res, det_memo = det
                    memo = clean_text(f"{memo} · {det_memo}" if memo else det_memo, 160)
            row_ts = now
            if ts_str and re.match(r"^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$", ts_str):
                row_ts = ts_str.replace(" ", "T") + "+09:00"

            # If a pending live-collected row exists for this donor & count, update it instead of duplicating
            if res not in ("룰렛 결과 대기중", "일반 후원"):
                pending_row = conn.execute(
                    """
                    SELECT id FROM broadcast_roulette_logs
                    WHERE session_name = ? AND donor_nick = ? AND balloon_count = ? AND result_text = '룰렛 결과 대기중'
                    ORDER BY id DESC LIMIT 1
                    """,
                    (sess, nick, cnt),
                ).fetchone()
                if pending_row:
                    conn.execute(
                        "UPDATE broadcast_roulette_logs SET result_text = ?, memo = ? WHERE id = ?",
                        (res, memo, pending_row["id"]),
                    )
                    updated_pending += 1
                    continue

            # Skip exact duplicate imports (e.g. re-pasting updated Weflab history)
            dup = conn.execute(
                """
                SELECT id FROM broadcast_roulette_logs
                WHERE session_name = ? AND donor_nick = ? AND balloon_count = ? AND result_text = ? AND created_at = ?
                LIMIT 1
                """,
                (sess, nick, cnt, res, row_ts),
            ).fetchone()
            if dup:
                skipped_duplicate += 1
                continue

            conn.execute(
                """
                INSERT INTO broadcast_roulette_logs
                (session_name, donor_nick, balloon_count, result_text, memo, is_done, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, 0, ?, ?)
                """,
                (sess, nick, cnt, res, memo, admin["id"], row_ts),
            )
            inserted += 1
    return {
        "ok": True,
        "inserted_count": inserted,
        "updated_pending": updated_pending,
        "skipped_duplicate": skipped_duplicate,
        "skipped_non_target": skipped_non_target,
        "unparsed_count": unparsed,
    }


@app.post("/api/admin/roulette/spin-pending")
def admin_spin_pending_roulette_logs(session_name: str = "", admin: dict = Depends(require_admin)):
    spun = 0
    with transaction() as conn:
        wheels = _get_roulette_wheels(conn)
        if session_name.strip():
            pending_rows = conn.execute(
                "SELECT * FROM broadcast_roulette_logs WHERE result_text = '룰렛 결과 대기중' AND session_name = ? ORDER BY id ASC",
                (session_name.strip(),),
            ).fetchall()
        else:
            pending_rows = conn.execute(
                "SELECT * FROM broadcast_roulette_logs WHERE result_text = '룰렛 결과 대기중' ORDER BY id ASC"
            ).fetchall()

        for row in pending_rows:
            cnt = int(row["balloon_count"])
            det = _get_deterministic_wheel_result(wheels, cnt)
            if det:
                res_txt, det_memo = det
                conn.execute(
                    "UPDATE broadcast_roulette_logs SET result_text = ?, memo = ? WHERE id = ?",
                    (res_txt, clean_text(det_memo, 160), row["id"]),
                )
                spun += 1
                continue
            results = _spin_wheel_for_count(wheels, cnt)
            if not results:
                continue
            first_res, first_memo = results[0]
            conn.execute(
                "UPDATE broadcast_roulette_logs SET result_text = ?, memo = ? WHERE id = ?",
                (first_res, clean_text(first_memo, 160), row["id"]),
            )
            for extra_res, extra_memo in results[1:]:
                conn.execute(
                    """
                    INSERT INTO broadcast_roulette_logs
                    (session_name, donor_nick, balloon_count, result_text, memo, is_done, created_by, created_at)
                    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
                    """,
                    (row["session_name"], row["donor_nick"], cnt, extra_res, clean_text(extra_memo, 160), admin["id"], row["created_at"]),
                )
            spun += 1

        rem_row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM broadcast_roulette_logs WHERE result_text = '룰렛 결과 대기중'"
        ).fetchone()
        remaining = int(rem_row["cnt"]) if rem_row else 0
    return {"ok": True, "spun_count": spun, "remaining_pending": remaining}


@app.patch("/api/admin/roulette/logs/{log_id}")
def admin_update_roulette_log(log_id: int, body: RouletteLogUpdateBody, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        row = conn.execute("SELECT id, is_done, result_text, memo FROM broadcast_roulette_logs WHERE id = ?", (log_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="기록을 찾을 수 없습니다.")
        new_done = int(bool(body.is_done)) if body.is_done is not None else int(row["is_done"])
        new_res = clean_text(body.result_text, 80) if body.result_text is not None else row["result_text"]
        new_memo = clean_text(body.memo, 160) if body.memo is not None else row["memo"]
        conn.execute(
            "UPDATE broadcast_roulette_logs SET is_done = ?, result_text = ?, memo = ? WHERE id = ?",
            (new_done, new_res, new_memo, log_id),
        )
    return {"ok": True, "is_done": bool(new_done)}


@app.delete("/api/admin/roulette/logs/{log_id}")
def admin_delete_roulette_log(log_id: int, admin: dict = Depends(require_admin)):
    with transaction() as conn:
        cur = conn.execute("DELETE FROM broadcast_roulette_logs WHERE id = ?", (log_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="기록을 찾을 수 없습니다.")
    return {"ok": True}


@app.delete("/api/admin/roulette/logs")
def admin_clear_roulette_logs(session_name: str = "", admin: dict = Depends(require_admin)):
    with transaction() as conn:
        if session_name.strip():
            conn.execute("DELETE FROM broadcast_roulette_logs WHERE session_name = ?", (session_name.strip(),))
        else:
            conn.execute("DELETE FROM broadcast_roulette_logs")
    return {"ok": True}


@app.get("/")
@app.get("/notice")
@app.get("/board")
@app.get("/signatures")
@app.get("/emoticons")
@app.get("/calendar")
@app.get("/points")
@app.get("/game")
@app.get("/gift")
@app.get("/admin")
def serve_index():
    return FileResponse(str(STATIC_DIR / "index.html"))

import asyncio
import json
import re
import time
import urllib.parse
import urllib.request
from collections import deque
from typing import Callable

import websockets

SOOP_F = "\x0c"
SOOP_ESC = "\x1b\t"

collector_state = {
    "enabled": True,
    "connected": False,
    "channel_id": "leeso0403",
    "status_text": "초기화 중...",
    "messages_seen": 0,
    "points_awarded": 0,
    "recent_logs": deque(maxlen=100),
    "last_updated": 0.0,
}

_collector_task: asyncio.Task | None = None


def _make_packet(cmd: str, body: str) -> bytes:
    body_bytes = body.encode("utf-8")
    header = f"{SOOP_ESC}{cmd}{len(body_bytes):06d}00".encode("ascii")
    return header + body_bytes


def _fetch_live_chat_creds(channel_id: str) -> dict | None:
    # Check station API first so offline state is reported cleanly
    st_req = urllib.request.Request(
        f"https://chapi.sooplive.com/api/{urllib.parse.quote(channel_id)}/station",
        headers={
            "User-Agent": "Mozilla/5.0",
            "Referer": f"https://www.sooplive.com/station/{channel_id}",
            "Origin": "https://www.sooplive.com",
        },
    )
    with urllib.request.urlopen(st_req, timeout=6) as st_resp:
        st_data = json.loads(st_resp.read().decode("utf-8"))
    if not isinstance(st_data.get("broad"), dict) or not st_data["broad"].get("broad_no"):
        return None

    api_url = f"https://live.sooplive.co.kr/afreeca/player_live_api.php?bjid={urllib.parse.quote(channel_id)}"
    form = urllib.parse.urlencode(
        {
            "bid": channel_id,
            "bjid": channel_id,
            "type": "live",
            "player_type": "html5",
            "stream_type": "common",
            "quality": "HD",
            "mode": "landing",
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        api_url,
        data=form,
        headers={
            "User-Agent": "Mozilla/5.0",
            "Referer": f"https://play.sooplive.com/{channel_id}",
            "Content-Type": "application/x-www-form-urlencoded",
        },
    )
    with urllib.request.urlopen(req, timeout=6) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    ch = data.get("CHANNEL") or {}
    chat_no = ch.get("CHATNO")
    ch_domain = ch.get("CHDOMAIN")
    ch_pt = ch.get("CHPT")
    if not (chat_no and ch_domain and ch_pt):
        return None
    return {
        "chat_no": str(chat_no),
        "ch_domain": str(ch_domain).lower(),
        "ch_pt": int(ch_pt),
        "btime": int(ch.get("BTIME") or 0),
    }


def _parse_chat_frame(raw: bytes | str) -> tuple[str, str] | None:
    text = raw.decode("utf-8", errors="ignore") if isinstance(raw, bytes) else raw
    if not text.startswith(SOOP_ESC):
        return None
    cmd = text[2:6]
    if cmd != "0005":  # Chat message opcode
        return None
    # Payload begins after 14-byte header (\x1b\t + 4 cmd + 6 len + 2 flag)
    payload = text[14:]
    parts = payload.split(SOOP_F)
    if len(parts) < 3:
        return None
    message = parts[1].strip()
    sender_raw = parts[2].strip()
    sender_id = re.sub(r"\(\d+\)$", "", sender_raw).lower()
    if not sender_id or not message:
        return None
    return sender_id, message


def _parse_balloon_frame(raw: bytes | str, channel_id: str = "") -> tuple[str, str, int] | None:
    text = raw.decode("utf-8", errors="ignore") if isinstance(raw, bytes) else raw
    if not text.startswith(SOOP_ESC):
        return None
    cmd = text[2:6]
    if cmd != "0018":  # Star Balloon donation opcode
        return None
    payload = text[14:]
    parts = payload.split(SOOP_F)
    if len(parts) < 4:
        return None
    # SOOP 0018 format: \x0c<bj_id>\x0c<sender_id>\x0c<sender_nick>\x0c<count>...
    offset = 1
    if channel_id and len(parts) >= 5 and parts[1].strip().lower() == channel_id.strip().lower():
        offset = 2
    sender_raw = parts[offset].strip()
    sender_id = re.sub(r"\(\d+\)$", "", sender_raw).lower()
    sender_nick = (parts[offset + 1].strip() if len(parts) > offset + 1 else "") or sender_id
    count = 0
    for candidate in parts[offset + 2 : offset + 5]:
        c_str = candidate.strip().replace(",", "")
        if c_str.isdigit():
            val = int(c_str)
            if val >= 1:
                count = val
                break
    if not sender_id or count < 1:
        return None
    return sender_id, sender_nick, count


async def _run_collector_loop(
    on_chat_message: Callable[[str, str], dict],
    on_live_started: Callable[[str, str, int], None] | None = None,
    on_balloon_donation: Callable[[str, str, int], None] | None = None,
) -> None:
    while True:
        channel_id = collector_state["channel_id"]
        if not collector_state["enabled"]:
            collector_state["connected"] = False
            collector_state["status_text"] = "수집기 일시 정지됨"
            await asyncio.sleep(5)
            continue

        try:
            creds = await asyncio.to_thread(_fetch_live_chat_creds, channel_id)
        except Exception as exc:
            collector_state["connected"] = False
            collector_state["status_text"] = f"방송 상태 확인 대기 중 ({type(exc).__name__})"
            await asyncio.sleep(15)
            continue

        if not creds:
            collector_state["connected"] = False
            collector_state["status_text"] = f"방송 오프라인 ({channel_id}) — 방송 시작 시 자동 연결됩니다"
            collector_state["last_updated"] = time.time()
            await asyncio.sleep(20)
            continue

        ws_url = f"wss://{creds['ch_domain']}:{creds['ch_pt'] + 1}/Websocket/{channel_id}"
        try:
            collector_state["status_text"] = f"SOOP 채팅 서버 연결 중 ({channel_id})..."
            async with websockets.connect(ws_url, subprotocols=["chat"], ping_interval=None) as ws:
                # 1. Connect packet
                await ws.send(_make_packet("0001", f"{SOOP_F * 3}16{SOOP_F}"))
                await asyncio.sleep(0.2)
                # 2. Join chat room packet
                await ws.send(_make_packet("0002", f"{SOOP_F}{creds['chat_no']}{SOOP_F * 5}"))

                collector_state["connected"] = True
                collector_state["status_text"] = f"🟢 실시간 채팅 수집 중 ({channel_id})"
                collector_state["last_updated"] = time.time()
                if on_live_started:
                    try:
                        await asyncio.to_thread(
                            on_live_started,
                            channel_id,
                            creds["chat_no"],
                            int(creds.get("btime") or 0),
                        )
                    except Exception:
                        pass

                last_ping = time.monotonic()
                last_live_check = time.monotonic()
                live_check_failures = 0
                while collector_state["enabled"]:
                    now_mono = time.monotonic()
                    if now_mono - last_ping >= 45:
                        await asyncio.wait_for(ws.send(_make_packet("0000", SOOP_F)), timeout=10)
                        last_ping = now_mono

                    if now_mono - last_live_check >= 60:
                        last_live_check = now_mono
                        try:
                            latest_creds = await asyncio.to_thread(_fetch_live_chat_creds, channel_id)
                            live_check_failures = 0
                            if not latest_creds:
                                collector_state["connected"] = False
                                collector_state["status_text"] = f"방송 종료 감지 ({channel_id}) — 대기 중"
                                break
                            if (
                                latest_creds["chat_no"] != creds["chat_no"]
                                or latest_creds["ch_domain"] != creds["ch_domain"]
                            ):
                                collector_state["connected"] = False
                                collector_state["status_text"] = f"새 방송 채팅방 전환 중 ({channel_id})..."
                                break
                        except Exception:
                            live_check_failures += 1
                            if live_check_failures >= 3:
                                collector_state["connected"] = False
                                collector_state["status_text"] = f"방송 상태 재확인 중 ({channel_id})..."
                                break

                    try:
                        frame = await asyncio.wait_for(ws.recv(), timeout=15)
                    except asyncio.TimeoutError:
                        continue

                    balloon = _parse_balloon_frame(frame, channel_id)
                    if balloon:
                        b_id, b_nick, b_cnt = balloon
                        if on_balloon_donation:
                            try:
                                await asyncio.to_thread(on_balloon_donation, b_id, b_nick, b_cnt)
                            except Exception:
                                pass
                        continue

                    parsed = _parse_chat_frame(frame)
                    if not parsed:
                        continue
                    sender_id, message = parsed
                    collector_state["messages_seen"] += 1
                    collector_state["last_updated"] = time.time()

                    res = await asyncio.to_thread(on_chat_message, sender_id, message)
                    if res.get("status") == "awarded":
                        collector_state["points_awarded"] += int(res.get("awarded", 0))
                        collector_state["recent_logs"].appendleft(
                            {
                                "soop_id": sender_id,
                                "text": f"+{res.get('awarded')}P 채팅 적립 ({sender_id})",
                            }
                        )
                    elif res.get("status") == "verified":
                        collector_state["recent_logs"].appendleft(
                            {
                                "soop_id": sender_id,
                                "text": f"✅ 인증완료 · {sender_id}",
                            }
                        )
        except Exception as exc:
            collector_state["connected"] = False
            collector_state["status_text"] = f"연결 재시도 대기 중 ({type(exc).__name__})"
            await asyncio.sleep(10)


def start_collector(
    on_chat_message: Callable[[str, str], dict],
    on_live_started: Callable[[str, str, int], None] | None = None,
    on_balloon_donation: Callable[[str, str, int], None] | None = None,
) -> None:
    global _collector_task
    if _collector_task is None or _collector_task.done():
        _collector_task = asyncio.create_task(
            _run_collector_loop(on_chat_message, on_live_started, on_balloon_donation)
        )


def get_collector_status(soop_id: str | None = None, include_all: bool = False) -> dict:
    target = (soop_id or "").strip().lower()
    if include_all:
        logs = [
            item["text"] if isinstance(item, dict) else str(item)
            for item in collector_state["recent_logs"]
        ][:20]
    elif target:
        logs = [
            item["text"] if isinstance(item, dict) else str(item)
            for item in collector_state["recent_logs"]
            if isinstance(item, dict) and item.get("soop_id") == target
        ][:12]
    else:
        logs = []
    return {
        "enabled": collector_state["enabled"],
        "connected": collector_state["connected"],
        "channel_id": collector_state["channel_id"],
        "status_text": collector_state["status_text"],
        "messages_seen": collector_state["messages_seen"],
        "points_awarded": collector_state["points_awarded"],
        "recent_logs": logs,
    }

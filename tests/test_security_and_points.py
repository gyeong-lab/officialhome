import http.cookiejar
import json
import os
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

import uvicorn

# Use an isolated temporary SQLite database for testing
_tmp_dir = tempfile.TemporaryDirectory()
os.environ["APP_DB_PATH"] = str(Path(_tmp_dir.name) / "test_site.db")

from app.main import app  # noqa: E402
from app.security import compute_soop_signature, rate_limiter  # noqa: E402


class ApiClient:
    def __init__(self, base_url: str) -> None:
        self.base_url = base_url
        self.cj = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cj))
        self.csrf_token: str | None = None

    def request(
        self,
        method: str,
        path: str,
        body: dict | None = None,
        headers: dict | None = None,
        include_csrf: bool = True,
    ) -> tuple[int, dict]:
        req_headers = dict(headers or {})
        raw = None
        if body is not None:
            raw = json.dumps(body).encode("utf-8")
            req_headers["Content-Type"] = "application/json"
        if include_csrf and self.csrf_token and method in ("POST", "PUT", "PATCH", "DELETE"):
            req_headers["X-CSRF-Token"] = self.csrf_token

        req = urllib.request.Request(
            f"{self.base_url}{path}",
            data=raw,
            headers=req_headers,
            method=method,
        )
        try:
            with self.opener.open(req) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode("utf-8"))


class SecurityAndPointsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        config = uvicorn.Config(app, host="127.0.0.1", port=18765, log_level="warning")
        cls.server = uvicorn.Server(config)
        cls.thread = threading.Thread(target=cls.server.run, daemon=True)
        cls.thread.start()
        for _ in range(40):
            try:
                urllib.request.urlopen("http://127.0.0.1:18765/api/stream/status", timeout=1)
                break
            except Exception:
                time.sleep(0.1)
        cls.base_url = "http://127.0.0.1:18765"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.should_exit = True
        cls.thread.join(timeout=3)
        _tmp_dir.cleanup()

    def setUp(self) -> None:
        rate_limiter.reset()

    def test_01_register_login_csrf_and_rbac(self) -> None:
        fan = ApiClient(self.base_url)
        status, data = fan.request(
            "POST",
            "/api/auth/register",
            {"username": "testfan1", "nickname": "테스트팬", "password": "Password!123"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(data["user"]["points"], 2000)
        fan.csrf_token = data["csrf_token"]

        # Missing CSRF header must be blocked with 403
        status_no_csrf, _ = fan.request(
            "POST",
            "/api/points/attendance",
            include_csrf=False,
        )
        self.assertEqual(status_no_csrf, 403)

        # Normal user cannot post to notice tab (403)
        status_notice, _ = fan.request(
            "POST",
            "/api/posts",
            {"tab": "notice", "title": "가짜 공지", "content": "테스트"},
        )
        self.assertEqual(status_notice, 403)

        # Attendance works once, then rejects duplicate on same day (409)
        s1, d1 = fan.request("POST", "/api/points/attendance")
        self.assertEqual(s1, 200)
        self.assertEqual(d1["balance"], 2100)

        s2, _ = fan.request("POST", "/api/points/attendance")
        self.assertEqual(s2, 409)

    def test_02_soop_verification_and_chat_points(self) -> None:
        fan = ApiClient(self.base_url)
        status, data = fan.request(
            "POST",
            "/api/auth/login",
            {"username": "testfan1", "password": "Password!123"},
        )
        self.assertEqual(status, 200)
        fan.csrf_token = data["csrf_token"]

        # Request SOOP link verification code
        s_req, d_req = fan.request("POST", "/api/soop/link/request", {"soop_id": "my_soop_99"})
        self.assertEqual(s_req, 200)
        code = d_req["soop_verify_code"]
        self.assertTrue(code.startswith("PINK-"))

        # External collector sends HMAC-signed verification chat message
        verify_payload = {"soop_id": "my_soop_99", "message": f"!인증 {code}"}
        raw_verify = json.dumps(verify_payload).encode("utf-8")
        sig = compute_soop_signature(raw_verify)

        collector = ApiClient(self.base_url)
        # Invalid signature should fail (401 since no session)
        bad_s, _ = collector.request(
            "POST",
            "/api/integrations/soop/chat-events",
            verify_payload,
            headers={"X-Soop-Signature": "deadbeef"},
            include_csrf=False,
        )
        self.assertEqual(bad_s, 401)

        # Valid HMAC signature verifies the account
        ok_s, ok_d = collector.request(
            "POST",
            "/api/integrations/soop/chat-events",
            verify_payload,
            headers={"X-Soop-Signature": sig},
            include_csrf=False,
        )
        self.assertEqual(ok_s, 200)
        self.assertEqual(ok_d["status"], "verified")

        # Now chat event awards +5P, and immediate second message hits cooldown
        chat_payload = {"soop_id": "my_soop_99", "message": "방송 재밌어요!", "event_id": "evt-1"}
        chat_sig = compute_soop_signature(json.dumps(chat_payload).encode("utf-8"))
        c1_s, c1_d = collector.request(
            "POST",
            "/api/integrations/soop/chat-events",
            chat_payload,
            headers={"X-Soop-Signature": chat_sig},
            include_csrf=False,
        )
        self.assertEqual(c1_s, 200)
        self.assertEqual(c1_d["status"], "awarded")
        self.assertEqual(c1_d["balance"], 2105)

        chat_payload2 = {"soop_id": "my_soop_99", "message": "연속 채팅 테스트!", "event_id": "evt-2"}
        chat_sig2 = compute_soop_signature(json.dumps(chat_payload2).encode("utf-8"))
        c2_s, c2_d = collector.request(
            "POST",
            "/api/integrations/soop/chat-events",
            chat_payload2,
            headers={"X-Soop-Signature": chat_sig2},
            include_csrf=False,
        )
        self.assertEqual(c2_s, 200)
        self.assertEqual(c2_d["status"], "awarded")
        self.assertEqual(c2_d["balance"], 2110)

        # Normal fan cannot forge chat-events without HMAC signature
        forge_s, _ = fan.request(
            "POST",
            "/api/integrations/soop/chat-events",
            {"soop_id": "my_soop_99", "message": "forged"},
        )
        self.assertEqual(forge_s, 403)

        # Admin can directly assign a SOOP ID to a non-verified fan and chat points immediately work
        fan2 = ApiClient(self.base_url)
        s_r2, d_r2 = fan2.request(
            "POST",
            "/api/auth/register",
            {"username": "fan_nolink", "nickname": "미연동팬", "password": "Password!123"},
        )
        self.assertEqual(s_r2, 200)
        fan2_id = d_r2["user"]["id"]

        mgr = ApiClient(self.base_url)
        s_ml, d_ml = mgr.request("POST", "/api/auth/login", {"username": "manager", "password": "Manager!1234"})
        self.assertEqual(s_ml, 200)
        mgr.csrf_token = d_ml["csrf_token"]

        s_link, d_link = mgr.request(
            "POST",
            f"/api/admin/users/{fan2_id}/soop-link",
            {"soop_id": "direct_soop_77"},
        )
        self.assertEqual(s_link, 200)
        self.assertTrue(d_link["soop_verified"])
        self.assertEqual(d_link["soop_id"], "direct_soop_77")

        # Regular user still sees soop_verified=False (hidden silent link), while admin sees it
        s_me2, d_me2 = fan2.request("GET", "/api/auth/me")
        self.assertEqual(s_me2, 200)
        self.assertFalse(d_me2["user"]["soop_verified"])
        self.assertIsNone(d_me2["user"]["soop_id"])

        s_adm_u, d_adm_u = mgr.request("GET", "/api/admin/users")
        self.assertEqual(s_adm_u, 200)
        fan2_adm = next(u for u in d_adm_u["users"] if u["id"] == fan2_id)
        self.assertEqual(fan2_adm["soop_id"], "direct_soop_77")
        self.assertEqual(fan2_adm["soop_verified"], 1)

        chat_p3 = {"soop_id": "direct_soop_77", "message": "관리자 지정 연동 채팅!", "event_id": "evt-direct-1"}
        chat_sig3 = compute_soop_signature(json.dumps(chat_p3).encode("utf-8"))
        c3_s, c3_d = collector.request(
            "POST",
            "/api/integrations/soop/chat-events",
            chat_p3,
            headers={"X-Soop-Signature": chat_sig3},
            include_csrf=False,
        )
        self.assertEqual(c3_s, 200)
        self.assertEqual(c3_d["status"], "awarded")
        self.assertEqual(c3_d["balance"], 2005)

    def test_03_staff_and_admin_can_edit_delete_all_normal_fan_blocked(self) -> None:
        fan = ApiClient(self.base_url)
        _, fan_data = fan.request(
            "POST",
            "/api/auth/login",
            {"username": "testfan1", "password": "Password!123"},
        )
        fan.csrf_token = fan_data["csrf_token"]

        # Fan creates a post & comment
        s_p, d_p = fan.request("POST", "/api/posts", {"tab": "free", "title": "팬글", "content": "내용"})
        self.assertEqual(s_p, 200)
        post_id = d_p["id"]
        s_c, d_c = fan.request("POST", f"/api/posts/{post_id}/comments", {"content": "팬댓글"})
        self.assertEqual(s_c, 200)
        comment_id = d_c["id"]

        # Normal fan cannot edit or delete ANY section (even their own post/comment)
        self.assertEqual(
            fan.request("PUT", f"/api/posts/{post_id}", {"tab": "free", "title": "수정", "content": "수정"})[0],
            403,
        )
        self.assertEqual(fan.request("DELETE", f"/api/posts/{post_id}")[0], 403)
        self.assertEqual(fan.request("PUT", f"/api/comments/{comment_id}", {"content": "수정"})[0], 403)
        self.assertEqual(fan.request("DELETE", f"/api/comments/{comment_id}")[0], 403)
        self.assertEqual(
            fan.request("PUT", "/api/signatures/1", {"title": "x", "balloon_count": 10, "category": "귀여움", "description": "d"})[0],
            403,
        )
        self.assertEqual(
            fan.request("PUT", "/api/calendar/1", {"title": "x", "event_date": "2026-11-20", "start_time": "20:00", "category": "live"})[0],
            403,
        )
        self.assertEqual(
            fan.request("PUT", "/api/shop/items/1", {"name": "x", "description": "d", "cost": 10, "stock": 1})[0],
            403,
        )

        # Manager (staff) CANNOT edit another user's post/comment, but CAN delete them
        mgr = ApiClient(self.base_url)
        s_m, d_m = mgr.request("POST", "/api/auth/login", {"username": "manager", "password": "Manager!1234"})
        self.assertEqual(s_m, 200)
        mgr.csrf_token = d_m["csrf_token"]

        self.assertEqual(
            mgr.request("PUT", f"/api/posts/{post_id}", {"tab": "free", "title": "매니저수정", "content": "수정됨"})[0],
            403,
        )
        self.assertEqual(mgr.request("PUT", f"/api/comments/{comment_id}", {"content": "매니저댓글수정"})[0], 403)
        self.assertEqual(mgr.request("DELETE", f"/api/comments/{comment_id}")[0], 200)
        self.assertEqual(mgr.request("DELETE", f"/api/posts/{post_id}")[0], 200)
        self.assertEqual(
            mgr.request("PUT", "/api/signatures/1", {"title": "수정시그", "balloon_count": 33, "category": "귀여움", "description": "d"})[0],
            200,
        )
        s_cal, d_cal = mgr.request(
            "POST",
            "/api/calendar",
            {"title": "테스트일정", "event_date": "2026-11-20", "start_time": "20:00", "category": "live"},
        )
        self.assertEqual(s_cal, 200)
        cal_id = d_cal["id"]
        self.assertEqual(
            mgr.request("PUT", f"/api/calendar/{cal_id}", {"title": "수정일정", "event_date": "2026-11-20", "start_time": "21:00", "category": "live"})[0],
            200,
        )
        self.assertEqual(mgr.request("DELETE", f"/api/calendar/{cal_id}")[0], 200)
        s_shop, d_shop = mgr.request(
            "POST",
            "/api/shop/items",
            {"name": "테스트상품", "description": "d", "cost": 500, "stock": 10},
        )
        self.assertEqual(s_shop, 200)
        shop_id = d_shop["id"]
        self.assertEqual(
            mgr.request("PUT", f"/api/shop/items/{shop_id}", {"name": "수정상품", "description": "d", "cost": 500, "stock": 10})[0],
            200,
        )
        self.assertEqual(mgr.request("DELETE", f"/api/shop/items/{shop_id}")[0], 200)

    def test_04_anonymous_author_visibility_and_ban_blacklist(self) -> None:
        fan = ApiClient(self.base_url)
        _, fan_data = fan.request(
            "POST",
            "/api/auth/login",
            {"username": "testfan1", "password": "Password!123"},
        )
        fan.csrf_token = fan_data["csrf_token"]
        fan_id = fan_data["user"]["id"]

        # Fan creates an anonymous post
        s_p, d_p = fan.request(
            "POST",
            "/api/posts",
            {"tab": "free", "title": "익명글테스트", "content": "비밀내용", "is_anonymous": True},
        )
        self.assertEqual(s_p, 200)
        anon_post_id = d_p["id"]

        # Normal fan sees only "익명"
        _, fan_view = fan.request("GET", f"/api/posts/{anon_post_id}")
        self.assertEqual(fan_view["post"]["author_nickname"], "익명")

        # Manager sees real author info on anonymous post
        mgr = ApiClient(self.base_url)
        _, mgr_data = mgr.request("POST", "/api/auth/login", {"username": "manager", "password": "Manager!1234"})
        mgr.csrf_token = mgr_data["csrf_token"]
        _, mgr_view = mgr.request("GET", f"/api/posts/{anon_post_id}")
        self.assertIn("testfan1", mgr_view["post"]["author_nickname"])

        # Manager blacklists fan -> fan's active session is immediately invalidated & login returns 403
        s_ban, _ = mgr.request(
            "POST",
            f"/api/admin/users/{fan_id}/ban",
            {"mode": "black", "reason": "악성 도배"},
        )
        self.assertEqual(s_ban, 200)

        s_post_after, _ = fan.request("POST", "/api/points/attendance")
        self.assertEqual(s_post_after, 401)

        s_login_banned, _ = fan.request(
            "POST",
            "/api/auth/login",
            {"username": "testfan1", "password": "Password!123"},
        )
        self.assertEqual(s_login_banned, 403)

    def test_suika_game_points_and_anticheat(self) -> None:
        from app.database import get_connection

        player = ApiClient(self.base_url)
        s_reg, reg_data = player.request(
            "POST",
            "/api/auth/register",
            {"username": "suikafan", "nickname": "수박유저", "password": "Password!123"},
        )
        self.assertEqual(s_reg, 200)
        player.csrf_token = reg_data["csrf_token"]
        self.assertEqual(reg_data["user"]["points"], 2000)

        # Invalid stake is rejected
        s_bad_stake, _ = player.request("POST", "/api/games/suika/start", {"stake": 250})
        self.assertEqual(s_bad_stake, 400)

        # Start 100P challenge -> balance becomes 1900
        s_start, start_data = player.request("POST", "/api/games/suika/start", {"stake": 100})
        self.assertEqual(s_start, 200)
        self.assertEqual(start_data["points"], 1900)
        run_id = start_data["run_id"]

        # Instant high score (<4s elapsed) is blocked by anti-cheat
        s_cheat, _ = player.request(
            "POST",
            "/api/games/suika/finish",
            {"run_id": run_id, "score": 1500, "max_tier": 6, "merges_count": 20, "duration_sec": 25},
        )
        self.assertEqual(s_cheat, 400)

        # Simulate realistic 20s elapsed run in DB, then finish with 1,200 points -> 180P reward (2080P total)
        conn = get_connection()
        try:
            conn.execute(
                "UPDATE suika_runs SET created_at = '2026-01-01T00:00:00+00:00' WHERE id = ?",
                (run_id,),
            )
            conn.commit()
        finally:
            conn.close()

        s_win, win_data = player.request(
            "POST",
            "/api/games/suika/finish",
            {"run_id": run_id, "score": 1200, "max_tier": 7, "merges_count": 32, "duration_sec": 25},
        )
        self.assertEqual(s_win, 200)
        # 1st reward: 500P base (0% cut) -> 1900 + 500 = 2400
        self.assertEqual(win_data["reward"], 500)
        self.assertEqual(win_data["cut_percent"], 0)
        self.assertEqual(win_data["points"], 2400)

        # Double settlement on the same run is rejected
        s_dup, _ = player.request(
            "POST",
            "/api/games/suika/finish",
            {"run_id": run_id, "score": 1200, "max_tier": 7, "merges_count": 32, "duration_sec": 25},
        )
        self.assertEqual(s_dup, 409)

        # Verify diminishing rewards: 2nd (-50%), 3rd (-70%), 4th (-90%)
        for expected_score, expected_cut, expected_reward in [
            (2200, 50, 750),    # 1500 * 0.5 = 750
            (5100, 70, 1500),   # 5000 * 0.3 = 1500
            (1100, 90, 50),     # 500 * 0.1 = 50
        ]:
            s_s, d_s = player.request("POST", "/api/games/suika/start", {"stake": 100})
            self.assertEqual(s_s, 200)
            rid = d_s["run_id"]
            conn = get_connection()
            try:
                conn.execute("UPDATE suika_runs SET created_at = '2026-01-01T00:00:00+00:00' WHERE id = ?", (rid,))
                conn.commit()
            finally:
                conn.close()
            s_f, d_f = player.request(
                "POST",
                "/api/games/suika/finish",
                {"run_id": rid, "score": expected_score, "max_tier": 8, "merges_count": 40, "duration_sec": 30},
            )
            self.assertEqual(s_f, 200)
            self.assertEqual(d_f["cut_percent"], expected_cut)
            self.assertEqual(d_f["reward"], expected_reward)

        # Leaderboard reflects the highest finished run (5100)
        s_lb, lb_data = player.request("GET", "/api/games/suika/leaderboard")
        self.assertEqual(s_lb, 200)
        self.assertTrue(any(r["nickname"] == "수박유저" and r["best_score"] == 5100 for r in lb_data["leaderboard"]))

    def test_omok_game_points_and_anticheat(self) -> None:
        from app.database import get_connection

        player = ApiClient(self.base_url)
        s_reg, reg_data = player.request(
            "POST",
            "/api/auth/register",
            {"username": "omokfan", "nickname": "오목고수", "password": "Password!123"},
        )
        self.assertEqual(s_reg, 200)
        player.csrf_token = reg_data["csrf_token"]
        self.assertEqual(reg_data["user"]["points"], 2000)

        # Start hard AI match (500P stake -> 1500P)
        s_start, start_data = player.request("POST", "/api/games/omok/start", {"difficulty": "hard"})
        self.assertEqual(s_start, 200)
        self.assertEqual(start_data["stake"], 500)
        self.assertEqual(start_data["points"], 1500)
        run_id = start_data["run_id"]

        # Instant win (<3s or <9 moves) is blocked
        s_cheat, _ = player.request(
            "POST",
            "/api/games/omok/finish",
            {"run_id": run_id, "result": "win", "moves_count": 5, "duration_sec": 1},
        )
        self.assertEqual(s_cheat, 400)

        # Realistic elapsed time -> hard win awards 1500P (1500 + 1500 = 3000P)
        conn = get_connection()
        try:
            conn.execute("UPDATE omok_runs SET created_at = '2026-01-01T00:00:00+00:00' WHERE id = ?", (run_id,))
            conn.commit()
        finally:
            conn.close()

        s_win, win_data = player.request(
            "POST",
            "/api/games/omok/finish",
            {"run_id": run_id, "result": "win", "moves_count": 19, "duration_sec": 25},
        )
        self.assertEqual(s_win, 200)
        self.assertEqual(win_data["reward"], 1500)
        self.assertEqual(win_data["points"], 3000)

        # Double settlement is rejected
        s_dup, _ = player.request(
            "POST",
            "/api/games/omok/finish",
            {"run_id": run_id, "result": "win", "moves_count": 19, "duration_sec": 25},
        )
        self.assertEqual(s_dup, 409)

        # Leaderboard reflects 1 win
        s_lb, lb_data = player.request("GET", "/api/games/omok/leaderboard")
        self.assertEqual(s_lb, 200)
        self.assertTrue(any(r["nickname"] == "오목고수" and r["wins"] == 1 for r in lb_data["leaderboard"]))

    def test_omok_pvp_rooms_and_settlement(self) -> None:
        host = ApiClient(self.base_url)
        _, h_reg = host.request(
            "POST",
            "/api/auth/register",
            {"username": "pvphost", "nickname": "흑돌방장", "password": "Password!123"},
        )
        host.csrf_token = h_reg["csrf_token"]
        host_id = h_reg["user"]["id"]

        guest = ApiClient(self.base_url)
        _, g_reg = guest.request(
            "POST",
            "/api/auth/register",
            {"username": "pvpguest", "nickname": "백돌도전자", "password": "Password!123"},
        )
        guest.csrf_token = g_reg["csrf_token"]

        # Create and cancel a waiting 1000P room -> full refund
        s_c1, r1 = host.request("POST", "/api/games/omok/rooms", {"stake": 1000})
        self.assertEqual(s_c1, 200)
        self.assertEqual(r1["my_points"], 1000)
        s_can, can_data = host.request("POST", f"/api/games/omok/rooms/{r1['id']}/cancel")
        self.assertEqual(s_can, 200)
        self.assertEqual(can_data["points"], 2000)

        # Create 1000P room and guest joins -> both at 1000P
        s_c2, r2 = host.request("POST", "/api/games/omok/rooms", {"stake": 1000})
        self.assertEqual(s_c2, 200)
        rid = r2["id"]
        s_join, j_data = guest.request("POST", f"/api/games/omok/rooms/{rid}/join")
        self.assertEqual(s_join, 200)
        self.assertEqual(j_data["status"], "playing")
        self.assertEqual(j_data["my_points"], 1000)

        # Guest cannot move on turn 1 (host's turn)
        s_oob, _ = guest.request("POST", f"/api/games/omok/rooms/{rid}/move", {"r": 7, "c": 7})
        self.assertEqual(s_oob, 400)

        # Play alternating moves: host builds (7,3..7) -> wins on 5th move!
        for c in range(3, 7):
            s_hm, _ = host.request("POST", f"/api/games/omok/rooms/{rid}/move", {"r": 7, "c": c})
            self.assertEqual(s_hm, 200)
            s_gm, _ = guest.request("POST", f"/api/games/omok/rooms/{rid}/move", {"r": 8, "c": c})
            self.assertEqual(s_gm, 200)

        # Winning move by host
        s_win, w_data = host.request("POST", f"/api/games/omok/rooms/{rid}/move", {"r": 7, "c": 7})
        self.assertEqual(s_win, 200)
        self.assertEqual(w_data["status"], "finished")
        self.assertEqual(w_data["end_reason"], "five")
        self.assertEqual(w_data["winner_user_id"], host_id)
        self.assertEqual(w_data["my_points"], 3000)

        # PvP lobby leaderboard reflects host's win
        s_rooms, rooms_data = host.request("GET", "/api/games/omok/rooms")
        self.assertEqual(s_rooms, 200)
        self.assertTrue(any(r["nickname"] == "흑돌방장" and r["wins"] == 1 for r in rooms_data["leaderboard"]))

    def test_profile_ticket_and_enhance(self) -> None:
        player = ApiClient(self.base_url)
        _, reg = player.request(
            "POST",
            "/api/auth/register",
            {"username": "enhancer", "nickname": "강화도전자", "password": "Password!123"},
        )
        player.csrf_token = reg["csrf_token"]
        self.assertEqual(reg["user"]["profile_level"], 0)
        self.assertEqual(reg["user"]["profile_tickets"], 0)

        # Cannot enhance without a ticket
        s_no, _ = player.request("POST", "/api/profile/enhance")
        self.assertEqual(s_no, 400)

        # Find profile enhance ticket in shop (1000P each) and buy quantity=2 (2000P total)
        s_shop, shop_data = player.request("GET", "/api/shop/items")
        self.assertEqual(s_shop, 200)
        ticket_item = next((it for it in shop_data["items"] if "프로필 강화권" in it["name"]), None)
        self.assertIsNotNone(ticket_item)
        self.assertEqual(ticket_item["cost"], 1000)

        s_buy, buy_data = player.request("POST", "/api/shop/redeem", {"item_id": ticket_item["id"], "quantity": 2, "note": ""})
        self.assertEqual(s_buy, 200)
        self.assertTrue(buy_data["is_profile_ticket"])
        self.assertEqual(buy_data["profile_tickets"], 2)
        self.assertEqual(buy_data["balance"], 0)

        # Use 1 ticket to attempt Lv.0 -> Lv.1 (60% rate)
        s_enh, enh_data = player.request("POST", "/api/profile/enhance")
        self.assertEqual(s_enh, 200)
        self.assertEqual(enh_data["old_level"], 0)
        self.assertEqual(enh_data["rate_percent"], 60)
        self.assertEqual(enh_data["profile_tickets"], 1)
        self.assertIn(enh_data["new_level"], (0, 1))

        # Normal post exposes author_profile_level; anonymous post masks it to 0
        s_p1, p1 = player.request("POST", "/api/posts", {"tab": "free", "title": "일반글", "content": "내용"})
        self.assertEqual(s_p1, 200)
        s_p2, p2 = player.request("POST", "/api/posts", {"tab": "free", "title": "익명글", "content": "내용", "is_anonymous": True})
        self.assertEqual(s_p2, 200)

        _, list_data = player.request("GET", "/api/posts?tab=free")
        p1_row = next(p for p in list_data["posts"] if p["id"] == p1["id"])
        p2_row = next(p for p in list_data["posts"] if p["id"] == p2["id"])
        self.assertEqual(p1_row["author_profile_level"], enh_data["new_level"])
        self.assertIsNone(p2_row["author_profile_level"])

    def test_admin_broadcast_roulette_tracker(self) -> None:
        # Normal fan is blocked (403)
        fan = ApiClient(self.base_url)
        s_r, d_r = fan.request("POST", "/api/auth/register", {"username": "rlfan", "nickname": "룰렛팬", "password": "Password!123"})
        self.assertEqual(s_r, 200)
        fan.csrf_token = d_r["csrf_token"]
        self.assertEqual(fan.request("GET", "/api/admin/roulette")[0], 403)

        # Staff/admin can configure target counts and bulk-parse only target counts
        mgr = ApiClient(self.base_url)
        s_m, d_m = mgr.request("POST", "/api/auth/login", {"username": "manager", "password": "Manager!1234"})
        self.assertEqual(s_m, 200)
        mgr.csrf_token = d_m["csrf_token"]

        s_cfg, _ = mgr.request("PUT", "/api/admin/roulette/settings", {"target_counts": [33, 100], "active_session": "오늘 방송"})
        self.assertEqual(s_cfg, 200)

        s_bulk, d_bulk = mgr.request(
            "POST",
            "/api/admin/roulette/logs/bulk",
            {
                "raw_text": "핑크단1호 | 33개 | 방셀\n아무개 10개 꽝\n홍길동 100개 노래 1곡",
                "filter_to_targets": True,
            },
        )
        self.assertEqual(s_bulk, 200)
        self.assertEqual(d_bulk["inserted_count"], 2)
        self.assertEqual(d_bulk["skipped_non_target"], 1)

        s_get, d_get = mgr.request("GET", "/api/admin/roulette?only_targets=true")
        self.assertEqual(s_get, 200)
        self.assertEqual(len(d_get["logs"]), 2)
        self.assertEqual(len(d_get["by_count"]), 2)

        log_id = d_get["logs"][0]["id"]
        s_patch, d_patch = mgr.request("PATCH", f"/api/admin/roulette/logs/{log_id}", {"is_done": True})
        self.assertEqual(s_patch, 200)
        self.assertTrue(d_patch["is_done"])

        # Verify pending_totals math (e.g. 2x "런지 3회" -> remaining 6회, then complete-result -> 0)
        for _ in range(2):
            self.assertEqual(
                mgr.request("POST", "/api/admin/roulette/logs", {"donor_nick": "팬A", "balloon_count": 100, "result_text": "런지 3회"})[0],
                200,
            )
        s_g2, d_g2 = mgr.request("GET", "/api/admin/roulette?only_targets=true")
        self.assertEqual(s_g2, 200)
        lunge = next(t for t in d_g2["pending_totals"] if t["task_name"] == "런지")
        self.assertEqual(lunge["remaining_amount"], 6)
        self.assertEqual(lunge["unit"], "회")

        s_comp, _ = mgr.request("POST", "/api/admin/roulette/logs/complete-result", {"result_text": "런지 3회", "is_done": True})
        self.assertEqual(s_comp, 200)
        s_g3, d_g3 = mgr.request("GET", "/api/admin/roulette?only_targets=true")
        self.assertEqual(s_g3, 200)
        lunge3 = next(t for t in d_g3["pending_totals"] if t["task_name"] == "런지")
        self.assertEqual(lunge3["remaining_amount"], 0)

        # Verify Weflab multi-line paste parsing (with roulette %, subscription skip, and numeric-like nick)
        weflab_sample = """별풍선

2026-12-04 02:32:52

당근맛그라탕
(carotti)

370개

ㅎㅇ

(0.6%) 2997

구독

2026-12-04 01:57:47

MK저격러
(gudcks0423)

1개월

별풍선

2026-12-03 02:57:25

블리BB
(zzanggh)

130개

삼천개는 맞추장

(22%) 먹어+1

별풍선

2026-12-01 23:31:09

1,000,000개.
(tnseks8577)

1개

왤캐이뻐양
"""
        s_wf, d_wf = mgr.request(
            "POST",
            "/api/admin/roulette/logs/bulk",
            {"raw_text": weflab_sample, "filter_to_targets": False},
        )
        self.assertEqual(s_wf, 200)
        self.assertEqual(d_wf["inserted_count"], 3)
        self.assertEqual(d_wf["unparsed_count"], 0)

        # Verify tab-separated table row with leading timestamp column parses cleanly
        tab_row = "12-16 03:54\t조정간단발℃\t370개\t1068\t@1234gung · 1층 기다리는 동안 증명해라 이체온"
        s_tab, d_tab = mgr.request(
            "POST",
            "/api/admin/roulette/logs/bulk",
            {"raw_text": tab_row, "filter_to_targets": False},
        )
        self.assertEqual(s_tab, 200)
        self.assertEqual(d_tab["inserted_count"], 1)
        s_chk, d_chk = mgr.request("GET", "/api/admin/roulette?only_targets=false")
        self.assertEqual(s_chk, 200)
        latest = d_chk["logs"][0]
        self.assertEqual(latest["donor_nick"], "조정간단발℃")
        self.assertEqual(latest["balloon_count"], 370)
        self.assertEqual(latest["result_text"], "1068")

        # Verify test-donation endpoint (target count + auto spin vs non-target skip)
        s_td1, d_td1 = mgr.request(
            "POST",
            "/api/admin/roulette/test-donation",
            {"donor_nick": "테스트팬", "balloon_count": 100, "auto_spin": True},
        )
        self.assertEqual(s_td1, 200)
        self.assertTrue(d_td1["recorded"])
        self.assertTrue(bool(d_td1["result_text"]))

        s_td2, d_td2 = mgr.request(
            "POST",
            "/api/admin/roulette/test-donation",
            {"donor_nick": "테스트팬", "balloon_count": 77, "auto_spin": True},
        )
        self.assertEqual(s_td2, 200)
        self.assertFalse(d_td2["recorded"])

        s_td3, d_td3 = mgr.request(
            "POST",
            "/api/admin/roulette/test-donation",
            {"donor_nick": "테스트팬", "balloon_count": 100, "auto_spin": True, "result_text": "런지 3회"},
        )
        self.assertEqual(s_td3, 200)
        self.assertTrue(d_td3["recorded"])
        self.assertEqual(d_td3["result_text"], "런지 3회")

        # Verify "X 10" multiplier across different wheels merges and sums cleanly
        s_pre, d_pre = mgr.request("GET", "/api/admin/roulette?only_targets=true")
        self.assertEqual(s_pre, 200)
        pre_squat = next((t["remaining_amount"] for t in d_pre["pending_totals"] if t["task_name"] == "스쿼트"), 0)
        self.assertEqual(
            mgr.request("POST", "/api/admin/roulette/logs", {"donor_nick": "팬X", "balloon_count": 100, "result_text": "스쿼트 3회"})[0],
            200,
        )
        self.assertEqual(
            mgr.request("POST", "/api/admin/roulette/logs", {"donor_nick": "팬Y", "balloon_count": 33, "result_text": "스쿼트 X 10"})[0],
            200,
        )
        s_mul, d_mul = mgr.request("GET", "/api/admin/roulette?only_targets=true")
        self.assertEqual(s_mul, 200)
        squat = next(t for t in d_mul["pending_totals"] if t["task_name"] == "스쿼트")
        self.assertEqual(squat["remaining_amount"], pre_squat + 13)
        self.assertEqual(squat["unit"], "회")

        # Verify spacing variants ("팔벌려뛰기 3회" + 10x "팔 벌려뛰기 3회" -> +33회)
        s_pre_jj, d_pre_jj = mgr.request("GET", "/api/admin/roulette?only_targets=true")
        self.assertEqual(s_pre_jj, 200)
        pre_jj = next((t["remaining_amount"] for t in d_pre_jj["pending_totals"] if "팔" in t["task_name"]), 0)
        self.assertEqual(
            mgr.request("POST", "/api/admin/roulette/logs", {"donor_nick": "팬1", "balloon_count": 100, "result_text": "팔벌려뛰기 3회"})[0],
            200,
        )
        self.assertEqual(
            mgr.request("POST", "/api/admin/roulette/logs", {"donor_nick": "팬2", "balloon_count": 100, "result_text": "팔 벌려뛰기 3회 X 10"})[0],
            200,
        )
        s_jj, d_jj = mgr.request("GET", "/api/admin/roulette?only_targets=true")
        self.assertEqual(s_jj, 200)
        jj = next(t for t in d_jj["pending_totals"] if "팔" in t["task_name"])
        self.assertEqual(jj["remaining_amount"], pre_jj + 33)
        self.assertEqual(jj["unit"], "회")

        # Verify wheel add & delete
        s_wa, d_wa = mgr.request(
            "PUT",
            "/api/admin/roulette/wheels",
            {"balloon_count": 50, "wheel_name": "테스트50룰렛", "raw_items": "쪽 50%\n스쿼트 3회 50%"},
        )
        self.assertEqual(s_wa, 200)
        self.assertIn("50", d_wa["wheels"])

        s_wd, d_wd = mgr.request("DELETE", "/api/admin/roulette/wheels/50")
        self.assertEqual(s_wd, 200)
        self.assertNotIn("50", d_wd["wheels"])

        # Verify bulk multi-wheel text import
        bulk_wheels_txt = """222 역팬 룰렛

사랑해~ 30%
역팬 1개 40%
역팬 10개 20%
역팬 20개 10%

1222 냠냠룰렛

+1만원 50%
+2만원 40%
+3만원 10%
"""
        s_wb, d_wb = mgr.request("POST", "/api/admin/roulette/wheels/bulk", {"raw_text": bulk_wheels_txt})
        self.assertEqual(s_wb, 200)
        self.assertEqual(d_wb["saved_count"], 2)
        self.assertIn("222", d_wb["wheels"])
        self.assertEqual(d_wb["wheels"]["222"]["name"], "역팬 룰렛")
        self.assertEqual(len(d_wb["wheels"]["222"]["items"]), 4)
        self.assertIn("1222", d_wb["wheels"])
        self.assertEqual(d_wb["wheels"]["1222"]["name"], "냠냠룰렛")
        self.assertEqual(len(d_wb["wheels"]["1222"]["items"]), 3)

        # Verify Excel (.xlsx) export endpoint returns valid ZIP/XLSX
        import io
        import urllib.request
        import zipfile

        req = urllib.request.Request(f"{self.base_url}/api/admin/roulette/export.xlsx", method="GET")
        with mgr.opener.open(req) as resp:
            self.assertEqual(resp.status, 200)
            self.assertIn("spreadsheetml.sheet", resp.headers.get("Content-Type", ""))
            xlsx_data = resp.read()
        self.assertTrue(xlsx_data.startswith(b"PK"))
        with zipfile.ZipFile(io.BytesIO(xlsx_data)) as zf:
            names = set(zf.namelist())
            self.assertIn("xl/worksheets/sheet1.xml", names)
            self.assertIn("xl/worksheets/sheet2.xml", names)

        # Verify 100% deterministic wheel auto-populates on bulk import & live event
        self.assertEqual(
            mgr.request(
                "PUT",
                "/api/admin/roulette/wheels",
                {"balloon_count": 77, "wheel_name": "확정77", "raw_items": "런지 3회 100%"},
            )[0],
            200,
        )
        s_det, d_det = mgr.request(
            "POST",
            "/api/admin/roulette/logs/bulk",
            {
                "raw_text": "별풍선\n2026-12-20 19:00:00\n확정팬\n(detfan)\n77개\n화이팅",
                "filter_to_targets": False,
            },
        )
        self.assertEqual(s_det, 200)
        self.assertEqual(d_det["inserted_count"], 1)
        s_det_g, d_det_g = mgr.request("GET", "/api/admin/roulette?only_targets=false")
        self.assertEqual(s_det_g, 200)
        det_row = next(r for r in d_det_g["logs"] if r["donor_nick"] == "확정팬")
        self.assertEqual(det_row["result_text"], "런지 3회")

        # Verify editing roulette result reflects in Excel export
        s_ed, d_ed = mgr.request(
            "PATCH",
            f"/api/admin/roulette/logs/{det_row['id']}",
            {"result_text": "수정된결과999", "memo": "직접수정"},
        )
        self.assertEqual(s_ed, 200)
        self.assertTrue(d_ed["ok"])
        s_ed_g, d_ed_g = mgr.request("GET", "/api/admin/roulette?only_targets=false")
        self.assertEqual(s_ed_g, 200)
        self.assertTrue(any(t["task_name"] == "수정된결과999" and t["remaining_spins"] == 1 for t in d_ed_g["pending_totals"]))
        req_ed = urllib.request.Request(f"{self.base_url}/api/admin/roulette/export.xlsx", method="GET")
        with mgr.opener.open(req_ed) as resp_ed:
            xlsx_ed = resp_ed.read()
        with zipfile.ZipFile(io.BytesIO(xlsx_ed)) as zf_ed:
            s1_xml = zf_ed.read("xl/worksheets/sheet1.xml").decode("utf-8")
            self.assertIn("수정된결과999", s1_xml)
            self.assertIn("닉네임", s1_xml)
            self.assertIn("아이디", s1_xml)
            self.assertIn("carotti", s1_xml)

        # Verify chat bot roulette matching updates pending "룰렛 결과 대기중"
        from app.main import _process_soop_balloon_event, _process_soop_chat_event
        self.assertEqual(mgr.request("PUT", "/api/admin/roulette/settings", {"target_counts": [33, 100, 2222], "active_session": "오늘 방송"})[0], 200)
        _process_soop_balloon_event("fan2222", "대기팬", 2222)
        _process_soop_chat_event("weflab_bot", "대기팬님 2,222개 룰렛 → 2870 (0.6%)")
        s_bot, d_bot = mgr.request("GET", "/api/admin/roulette?only_targets=true")
        self.assertEqual(s_bot, 200)
        bot_row = next(r for r in d_bot["logs"] if r["donor_nick"] == "대기팬")
        self.assertEqual(bot_row["result_text"], "2870")

        # Verify simple bot chat "룰렛 결과 : 쪽셀" (without nick/count) updates pending row
        _process_soop_balloon_event("fan_jjok", "쪽셀팬", 2222)
        _process_soop_chat_event("chaeon_bot", "룰렛 결과 : 쪽셀")
        s_bot2, d_bot2 = mgr.request("GET", "/api/admin/roulette?only_targets=true")
        self.assertEqual(s_bot2, 200)
        bot_row2 = next(r for r in d_bot2["logs"] if r["donor_nick"] == "쪽셀팬")
        self.assertEqual(bot_row2["result_text"], "쪽셀")

        # Verify SOOP 0018 frame parsing with bj_id prefix, spin-pending, and duplicate-safe bulk re-import
        from app.soop_collector import _parse_balloon_frame, SOOP_ESC, SOOP_F
        raw_frame = f"{SOOP_ESC}001800000000{SOOP_F}chaeon99{SOOP_F}fanid123{SOOP_F}팬닉네임{SOOP_F}100{SOOP_F}1"
        self.assertEqual(_parse_balloon_frame(raw_frame, "chaeon99"), ("fanid123", "팬닉네임", 100))

        _process_soop_balloon_event("fanid123", "팬닉네임", 100)
        s_sp, d_sp = mgr.request("POST", "/api/admin/roulette/spin-pending")
        self.assertEqual(s_sp, 200)
        self.assertGreaterEqual(d_sp["spun_count"], 1)

        # Re-importing the exact same Weflab block skips duplicates instead of double-counting
        s_dup, d_dup = mgr.request(
            "POST",
            "/api/admin/roulette/logs/bulk",
            {
                "raw_text": "별풍선\n2026-12-20 19:00:00\n확정팬\n(detfan)\n77개\n화이팅",
                "filter_to_targets": False,
            },
        )
        self.assertEqual(s_dup, 200)
        self.assertEqual(d_dup["inserted_count"], 1)
        s_dup2, d_dup2 = mgr.request(
            "POST",
            "/api/admin/roulette/logs/bulk",
            {
                "raw_text": "별풍선\n2026-12-20 19:00:00\n확정팬\n(detfan)\n77개\n화이팅",
                "filter_to_targets": False,
            },
        )
        self.assertEqual(s_dup2, 200)
        self.assertEqual(d_dup2["inserted_count"], 0)
        self.assertEqual(d_dup2["skipped_duplicate"], 1)

    def test_audio_upload_validation_mp3_wav(self) -> None:
        from app.main import _sanitize_attachments, _verify_magic_bytes

        self.assertTrue(_verify_magic_bytes(".mp3", b"ID3\x03\x00\x00\x00\x00\x00\x00"))
        self.assertTrue(_verify_magic_bytes(".mp3", b"\xff\xfb\x90\x00" + b"\x00" * 16))
        self.assertFalse(_verify_magic_bytes(".mp3", b"NOT_MP3_DATA"))
        self.assertTrue(_verify_magic_bytes(".wav", b"RIFF\x24\x00\x00\x00WAVEfmt "))
        self.assertFalse(_verify_magic_bytes(".wav", b"RIFF\x24\x00\x00\x00WEBP"))

        cleaned = _sanitize_attachments([
            {"url": "/uploads/" + ("a" * 32) + ".mp3", "kind": "audio", "name": "song.mp3"},
            {"url": "/uploads/" + ("b" * 32) + ".wav", "kind": "audio", "name": "voice.wav"},
        ])
        self.assertEqual(len(cleaned), 2)
        self.assertEqual(cleaned[0]["kind"], "audio")

    def test_admin_board_tabs_add_post_delete(self) -> None:
        mgr = ApiClient(self.base_url)
        s_m, d_m = mgr.request("POST", "/api/auth/login", {"username": "manager", "password": "Manager!1234"})
        self.assertEqual(s_m, 200)
        mgr.csrf_token = d_m["csrf_token"]

        s_add, d_add = mgr.request("POST", "/api/admin/board-tabs", {"label": "🎵 음악 추천"})
        self.assertEqual(s_add, 200)
        new_id = d_add["id"]
        self.assertTrue(any(t["id"] == new_id and t["label"] == "🎵 음악 추천" for t in d_add["tabs"]))

        s_post, d_post = mgr.request(
            "POST",
            "/api/posts",
            {"tab": new_id, "title": "추천곡", "content": "좋은 노래입니다"},
        )
        self.assertEqual(s_post, 200)
        pid = d_post["id"]

        s_mv, d_mv = mgr.request("POST", f"/api/posts/{pid}/move", {"tab": "free"})
        self.assertEqual(s_mv, 200)
        self.assertEqual(d_mv["tab"], "free")
        s_get, d_get = mgr.request("GET", f"/api/posts/{pid}")
        self.assertEqual(s_get, 200)
        self.assertEqual(d_get["post"]["tab"], "free")

        s_del, d_del = mgr.request("DELETE", f"/api/admin/board-tabs/{new_id}")
        self.assertEqual(s_del, 200)
        self.assertFalse(any(t["id"] == new_id for t in d_del["tabs"]))

    def test_live_start_time_recorded_in_broadcast_days(self) -> None:
        from datetime import datetime, timedelta, timezone
        from app.database import transaction
        from app.main import _merge_broadcast_days, _on_soop_live_started

        _on_soop_live_started("leeso0403", "999888777")
        merged = _merge_broadcast_days([])
        self.assertTrue(len(merged) >= 1)
        self.assertRegex(merged[0]["start_time"], r"^\d{2}:\d{2}$")

        # Midnight-crossing reconnect artifact (e.g. 2026-12-29 00:00) should be suppressed
        # when an earlier VOD (2026-12-28 23:34 ~ 2026-12-29 01:38) spans across it.
        with transaction() as conn:
            conn.execute(
                """
                INSERT INTO site_settings (key, value, updated_at)
                VALUES ('soop_live_days', ?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                """,
                (
                    json.dumps([{"date": "2026-12-29", "start_time": "00:00", "title": "🔴 생방송", "url": "https://play.sooplive.com/leeso0403/1"}], ensure_ascii=False),
                    datetime.now(timezone.utc).isoformat(),
                ),
            )
        merged2 = _merge_broadcast_days(
            [{"date": "2026-12-28", "start_time": "23:34", "end_at": "2026-12-29 01:38", "title": "40만 고맙습니다", "url": "https://vod.sooplive.com/player/216617785"}]
        )
        self.assertEqual([d["date"] for d in merged2], ["2026-12-28"])

        # Elapsed btime shifts start time back accurately
        _on_soop_live_started("leeso0403", "999888778", btime=7200)
        kst_2h_ago = (datetime.now(timezone(timedelta(hours=9))) - timedelta(seconds=7200)).strftime("%Y-%m-%d")
        merged3 = _merge_broadcast_days([])
        self.assertTrue(any(d["date"] == kst_2h_ago for d in merged3))

    def test_chaeonland_rewards_rbac_and_persistence(self) -> None:
        fan = ApiClient(self.base_url)
        s_reg, d_reg = fan.request(
            "POST",
            "/api/auth/register",
            {"username": "clfan1", "password": "Password!123", "nickname": "체온랜드팬"},
        )
        self.assertEqual(s_reg, 200)
        fan.csrf_token = d_reg["csrf_token"]

        s_fan, _ = fan.request("PUT", "/api/games/chaeonland/rewards", {"rewards": [f"{i}승" for i in range(1, 11)]})
        self.assertEqual(s_fan, 403)

        mgr = ApiClient(self.base_url)
        s_m, d_m = mgr.request("POST", "/api/auth/login", {"username": "manager", "password": "Manager!1234"})
        self.assertEqual(s_m, 200)
        mgr.csrf_token = d_m["csrf_token"]

        rewards = ["랜덤시그", "역팬 10", "랜덤시그2", "플러스구독", "간단방셀", "역팬 100", "정성방셀", "움짤방셀", "비밀방셀", "체온카톡"]
        s_put, d_put = mgr.request("PUT", "/api/games/chaeonland/rewards", {"rewards": rewards})
        self.assertEqual(s_put, 200)
        self.assertEqual(d_put["rewards"], rewards)

        s_get, d_get = fan.request("GET", "/api/games/chaeonland/rewards")
        self.assertEqual(s_get, 200)
        self.assertEqual(d_get["rewards"], rewards)

    def test_chaeonland_24h_logs_admin_only(self) -> None:
        fan = ApiClient(self.base_url)
        s_reg, d_reg = fan.request(
            "POST",
            "/api/auth/register",
            {"username": "cllogfan", "password": "Password!123", "nickname": "주사위팬"},
        )
        self.assertEqual(s_reg, 200)
        fan.csrf_token = d_reg["csrf_token"]

        s_log, d_log = fan.request(
            "POST",
            "/api/games/chaeonland/log",
            {"nickname": "후원시청자", "dice_count": 2, "pick": "odd", "dice_values": [3, 4], "total": 7, "outcome": "win", "streak": 2},
        )
        self.assertEqual(s_log, 200)
        self.assertTrue(d_log["ok"])

        s_deny, _ = fan.request("GET", "/api/admin/chaeonland/logs")
        self.assertEqual(s_deny, 403)

        mgr = ApiClient(self.base_url)
        s_m, d_m = mgr.request("POST", "/api/auth/login", {"username": "manager", "password": "Manager!1234"})
        self.assertEqual(s_m, 200)
        mgr.csrf_token = d_m["csrf_token"]

        s_adm, d_adm = mgr.request("GET", "/api/admin/chaeonland/logs")
        self.assertEqual(s_adm, 200)
        self.assertTrue(any(item["nickname"] == "후원시청자" and item["total"] == 7 and item.get("kst_time") for item in d_adm["logs"]))


if __name__ == "__main__":
    unittest.main()

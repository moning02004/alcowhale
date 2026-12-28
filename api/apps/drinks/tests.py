import io
import shutil
import tempfile
from datetime import date
from types import SimpleNamespace
from unittest import mock

from django.contrib.auth.models import User
from django.test import SimpleTestCase, override_settings
from PIL import Image
from rest_framework.test import APITestCase

from apps.ai import anthropic_provider
from apps.ai.schema import clean
from apps.drinks import pricing
from apps.drinks.models import Analysis, Drink, Record, RecordNote
from apps.groups.models import Group, Membership

TMP = tempfile.mkdtemp()

WINE = {"is_drink": True, "name": "샤토 라그랑주 2018", "name_original": "Château Lagrange", "category": "wine",
        "subtype": "레드 와인", "producer": "Château Lagrange", "country": "프랑스", "region": "보르도 생쥘리앵",
        "vintage": 2018, "age_years": None, "abv": 13.5, "volume_ml": 750, "ingredients": ["카베르네 소비뇽", "메를로"],
        "description": "생쥘리앵의 그랑 크뤼 클라세.", "tasting_notes": ["블랙커런트", "삼나무"], "food_pairing": ["스테이크"],
        "serving": "16~18도", "market_price_krw_low": 90000, "market_price_krw_high": 120000, "confidence": "high",
        "bottle": {"shape": "bordeaux", "glass": "#3b0f1e", "cap": "#7E1730", "liquid": None, "label": "white"}}


def jpeg() -> io.BytesIO:
    buf = io.BytesIO()
    Image.new("RGB", (2400, 1200), (120, 20, 40)).save(buf, "JPEG")
    buf.seek(0)
    buf.name = "wine.jpg"
    return buf


class PricingTests(SimpleTestCase):
    def test_market_range(self):
        self.assertEqual(pricing.verdict(70000, 90000, 120000)["level"], "cheap")
        self.assertEqual(pricing.verdict(100000, 90000, 120000)["level"], "fair")
        v = pricing.verdict(150000, 90000, 120000)
        self.assertEqual(v["level"], "pricey")
        self.assertIn("비싸게", v["message"])

    def test_history_when_no_market(self):
        self.assertEqual(pricing.verdict(40000, None, None, [50000, 52000])["level"], "cheap")
        self.assertEqual(pricing.verdict(40000, None, None, [])["level"] if pricing.verdict(40000, None, None, []) else None, None)
        self.assertIsNone(pricing.verdict(None, 1, 2))

    def test_clean_drops_bad_values(self):
        c = clean({**WINE, "abv": 300, "vintage": 3, "category": "rum", "market_price_krw_low": 200000,
                   "market_price_krw_high": 100000})
        self.assertIsNone(c["abv"])
        self.assertIsNone(c["vintage"])
        self.assertEqual(c["category"], "other")
        self.assertEqual((c["market_price_low"], c["market_price_high"]), (100000, 200000))


@override_settings(STORAGE_BACKEND="local", LOCAL_STORAGE_ROOT=TMP, AI_PROVIDER="anthropic", ANALYSIS_INLINE=True)
class RecordFlowTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TMP, ignore_errors=True)

    def setUp(self):
        self.mom = User.objects.create_user("mom", first_name="엄마", password="pw-123456!")
        self.dad = User.objects.create_user("dad", first_name="아빠", password="pw-123456!")
        self.g = Group.objects.create(name="우리집")
        Membership.objects.create(group=self.g, user=self.mom, role="owner")
        Membership.objects.create(group=self.g, user=self.dad)
        self.client.force_authenticate(self.mom)

    def upload(self):
        r = self.client.post(f"/api/groups/{self.g.id}/photos", {"file": jpeg()}, format="multipart")
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()

    def test_photo_is_resized_and_served_with_signature(self):
        p = self.upload()
        self.assertEqual(max(p["width"], p["height"]), 1600)
        self.assertEqual(self.client.get(p["url"]).status_code, 200)
        self.assertEqual(self.client.get(p["url"].replace("sig=", "sig=x")).status_code, 404)

    def test_period_and_dated_notes(self):
        r = self.client.post(f"/api/groups/{self.g.id}/records", {
            "drink": {"name": "글렌피딕 12년", "category": "whisky"}, "drank_on": "2026-12-01", "rating": 0,
            "memo": "알코올이 독하다"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        rec = r.json()
        self.assertIsNone(rec["finished_on"])
        self.assertEqual([(n["noted_on"], n["text"]) for n in rec["notes"]], [("2026-12-01", "알코올이 독하다")])
        self.assertEqual(rec["memo"], "")

        n = self.client.post(f"/api/records/{rec['id']}/notes", {"noted_on": "2026-12-10", "text": "부드러워졌다"}, format="json")
        self.assertEqual(n.status_code, 201, n.content)
        self.assertEqual(self.client.post(f"/api/records/{rec['id']}/notes", {"text": "  "}, format="json").status_code, 400)

        # 다 마신 날 (딴 날보다 앞이면 안 된다)
        bad = self.client.patch(f"/api/records/{rec['id']}", {"finished_on": "2026-11-30"}, format="json")
        self.assertEqual(bad.status_code, 400)
        ok = self.client.patch(f"/api/records/{rec['id']}", {"finished_on": "2027-12-01", "rating": 1}, format="json").json()
        self.assertEqual((ok["finished_on"], ok["rating"]), ("2027-12-01", 1))
        self.assertEqual([x["text"] for x in ok["notes"]], ["알코올이 독하다", "부드러워졌다"])

        # 다른 사람의 메모는 (관리자가 아니면) 못 지운다
        self.client.force_authenticate(self.dad)
        self.assertEqual(self.client.delete(f"/api/notes/{n.json()['id']}").status_code, 403)
        self.client.force_authenticate(self.mom)
        self.assertEqual(self.client.delete(f"/api/notes/{n.json()['id']}").status_code, 204)

    def quick(self, result=None, error=None, rating=0):
        p = self.upload()
        kw = {"side_effect": error} if error else {"return_value": (result, [], "claude-opus-5-5")}
        with mock.patch("apps.ai.anthropic_provider.analyze", **kw):
            with self.captureOnCommitCallbacks(execute=True):
                r = self.client.post(f"/api/groups/{self.g.id}/quick-records", {"photo_id": p["id"], "rating": rating}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()

    @override_settings(BOTTLE_LOOKUP=True, TOGETHER_NOTIFY_URL="https://together.test/api/v1/linked-apps/notify",
                       TOGETHER_NOTIFY_KEY="k")
    def test_capture_runs_to_done_blocks_second_and_pushes_via_together(self):
        from apps.drinks import bottle_lookup
        from apps.drinks.models import Analysis
        from apps.sso.models import OidcIdentity
        OidcIdentity.objects.create(user=self.mom, issuer="https://idp.test", subject="mom-sub")
        found = {"shape": "flagon", "glass": "#1F3A8A", "cap": "#C9A24A", "src": "web"}
        with mock.patch.object(bottle_lookup, "lookup", return_value=found) as lk, \
                mock.patch("apps.sso.together.requests.post") as post:
            post.return_value.status_code = 200
            rec = self.quick(WINE)
        lk.assert_called_once()
        a = Analysis.objects.get(record_id=rec["id"])
        self.assertEqual(a.stage, "done")
        d = a.record.drink
        self.assertEqual(d.bottle, found)
        self.assertEqual(post.call_args.kwargs["json"], {"issuer": "https://idp.test", "subject": "mom-sub",
                                                         "title": "캐비넷에 추가했어요", "body": WINE["name"], "path": f"drinks/{d.id}"})
        self.assertEqual(post.call_args.kwargs["headers"], {"Authorization": "Bearer k"})
        cap = self.client.get(f"/api/groups/{self.g.id}/captures").json()
        self.assertIsNone(cap["active"])
        self.assertEqual(cap["recent"][0]["drink"]["id"], d.id)

        # 넣는 중이면 하나 더 넣을 수 없다 (분석이 아직 안 돈 상태)
        p = self.upload()
        with mock.patch("apps.drinks.jobs.submit"):
            with self.captureOnCommitCallbacks(execute=True):
                first = self.client.post(f"/api/groups/{self.g.id}/quick-records", {"photo_id": p["id"]}, format="json")
        self.assertEqual(first.status_code, 201)
        cap = self.client.get(f"/api/groups/{self.g.id}/captures").json()
        self.assertEqual(cap["active"]["stage"], "analyzing")
        r = self.client.post(f"/api/groups/{self.g.id}/quick-records", {"photo_id": self.upload()["id"]}, format="json")
        self.assertEqual(r.status_code, 409)

    def test_quick_record_fills_drink_merges_and_deletes(self):
        from apps.ai import AIError
        from apps.drinks.models import Drink, Record

        rec = self.quick(WINE, rating=1)
        self.assertEqual(rec["drink"]["name"], "알아보는 중…")  # 응답은 분석 전
        d = Drink.objects.get(id=rec["drink"]["id"])
        self.assertFalse(d.pending)
        self.assertEqual(d.name, WINE["name"])
        self.assertEqual(Record.objects.get(id=rec["id"]).rating, 1)
        self.assertEqual(d.bottle, {"shape": "bordeaux", "glass": "#3B0F1E", "cap": "#7E1730", "liquid": None, "src": "ai"})  # 이상한 색은 버림

        # 같은 술을 또 찍으면 기록이 그 술로 옮겨지고 임시 술은 없어진다
        rec2 = self.quick(WINE)
        self.assertEqual(Record.objects.get(id=rec2["id"]).drink_id, d.id)
        self.assertFalse(Drink.objects.filter(id=rec2["drink"]["id"]).exists())
        self.assertEqual(Drink.objects.filter(group=self.g).count(), 1)

        # 알아보지 못하면 '이름 모를 술'로 남는다. 잘못 찍었으면 지우면 술장에서도 빠진다
        rec3 = self.quick(error=AIError("못 읽음"))
        d3 = Drink.objects.get(id=rec3["drink"]["id"])
        self.assertEqual((d3.name, d3.pending), ("이름 모를 술", False))
        self.assertEqual(self.client.delete(f"/api/records/{rec3['id']}").status_code, 204)
        self.assertFalse(Drink.objects.filter(id=d3.id).exists())

        # 다른 기록이 있는 술의 기록을 지우면 술은 남는다
        self.assertEqual(self.client.delete(f"/api/records/{rec2['id']}").status_code, 204)
        self.assertTrue(Drink.objects.filter(id=d.id).exists())

    def test_analysis_then_record_then_reuse_drink(self):
        p = self.upload()
        with mock.patch("apps.ai.anthropic_provider.analyze", return_value=(WINE, [{"title": "t", "url": "https://x"}],
                                                                            "claude-opus-5-5")):
            with self.captureOnCommitCallbacks(execute=True):
                a = self.client.post(f"/api/groups/{self.g.id}/analyses", {"photo_id": p["id"]}, format="json").json()
        a = self.client.get(f"/api/analyses/{a['id']}").json()
        self.assertEqual(a["status"], "done")
        self.assertEqual(a["result"]["market_price_low"], 90000)
        self.assertIsNone(a["matched_drink"])

        drink = {k: v for k, v in a["result"].items() if k not in ("is_drink", "confidence")}
        r = self.client.post(f"/api/groups/{self.g.id}/records", {
            "drink": drink, "analysis_id": a["id"], "photo_ids": [p["id"]], "drank_on": "2026-12-24",
            "rating": 1, "purchase_price": 75000}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        rec = r.json()
        self.assertEqual(rec["price_verdict"]["level"], "cheap")
        self.assertEqual(len(rec["photos"]), 1)
        self.assertIsNotNone(rec["drink"]["thumb_url"])

        # 같은 술을 또 사진 찍으면 술장의 그 술과 이어진다
        p2 = self.upload()
        with mock.patch("apps.ai.anthropic_provider.analyze", return_value=(WINE, [], "claude-opus-5-5")):
            with self.captureOnCommitCallbacks(execute=True):
                a2 = self.client.post(f"/api/groups/{self.g.id}/analyses", {"photo_id": p2["id"]}, format="json").json()
        self.assertEqual(self.client.get(f"/api/analyses/{a2['id']}").json()["matched_drink"]["id"], rec["drink"]["id"])

        self.client.force_authenticate(self.dad)
        r2 = self.client.post(f"/api/groups/{self.g.id}/records", {
            "drink_id": rec["drink"]["id"], "drank_on": "2026-12-26", "rating": -1, "purchase_price": 140000,
            "photo_ids": [p2["id"]]}, format="json").json()
        self.assertEqual(r2["price_verdict"]["level"], "pricey")
        self.assertEqual(Drink.objects.count(), 1)
        detail = self.client.get(f"/api/drinks/{rec['drink']['id']}").json()
        self.assertEqual(detail["record_count"], 2)
        self.assertEqual(detail["price_history"], {"min": 75000, "max": 140000, "count": 2})

    def test_failed_analysis_shows_reason(self):
        from apps.ai.errors import AIError
        p = self.upload()
        with mock.patch("apps.ai.anthropic_provider.analyze", side_effect=AIError("AI 서버에 연결하지 못했어요.")):
            with self.captureOnCommitCallbacks(execute=True):
                a = self.client.post(f"/api/groups/{self.g.id}/analyses", {"photo_id": p["id"]}, format="json").json()
        a = self.client.get(f"/api/analyses/{a['id']}").json()
        self.assertEqual((a["status"], a["error"]), ("failed", "AI 서버에 연결하지 못했어요."))

    def test_month_stats(self):
        whisky = Drink.objects.create(group=self.g, name="글렌피딕 12년", category="whisky", subtype="싱글몰트 스카치",
                                      market_price_low=70000, market_price_high=90000)
        bourbon = Drink.objects.create(group=self.g, name="버팔로 트레이스", category="whisky", subtype="버번")
        red = Drink.objects.create(group=self.g, name="몬테스 알파 카베르네", category="wine", subtype="레드 와인")
        white = Drink.objects.create(group=self.g, name="클라우디 베이", category="wine", subtype="화이트 와인")
        d = date(2026, 12, 1)
        Record.objects.create(group=self.g, drink=whisky, user=self.mom, drank_on=d.replace(day=3), rating=1,
                              purchase_price=60000)
        Record.objects.create(group=self.g, drink=whisky, user=self.dad, drank_on=d.replace(day=10), rating=1)
        Record.objects.create(group=self.g, drink=bourbon, user=self.dad, drank_on=d.replace(day=10), rating=-1)
        Record.objects.create(group=self.g, drink=red, user=self.mom, drank_on=d.replace(day=20), rating=0)
        Record.objects.create(group=self.g, drink=red, user=self.mom, drank_on=d.replace(day=21), rating=1)
        Record.objects.create(group=self.g, drink=white, user=self.mom, drank_on=d.replace(day=22), rating=-1)
        Record.objects.create(group=self.g, drink=red, user=self.mom, drank_on=date(2026, 11, 5), rating=1)

        s = self.client.get(f"/api/groups/{self.g.id}/stats", {"month": "2026-12"}).json()
        self.assertEqual((s["total"], s["distinct_drinks"], s["drinking_days"]), (6, 4, 5))
        self.assertEqual(s["by_category"][0]["category"], "wine")
        self.assertEqual(s["focus"]["whisky"]["loved"][0]["name"], "글렌피딕 12년")
        self.assertEqual(s["focus"]["whisky"]["disappointed"][0]["name"], "버팔로 트레이스")
        self.assertEqual(s["focus"]["wine"]["by_subtype"][0], {"label": "레드 와인", "count": 2})
        self.assertEqual(s["deals"]["cheap"], 1)
        self.assertEqual(s["trend"][-2], {"month": "2026-11", "count": 1})
        self.assertEqual(s["good_count"], 3)
        self.assertNotIn("spent", s)
        self.assertEqual(s["members"][0]["name"], "엄마")

        dad_only = self.client.get(f"/api/groups/{self.g.id}/stats", {"month": "2026-12", "user": self.dad.id}).json()
        self.assertEqual(dad_only["total"], 2)


class FakeBlock(SimpleNamespace):
    pass


class AnthropicLoopTests(SimpleTestCase):
    """Claude 응답 다루기: pause_turn 이어 부르기, 출처 모으기, 글로만 답하면 한 번 더 부탁"""

    def run_with(self, responses):
        client = mock.MagicMock()
        client.beta.messages.create.side_effect = responses
        with mock.patch.object(anthropic_provider, "_client", return_value=client):
            out = anthropic_provider.analyze(b"img", "image/webp")
        return out, client.beta.messages.create.call_args_list

    def test_pause_turn_then_tool(self):
        search = FakeBlock(type="web_search_tool_result",
                           content=[FakeBlock(url="https://wine.example/lagrange", title="Lagrange")])
        paused = FakeBlock(stop_reason="pause_turn", content=[search], model="claude-opus-5-5", container=None)
        done = FakeBlock(stop_reason="tool_use", model="claude-opus-5-5", container=None,
                         content=[FakeBlock(type="tool_use", name="record_drink", input=WINE)])
        (raw, sources, model), calls = self.run_with([paused, done])
        self.assertEqual(raw["name"], WINE["name"])
        self.assertEqual(sources, [{"title": "Lagrange", "url": "https://wine.example/lagrange"}])
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[1].kwargs["messages"][-1]["role"], "assistant")  # 끊긴 응답을 그대로 붙여 이어간다
        self.assertEqual(calls[0].kwargs["fallbacks"], "default")

    def test_text_only_answer_gets_one_nudge(self):
        text = FakeBlock(stop_reason="end_turn", model="m", container=None, content=[FakeBlock(type="text", text="..")])
        done = FakeBlock(stop_reason="tool_use", model="m", container=None,
                         content=[FakeBlock(type="tool_use", name="record_drink", input=WINE)])
        (raw, _, _), calls = self.run_with([text, done])
        self.assertEqual(calls[1].kwargs["messages"][-1]["role"], "user")

    def test_refusal(self):
        from apps.ai.errors import AIError
        refused = FakeBlock(stop_reason="refusal", model="m", container=None, content=[])
        with self.assertRaises(AIError):
            self.run_with([refused])


class AnalysisStatusTests(APITestCase):
    def test_other_group_cannot_read_analysis(self):
        u = User.objects.create_user("a")
        v = User.objects.create_user("b")
        g = Group.objects.create(name="g")
        Membership.objects.create(group=g, user=u, role="owner")
        from apps.drinks.models import Photo
        p = Photo.objects.create(group=g, key="k", thumb_key="t")
        a = Analysis.objects.create(group=g, photo=p)
        self.client.force_authenticate(v)
        self.assertEqual(self.client.get(f"/api/analyses/{a.id}").status_code, 404)


RECO = {"summary": "과일 향이 산뜻한 스페이사이드를 좋아해요.", "picks": [
    {"name": "글렌모렌지 오리지널", "name_original": "Glenmorangie Original", "category": "whisky",
     "subtype": "싱글몰트 스카치", "country": "스코틀랜드", "region": "하이랜드", "why": "글렌피딕처럼 과일 향이 산뜻해요.",
     "because_of": ["글렌피딕 12년", "없는 술"], "tasting_notes": ["오렌지", "바닐라"],
     "price_krw_low": 90000, "price_krw_high": 70000},
    {"name": "글렌모렌지 오리지널", "category": "whisky", "why": "중복"},
    {"name": "", "why": "이름 없음"},
]}


@override_settings(AI_PROVIDER="openai_compat", ANALYSIS_INLINE=True)
class RecommendationTests(APITestCase):
    def setUp(self):
        self.mom = User.objects.create_user("mom", first_name="엄마", password="pw-123456!")
        self.g = Group.objects.create(name="우리집")
        Membership.objects.create(group=self.g, user=self.mom, role="owner")
        self.client.force_authenticate(self.mom)
        self.fid = Drink.objects.create(group=self.g, name="글렌피딕 12년", category="whisky", subtype="싱글몰트 스카치",
                                        tasting_notes=["서양배"])
        self.lap = Drink.objects.create(group=self.g, name="라프로익 10년", category="whisky", subtype="아일라 싱글몰트")
        rec = Record.objects.create(group=self.g, drink=self.fid, user=self.mom, drank_on=date(2026, 12, 1), rating=1,
                                    purchase_price=52000)
        RecordNote.objects.create(record=rec, user=self.mom, noted_on=date(2026, 12, 1), text="상큼해서 좋았다")
        Record.objects.create(group=self.g, drink=self.lap, user=self.mom, drank_on=date(2026, 12, 2), rating=-1)

    def test_recommend_flow_sends_taste_not_prices(self):
        with mock.patch("apps.ai.openai_compat.recommend", return_value=(RECO, [], "gemma3:27b")) as m:
            with self.captureOnCommitCallbacks(execute=True):
                r = self.client.post(f"/api/groups/{self.g.id}/recommendations",
                                     {"drink_ids": [self.fid.id], "mode": "explore", "note": "5만원 이하"}, format="json")
        self.assertEqual(r.status_code, 202, r.content)
        context = m.call_args.args[0]
        self.assertIn("글렌피딕 12년", context)
        self.assertIn("상큼해서 좋았다", context)
        self.assertIn("라프로익 10년", context.split("실망한 술")[1])
        self.assertIn("5만원 이하", context)
        self.assertNotIn("52000", context)
        self.assertNotIn("엄마", context)

        rec = self.client.get(f"/api/recommendations/{r.json()['id']}").json()
        self.assertEqual(rec["status"], "done")
        self.assertEqual(len(rec["result"]["picks"]), 1)
        pick = rec["result"]["picks"][0]
        self.assertEqual((pick["price_low"], pick["price_high"]), (70000, 90000))
        self.assertEqual(pick["because_of"], ["글렌피딕 12년"])
        listed = self.client.get(f"/api/groups/{self.g.id}/recommendations").json()
        self.assertTrue(listed["enabled"])
        self.assertEqual(listed["items"][0]["picked"][0]["name"], "글렌피딕 12년")

    def test_validation_and_errors(self):
        url = f"/api/groups/{self.g.id}/recommendations"
        self.assertEqual(self.client.post(url, {"drink_ids": []}, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {"drink_ids": [999]}, format="json").status_code, 400)
        with mock.patch("apps.ai.openai_compat.recommend", return_value=({"summary": "", "picks": []}, [], "m")):
            with self.captureOnCommitCallbacks(execute=True):
                r = self.client.post(url, {"drink_ids": [self.fid.id]}, format="json")
        rec = self.client.get(f"/api/recommendations/{r.json()['id']}").json()
        self.assertEqual(rec["status"], "failed")
        with override_settings(AI_PROVIDER="none"):
            self.assertEqual(self.client.post(url, {"drink_ids": [self.fid.id]}, format="json").status_code, 503)

    def test_taste_filter_only(self):
        url = f"/api/groups/{self.g.id}/recommendations"
        filters = self.client.get(url).json()["filters"]
        wine = next(f for f in filters if f["category"] == "wine")
        self.assertIn("tannin", [a["key"] for a in wine["axes"]])
        taste = {"category": "wine", "axes": {"tannin": "강하게", "sweetness": "드라이", "peat": "강하게", "body": "없는 값"},
                 "flavors": ["오크·바닐라", "과일", "꽃", "흙·버섯", "스모키"]}
        with mock.patch("apps.ai.openai_compat.recommend", return_value=(RECO, [], "m")) as m:
            with self.captureOnCommitCallbacks(execute=True):
                r = self.client.post(url, {"drink_ids": [], "taste": taste}, format="json")
        self.assertEqual(r.status_code, 202, r.content)
        rec = r.json()
        # 와인에 없는 축(peat)·없는 값·넘치는 향은 버린다
        self.assertEqual(rec["taste"], {"category": "wine", "axes": {"sweetness": "드라이", "tannin": "강하게"},
                                        "flavors": ["과일", "꽃", "오크·바닐라"]})
        self.assertEqual(rec["taste_summary"], "와인 · 드라이 · 탄닌 강하게 · 과일 · 꽃 · 오크·바닐라")
        context = m.call_args.args[0]
        self.assertIn("탄닌: 강하게", context)
        self.assertIn("종류: 와인", context)
        self.assertIn("고른 술 없음", context)
        done = self.client.get(f"/api/recommendations/{rec['id']}").json()
        self.assertEqual(done["result"]["picks"][0]["because_of"], [])
        # 술도 맛도 없으면 400, 모르는 종류는 맛 없음과 같다
        self.assertEqual(self.client.post(url, {"drink_ids": [], "taste": {"category": "nope"}}, format="json").status_code, 400)

    def test_other_group_cannot_read(self):
        stranger = User.objects.create_user("x", password="pw-123456!")
        rec = self.g.recommendations.create(requested_by=self.mom, picked=[])
        self.client.force_authenticate(stranger)
        self.assertIn(self.client.get(f"/api/recommendations/{rec.id}").status_code, (403, 404))


class OpenAICompatTests(SimpleTestCase):
    @override_settings(OPENAI_COMPAT_BASE_URL="http://ollama:11434/v1", OPENAI_COMPAT_MODEL="qwen3:32b",
                       OPENAI_COMPAT_API_KEY="")
    def test_strips_thinking_and_reads_json(self):
        from apps.ai import openai_compat
        resp = mock.Mock(status_code=200)
        resp.raise_for_status.return_value = None
        resp.json.return_value = {"choices": [{"message": {"content": '<think>{"no": 1}</think>\n{"summary": "s", "picks": []}'}}]}
        with mock.patch("apps.ai.openai_compat.requests.post", return_value=resp) as post:
            data, _, model = openai_compat.recommend("ctx")
        self.assertEqual(data, {"summary": "s", "picks": []})
        self.assertEqual(model, "qwen3:32b")
        self.assertEqual(post.call_args.args[0], "http://ollama:11434/v1/chat/completions")
        self.assertNotIn("Authorization", post.call_args.kwargs["headers"])


class BottleLookupTests(APITestCase):
    def setUp(self):
        self.g = Group.objects.create(name="우리 집")
        self.d = Drink.objects.create(group=self.g, name="로얄살루트 21년", name_original="Royal Salute 21", category="whisky",
                                      bottle={"shape": "whisky_tall", "src": "ai"})

    def _run(self, found, force=False):
        from apps.drinks import bottle_lookup
        with mock.patch.object(bottle_lookup, "search_thumbnails", return_value=["https://ts1.mm.bing.net/th?id=a"]) as s, \
                mock.patch.object(bottle_lookup, "fetch_jpeg", return_value=b"jpg"), \
                mock.patch("apps.ai.read_bottle", return_value=found) as rb:
            bottle_lookup.run(self.d.id, force=force)
        self.d.refresh_from_db()
        return s, rb

    def test_web_bottle_replaces_ai_guess_but_not_user_choice(self):
        s, rb = self._run({"shape": "flagon", "glass": "#1F3A8A", "cap": "#C9A24A"})
        s.assert_called_once_with("Royal Salute 21 bottle")
        self.assertEqual(rb.call_args.args, ([b"jpg"], "Royal Salute 21"))
        self.assertEqual(self.d.bottle, {"shape": "flagon", "glass": "#1F3A8A", "cap": "#C9A24A", "src": "web"})
        _, rb = self._run({"shape": "round"})  # 이미 웹에서 찾았으면 다시 찾지 않음
        rb.assert_not_called()
        self.d.bottle = {"shape": "wax", "src": "user"}
        self.d.save()
        self._run({"shape": "round"}, force=True)  # 사람이 고른 병은 다시 찾아도 그대로
        self.assertEqual(self.d.bottle["shape"], "wax")

    def test_only_search_thumbnails_are_fetched(self):
        from apps.drinks import bottle_lookup
        rows = [{"thumbnail": "https://ts2.mm.bing.net/th?id=x"}, {"thumbnail": "http://ts2.mm.bing.net/th"},
                {"thumbnail": "https://evil.example/th"}, {"thumbnail": "https://169.254.169.254/latest"}]
        with mock.patch("ddgs.DDGS") as D:
            D.return_value.images.return_value = rows  # 실패 없이 한 번에
            self.assertEqual(bottle_lookup.search_thumbnails("x"), ["https://ts2.mm.bing.net/th?id=x"])


class BottleTests(SimpleTestCase):
    def test_clean_keeps_known_shape_and_hex_colors(self):
        from apps.drinks import bottle
        self.assertEqual(bottle.clean({"shape": "flagon", "glass": "#ffffff", "cap": "gold", "extra": 1}),
                         {"shape": "flagon", "glass": "#FFFFFF"})
        self.assertEqual(bottle.clean({"shape": "rocket"}), {})
        self.assertEqual(bottle.clean(None), {})


class DatabaseUrlTests(SimpleTestCase):
    def test_missing_parts_are_named(self):
        from django.core.exceptions import ImproperlyConfigured

        from alcowhale_api.settings.database import parse_database_url
        with self.assertRaisesMessage(ImproperlyConfigured, "사용자·DB이름"):
            parse_database_url("postgres://alcowhale")
        d = parse_database_url("postgres://alcowhale:p%40ss@db.example.com:5432/alcowhale?sslmode=require")
        self.assertEqual((d["USER"], d["PASSWORD"], d["HOST"], d["PORT"], d["NAME"]),
                         ("alcowhale", "p@ss", "db.example.com", "5432", "alcowhale"))
        self.assertEqual(d["OPTIONS"]["sslmode"], "require")

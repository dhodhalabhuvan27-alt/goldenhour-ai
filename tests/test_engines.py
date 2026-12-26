from __future__ import annotations

import unittest

from fastapi.testclient import TestClient

from backend.dispatch_engine import evaluate_dispatch
from backend.first_aid import build_first_aid_guide
from backend.main import app
from backend.scenarios import NORMAL_BASELINE_TELEMETRY, SCENARIO_PRESETS
from backend.triage_engine import evaluate_triage


class GoldenHourEngineTests(unittest.TestCase):
    def test_normal_telemetry_no_crash(self) -> None:
        triage = evaluate_triage(NORMAL_BASELINE_TELEMETRY)
        self.assertFalse(triage.crash_detected)
        self.assertEqual(triage.triage_level, "Low")
        self.assertLess(triage.severity_score, 25)
        self.assertFalse(triage.spinal_risk)

    def test_highway_rollover_critical_bypasses_full_hospital(self) -> None:
        preset = next(p for p in SCENARIO_PRESETS if p.id == "highway_rollover")
        triage = evaluate_triage(preset.telemetry)
        self.assertTrue(triage.crash_detected)
        self.assertEqual(triage.triage_level, "Critical")
        self.assertGreaterEqual(triage.severity_score, 75)
        self.assertTrue(triage.spinal_risk)
        self.assertEqual(triage.recommended_care_tier, "ALS")

        dispatch = evaluate_dispatch(preset.telemetry, triage)
        self.assertEqual(dispatch.selected_ambulance.tier, "ALS")
        self.assertEqual(dispatch.selected_hospital.id, "hosp_metro_general")
        self.assertGreater(dispatch.selected_hospital.available_trauma_beds, 0)
        bypassed_ids = [h.facility.id for h in dispatch.bypassed_hospitals]
        self.assertIn("hosp_st_jude", bypassed_ids)
        self.assertGreater(dispatch.eta.minutes_saved, 8.0)

        # Ensure ETA sum reconciles exactly
        expected_total = round(
            dispatch.eta.ambulance_to_scene_min + dispatch.eta.scene_to_hospital_min, 1
        )
        self.assertEqual(dispatch.eta.total_golden_hour_arrival_min, expected_total)

        guide = build_first_aid_guide(preset.telemetry, triage)
        self.assertTrue(guide.spinal_warning_active)
        self.assertTrue(any("spinal risk" in d.lower() for d in guide.critical_donts))

    def test_two_wheeler_moderate_selects_appropriate_tier(self) -> None:
        preset = next(p for p in SCENARIO_PRESETS if p.id == "two_wheeler_moderate")
        triage = evaluate_triage(preset.telemetry)
        self.assertTrue(triage.crash_detected)
        self.assertEqual(triage.triage_level, "Moderate")
        dispatch = evaluate_dispatch(preset.telemetry, triage)
        self.assertEqual(dispatch.selected_ambulance.tier, "BLS")
        self.assertGreater(dispatch.selected_hospital.available_trauma_beds, 0)
        self.assertNotEqual(dispatch.selected_hospital.id, "hosp_st_jude")

    def test_multi_vehicle_pileup_requires_backup_unit(self) -> None:
        preset = next(p for p in SCENARIO_PRESETS if p.id == "multi_vehicle_pileup")
        triage = evaluate_triage(preset.telemetry)
        dispatch = evaluate_dispatch(preset.telemetry, triage)
        self.assertTrue(dispatch.multi_unit_required)
        self.assertIsNotNone(dispatch.backup_ambulance)
        guide = build_first_aid_guide(preset.telemetry, triage)
        self.assertTrue(any("silent occupants" in s.title.lower() for s in guide.steps))

    def test_api_endpoints_and_full_hospital_conflict(self) -> None:
        client = TestClient(app)
        health = client.get("/api/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()["status"], "ok")

        state = client.get("/api/state")
        self.assertEqual(state.status_code, 200)
        self.assertEqual(len(state.json()["ambulances"]), 5)
        self.assertEqual(len(state.json()["hospitals"]), 4)
        self.assertEqual(len(state.json()["presets"]), 3)

        conflict = client.post(
            "/api/dispatch/reserve",
            json={"hospital_id": "hosp_st_jude", "beds_requested": 1},
        )
        self.assertEqual(conflict.status_code, 409)

        ok_res = client.post(
            "/api/dispatch/reserve",
            json={"hospital_id": "hosp_metro_general", "beds_requested": 2},
        )
        self.assertEqual(ok_res.status_code, 200)
        self.assertTrue(ok_res.json()["confirmed"])
        self.assertEqual(ok_res.json()["remaining_available_beds"], 2)

    def test_realtime_websocket_live_stream(self) -> None:
        from backend.realtime_hub import RealtimeHub

        local_hub = RealtimeHub()
        self.assertEqual(local_hub.mission_phase, "standby")
        local_hub.apply_preset("highway_rollover")
        local_hub.set_time_scale(10)
        self.assertEqual(local_hub.mission_phase, "en_route_scene")
        initial_eta = local_hub.eta_to_scene_sec
        for _ in range(30):
            local_hub.tick(0.5)
        self.assertLess(local_hub.eta_to_scene_sec, initial_eta)
        self.assertGreater(local_hub.ambulance_progress, 0.05)

        client = TestClient(app)
        with client.websocket_connect("/ws/live") as ws:
            frame = ws.receive_json()
            self.assertEqual(frame["type"], "live_tick")
            self.assertIn("server_time", frame)
            self.assertIn("events", frame)
            ws.send_json({"action": "set_time_scale", "time_scale": 1})
            updated = ws.receive_json()
            self.assertEqual(updated["time_scale"], 1)

    def test_realtime_edition_rest_endpoints(self) -> None:
        client = TestClient(app)
        preset = SCENARIO_PRESETS[0].telemetry.model_dump()

        triage_res = client.post("/api/triage", json=preset)
        self.assertEqual(triage_res.status_code, 200)
        self.assertEqual(triage_res.json()["triage_level"], "Critical")

        disp_res = client.post("/api/dispatch", json={"telemetry": preset})
        self.assertEqual(disp_res.status_code, 200)
        self.assertEqual(disp_res.json()["dispatch"]["selected_hospital"]["id"], "hosp_metro_general")

        tg_res = client.post("/api/notify/telegram", json={"telemetry": preset})
        self.assertEqual(tg_res.status_code, 200)
        body = tg_res.json()
        self.assertIn("preview_text", body)
        self.assertIn("reply_markup", body)
        buttons = body["reply_markup"]["inline_keyboard"][0]
        self.assertEqual(buttons[0]["text"], "Apple Maps (Full Route)")
        self.assertEqual(buttons[1]["text"], "Google Maps (Full Route)")
        self.assertIn("maps.apple.com/directions?", buttons[0]["url"])
        self.assertIn("dir_action=navigate", buttons[1]["url"])

        status_res = client.get("/api/integrations/status")
        self.assertEqual(status_res.status_code, 200)
        status_json = status_res.json()
        self.assertIsInstance(status_json["telegram_configured"], bool)
        self.assertIsInstance(status_json["gemini_configured"], bool)
        self.assertNotIn("token", str(status_json).lower())
        self.assertNotIn("api_key", str(status_json).lower())


if __name__ == "__main__":
    unittest.main()

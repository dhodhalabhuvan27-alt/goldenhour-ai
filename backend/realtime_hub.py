from __future__ import annotations

import asyncio
import math
import random
import secrets
import time
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import WebSocket

from .dispatch_engine import INITIAL_AMBULANCES, INITIAL_HOSPITALS, evaluate_dispatch
from .first_aid import build_first_aid_guide
from .integrations import (
    fetch_osrm_route,
    fetch_real_hospitals_overpass,
    send_telegram_alert,
)
from .models import AmbulanceUnit, HospitalFacility, TelemetryInput
from .scenarios import NORMAL_BASELINE_TELEMETRY, SCENARIO_PRESETS
from .triage_engine import evaluate_triage

MissionPhase = Literal[
    "standby",
    "en_route_scene",
    "loading_patient",
    "en_route_hospital",
    "delivered",
]

WAVEFORM_POINTS = 34
LOADING_DURATION_SEC = 12.0


def _clock_label() -> str:
    return datetime.now().strftime("%H:%M:%S")


class RealtimeHub:
    """Authoritative live state broadcaster for WebSocket real-time GoldenHour AI updates."""

    def __init__(self) -> None:
        self.clients: set[WebSocket] = set()
        self._task: asyncio.Task[None] | None = None
        self._last_tick = time.monotonic()
        self._last_bed_drift = time.monotonic()
        self._wave_seq = 0
        self._event_seq = 0
        self._pending_spike: tuple[float, float] | None = None

        self.time_scale: int = 1
        self.hospital_source: str = "synthetic"
        self.route_source: str = "corridor"
        self.last_alert: dict[str, Any] | None = None

        self.ambulances: list[AmbulanceUnit] = [
            a.model_copy(deep=True) for a in INITIAL_AMBULANCES
        ]
        self.hospitals: list[HospitalFacility] = [
            h.model_copy(deep=True) for h in INITIAL_HOSPITALS
        ]
        self.telemetry: TelemetryInput = NORMAL_BASELINE_TELEMETRY.model_copy(
            deep=True
        )
        self.mission_phase: MissionPhase = "standby"
        self.ambulance_progress: float = 0.0
        self.total_scene_sec: float = 200.0
        self.eta_to_scene_sec: float = 200.0
        self.total_hosp_sec: float = 340.0
        self.eta_to_hosp_sec: float = 340.0
        self.loading_sec: float = LOADING_DURATION_SEC
        self.golden_hour_sec: float = 3596.0
        self.reservation: dict[str, Any] | None = None
        self.events: list[dict[str, Any]] = []
        self.waveform: list[dict[str, float]] = []

        self.triage = evaluate_triage(self.telemetry)
        self.dispatch = evaluate_dispatch(
            self.telemetry, self.triage, self.ambulances, self.hospitals
        )
        self.first_aid = build_first_aid_guide(self.telemetry, self.triage)
        self._init_waveform()
        self._start_mission_from_evaluation(inject_spike=False, announce=True)

    def _init_waveform(self) -> None:
        self.waveform = []
        for i in range(WAVEFORM_POINTS):
            jitter = math.sin(i * 0.7) * 0.28 + math.cos(i * 1.3) * 0.14
            self.waveform.append(
                {
                    "t": i,
                    "gForce": round(max(0.4, 1.15 + jitter), 1),
                    "speedDrop": round(max(0.0, 2.2 + jitter * 1.8), 1),
                }
            )
        self._wave_seq = WAVEFORM_POINTS

    def _add_event(
        self, kind: Literal["alert", "dispatch", "bed", "info"], text: str
    ) -> None:
        self._event_seq += 1
        self.events.insert(
            0,
            {
                "id": f"ev-{self._event_seq}",
                "time": _clock_label(),
                "kind": kind,
                "text": text,
            },
        )
        self.events = self.events[:20]

    def _start_mission_from_evaluation(
        self, inject_spike: bool = False, announce: bool = True
    ) -> None:
        self.route_source = "corridor"
        self.triage = evaluate_triage(self.telemetry)
        self.dispatch = evaluate_dispatch(
            self.telemetry, self.triage, self.ambulances, self.hospitals
        )
        self.first_aid = build_first_aid_guide(self.telemetry, self.triage)

        if not self.triage.crash_detected:
            self.mission_phase = "standby"
            self.ambulance_progress = 0.0
            self.total_scene_sec = 0.0
            self.eta_to_scene_sec = 0.0
            self.total_hosp_sec = 0.0
            self.eta_to_hosp_sec = 0.0
            self.loading_sec = LOADING_DURATION_SEC
            self.golden_hour_sec = 3600.0
            self.reservation = None
            if announce:
                self._add_event("info", "Road looks safe — watching sensors live")
            return

        self.total_scene_sec = max(
            18.0, self.dispatch.eta.ambulance_to_scene_min * 60.0
        )
        self.eta_to_scene_sec = self.total_scene_sec
        self.total_hosp_sec = max(
            24.0, self.dispatch.eta.scene_to_hospital_min * 60.0
        )
        self.eta_to_hosp_sec = self.total_hosp_sec
        self.loading_sec = LOADING_DURATION_SEC
        self.ambulance_progress = 0.02
        self.mission_phase = "en_route_scene"
        self.golden_hour_sec = float(self.triage.golden_hour_seconds_remaining)

        if (
            self.reservation
            and self.reservation.get("hospital_id")
            != self.dispatch.selected_hospital.id
        ):
            self.reservation = None

        if inject_spike:
            self._pending_spike = (
                self.telemetry.impact_g_force,
                self.telemetry.speed_drop_kmh,
            )

        if announce:
            self._add_event(
                "alert",
                f"Crash spotted ({self.telemetry.impact_g_force:.1f} G) at {self.telemetry.location_label}",
            )
            if self.dispatch.bypassed_hospitals:
                full = self.dispatch.bypassed_hospitals[0].facility
                self._add_event(
                    "bed", f"Skipped {full.name} — 0 free beds right now"
                )
            self._add_event(
                "dispatch",
                f"{self.dispatch.selected_ambulance.callsign} started driving to the crash",
            )

    def _reset_defaults(self) -> None:
        self.ambulances = [a.model_copy(deep=True) for a in INITIAL_AMBULANCES]
        self.hospitals = [h.model_copy(deep=True) for h in INITIAL_HOSPITALS]
        self.hospital_source = "synthetic"
        self.route_source = "corridor"

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._last_tick = time.monotonic()
            self._last_bed_drift = time.monotonic()
            self._task = asyncio.create_task(self._run_loop())

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self.clients.add(ws)
        await ws.send_json(self.snapshot())

    def disconnect(self, ws: WebSocket) -> None:
        self.clients.discard(ws)

    def apply_preset(self, preset_id: str) -> None:
        if preset_id == "normal_highway":
            self._reset_defaults()
            self.telemetry = NORMAL_BASELINE_TELEMETRY.model_copy(deep=True)
            self._start_mission_from_evaluation(inject_spike=False, announce=True)
            return
        preset = next((p for p in SCENARIO_PRESETS if p.id == preset_id), None)
        if preset is None:
            return
        self._reset_defaults()
        self.reservation = None
        self.telemetry = preset.telemetry.model_copy(deep=True)
        self._start_mission_from_evaluation(inject_spike=True, announce=True)

    def update_telemetry(self, telemetry: TelemetryInput) -> None:
        was_crash = self.triage.crash_detected
        prev_g = self.telemetry.impact_g_force
        self.telemetry = telemetry.model_copy(deep=True)
        changed_g = abs(telemetry.impact_g_force - prev_g) >= 2.0
        self.triage = evaluate_triage(self.telemetry)
        self.dispatch = evaluate_dispatch(
            self.telemetry, self.triage, self.ambulances, self.hospitals
        )
        self.first_aid = build_first_aid_guide(self.telemetry, self.triage)

        if self.triage.crash_detected and not was_crash:
            self._start_mission_from_evaluation(inject_spike=True, announce=True)
        elif not self.triage.crash_detected and was_crash:
            self._start_mission_from_evaluation(inject_spike=False, announce=True)
        elif changed_g and self.triage.crash_detected:
            self._pending_spike = (
                self.telemetry.impact_g_force,
                self.telemetry.speed_drop_kmh,
            )

    def restart_mission(self) -> None:
        self.reservation = None
        self._start_mission_from_evaluation(inject_spike=True, announce=True)

    def set_time_scale(self, scale: int) -> None:
        self.time_scale = 1 if scale <= 1 else 10
        label = (
            "real-world 1x speed"
            if self.time_scale == 1
            else "fast 10x watch speed"
        )
        self._add_event("info", f"Live clock switched to {label}")

    def inject_sensor_spike(
        self,
        g_force: float,
        speed_drop: float,
        lat: float | None = None,
        lng: float | None = None,
        label: str = "Live Device Sensor",
    ) -> None:
        clamped_g = max(0.0, min(60.0, float(g_force)))
        clamped_d = max(0.0, min(180.0, float(speed_drop)))
        updates: dict[str, Any] = {
            "impact_g_force": round(clamped_g, 1),
            "speed_drop_kmh": round(clamped_d, 1),
            "scenario_id": "live_sensor",
            "location_label": label,
        }
        if lat is not None and lng is not None:
            updates["crash_lat"] = round(float(lat), 6)
            updates["crash_lng"] = round(float(lng), 6)
        self.telemetry = self.telemetry.model_copy(update=updates)
        self._add_event("alert", f"Live motion spike detected ({clamped_g:.1f} G)")
        self._start_mission_from_evaluation(inject_spike=True, announce=True)

    def set_hospital_beds(
        self, hospital_id: str, new_available_beds: int
    ) -> dict[str, Any]:
        """Called by the live /hospital staff portal — instantly reroutes ambulance if beds hit 0."""
        hospital = next((h for h in self.hospitals if h.id == hospital_id), None)
        if hospital is None:
            return {"updated": False, "error": "Hospital facility not found"}

        prev_target_id = self.dispatch.selected_hospital.id
        prev_target_name = self.dispatch.selected_hospital.name

        clamped = max(0, min(hospital.total_trauma_beds, int(new_available_beds)))
        hospital.available_trauma_beds = clamped
        hospital.current_load_pct = round(
            ((hospital.total_trauma_beds - clamped) / hospital.total_trauma_beds) * 100
        )

        # Ensure at least one open hospital remains to prevent empty selection edge case
        any_open = any(h.available_trauma_beds > 0 for h in self.hospitals)
        if not any_open:
            hospital.available_trauma_beds = 1
            hospital.current_load_pct = round(
                ((hospital.total_trauma_beds - 1) / hospital.total_trauma_beds) * 100
            )
            self._add_event(
                "bed", f"Kept 1 emergency surge bed open at {hospital.name}"
            )
            return {
                "updated": False,
                "error": "At least 1 surge bed must remain open across the region",
            }

        self.dispatch = evaluate_dispatch(
            self.telemetry, self.triage, self.ambulances, self.hospitals
        )
        new_target = self.dispatch.selected_hospital
        rerouted = new_target.id != prev_target_id

        if rerouted:
            self.reservation = None
            self.total_hosp_sec = max(
                24.0, self.dispatch.eta.scene_to_hospital_min * 60.0
            )
            self.eta_to_hosp_sec = self.total_hosp_sec
            if self.mission_phase in ("en_route_hospital", "delivered"):
                self.mission_phase = "en_route_hospital"
                self.ambulance_progress = 1.05
            self._add_event(
                "alert",
                f"{prev_target_name} filled up — ambulance rerouted to {new_target.name}",
            )
        else:
            self._add_event(
                "bed",
                f"Staff updated {hospital.name}: {clamped} free beds right now",
            )

        return {
            "updated": True,
            "hospital_id": hospital.id,
            "hospital_name": hospital.name,
            "available_trauma_beds": hospital.available_trauma_beds,
            "rerouted": rerouted,
            "new_target_hospital": new_target.name,
        }

    def reset_hospital_beds(self) -> None:
        if self.hospital_source == "openstreetmap":
            for idx, h in enumerate(self.hospitals):
                h.available_trauma_beds = 0 if idx == 0 else max(3, h.total_trauma_beds - 5)
                h.current_load_pct = round(
                    ((h.total_trauma_beds - h.available_trauma_beds) / h.total_trauma_beds) * 100
                )
        else:
            self.hospitals = [h.model_copy(deep=True) for h in INITIAL_HOSPITALS]
        self.reservation = None
        self.dispatch = evaluate_dispatch(
            self.telemetry, self.triage, self.ambulances, self.hospitals
        )
        self._add_event("info", "Hospital staff reset all bed counts")

    def reserve_bed(
        self, hospital_id: str, beds_requested: int = 1
    ) -> dict[str, Any]:
        hospital = next((h for h in self.hospitals if h.id == hospital_id), None)
        if hospital is None:
            return {"confirmed": False, "error": "Hospital facility not found"}
        if hospital.available_trauma_beds <= 0:
            return {
                "confirmed": False,
                "error": f"{hospital.name} has 0 available trauma beds",
            }

        beds_reserved = min(max(1, beds_requested), hospital.available_trauma_beds)
        hospital.available_trauma_beds = max(
            0, hospital.available_trauma_beds - beds_reserved
        )
        hospital.current_load_pct = round(
            ((hospital.total_trauma_beds - hospital.available_trauma_beds) / hospital.total_trauma_beds) * 100
        )
        code = f"GH-{secrets.token_hex(2).upper()}"
        res = {
            "confirmed": True,
            "confirmation_code": code,
            "hospital_id": hospital.id,
            "hospital_name": hospital.name,
            "beds_reserved": beds_reserved,
            "remaining_available_beds": hospital.available_trauma_beds,
            "reserved_at": datetime.now(timezone.utc).isoformat(),
            "message": f"Held {beds_reserved} trauma bed{'s' if beds_reserved != 1 else ''} at {hospital.name}",
        }
        self.reservation = res
        self.dispatch = evaluate_dispatch(
            self.telemetry, self.triage, self.ambulances, self.hospitals
        )
        self._add_event("bed", f"Held free bed at {hospital.name} ({code})")
        return res

    async def apply_osrm_routes(self) -> dict[str, Any]:
        """Upgrade active dispatch & hospital transfer polylines using live public OSRM."""
        amb = self.dispatch.selected_ambulance
        hosp = self.dispatch.selected_hospital
        c_lat, c_lng = self.telemetry.crash_lat, self.telemetry.crash_lng

        leg1, leg2 = await asyncio.gather(
            fetch_osrm_route(amb.lat, amb.lng, c_lat, c_lng),
            fetch_osrm_route(c_lat, c_lng, hosp.lat, hosp.lng),
        )
        updated = False
        if leg1:
            self.dispatch.dispatch_route = leg1["route"]
            self.dispatch.eta.ambulance_to_scene_min = leg1["duration_min"]
            self.total_scene_sec = max(18.0, leg1["duration_min"] * 60.0)
            self.eta_to_scene_sec = min(self.eta_to_scene_sec, self.total_scene_sec)
            updated = True
        if leg2:
            self.dispatch.hospital_route = leg2["route"]
            self.dispatch.eta.scene_to_hospital_min = leg2["duration_min"]
            self.total_hosp_sec = max(24.0, leg2["duration_min"] * 60.0)
            self.eta_to_hosp_sec = min(self.eta_to_hosp_sec, self.total_hosp_sec)
            updated = True

        if updated:
            total = round(
                self.dispatch.eta.ambulance_to_scene_min
                + self.dispatch.eta.scene_to_hospital_min,
                1,
            )
            self.dispatch.eta.total_golden_hour_arrival_min = total
            self.route_source = "osrm"
            self._add_event(
                "info",
                f"Real road routes loaded from OSRM ({total:.1f} min total)",
            )
        else:
            self._add_event(
                "info", "OSRM unavailable — kept built-in road route"
            )
        return {"updated": updated, "route_source": self.route_source}

    async def load_real_area(
        self, lat: float, lng: float, label: str = "Live GPS Location"
    ) -> dict[str, Any]:
        """Pull real nearby hospitals from OpenStreetMap Overpass and real roads from OSRM."""
        real_hospitals, h_source = await fetch_real_hospitals_overpass(lat, lng)
        if real_hospitals:
            self.hospitals = real_hospitals
            self.hospital_source = h_source
            # Stage 5 ambulances in realistic ring around the real GPS crash site
            offsets = [
                (0.015, -0.012),
                (-0.008, -0.021),
                (0.021, 0.017),
                (-0.017, 0.008),
                (-0.024, -0.004),
            ]
            self.ambulances = [
                base.model_copy(
                    update={
                        "lat": round(lat + offsets[i][0], 6),
                        "lng": round(lng + offsets[i][1], 6),
                    }
                )
                for i, base in enumerate(INITIAL_AMBULANCES)
            ]
            self.telemetry = self.telemetry.model_copy(
                update={
                    "crash_lat": round(lat, 6),
                    "crash_lng": round(lng, 6),
                    "location_label": label,
                    "scenario_id": "live_gps",
                }
            )
            self.reservation = None
            self._start_mission_from_evaluation(inject_spike=False, announce=True)
            self._add_event(
                "info",
                f"Loaded {len(real_hospitals)} real hospitals from OpenStreetMap",
            )
        else:
            self._add_event(
                "info", "OpenStreetMap unavailable — kept local corridor hospitals"
            )

        route_info = await self.apply_osrm_routes()
        return {
            "hospital_source": self.hospital_source,
            "hospital_count": len(self.hospitals),
            "route_source": route_info["route_source"],
        }

    async def trigger_telegram_alert(self) -> dict[str, Any]:
        result = await send_telegram_alert(
            self.telemetry, self.triage, self.dispatch
        )
        self.last_alert = result
        self._add_event(
            "alert" if result["sent"] else "info",
            "Live Telegram alert sent"
            if result["sent"]
            else "Alert message preview created with Google Maps links",
        )
        return result

    def tick(self, dt_real: float) -> None:
        dt = max(0.05, min(1.0, dt_real))
        sim_dt = dt * self.time_scale

        self._wave_seq += 1
        if self._pending_spike is not None:
            g_val, d_val = self._pending_spike
            self._pending_spike = None
        else:
            jitter = (
                math.sin(self._wave_seq * 0.65) * 0.28
                + math.cos(self._wave_seq * 1.1) * 0.16
            )
            g_val = max(0.4, 1.15 + jitter)
            d_val = max(0.0, 2.0 + math.sin(self._wave_seq * 0.5) * 1.2)
        self.waveform.append(
            {
                "t": self._wave_seq,
                "gForce": round(g_val, 1),
                "speedDrop": round(d_val, 1),
            }
        )
        if len(self.waveform) > WAVEFORM_POINTS:
            self.waveform = self.waveform[-WAVEFORM_POINTS:]

        if self.triage.crash_detected:
            self.golden_hour_sec = max(0.0, self.golden_hour_sec - dt)

            if self.mission_phase == "en_route_scene":
                self.eta_to_scene_sec = max(0.0, self.eta_to_scene_sec - sim_dt)
                prog = (
                    1.0 - (self.eta_to_scene_sec / self.total_scene_sec)
                    if self.total_scene_sec > 0
                    else 1.0
                )
                self.ambulance_progress = round(min(1.0, max(0.0, prog)), 4)
                if self.eta_to_scene_sec <= 0:
                    self.mission_phase = "loading_patient"
                    self.loading_sec = LOADING_DURATION_SEC
                    self._add_event(
                        "dispatch",
                        f"{self.dispatch.selected_ambulance.callsign} arrived at the crash",
                    )

            elif self.mission_phase == "loading_patient":
                self.loading_sec = max(0.0, self.loading_sec - sim_dt)
                self.ambulance_progress = 1.0
                if self.loading_sec <= 0:
                    self.mission_phase = "en_route_hospital"
                    self._add_event(
                        "dispatch",
                        f"Patient loaded — heading to {self.dispatch.selected_hospital.name}",
                    )

            elif self.mission_phase == "en_route_hospital":
                self.eta_to_hosp_sec = max(0.0, self.eta_to_hosp_sec - sim_dt)
                prog = (
                    1.0 - (self.eta_to_hosp_sec / self.total_hosp_sec)
                    if self.total_hosp_sec > 0
                    else 1.0
                )
                self.ambulance_progress = round(min(2.0, 1.0 + max(0.0, prog)), 4)
                if self.eta_to_hosp_sec <= 0:
                    self.mission_phase = "delivered"
                    self._add_event(
                        "bed",
                        f"Patient safely reached free bed at {self.dispatch.selected_hospital.name}",
                    )

        now = time.monotonic()
        if now - self._last_bed_drift >= 32.0:
            self._last_bed_drift = now
            candidates = [
                h
                for h in self.hospitals
                if h.available_trauma_beds > 0
                and h.id != self.dispatch.selected_hospital.id
            ]
            if candidates:
                fac = random.choice(candidates)
                delta = random.choice([-1, 1])
                updated = max(
                    1, min(fac.total_trauma_beds - 2, fac.available_trauma_beds + delta)
                )
                if updated != fac.available_trauma_beds:
                    fac.available_trauma_beds = updated
                    fac.current_load_pct = round(
                        ((fac.total_trauma_beds - updated) / fac.total_trauma_beds)
                        * 100
                    )
                    self._add_event(
                        "bed",
                        f"{fac.name} updated: {updated} free beds available",
                    )

    def snapshot(self) -> dict[str, Any]:
        return {
            "type": "live_tick",
            "server_time": _clock_label(),
            "server_iso": datetime.now(timezone.utc).isoformat(),
            "time_scale": self.time_scale,
            "hospital_source": self.hospital_source,
            "route_source": self.route_source,
            "last_alert": self.last_alert,
            "mission_phase": self.mission_phase,
            "ambulance_progress": self.ambulance_progress,
            "eta_to_scene_sec": round(self.eta_to_scene_sec, 1),
            "eta_to_hospital_sec": round(self.eta_to_hosp_sec, 1),
            "loading_sec": round(self.loading_sec, 1),
            "golden_hour_seconds": int(round(self.golden_hour_sec)),
            "ambulances": [a.model_dump() for a in self.ambulances],
            "hospitals": [h.model_dump() for h in self.hospitals],
            "telemetry": self.telemetry.model_dump(),
            "evaluation": {
                "evaluated_at": datetime.now(timezone.utc).isoformat(),
                "telemetry": self.telemetry.model_dump(),
                "triage": self.triage.model_dump(),
                "dispatch": self.dispatch.model_dump(),
                "first_aid": self.first_aid.model_dump(),
            },
            "reservation": self.reservation,
            "waveform": self.waveform,
            "events": self.events,
            "connected_clients": len(self.clients),
        }

    async def broadcast(self) -> None:
        if not self.clients:
            return
        payload = self.snapshot()
        dead: list[WebSocket] = []
        for ws in list(self.clients):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    async def _run_loop(self) -> None:
        while True:
            await asyncio.sleep(0.5)
            now = time.monotonic()
            dt = now - self._last_tick
            self._last_tick = now
            self.tick(dt)
            await self.broadcast()


hub = RealtimeHub()

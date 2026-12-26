from __future__ import annotations

import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .dispatch_engine import INITIAL_AMBULANCES, INITIAL_HOSPITALS, evaluate_dispatch
from .first_aid import build_first_aid_guide
from .integrations import ask_bystander_ai
from .models import (
    CoordinatePoint,
    EvaluateResponse,
    ReserveBedRequest,
    ReserveBedResponse,
    StateResponse,
    TelemetryInput,
)
from .realtime_hub import hub
from .scenarios import BASELINE_IMPACT, SCENARIO_PRESETS
from .triage_engine import evaluate_triage


def _load_dotenv() -> None:
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if not env_path.is_file():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        clean = line.strip()
        if not clean or clean.startswith("#") or "=" not in clean:
            continue
        key, value = clean.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


_load_dotenv()


class UpdateBedsRequest(BaseModel):
    hospital_id: str
    available_trauma_beds: int = Field(..., ge=0, le=60)


class LoadRealAreaRequest(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    label: str = "Live GPS Location"


class FirstAidAskRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=400)
    telemetry: TelemetryInput | None = None


class DispatchRequest(BaseModel):
    telemetry: TelemetryInput
    hospitals: list[dict] | None = None


class TelegramNotifyRequest(BaseModel):
    message: str | None = None
    telemetry: TelemetryInput | None = None
    hospitals: list[dict] | None = None
    context_tag: str = "Dispatch Alert"


class IoTTelemetryPayload(BaseModel):
    impact_g_force: float = Field(..., ge=0.0, le=60.0)
    speed_drop_kmh: float = Field(0.0, ge=0.0, le=180.0)
    lat: float | None = Field(None, ge=-90.0, le=90.0)
    lng: float | None = Field(None, ge=-180.0, le=180.0)
    device_id: str = "ESP32-MPU6050"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    hub.start()
    try:
        yield
    finally:
        await hub.stop()


app = FastAPI(
    title="GoldenHour AI API",
    description="Real-time crash triage, Overpass/OSRM routing, Hospital Portal bed sync, Telegram alerts, and AI first-aid backend",
    version="2.1.0",
    lifespan=lifespan,
)

allowed_origins = os.getenv(
    "GOLDENHOUR_CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in allowed_origins if origin.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "goldenhour-ai",
        "realtime": "websocket",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/state", response_model=StateResponse)
def get_state() -> StateResponse:
    return StateResponse(
        ambulances=hub.ambulances,
        hospitals=hub.hospitals,
        presets=SCENARIO_PRESETS,
        baseline_impact=BASELINE_IMPACT,
        map_center=CoordinatePoint(lat=30.2685, lng=-97.7425),
    )


@app.get("/api/live/snapshot")
def get_live_snapshot() -> dict:
    return hub.snapshot()


@app.post("/api/evaluate", response_model=EvaluateResponse)
def evaluate_incident(telemetry: TelemetryInput) -> EvaluateResponse:
    triage = evaluate_triage(telemetry)
    dispatch = evaluate_dispatch(
        telemetry, triage, INITIAL_AMBULANCES, INITIAL_HOSPITALS
    )
    first_aid = build_first_aid_guide(telemetry, triage)
    return EvaluateResponse(
        evaluated_at=datetime.now(timezone.utc).isoformat(),
        telemetry=telemetry,
        triage=triage,
        dispatch=dispatch,
        first_aid=first_aid,
    )


@app.post("/api/triage")
def triage_endpoint(telemetry: TelemetryInput) -> dict:
    """Deterministic crash detection and injury severity scoring."""
    return evaluate_triage(telemetry).model_dump()


@app.post("/api/dispatch")
def dispatch_endpoint(request: DispatchRequest) -> dict:
    """Deterministic ambulance and open-bed trauma hospital matching."""
    from .models import HospitalFacility

    triage = evaluate_triage(request.telemetry)
    facilities = (
        [HospitalFacility(**h) for h in request.hospitals]
        if request.hospitals
        else INITIAL_HOSPITALS
    )
    dispatch = evaluate_dispatch(
        request.telemetry, triage, INITIAL_AMBULANCES, facilities
    )
    return {
        "triage": triage.model_dump(),
        "dispatch": dispatch.model_dump(),
    }


@app.get("/api/integrations/status")
def integrations_status() -> dict:
    """Return non-secret availability booleans for server-side integrations."""
    return {
        "telegram_configured": bool(
            os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
            and os.getenv("TELEGRAM_CHAT_ID", "").strip()
        ),
        "gemini_configured": bool(os.getenv("GEMINI_API_KEY", "").strip()),
        "routing": "osrm",
        "hospitals": "overpass",
    }


@app.post("/api/notify/telegram")
async def notify_telegram_endpoint(request: TelegramNotifyRequest) -> dict:
    """Send live Telegram alert using server-side env vars only (never accepts secrets from browser)."""
    from .integrations import send_telegram_alert
    from .models import HospitalFacility

    tel = request.telemetry or hub.telemetry
    facilities = (
        [HospitalFacility(**h) for h in request.hospitals]
        if request.hospitals
        else hub.hospitals
    )
    triage = evaluate_triage(tel)
    dispatch = evaluate_dispatch(tel, triage, hub.ambulances, facilities)
    return await send_telegram_alert(tel, triage, dispatch)


@app.post("/api/dispatch/reserve", response_model=ReserveBedResponse)
async def reserve_trauma_bed(request: ReserveBedRequest) -> ReserveBedResponse:
    result = hub.reserve_bed(request.hospital_id, request.beds_requested)
    if not result.get("confirmed"):
        msg = result.get("error", "Unable to reserve bed")
        status = 404 if "not found" in msg.lower() else 409
        raise HTTPException(status_code=status, detail=msg)
    await hub.broadcast()
    return ReserveBedResponse(**result)


@app.post("/api/hospitals/beds")
async def update_hospital_beds(request: UpdateBedsRequest) -> dict:
    result = hub.set_hospital_beds(
        request.hospital_id, request.available_trauma_beds
    )
    if not result.get("updated"):
        msg = result.get("error", "Could not update bed count")
        status = 404 if "not found" in msg.lower() else 409
        raise HTTPException(status_code=status, detail=msg)
    await hub.broadcast()
    return result


@app.post("/api/iot/telemetry")
async def ingest_iot_telemetry(payload: IoTTelemetryPayload) -> dict:
    """Webhook for ESP32 / MPU6050 / NEO-6M GPS hardware or OBD-II bridges."""
    hub.inject_sensor_spike(
        payload.impact_g_force,
        payload.speed_drop_kmh,
        payload.lat,
        payload.lng,
        label=f"Hardware {payload.device_id}",
    )
    await hub.broadcast()
    return {
        "accepted": True,
        "device_id": payload.device_id,
        "triage_level": hub.triage.triage_level,
        "severity_score": hub.triage.severity_score,
        "assigned_ambulance": hub.dispatch.selected_ambulance.callsign,
        "assigned_hospital": hub.dispatch.selected_hospital.name,
    }


@app.post("/api/integrations/load-real-area")
async def load_real_area(request: LoadRealAreaRequest) -> dict:
    result = await hub.load_real_area(request.lat, request.lng, request.label)
    await hub.broadcast()
    return result


@app.post("/api/integrations/osrm-routes")
async def refresh_osrm_routes() -> dict:
    result = await hub.apply_osrm_routes()
    await hub.broadcast()
    return result


@app.post("/api/alerts/telegram")
async def send_alert() -> dict:
    result = await hub.trigger_telegram_alert()
    await hub.broadcast()
    return result


@app.post("/api/first-aid/ask")
async def ask_first_aid(request: FirstAidAskRequest) -> dict:
    tel = request.telemetry or hub.telemetry
    triage = evaluate_triage(tel)
    return await ask_bystander_ai(request.question, tel, triage)


@app.websocket("/ws/live")
async def websocket_live(ws: WebSocket) -> None:
    await hub.connect(ws)
    try:
        while True:
            msg = await ws.receive_json()
            action = msg.get("action")
            if action == "trigger_preset":
                hub.apply_preset(str(msg.get("preset_id", "highway_rollover")))
            elif action == "update_telemetry" and isinstance(
                msg.get("telemetry"), dict
            ):
                tel = TelemetryInput(**msg["telemetry"])
                hub.update_telemetry(tel)
            elif action == "reserve_bed":
                hub.reserve_bed(
                    str(msg.get("hospital_id", "")),
                    int(msg.get("beds_requested", 1)),
                )
            elif action == "set_hospital_beds":
                hub.set_hospital_beds(
                    str(msg.get("hospital_id", "")),
                    int(msg.get("available_trauma_beds", 0)),
                )
            elif action == "reset_hospital_beds":
                hub.reset_hospital_beds()
            elif action == "set_time_scale":
                hub.set_time_scale(int(msg.get("time_scale", 10)))
            elif action == "sensor_spike":
                hub.inject_sensor_spike(
                    float(msg.get("g_force", 22.0)),
                    float(msg.get("speed_drop", 60.0)),
                    msg.get("lat"),
                    msg.get("lng"),
                )
            elif action == "restart_mission":
                hub.restart_mission()
            elif action == "load_osrm_routes":
                await hub.apply_osrm_routes()
            elif action == "load_real_area":
                await hub.load_real_area(
                    float(msg.get("lat", hub.telemetry.crash_lat)),
                    float(msg.get("lng", hub.telemetry.crash_lng)),
                    str(msg.get("label", "Live GPS Location")),
                )
            elif action == "send_alert":
                await hub.trigger_telegram_alert()
            await hub.broadcast()
    except WebSocketDisconnect:
        hub.disconnect(ws)
    except Exception:
        hub.disconnect(ws)

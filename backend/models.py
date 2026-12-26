from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field

ConsciousnessStatus = Literal["responsive", "unresponsive", "unknown"]
TriageLevel = Literal["Low", "Moderate", "Severe", "Critical"]
CareTier = Literal["BLS", "ALS"]


class TelemetryInput(BaseModel):
    impact_g_force: float = Field(..., ge=0.0, le=60.0)
    speed_drop_kmh: float = Field(..., ge=0.0, le=180.0)
    airbag_deployed: bool = False
    vehicle_rollover: bool = False
    occupant_count: int = Field(1, ge=1, le=8)
    consciousness_status: ConsciousnessStatus = "responsive"
    crash_lat: float = Field(30.2720, ge=-90.0, le=90.0)
    crash_lng: float = Field(default=-97.7485, ge=-180.0, le=180.0)
    scenario_id: str | None = None
    location_label: str = "North Expressway Junction"


class ScoreBreakdownItem(BaseModel):
    factor: str
    points: int
    detail: str


class TriageResult(BaseModel):
    crash_detected: bool
    triage_level: TriageLevel
    severity_score: int
    recommended_care_tier: CareTier
    estimated_injury_profile: list[str]
    spinal_risk: bool
    hemorrhage_risk: bool
    head_injury_risk: bool
    chest_trauma_risk: bool
    golden_hour_seconds_remaining: int
    detection_latency_seconds: int
    score_breakdown: list[ScoreBreakdownItem]
    summary: str


class AmbulanceUnit(BaseModel):
    id: str
    callsign: str
    tier: CareTier
    station: str
    lat: float
    lng: float
    speed_kmh: float
    equipment: list[str]
    status: Literal["available", "dispatched"] = "available"


class HospitalFacility(BaseModel):
    id: str
    name: str
    trauma_level: int
    trauma_label: str
    lat: float
    lng: float
    total_trauma_beds: int
    available_trauma_beds: int
    neuro_ready: bool
    ortho_ready: bool
    current_load_pct: int


class CoordinatePoint(BaseModel):
    lat: float
    lng: float


class AmbulanceCandidate(BaseModel):
    unit: AmbulanceUnit
    distance_km: float
    eta_min: float
    tier_match: bool
    score: float
    selected: bool
    reason: str


class HospitalCandidate(BaseModel):
    facility: HospitalFacility
    distance_km: float
    eta_from_scene_min: float
    score: float
    selected: bool
    bypassed: bool
    reason: str


class EtaBreakdown(BaseModel):
    ambulance_to_scene_min: float
    scene_to_hospital_min: float
    total_golden_hour_arrival_min: float
    manual_dispatch_baseline_min: float
    minutes_saved: float
    survival_probability_lift_pct: float


class DispatchResult(BaseModel):
    dispatch_active: bool
    selected_ambulance: AmbulanceUnit
    backup_ambulance: AmbulanceUnit | None = None
    selected_hospital: HospitalFacility
    bypassed_hospitals: list[HospitalCandidate]
    ambulance_candidates: list[AmbulanceCandidate]
    hospital_candidates: list[HospitalCandidate]
    dispatch_route: list[CoordinatePoint]
    hospital_route: list[CoordinatePoint]
    bypass_route: list[CoordinatePoint] | None = None
    eta: EtaBreakdown
    multi_unit_required: bool
    decision_rationale: str


class FirstAidStep(BaseModel):
    id: str
    title: str
    instruction: str
    priority: Literal["immediate", "urgent", "monitor"]
    trigger_reason: str
    voice_text: str


class FirstAidGuide(BaseModel):
    headline: str
    spinal_warning_active: bool
    steps: list[FirstAidStep]
    critical_donts: list[str]
    full_voice_script: str


class ScenarioPreset(BaseModel):
    id: str
    name: str
    description: str
    location_label: str
    telemetry: TelemetryInput
    expected_highlight: str


class ImpactMetrics(BaseModel):
    avg_dispatch_seconds: float
    golden_hour_minutes_saved: float
    bed_match_accuracy_pct: float
    survival_probability_lift_pct: float
    simulated_incidents_analyzed: int


class EvaluateResponse(BaseModel):
    evaluated_at: str
    telemetry: TelemetryInput
    triage: TriageResult
    dispatch: DispatchResult
    first_aid: FirstAidGuide


class StateResponse(BaseModel):
    ambulances: list[AmbulanceUnit]
    hospitals: list[HospitalFacility]
    presets: list[ScenarioPreset]
    baseline_impact: ImpactMetrics
    map_center: CoordinatePoint


class ReserveBedRequest(BaseModel):
    hospital_id: str
    incident_id: str = "GH-ACTIVE"
    beds_requested: int = Field(1, ge=1, le=6)


class ReserveBedResponse(BaseModel):
    confirmed: bool
    confirmation_code: str
    hospital_id: str
    hospital_name: str
    beds_reserved: int
    remaining_available_beds: int
    reserved_at: str
    message: str

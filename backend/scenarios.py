from __future__ import annotations

from .models import ImpactMetrics, ScenarioPreset, TelemetryInput

NORMAL_BASELINE_TELEMETRY = TelemetryInput(
    impact_g_force=1.2,
    speed_drop_kmh=4.0,
    airbag_deployed=False,
    vehicle_rollover=False,
    occupant_count=2,
    consciousness_status="responsive",
    crash_lat=30.2720,
    crash_lng=-97.7485,
    scenario_id="normal_highway",
    location_label="North Expressway Junction",
)

SCENARIO_PRESETS: list[ScenarioPreset] = [
    ScenarioPreset(
        id="highway_rollover",
        name="Highway Rollover Critical",
        description="High-speed median strike with rollover, airbag deployment, and unresponsive driver",
        location_label="North Expressway Junction",
        expected_highlight="Triggers spinal lock warning, ALS Medic 01 dispatch, and bypasses full St. Jude Trauma",
        telemetry=TelemetryInput(
            impact_g_force=34.0,
            speed_drop_kmh=96.0,
            airbag_deployed=True,
            vehicle_rollover=True,
            occupant_count=2,
            consciousness_status="unresponsive",
            crash_lat=30.2720,
            crash_lng=-97.7485,
            scenario_id="highway_rollover",
            location_label="North Expressway Junction",
        ),
    ),
    ScenarioPreset(
        id="two_wheeler_moderate",
        name="Two-Wheeler Intersection Moderate",
        description="Side-impact urban crossing collision with rider responsive and moderate deceleration",
        location_label="East Arterial Crossing",
        expected_highlight="Assigns BLS Rescue 02 and routes to closer open Harborview Community beds",
        telemetry=TelemetryInput(
            impact_g_force=16.0,
            speed_drop_kmh=48.0,
            airbag_deployed=False,
            vehicle_rollover=False,
            occupant_count=1,
            consciousness_status="responsive",
            crash_lat=30.2545,
            crash_lng=-97.7280,
            scenario_id="two_wheeler_moderate",
            location_label="East Arterial Crossing",
        ),
    ),
    ScenarioPreset(
        id="multi_vehicle_pileup",
        name="Multi-Vehicle Pileup",
        description="Chain-reaction expressway collision involving five occupants with mixed consciousness status",
        location_label="Northeast Highway Interchange",
        expected_highlight="Flags backup ambulance dispatch and verifies open Level I bed capacity",
        telemetry=TelemetryInput(
            impact_g_force=26.5,
            speed_drop_kmh=78.0,
            airbag_deployed=True,
            vehicle_rollover=False,
            occupant_count=5,
            consciousness_status="unknown",
            crash_lat=30.2895,
            crash_lng=-97.7295,
            scenario_id="multi_vehicle_pileup",
            location_label="Northeast Highway Interchange",
        ),
    ),
]

BASELINE_IMPACT = ImpactMetrics(
    avg_dispatch_seconds=4.8,
    golden_hour_minutes_saved=12.6,
    bed_match_accuracy_pct=98.4,
    survival_probability_lift_pct=24.2,
    simulated_incidents_analyzed=128,
)

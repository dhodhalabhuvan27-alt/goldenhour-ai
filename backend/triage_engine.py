from __future__ import annotations

from .models import (
    CareTier,
    ScoreBreakdownItem,
    TelemetryInput,
    TriageLevel,
    TriageResult,
)


def evaluate_triage(telemetry: TelemetryInput) -> TriageResult:
    """Deterministically detect crash impact and compute injury severity (0-100)."""
    breakdown: list[ScoreBreakdownItem] = []

    # Impact G-force contribution (0 to 32 points)
    g = telemetry.impact_g_force
    if g < 3.0:
        g_pts = 0
        g_detail = "Normal driving load"
    elif g < 8.0:
        g_pts = round((g - 3.0) * 1.6)
        g_detail = "Minor deceleration spike"
    elif g < 18.0:
        g_pts = round(8 + (g - 8.0) * 1.2)
        g_detail = "Moderate-to-high collision impulse"
    else:
        g_pts = min(32, round(20 + (g - 18.0) * 0.6))
        g_detail = "Severe structural impact G-load"
    if g_pts > 0:
        breakdown.append(
            ScoreBreakdownItem(factor="Impact G-force", points=g_pts, detail=g_detail)
        )

    # Speed drop contribution (0 to 24 points)
    drop = telemetry.speed_drop_kmh
    if drop < 15.0:
        d_pts = 0
        d_detail = "No abrupt stop"
    elif drop < 45.0:
        d_pts = round((drop - 15.0) * 0.3)
        d_detail = "Urban braking or glancing impact"
    elif drop < 80.0:
        d_pts = round(9 + (drop - 45.0) * 0.25)
        d_detail = "High-energy rapid deceleration"
    else:
        d_pts = min(24, round(18 + (drop - 80.0) * 0.12))
        d_detail = "Extreme momentum transfer"
    if d_pts > 0:
        breakdown.append(
            ScoreBreakdownItem(factor="Speed drop", points=d_pts, detail=d_detail)
        )

    # Rollover bonus (+18 points)
    r_pts = 18 if telemetry.vehicle_rollover else 0
    if r_pts > 0:
        breakdown.append(
            ScoreBreakdownItem(
                factor="Vehicle rollover",
                points=r_pts,
                detail="Elevated axial and cervical spinal load",
            )
        )

    # Airbag deployment (+8 points)
    a_pts = 8 if telemetry.airbag_deployed else 0
    if a_pts > 0:
        breakdown.append(
            ScoreBreakdownItem(
                factor="Airbag deployment",
                points=a_pts,
                detail="Safety threshold exceeded during collision",
            )
        )

    # Consciousness status (0 / +10 / +20)
    if telemetry.consciousness_status == "unresponsive":
        c_pts = 20
        c_detail = "High risk of airway loss or head trauma"
    elif telemetry.consciousness_status == "unknown":
        c_pts = 10
        c_detail = "Unverified responsiveness elevates priority"
    else:
        c_pts = 0
        c_detail = "Occupant reported responsive"
    if c_pts > 0:
        breakdown.append(
            ScoreBreakdownItem(
                factor="Consciousness status", points=c_pts, detail=c_detail
            )
        )

    # Multi-occupant load modifier (0 to 6 points)
    o_pts = min(6, max(0, telemetry.occupant_count - 1) * 2)
    if o_pts > 0:
        breakdown.append(
            ScoreBreakdownItem(
                factor="Multiple occupants",
                points=o_pts,
                detail=f"{telemetry.occupant_count} occupants require triage capacity",
            )
        )

    severity_score = min(100, sum(item.points for item in breakdown))

    crash_detected = (
        severity_score >= 22
        or g >= 6.0
        or telemetry.airbag_deployed
        or telemetry.vehicle_rollover
        or drop >= 35.0
    )

    triage_level: TriageLevel
    if severity_score >= 75:
        triage_level = "Critical"
    elif severity_score >= 50:
        triage_level = "Severe"
    elif severity_score >= 25:
        triage_level = "Moderate"
    else:
        triage_level = "Low"

    spinal_risk = crash_detected and (telemetry.vehicle_rollover or g >= 20.0)
    hemorrhage_risk = crash_detected and (
        g >= 18.0 or drop >= 55.0 or (telemetry.airbag_deployed and drop >= 45.0)
    )
    head_injury_risk = crash_detected and (
        telemetry.consciousness_status == "unresponsive"
        or telemetry.vehicle_rollover
        or g >= 22.0
    )
    chest_trauma_risk = crash_detected and (
        telemetry.airbag_deployed and drop >= 40.0
    )

    injury_profile: list[str] = []
    if not crash_detected:
        injury_profile.append("No crash signature detected")
    else:
        if spinal_risk:
            injury_profile.append("Potential cervical or spinal trauma")
        if hemorrhage_risk:
            injury_profile.append("Severe external or internal hemorrhage risk")
        if head_injury_risk:
            injury_profile.append("Possible traumatic brain injury or airway risk")
        if chest_trauma_risk:
            injury_profile.append("Blunt thoracic or seatbelt trauma risk")
        if telemetry.occupant_count >= 3:
            injury_profile.append("Multi-casualty scene triage required")
        if not injury_profile:
            injury_profile.append("Soft-tissue injury and extremity fracture risk")

    recommended_care_tier: CareTier = (
        "ALS"
        if (
            triage_level in ("Severe", "Critical")
            or telemetry.consciousness_status == "unresponsive"
            or spinal_risk
        )
        else "BLS"
    )

    # Automated telemetry detection takes seconds instead of minutes
    if not crash_detected:
        detection_latency_seconds = 0
        golden_hour_remaining = 3600
        summary = "Nominal vehicle telemetry with no emergency dispatch triggered"
    else:
        detection_latency_seconds = 4 if g >= 20.0 else 6
        # Reserve slight telemetry processing overhead from 60-minute window
        golden_hour_remaining = 3600 - detection_latency_seconds
        summary = (
            f"{triage_level} crash pattern scored {severity_score}/100; "
            f"{recommended_care_tier} unit required for {telemetry.occupant_count} occupant"
            f"{'s' if telemetry.occupant_count != 1 else ''}"
        )

    return TriageResult(
        crash_detected=crash_detected,
        triage_level=triage_level,
        severity_score=severity_score,
        recommended_care_tier=recommended_care_tier,
        estimated_injury_profile=injury_profile,
        spinal_risk=spinal_risk,
        hemorrhage_risk=hemorrhage_risk,
        head_injury_risk=head_injury_risk,
        chest_trauma_risk=chest_trauma_risk,
        golden_hour_seconds_remaining=golden_hour_remaining,
        detection_latency_seconds=detection_latency_seconds,
        score_breakdown=breakdown,
        summary=summary,
    )

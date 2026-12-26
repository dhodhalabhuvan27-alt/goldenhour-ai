from __future__ import annotations

import math
from typing import Sequence

from .models import (
    AmbulanceCandidate,
    AmbulanceUnit,
    CoordinatePoint,
    DispatchResult,
    EtaBreakdown,
    HospitalCandidate,
    HospitalFacility,
    TelemetryInput,
    TriageResult,
)

ROAD_WINDING_FACTOR = 1.28
HOSPITAL_TRANSFER_SPEED_KMH = 44.0

INITIAL_AMBULANCES: list[AmbulanceUnit] = [
    AmbulanceUnit(
        id="amb_med01",
        callsign="Medic 01",
        tier="ALS",
        station="Northside Bay",
        lat=30.2865,
        lng=-97.7590,
        speed_kmh=52.0,
        equipment=[
            "Ventilator",
            "Defibrillator",
            "Spinal board",
            "Trauma airway kit",
            "Hemostatic pack",
        ],
    ),
    AmbulanceUnit(
        id="amb_med04",
        callsign="Medic 04",
        tier="ALS",
        station="Central Expressway",
        lat=30.2640,
        lng=-97.7685,
        speed_kmh=54.0,
        equipment=[
            "Cardiac monitor",
            "Airway kit",
            "Pelvic binder",
            "Fluid warmer",
            "Cervical collar",
        ],
    ),
    AmbulanceUnit(
        id="amb_med07",
        callsign="Medic 07",
        tier="ALS",
        station="East Ridge Hub",
        lat=30.2940,
        lng=-97.7155,
        speed_kmh=50.0,
        equipment=[
            "Ventilator",
            "Tourniquet pack",
            "Cervical collar",
            "Defibrillator",
            "Hemostatic gauze",
        ],
    ),
    AmbulanceUnit(
        id="amb_bls02",
        callsign="Rescue 02",
        tier="BLS",
        station="South Crossing",
        lat=30.2525,
        lng=-97.7410,
        speed_kmh=46.0,
        equipment=[
            "AED",
            "Pressure bandages",
            "Splint kit",
            "Oxygen",
            "Neck brace",
        ],
    ),
    AmbulanceUnit(
        id="amb_bls05",
        callsign="Rescue 05",
        tier="BLS",
        station="Riverbend Post",
        lat=30.2410,
        lng=-97.7305,
        speed_kmh=45.0,
        equipment=[
            "AED",
            "Trauma dressings",
            "Immobilizer",
            "Burn kit",
            "Oxygen",
        ],
    ),
]

INITIAL_HOSPITALS: list[HospitalFacility] = [
    HospitalFacility(
        id="hosp_st_jude",
        name="St. Jude Trauma Center",
        trauma_level=2,
        trauma_label="Level II",
        lat=30.2668,
        lng=-97.7340,
        total_trauma_beds=14,
        available_trauma_beds=0,
        neuro_ready=False,
        ortho_ready=True,
        current_load_pct=100,
    ),
    HospitalFacility(
        id="hosp_metro_general",
        name="Metro General Trauma",
        trauma_level=1,
        trauma_label="Level I",
        lat=30.2960,
        lng=-97.7580,
        total_trauma_beds=20,
        available_trauma_beds=4,
        neuro_ready=True,
        ortho_ready=True,
        current_load_pct=80,
    ),
    HospitalFacility(
        id="hosp_mercy_neuro",
        name="Mercy Neuro & Ortho",
        trauma_level=2,
        trauma_label="Level II",
        lat=30.2515,
        lng=-97.7590,
        total_trauma_beds=12,
        available_trauma_beds=3,
        neuro_ready=True,
        ortho_ready=True,
        current_load_pct=75,
    ),
    HospitalFacility(
        id="hosp_harborview",
        name="Harborview Community",
        trauma_level=3,
        trauma_label="Level III",
        lat=30.2465,
        lng=-97.7160,
        total_trauma_beds=10,
        available_trauma_beds=6,
        neuro_ready=False,
        ortho_ready=True,
        current_load_pct=40,
    ),
]


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    earth_radius = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    return 2.0 * earth_radius * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def road_distance_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    return round(haversine_km(lat1, lng1, lat2, lng2) * ROAD_WINDING_FACTOR, 2)


def build_corridor_route(
    start_lat: float, start_lng: float, end_lat: float, end_lng: float
) -> list[CoordinatePoint]:
    """Build a realistic arterial road polyline between two coordinates."""
    d_lat = end_lat - start_lat
    d_lng = end_lng - start_lng
    # Route along expressway leg then cross-arterial junction
    wp1 = CoordinatePoint(
        lat=round(start_lat + d_lat * 0.25, 5),
        lng=round(start_lng + d_lng * 0.08, 5),
    )
    wp2 = CoordinatePoint(
        lat=round(start_lat + d_lat * 0.55, 5),
        lng=round(start_lng + d_lng * 0.52, 5),
    )
    wp3 = CoordinatePoint(
        lat=round(start_lat + d_lat * 0.78, 5),
        lng=round(start_lng + d_lng * 0.88, 5),
    )
    return [
        CoordinatePoint(lat=start_lat, lng=start_lng),
        wp1,
        wp2,
        wp3,
        CoordinatePoint(lat=end_lat, lng=end_lng),
    ]


def evaluate_dispatch(
    telemetry: TelemetryInput,
    triage: TriageResult,
    ambulances: Sequence[AmbulanceUnit] | None = None,
    hospitals: Sequence[HospitalFacility] | None = None,
) -> DispatchResult:
    """Select optimal ambulance and open-bed trauma hospital with transparent rationale."""
    fleet = list(ambulances) if ambulances is not None else INITIAL_AMBULANCES
    facilities = list(hospitals) if hospitals is not None else INITIAL_HOSPITALS

    crash_lat = telemetry.crash_lat
    crash_lng = telemetry.crash_lng
    required_tier = triage.recommended_care_tier
    multi_unit_required = triage.crash_detected and telemetry.occupant_count >= 3

    # Score ambulances
    amb_candidates: list[AmbulanceCandidate] = []
    for unit in fleet:
        dist_km = road_distance_km(unit.lat, unit.lng, crash_lat, crash_lng)
        eta_min = round(max(1.8, (dist_km / unit.speed_kmh) * 60.0 + 0.6), 1)
        tier_match = unit.tier == required_tier or (
            required_tier == "BLS" and unit.tier == "ALS"
        )
        # Prefer required tier strongly; otherwise penalize under-equipped BLS on Critical/Severe
        tier_bonus = 35.0 if unit.tier == required_tier else (12.0 if tier_match else -40.0)
        score = round(max(0.0, 100.0 - eta_min * 6.5 + tier_bonus), 1)
        if unit.tier == required_tier:
            reason = f"{unit.tier} match, {eta_min:.1f} min ETA"
        elif tier_match:
            reason = f"Higher {unit.tier} tier available, {eta_min:.1f} min ETA"
        else:
            reason = f"{unit.tier} lacks advanced trauma kit required for {triage.triage_level} triage"

        amb_candidates.append(
            AmbulanceCandidate(
                unit=unit,
                distance_km=dist_km,
                eta_min=eta_min,
                tier_match=tier_match,
                score=score,
                selected=False,
                reason=reason,
            )
        )

    amb_candidates.sort(key=lambda c: (-int(c.tier_match), c.eta_min))
    selected_amb_cand = amb_candidates[0]
    selected_amb_cand.selected = True
    backup_amb = amb_candidates[1].unit if multi_unit_required and len(amb_candidates) > 1 else None

    # Score hospitals (hard-bypass 0 available beds)
    hosp_candidates: list[HospitalCandidate] = []
    need_neuro = triage.head_injury_risk or triage.spinal_risk
    need_ortho = triage.spinal_risk or triage.severity_score >= 30

    for fac in facilities:
        dist_km = road_distance_km(crash_lat, crash_lng, fac.lat, fac.lng)
        eta_min = round(max(2.0, (dist_km / HOSPITAL_TRANSFER_SPEED_KMH) * 60.0 + 0.8), 1)

        if fac.available_trauma_beds <= 0:
            hosp_candidates.append(
                HospitalCandidate(
                    facility=fac,
                    distance_km=dist_km,
                    eta_from_scene_min=eta_min,
                    score=0.0,
                    selected=False,
                    bypassed=True,
                    reason="Bypassed: 0 available trauma or ICU beds",
                )
            )
            continue

        # Travel ETA score (40% weight, 0-40)
        eta_score = max(0.0, 40.0 - max(0.0, eta_min - 2.0) * 3.6)

        # Trauma level fit score (25% weight, 0-25)
        if triage.triage_level in ("Critical", "Severe"):
            level_score = 25.0 if fac.trauma_level == 1 else (15.0 if fac.trauma_level == 2 else 6.0)
        elif triage.triage_level == "Moderate":
            level_score = 22.0 if fac.trauma_level == 2 else (20.0 if fac.trauma_level == 3 else 18.0)
        else:
            level_score = 24.0 if fac.trauma_level == 3 else 18.0

        # Specialist readiness (20% weight, 0-20)
        spec_score = 8.0
        if need_neuro and fac.neuro_ready:
            spec_score += 8.0
        elif not need_neuro:
            spec_score += 6.0
        if need_ortho and fac.ortho_ready:
            spec_score += 4.0

        # Bed capacity cushion (15% weight, 0-15)
        if fac.available_trauma_beds >= telemetry.occupant_count:
            bed_score = min(15.0, 9.0 + fac.available_trauma_beds * 1.1)
        else:
            bed_score = max(3.0, fac.available_trauma_beds * 2.5)

        total_score = round(min(100.0, eta_score + level_score + spec_score + bed_score), 1)
        readiness_bits = []
        if fac.neuro_ready:
            readiness_bits.append("neuro")
        if fac.ortho_ready:
            readiness_bits.append("ortho")
        spec_text = " + ".join(readiness_bits) if readiness_bits else "general trauma"
        reason = (
            f"{fac.trauma_label}, {fac.available_trauma_beds} open beds, "
            f"{spec_text}, {eta_min:.1f} min transfer"
        )

        hosp_candidates.append(
            HospitalCandidate(
                facility=fac,
                distance_km=dist_km,
                eta_from_scene_min=eta_min,
                score=total_score,
                selected=False,
                bypassed=False,
                reason=reason,
            )
        )

    open_hospitals = [c for c in hosp_candidates if not c.bypassed]
    open_hospitals.sort(key=lambda c: (-c.score, c.eta_from_scene_min))
    selected_hosp_cand = open_hospitals[0]
    selected_hosp_cand.selected = True

    # Sort full candidate list with selected first, then open by score, then bypassed by distance
    bypassed_hospitals = sorted(
        [c for c in hosp_candidates if c.bypassed], key=lambda c: c.eta_from_scene_min
    )
    ordered_hospitals = [selected_hosp_cand] + [
        c for c in open_hospitals if c.facility.id != selected_hosp_cand.facility.id
    ] + bypassed_hospitals

    amb_to_scene = selected_amb_cand.eta_min
    scene_to_hosp = selected_hosp_cand.eta_from_scene_min
    total_eta = round(amb_to_scene + scene_to_hosp, 1)

    # Manual baseline includes delayed call reporting (~4.5 min), manual triage queue (~3.0 min),
    # and potential hospital diversion after discovering zero open beds (~5.5 min)
    if not triage.crash_detected:
        manual_baseline = total_eta
        minutes_saved = 0.0
        survival_lift = 0.0
    else:
        diversion_penalty = 5.5 if bypassed_hospitals and bypassed_hospitals[0].eta_from_scene_min < scene_to_hosp else 2.2
        reporting_delay = 5.0 if triage.triage_level in ("Critical", "Severe") else 3.4
        manual_baseline = round(total_eta + reporting_delay + diversion_penalty + 2.4, 1)
        minutes_saved = round(max(0.0, manual_baseline - total_eta), 1)
        severity_factor = 0.55 + (triage.severity_score / 100.0) * 0.95
        survival_lift = round(min(34.0, minutes_saved * 1.45 * severity_factor), 1)

    dispatch_route = build_corridor_route(
        selected_amb_cand.unit.lat,
        selected_amb_cand.unit.lng,
        crash_lat,
        crash_lng,
    )
    hospital_route = build_corridor_route(
        crash_lat,
        crash_lng,
        selected_hosp_cand.facility.lat,
        selected_hosp_cand.facility.lng,
    )
    bypass_route = (
        build_corridor_route(
            crash_lat,
            crash_lng,
            bypassed_hospitals[0].facility.lat,
            bypassed_hospitals[0].facility.lng,
        )
        if bypassed_hospitals
        else None
    )

    if bypassed_hospitals:
        closest_full = bypassed_hospitals[0]
        decision_rationale = (
            f"Dispatched {selected_amb_cand.unit.callsign} ({selected_amb_cand.unit.tier}) "
            f"to {selected_hosp_cand.facility.name} ({selected_hosp_cand.facility.available_trauma_beds} open beds); "
            f"bypassed closer {closest_full.facility.name} ({closest_full.eta_from_scene_min:.1f} min) "
            f"due to 0 available trauma beds"
        )
    else:
        decision_rationale = (
            f"Dispatched {selected_amb_cand.unit.callsign} ({selected_amb_cand.unit.tier}) "
            f"to {selected_hosp_cand.facility.name} ({selected_hosp_cand.facility.available_trauma_beds} open beds)"
        )

    return DispatchResult(
        dispatch_active=triage.crash_detected,
        selected_ambulance=selected_amb_cand.unit,
        backup_ambulance=backup_amb,
        selected_hospital=selected_hosp_cand.facility,
        bypassed_hospitals=bypassed_hospitals,
        ambulance_candidates=amb_candidates,
        hospital_candidates=ordered_hospitals,
        dispatch_route=dispatch_route,
        hospital_route=hospital_route,
        bypass_route=bypass_route,
        eta=EtaBreakdown(
            ambulance_to_scene_min=amb_to_scene,
            scene_to_hospital_min=scene_to_hosp,
            total_golden_hour_arrival_min=total_eta,
            manual_dispatch_baseline_min=manual_baseline,
            minutes_saved=minutes_saved,
            survival_probability_lift_pct=survival_lift,
        ),
        multi_unit_required=multi_unit_required,
        decision_rationale=decision_rationale,
    )

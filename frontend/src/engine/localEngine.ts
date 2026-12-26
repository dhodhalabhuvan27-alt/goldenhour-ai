import { INITIAL_AMBULANCES, INITIAL_HOSPITALS } from '../data/simulation'
import type {
  AmbulanceCandidate,
  AmbulanceUnit,
  CareTier,
  CoordinatePoint,
  DispatchResult,
  EvaluateResponse,
  FirstAidGuide,
  FirstAidStep,
  HospitalCandidate,
  HospitalFacility,
  ReserveBedResponse,
  ScoreBreakdownItem,
  TelemetryInput,
  TriageLevel,
  TriageResult,
} from '../types/goldenhour'

const ROAD_WINDING_FACTOR = 1.28
const HOSPITAL_TRANSFER_SPEED_KMH = 44.0

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const earthRadius = 6371.0
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const phi1 = toRad(lat1)
  const phi2 = toRad(lat2)
  const dPhi = toRad(lat2 - lat1)
  const dLambda = toRad(lng2 - lng1)
  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function round1(val: number): number {
  return Math.round(val * 10) / 10
}

function round2(val: number): number {
  return Math.round(val * 100) / 100
}

function roadDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  return round2(haversineKm(lat1, lng1, lat2, lng2) * ROAD_WINDING_FACTOR)
}

function buildCorridorRoute(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number,
): CoordinatePoint[] {
  const dLat = endLat - startLat
  const dLng = endLng - startLng
  return [
    { lat: startLat, lng: startLng },
    {
      lat: Number((startLat + dLat * 0.25).toFixed(5)),
      lng: Number((startLng + dLng * 0.08).toFixed(5)),
    },
    {
      lat: Number((startLat + dLat * 0.55).toFixed(5)),
      lng: Number((startLng + dLng * 0.52).toFixed(5)),
    },
    {
      lat: Number((startLat + dLat * 0.78).toFixed(5)),
      lng: Number((startLng + dLng * 0.88).toFixed(5)),
    },
    { lat: endLat, lng: endLng },
  ]
}

export function evaluateTriageLocal(telemetry: TelemetryInput): TriageResult {
  const breakdown: ScoreBreakdownItem[] = []
  const g = telemetry.impact_g_force
  let gPts = 0
  let gDetail = 'Normal driving load'
  if (g >= 3 && g < 8) {
    gPts = Math.round((g - 3) * 1.6)
    gDetail = 'Minor deceleration spike'
  } else if (g >= 8 && g < 18) {
    gPts = Math.round(8 + (g - 8) * 1.2)
    gDetail = 'Moderate-to-high collision impulse'
  } else if (g >= 18) {
    gPts = Math.min(32, Math.round(20 + (g - 18) * 0.6))
    gDetail = 'Severe structural impact G-load'
  }
  if (gPts > 0) {
    breakdown.push({ factor: 'Impact G-force', points: gPts, detail: gDetail })
  }

  const drop = telemetry.speed_drop_kmh
  let dPts = 0
  let dDetail = 'No abrupt stop'
  if (drop >= 15 && drop < 45) {
    dPts = Math.round((drop - 15) * 0.3)
    dDetail = 'Urban braking or glancing impact'
  } else if (drop >= 45 && drop < 80) {
    dPts = Math.round(9 + (drop - 45) * 0.25)
    dDetail = 'High-energy rapid deceleration'
  } else if (drop >= 80) {
    dPts = Math.min(24, Math.round(18 + (drop - 80) * 0.12))
    dDetail = 'Extreme momentum transfer'
  }
  if (dPts > 0) {
    breakdown.push({ factor: 'Speed drop', points: dPts, detail: dDetail })
  }

  if (telemetry.vehicle_rollover) {
    breakdown.push({
      factor: 'Vehicle rollover',
      points: 18,
      detail: 'Elevated axial and cervical spinal load',
    })
  }
  if (telemetry.airbag_deployed) {
    breakdown.push({
      factor: 'Airbag deployment',
      points: 8,
      detail: 'Safety threshold exceeded during collision',
    })
  }
  if (telemetry.consciousness_status === 'unresponsive') {
    breakdown.push({
      factor: 'Consciousness status',
      points: 20,
      detail: 'High risk of airway loss or head trauma',
    })
  } else if (telemetry.consciousness_status === 'unknown') {
    breakdown.push({
      factor: 'Consciousness status',
      points: 10,
      detail: 'Unverified responsiveness elevates priority',
    })
  }
  const oPts = Math.min(6, Math.max(0, telemetry.occupant_count - 1) * 2)
  if (oPts > 0) {
    breakdown.push({
      factor: 'Multiple occupants',
      points: oPts,
      detail: `${telemetry.occupant_count} occupants require triage capacity`,
    })
  }

  const severityScore = Math.min(
    100,
    breakdown.reduce((acc, item) => acc + item.points, 0),
  )

  const crashDetected =
    severityScore >= 22 ||
    g >= 6.0 ||
    telemetry.airbag_deployed ||
    telemetry.vehicle_rollover ||
    drop >= 35.0

  let triageLevel: TriageLevel = 'Low'
  if (severityScore >= 75) triageLevel = 'Critical'
  else if (severityScore >= 50) triageLevel = 'Severe'
  else if (severityScore >= 25) triageLevel = 'Moderate'

  const spinalRisk = crashDetected && (telemetry.vehicle_rollover || g >= 20)
  const hemorrhageRisk =
    crashDetected &&
    (g >= 18 || drop >= 55 || (telemetry.airbag_deployed && drop >= 45))
  const headInjuryRisk =
    crashDetected &&
    (telemetry.consciousness_status === 'unresponsive' ||
      telemetry.vehicle_rollover ||
      g >= 22)
  const chestTraumaRisk = crashDetected && telemetry.airbag_deployed && drop >= 40

  const profile: string[] = []
  if (!crashDetected) {
    profile.push('No crash signature detected')
  } else {
    if (spinalRisk) profile.push('Potential cervical or spinal trauma')
    if (hemorrhageRisk) profile.push('Severe external or internal hemorrhage risk')
    if (headInjuryRisk) profile.push('Possible traumatic brain injury or airway risk')
    if (chestTraumaRisk) profile.push('Blunt thoracic or seatbelt trauma risk')
    if (telemetry.occupant_count >= 3) profile.push('Multi-casualty scene triage required')
    if (profile.length === 0) profile.push('Soft-tissue injury and extremity fracture risk')
  }

  const recommendedCareTier: CareTier =
    triageLevel === 'Severe' ||
    triageLevel === 'Critical' ||
    telemetry.consciousness_status === 'unresponsive' ||
    spinalRisk
      ? 'ALS'
      : 'BLS'

  const detectionLatency = crashDetected ? (g >= 20 ? 4 : 6) : 0
  const goldenHourRemaining = crashDetected ? 3600 - detectionLatency : 3600
  const summary = crashDetected
    ? `${triageLevel} crash pattern scored ${severityScore}/100; ${recommendedCareTier} unit required for ${telemetry.occupant_count} occupant${telemetry.occupant_count === 1 ? '' : 's'}`
    : 'Nominal vehicle telemetry with no emergency dispatch triggered'

  return {
    crash_detected: crashDetected,
    triage_level: triageLevel,
    severity_score: severityScore,
    recommended_care_tier: recommendedCareTier,
    estimated_injury_profile: profile,
    spinal_risk: spinalRisk,
    hemorrhage_risk: hemorrhageRisk,
    head_injury_risk: headInjuryRisk,
    chest_trauma_risk: chestTraumaRisk,
    golden_hour_seconds_remaining: goldenHourRemaining,
    detection_latency_seconds: detectionLatency,
    score_breakdown: breakdown,
    summary,
  }
}

export function evaluateDispatchLocal(
  telemetry: TelemetryInput,
  triage: TriageResult,
  ambulances: AmbulanceUnit[] = INITIAL_AMBULANCES,
  hospitals: HospitalFacility[] = INITIAL_HOSPITALS,
): DispatchResult {
  const { crash_lat: crashLat, crash_lng: crashLng } = telemetry
  const requiredTier = triage.recommended_care_tier
  const multiUnitRequired = triage.crash_detected && telemetry.occupant_count >= 3

  const ambCandidates: AmbulanceCandidate[] = ambulances.map((unit) => {
    const distKm = roadDistanceKm(unit.lat, unit.lng, crashLat, crashLng)
    const etaMin = round1(Math.max(1.8, (distKm / unit.speed_kmh) * 60 + 0.6))
    const tierMatch =
      unit.tier === requiredTier || (requiredTier === 'BLS' && unit.tier === 'ALS')
    const tierBonus = unit.tier === requiredTier ? 35 : tierMatch ? 12 : -40
    const score = round1(Math.max(0, 100 - etaMin * 6.5 + tierBonus))
    let reason = `${unit.tier} lacks advanced trauma kit required for ${triage.triage_level} triage`
    if (unit.tier === requiredTier) {
      reason = `${unit.tier} match, ${etaMin.toFixed(1)} min ETA`
    } else if (tierMatch) {
      reason = `Higher ${unit.tier} tier available, ${etaMin.toFixed(1)} min ETA`
    }
    return {
      unit,
      distance_km: distKm,
      eta_min: etaMin,
      tier_match: tierMatch,
      score,
      selected: false,
      reason,
    }
  })

  ambCandidates.sort((a, b) => {
    if (a.tier_match !== b.tier_match) return a.tier_match ? -1 : 1
    return a.eta_min - b.eta_min
  })
  ambCandidates[0].selected = true
  const selectedAmb = ambCandidates[0]
  const backupAmb =
    multiUnitRequired && ambCandidates.length > 1 ? ambCandidates[1].unit : null

  const needNeuro = triage.head_injury_risk || triage.spinal_risk
  const needOrtho = triage.spinal_risk || triage.severity_score >= 30

  const hospCandidates: HospitalCandidate[] = hospitals.map((fac) => {
    const distKm = roadDistanceKm(crashLat, crashLng, fac.lat, fac.lng)
    const etaMin = round1(Math.max(2.0, (distKm / HOSPITAL_TRANSFER_SPEED_KMH) * 60 + 0.8))

    if (fac.available_trauma_beds <= 0) {
      return {
        facility: fac,
        distance_km: distKm,
        eta_from_scene_min: etaMin,
        score: 0,
        selected: false,
        bypassed: true,
        reason: 'Bypassed: 0 available trauma or ICU beds',
      }
    }

    const etaScore = Math.max(0, 40 - Math.max(0, etaMin - 2) * 3.6)
    let levelScore = 18
    if (triage.triage_level === 'Critical' || triage.triage_level === 'Severe') {
      levelScore = fac.trauma_level === 1 ? 25 : fac.trauma_level === 2 ? 15 : 6
    } else if (triage.triage_level === 'Moderate') {
      levelScore = fac.trauma_level === 2 ? 22 : fac.trauma_level === 3 ? 20 : 18
    } else {
      levelScore = fac.trauma_level === 3 ? 24 : 18
    }

    let specScore = 8
    if (needNeuro && fac.neuro_ready) specScore += 8
    else if (!needNeuro) specScore += 6
    if (needOrtho && fac.ortho_ready) specScore += 4

    const bedScore =
      fac.available_trauma_beds >= telemetry.occupant_count
        ? Math.min(15, 9 + fac.available_trauma_beds * 1.1)
        : Math.max(3, fac.available_trauma_beds * 2.5)

    const totalScore = round1(Math.min(100, etaScore + levelScore + specScore + bedScore))
    const bits: string[] = []
    if (fac.neuro_ready) bits.push('neuro')
    if (fac.ortho_ready) bits.push('ortho')
    const specText = bits.length > 0 ? bits.join(' + ') : 'general trauma'

    return {
      facility: fac,
      distance_km: distKm,
      eta_from_scene_min: etaMin,
      score: totalScore,
      selected: false,
      bypassed: false,
      reason: `${fac.trauma_label}, ${fac.available_trauma_beds} open beds, ${specText}, ${etaMin.toFixed(1)} min transfer`,
    }
  })

  const openHospitals = hospCandidates
    .filter((c) => !c.bypassed)
    .sort((a, b) => b.score - a.score || a.eta_from_scene_min - b.eta_from_scene_min)
  openHospitals[0].selected = true
  const selectedHosp = openHospitals[0]
  const bypassed = hospCandidates
    .filter((c) => c.bypassed)
    .sort((a, b) => a.eta_from_scene_min - b.eta_from_scene_min)

  const orderedHospitals = [
    selectedHosp,
    ...openHospitals.filter((c) => c.facility.id !== selectedHosp.facility.id),
    ...bypassed,
  ]

  const ambToScene = selectedAmb.eta_min
  const sceneToHosp = selectedHosp.eta_from_scene_min
  const totalEta = round1(ambToScene + sceneToHosp)

  const diversionPenalty =
    bypassed.length > 0 && bypassed[0].eta_from_scene_min < sceneToHosp ? 5.5 : 2.2
  const reportingDelay =
    triage.triage_level === 'Critical' || triage.triage_level === 'Severe' ? 5.0 : 3.4
  const manualBaseline = triage.crash_detected
    ? round1(totalEta + reportingDelay + diversionPenalty + 2.4)
    : totalEta
  const minutesSaved = triage.crash_detected
    ? round1(Math.max(0, manualBaseline - totalEta))
    : 0
  const severityFactor = 0.55 + (triage.severity_score / 100) * 0.95
  const survivalLift = triage.crash_detected
    ? round1(Math.min(34, minutesSaved * 1.45 * severityFactor))
    : 0

  const decisionRationale =
    bypassed.length > 0
      ? `Dispatched ${selectedAmb.unit.callsign} (${selectedAmb.unit.tier}) to ${selectedHosp.facility.name} (${selectedHosp.facility.available_trauma_beds} open beds); bypassed closer ${bypassed[0].facility.name} (${bypassed[0].eta_from_scene_min.toFixed(1)} min) due to 0 available trauma beds`
      : `Dispatched ${selectedAmb.unit.callsign} (${selectedAmb.unit.tier}) to ${selectedHosp.facility.name} (${selectedHosp.facility.available_trauma_beds} open beds)`

  return {
    dispatch_active: triage.crash_detected,
    selected_ambulance: selectedAmb.unit,
    backup_ambulance: backupAmb,
    selected_hospital: selectedHosp.facility,
    bypassed_hospitals: bypassed,
    ambulance_candidates: ambCandidates,
    hospital_candidates: orderedHospitals,
    dispatch_route: buildCorridorRoute(
      selectedAmb.unit.lat,
      selectedAmb.unit.lng,
      crashLat,
      crashLng,
    ),
    hospital_route: buildCorridorRoute(
      crashLat,
      crashLng,
      selectedHosp.facility.lat,
      selectedHosp.facility.lng,
    ),
    bypass_route:
      bypassed.length > 0
        ? buildCorridorRoute(
            crashLat,
            crashLng,
            bypassed[0].facility.lat,
            bypassed[0].facility.lng,
          )
        : null,
    eta: {
      ambulance_to_scene_min: ambToScene,
      scene_to_hospital_min: sceneToHosp,
      total_golden_hour_arrival_min: totalEta,
      manual_dispatch_baseline_min: manualBaseline,
      minutes_saved: minutesSaved,
      survival_probability_lift_pct: survivalLift,
    },
    multi_unit_required: multiUnitRequired,
    decision_rationale: decisionRationale,
  }
}

export function buildFirstAidLocal(
  telemetry: TelemetryInput,
  triage: TriageResult,
): FirstAidGuide {
  if (!triage.crash_detected) {
    const steps: FirstAidStep[] = [
      {
        id: 'standby_monitor',
        title: 'Telemetry monitoring active',
        instruction:
          'Vehicle sensors show normal motion with no impact threshold crossed. Keep emergency kit accessible and confirm seatbelt use.',
        priority: 'monitor',
        trigger_reason: 'Nominal driving state',
        voice_text:
          'Vehicle telemetry is normal. No crash detected and no emergency action is needed.',
      },
      {
        id: 'standby_ready',
        title: 'Stay alert for road hazards',
        instruction:
          'If you witness another collision, park safely ahead of debris with hazard lights on before approaching.',
        priority: 'monitor',
        trigger_reason: 'Baseline readiness',
        voice_text:
          'If you witness a crash, park safely with hazard lights on before approaching traffic.',
      },
    ]
    return {
      headline: 'No crash detected — readiness checklist',
      spinal_warning_active: false,
      steps,
      critical_donts: [
        'Do not stop inside live expressway lanes without hazard lights',
        'Do not crowd an active emergency scene or block ambulance lanes',
      ],
      full_voice_script: steps.map((s) => s.voice_text).join(' '),
    }
  }

  const steps: FirstAidStep[] = [
    {
      id: 'scene_safety',
      title: 'Secure the scene before approaching',
      instruction:
        'Turn on hazard lights, switch off the vehicle ignition if accessible, and check for leaking fuel or oncoming traffic before stepping in.',
      priority: 'immediate',
      trigger_reason: 'All active road crashes',
      voice_text:
        'First, turn on hazard lights, check for fuel leaks and oncoming traffic, and switch off the ignition if safe.',
    },
  ]

  const donts: string[] = [
    'Do not offer water, food, or pain medication to any crash victim',
    'Do not delay emergency dispatch while searching for personal items',
  ]

  if (triage.spinal_risk) {
    steps.push({
      id: 'spinal_stabilize',
      title: 'Hold head and neck still — spinal risk',
      instruction:
        'Leave the victim inside the vehicle unless there is immediate fire or explosion danger. Gently steady both sides of the head in neutral alignment until paramedics arrive.',
      priority: 'immediate',
      trigger_reason: 'Vehicle rollover or high-G impact',
      voice_text:
        'Warning: spinal trauma risk detected. Do not move the victim unless there is immediate fire danger. Keep the head and neck completely still.',
    })
    donts.unshift(
      "Do not pull off a tight helmet or twist the victim's neck",
    )
    donts.unshift(
      'Do not move victim — spinal risk unless fire or immediate danger exists',
    )
  }

  if (telemetry.consciousness_status !== 'responsive') {
    steps.push({
      id: 'airway_check',
      title: 'Check responsiveness and breathing',
      instruction:
        'Tap the shoulder and speak loudly. Watch chest rise for 10 seconds. If breathing is absent and trained, start chest compressions while keeping the neck aligned.',
      priority: 'immediate',
      trigger_reason: `Consciousness reported as ${telemetry.consciousness_status}`,
      voice_text:
        'Check if the victim responds to your voice and look at the chest for breathing for ten seconds.',
    })
    donts.push(
      'Do not tilt the head back aggressively when spinal trauma is suspected',
    )
  }

  if (triage.hemorrhage_risk) {
    steps.push({
      id: 'bleeding_control',
      title: 'Apply firm direct pressure to bleeding',
      instruction:
        'Use clean gauze or cloth to press firmly straight onto heavy external bleeding. If blood soaks through, layer fresh cloth on top without lifting the first dressing.',
      priority: 'immediate',
      trigger_reason: 'High deceleration hemorrhage risk',
      voice_text:
        'Press clean cloth firmly over any heavy bleeding. Do not remove soaked dressings; add more cloth on top.',
    })
    donts.push('Do not pull out embedded glass or metal objects from a wound')
    donts.push('Do not lift soaked bandages once pressure clotting has started')
  }

  if (triage.chest_trauma_risk) {
    steps.push({
      id: 'chest_breathing',
      title: 'Ease tight clothing and monitor breathing',
      instruction:
        'Loosen collars or chest straps carefully without pulling the victim upright. Watch for rapid shallow breaths, coughing blood, or pale clammy skin.',
      priority: 'urgent',
      trigger_reason: 'Airbag deployment with sharp speed drop',
      voice_text:
        'Carefully loosen tight clothing around the chest and watch for shallow or labored breathing.',
    })
  }

  if (telemetry.occupant_count >= 3) {
    steps.push({
      id: 'multi_triage',
      title: 'Check silent occupants first',
      instruction: `With ${telemetry.occupant_count} occupants involved, identify anyone who is silent, unresponsive, or bleeding heavily first, and relay the exact count to the arriving ambulance.`,
      priority: 'urgent',
      trigger_reason: `${telemetry.occupant_count} occupants detected`,
      voice_text: `This crash involves ${telemetry.occupant_count} occupants. Check silent or unresponsive occupants first and report the count to paramedics.`,
    })
  }

  steps.push({
    id: 'warmth_reassure',
    title: 'Prevent shock and stay on line',
    instruction:
      'Cover the victim lightly with a jacket or blanket to keep them warm, speak calmly to reduce panic, and keep your phone speaker clear for responder instructions.',
    priority: 'monitor',
    trigger_reason: 'Shock prevention while awaiting ambulance',
    voice_text:
      'Keep the victim warm with a jacket or blanket, speak calmly, and wait with them until paramedics arrive.',
  })

  let headline = 'Basic crash safety and injury monitoring'
  if (triage.spinal_risk) headline = 'Spinal trauma protocol — do not move victim'
  else if (triage.triage_level === 'Critical') {
    headline = 'Critical trauma stabilization while ambulance is en route'
  } else if (triage.triage_level === 'Severe') {
    headline = 'Priority hemorrhage and airway check'
  }

  return {
    headline,
    spinal_warning_active: triage.spinal_risk,
    steps,
    critical_donts: donts,
    full_voice_script: steps.map((s) => s.voice_text).join(' '),
  }
}

export function evaluateLocal(telemetry: TelemetryInput): EvaluateResponse {
  const triage = evaluateTriageLocal(telemetry)
  const dispatch = evaluateDispatchLocal(telemetry, triage)
  const firstAid = buildFirstAidLocal(telemetry, triage)
  return {
    evaluated_at: new Date().toISOString(),
    telemetry,
    triage,
    dispatch,
    first_aid: firstAid,
  }
}

export function reserveBedLocal(
  hospitalId: string,
  bedsRequested: number,
): ReserveBedResponse {
  const hospital = INITIAL_HOSPITALS.find((h) => h.id === hospitalId)
  if (!hospital || hospital.available_trauma_beds <= 0) {
    return {
      confirmed: false,
      confirmation_code: 'N/A',
      hospital_id: hospitalId,
      hospital_name: hospital?.name ?? 'Unknown facility',
      beds_reserved: 0,
      remaining_available_beds: 0,
      reserved_at: new Date().toISOString(),
      message: 'Hospital has 0 available trauma beds',
    }
  }
  const bedsReserved = Math.min(bedsRequested, hospital.available_trauma_beds)
  const remaining = Math.max(0, hospital.available_trauma_beds - bedsReserved)
  const code = `GH-${Math.floor(1000 + Math.random() * 9000)}`
  return {
    confirmed: true,
    confirmation_code: code,
    hospital_id: hospital.id,
    hospital_name: hospital.name,
    beds_reserved: bedsReserved,
    remaining_available_beds: remaining,
    reserved_at: new Date().toISOString(),
    message: `Held ${bedsReserved} trauma bed${bedsReserved === 1 ? '' : 's'} at ${hospital.name}`,
  }
}

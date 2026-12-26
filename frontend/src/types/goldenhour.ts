export type ConsciousnessStatus = 'responsive' | 'unresponsive' | 'unknown'
export type TriageLevel = 'Low' | 'Moderate' | 'Severe' | 'Critical'
export type CareTier = 'BLS' | 'ALS'
export type ActiveTab = 'command' | 'firstaid' | 'lab'
export type ConnectionMode = 'checking' | 'api' | 'local'
export type CameraPreset = 'overview' | 'crash' | 'follow' | 'hospital'
export type MissionPhase =
  | 'standby'
  | 'en_route_scene'
  | 'loading_patient'
  | 'en_route_hospital'
  | 'delivered'

export interface LiveEvent {
  id: string
  time: string
  kind: 'alert' | 'dispatch' | 'bed' | 'info'
  text: string
}

export interface LiveTickPayload {
  type: 'live_tick'
  server_time: string
  server_iso: string
  time_scale: number
  mission_phase: MissionPhase
  ambulance_progress: number
  eta_to_scene_sec: number
  eta_to_hospital_sec: number
  loading_sec: number
  golden_hour_seconds: number
  ambulances: AmbulanceUnit[]
  hospitals: HospitalFacility[]
  telemetry: TelemetryInput
  evaluation: EvaluateResponse
  reservation: ReserveBedResponse | null
  waveform: TelemetrySample[]
  events: LiveEvent[]
  connected_clients: number
}

export interface TelemetryInput {
  impact_g_force: number
  speed_drop_kmh: number
  airbag_deployed: boolean
  vehicle_rollover: boolean
  occupant_count: number
  consciousness_status: ConsciousnessStatus
  crash_lat: number
  crash_lng: number
  scenario_id?: string | null
  location_label: string
}

export interface ScoreBreakdownItem {
  factor: string
  points: number
  detail: string
}

export interface TriageResult {
  crash_detected: boolean
  triage_level: TriageLevel
  severity_score: number
  recommended_care_tier: CareTier
  estimated_injury_profile: string[]
  spinal_risk: boolean
  hemorrhage_risk: boolean
  head_injury_risk: boolean
  chest_trauma_risk: boolean
  golden_hour_seconds_remaining: number
  detection_latency_seconds: number
  score_breakdown: ScoreBreakdownItem[]
  summary: string
}

export interface AmbulanceUnit {
  id: string
  callsign: string
  tier: CareTier
  station: string
  lat: number
  lng: number
  speed_kmh: number
  equipment: string[]
  status: 'available' | 'dispatched'
}

export interface HospitalFacility {
  id: string
  name: string
  trauma_level: number
  trauma_label: string
  lat: number
  lng: number
  total_trauma_beds: number
  available_trauma_beds: number
  neuro_ready: boolean
  ortho_ready: boolean
  current_load_pct: number
}

export interface CoordinatePoint {
  lat: number
  lng: number
}

export interface AmbulanceCandidate {
  unit: AmbulanceUnit
  distance_km: number
  eta_min: number
  tier_match: boolean
  score: number
  selected: boolean
  reason: string
}

export interface HospitalCandidate {
  facility: HospitalFacility
  distance_km: number
  eta_from_scene_min: number
  score: number
  selected: boolean
  bypassed: boolean
  reason: string
}

export interface EtaBreakdown {
  ambulance_to_scene_min: number
  scene_to_hospital_min: number
  total_golden_hour_arrival_min: number
  manual_dispatch_baseline_min: number
  minutes_saved: number
  survival_probability_lift_pct: number
}

export interface DispatchResult {
  dispatch_active: boolean
  selected_ambulance: AmbulanceUnit
  backup_ambulance: AmbulanceUnit | null
  selected_hospital: HospitalFacility
  bypassed_hospitals: HospitalCandidate[]
  ambulance_candidates: AmbulanceCandidate[]
  hospital_candidates: HospitalCandidate[]
  dispatch_route: CoordinatePoint[]
  hospital_route: CoordinatePoint[]
  bypass_route: CoordinatePoint[] | null
  eta: EtaBreakdown
  multi_unit_required: boolean
  decision_rationale: string
}

export interface FirstAidStep {
  id: string
  title: string
  instruction: string
  priority: 'immediate' | 'urgent' | 'monitor'
  trigger_reason: string
  voice_text: string
}

export interface FirstAidGuide {
  headline: string
  spinal_warning_active: boolean
  steps: FirstAidStep[]
  critical_donts: string[]
  full_voice_script: string
}

export interface ScenarioPreset {
  id: string
  name: string
  description: string
  location_label: string
  telemetry: TelemetryInput
  expected_highlight: string
}

export interface ImpactMetrics {
  avg_dispatch_seconds: number
  golden_hour_minutes_saved: number
  bed_match_accuracy_pct: number
  survival_probability_lift_pct: number
  simulated_incidents_analyzed: number
}

export interface EvaluateResponse {
  evaluated_at: string
  telemetry: TelemetryInput
  triage: TriageResult
  dispatch: DispatchResult
  first_aid: FirstAidGuide
}

export interface StateResponse {
  ambulances: AmbulanceUnit[]
  hospitals: HospitalFacility[]
  presets: ScenarioPreset[]
  baseline_impact: ImpactMetrics
  map_center: CoordinatePoint
}

export interface ReserveBedResponse {
  confirmed: boolean
  confirmation_code: string
  hospital_id: string
  hospital_name: string
  beds_reserved: number
  remaining_available_beds: number
  reserved_at: string
  message: string
}

export interface TelemetrySample {
  t: number
  gForce: number
  speedDrop: number
}

export interface DemoPhase {
  id: string
  title: string
  startSec: number
  endSec: number
  caption: string
  tab: ActiveTab
}

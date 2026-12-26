import type { CareTier, TriageLevel } from '../types/goldenhour'

export function plainTriageLabel(level: TriageLevel): string {
  switch (level) {
    case 'Critical':
      return 'Very high danger'
    case 'Severe':
      return 'High danger'
    case 'Moderate':
      return 'Medium danger'
    case 'Low':
      return 'Safe / minor'
  }
}

export function plainCareTier(tier: CareTier): string {
  return tier === 'ALS'
    ? 'Full emergency ambulance'
    : 'Basic care ambulance'
}

export function plainInjury(raw: string): string {
  const s = raw.toLowerCase()
  if (s.includes('no crash')) return 'No one looks hurt'
  if (s.includes('spinal') || s.includes('cervical'))
    return 'Possible neck or back injury — do not move them'
  if (s.includes('hemorrhage')) return 'Possible heavy bleeding'
  if (s.includes('brain') || s.includes('airway'))
    return 'Possible head injury or trouble breathing'
  if (s.includes('thoracic') || s.includes('seatbelt'))
    return 'Possible chest pain from airbag or seatbelt'
  if (s.includes('multi-casualty'))
    return 'Several people hurt — check quiet people first'
  return 'Possible bruises, cuts, or broken bones'
}

export function plainImpactWord(g: number): string {
  if (g < 6) return 'Normal driving'
  if (g < 15) return 'Bumpy hit'
  if (g < 25) return 'Hard crash'
  return 'Very hard crash'
}

export function plainStepText(stepId: string, fallbackTitle: string, fallbackBody: string): {
  title: string
  body: string
} {
  switch (stepId) {
    case 'standby_monitor':
      return {
        title: 'Everything looks safe right now',
        body: 'The car sensors show smooth driving. Wear your seatbelt and keep a first-aid kit nearby.',
      }
    case 'standby_ready':
      return {
        title: 'Watch out for other cars',
        body: 'If you ever see a crash on the road, park safely out of traffic with your blinking lights on first.',
      }
    case 'scene_safety':
      return {
        title: 'Keep yourself safe first',
        body: 'Turn on hazard lights, stay away from fast cars, turn off the car key if easy, and check for leaking fuel.',
      }
    case 'spinal_stabilize':
      return {
        title: 'Do NOT move the person — protect neck',
        body: 'Leave them inside the car unless there is fire. Gently hold both sides of the head straight and still until help arrives.',
      }
    case 'airway_check':
      return {
        title: 'Check if they wake up and breathe',
        body: 'Tap their shoulder and call loudly. Watch their chest move up and down for 10 seconds to see if they are breathing.',
      }
    case 'bleeding_control':
      return {
        title: 'Press firmly on heavy bleeding',
        body: 'Hold a clean cloth tightly on the bleeding spot. If it gets soaked with blood, put another cloth on top. Do not pull the first cloth off.',
      }
    case 'chest_breathing':
      return {
        title: 'Loosen tight clothes around chest',
        body: 'Gently open tight collars or straps without pulling the person up. Keep watching their breathing.',
      }
    case 'multi_triage':
      return {
        title: 'Check quiet people first',
        body: 'People who are not talking may be hurt the worst. Tell the ambulance team how many people are inside.',
      }
    case 'warmth_reassure':
      return {
        title: 'Keep them warm and talk calmly',
        body: 'Put a jacket or blanket gently over them, speak in a calm voice, and stay beside them until the ambulance arrives.',
      }
    default:
      return { title: fallbackTitle, body: fallbackBody }
  }
}

export function plainDontText(raw: string): string {
  const s = raw.toLowerCase()
  if (s.includes('move victim'))
    return 'Do NOT move the person unless there is fire or danger — moving can hurt their back or neck'
  if (s.includes('helmet'))
    return 'Do NOT pull off a helmet or twist their neck'
  if (s.includes('tilt the head'))
    return 'Do NOT bend their head backward hard'
  if (s.includes('embedded'))
    return 'Do NOT pull glass or metal out of a cut'
  if (s.includes('soaked bandages'))
    return 'Do NOT lift off a bloody cloth — just press a new cloth on top'
  if (s.includes('water, food'))
    return 'Do NOT give water, food, or pills'
  if (s.includes('personal items'))
    return 'Do NOT waste time looking for bags or phones before calling for help'
  if (s.includes('live expressway'))
    return 'Do NOT stop in the middle of moving traffic without warning lights'
  if (s.includes('crowd'))
    return 'Do NOT block the road where the ambulance needs to park'
  return raw
}

export function plainPriorityLabel(priority: 'immediate' | 'urgent' | 'monitor'): string {
  switch (priority) {
    case 'immediate':
      return 'Do right now'
    case 'urgent':
      return 'Do soon'
    case 'monitor':
      return 'Keep watching'
  }
}

export function plainPresetName(id: string, fallback: string): string {
  switch (id) {
    case 'highway_rollover':
      return 'Car flipped on highway'
    case 'two_wheeler_moderate':
      return 'Bike hit at crossing'
    case 'multi_vehicle_pileup':
      return 'Many cars crashed'
    default:
      return fallback
  }
}

export function plainPresetDesc(id: string, fallback: string): string {
  switch (id) {
    case 'highway_rollover':
      return 'A fast car hit the barrier and flipped over. The driver is not waking up.'
    case 'two_wheeler_moderate':
      return 'A bike was hit at a city crossing. The rider is awake and talking.'
    case 'multi_vehicle_pileup':
      return 'Several cars crashed together with five people inside.'
    default:
      return fallback
  }
}

export function plainPresetOutcome(id: string, fallback: string): string {
  switch (id) {
    case 'highway_rollover':
      return 'Shows "do not move" neck warning, sends full ambulance, skips full hospital.'
    case 'two_wheeler_moderate':
      return 'Sends basic ambulance to the nearest hospital with open beds.'
    case 'multi_vehicle_pileup':
      return 'Sends two ambulances and checks enough open beds for everyone.'
    default:
      return fallback
  }
}

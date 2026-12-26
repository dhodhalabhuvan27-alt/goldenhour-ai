from __future__ import annotations

from .models import FirstAidGuide, FirstAidStep, TelemetryInput, TriageResult


def build_first_aid_guide(
    telemetry: TelemetryInput, triage: TriageResult
) -> FirstAidGuide:
    """Adapt bystander first-aid instructions and Critical Don'ts to the active crash profile."""
    if not triage.crash_detected:
        steps = [
            FirstAidStep(
                id="standby_monitor",
                title="Telemetry monitoring active",
                instruction="Vehicle sensors show normal motion with no impact threshold crossed. Keep emergency kit accessible and confirm seatbelt use.",
                priority="monitor",
                trigger_reason="Nominal driving state",
                voice_text="Vehicle telemetry is normal. No crash detected and no emergency action is needed.",
            ),
            FirstAidStep(
                id="standby_ready",
                title="Stay alert for road hazards",
                instruction="If you witness another collision, park safely ahead of debris with hazard lights on before approaching.",
                priority="monitor",
                trigger_reason="Baseline readiness",
                voice_text="If you witness a crash, park safely with hazard lights on before approaching traffic.",
            ),
        ]
        donts = [
            "Do not stop inside live expressway lanes without hazard lights",
            "Do not crowd an active emergency scene or block ambulance lanes",
        ]
        return FirstAidGuide(
            headline="No crash detected — readiness checklist",
            spinal_warning_active=False,
            steps=steps,
            critical_donts=donts,
            full_voice_script=" ".join(step.voice_text for step in steps),
        )

    steps: list[FirstAidStep] = [
        FirstAidStep(
            id="scene_safety",
            title="Secure the scene before approaching",
            instruction="Turn on hazard lights, switch off the vehicle ignition if accessible, and check for leaking fuel or oncoming traffic before stepping in.",
            priority="immediate",
            trigger_reason="All active road crashes",
            voice_text="First, turn on hazard lights, check for fuel leaks and oncoming traffic, and switch off the ignition if safe.",
        )
    ]

    critical_donts: list[str] = [
        "Do not offer water, food, or pain medication to any crash victim",
        "Do not delay emergency dispatch while searching for personal items",
    ]

    if triage.spinal_risk:
        steps.append(
            FirstAidStep(
                id="spinal_stabilize",
                title="Hold head and neck still — spinal risk",
                instruction="Leave the victim inside the vehicle unless there is immediate fire or explosion danger. Gently steady both sides of the head in neutral alignment until paramedics arrive.",
                priority="immediate",
                trigger_reason="Vehicle rollover or high-G impact",
                voice_text="Warning: spinal trauma risk detected. Do not move the victim unless there is immediate fire danger. Keep the head and neck completely still.",
            )
        )
        critical_donts.insert(
            0, "Do not move victim — spinal risk unless fire or immediate danger exists"
        )
        critical_donts.insert(
            1, "Do not pull off a tight helmet or twist the victim's neck"
        )

    if telemetry.consciousness_status in ("unresponsive", "unknown"):
        steps.append(
            FirstAidStep(
                id="airway_check",
                title="Check responsiveness and breathing",
                instruction="Tap the shoulder and speak loudly. Watch chest rise for 10 seconds. If breathing is absent and trained, start chest compressions while keeping the neck aligned.",
                priority="immediate",
                trigger_reason=f"Consciousness reported as {telemetry.consciousness_status}",
                voice_text="Check if the victim responds to your voice and look at the chest for breathing for ten seconds.",
            )
        )
        critical_donts.append(
            "Do not tilt the head back aggressively when spinal trauma is suspected"
        )

    if triage.hemorrhage_risk:
        steps.append(
            FirstAidStep(
                id="bleeding_control",
                title="Apply firm direct pressure to bleeding",
                instruction="Use clean gauze or cloth to press firmly straight onto heavy external bleeding. If blood soaks through, layer fresh cloth on top without lifting the first dressing.",
                priority="immediate",
                trigger_reason="High deceleration hemorrhage risk",
                voice_text="Press clean cloth firmly over any heavy bleeding. Do not remove soaked dressings; add more cloth on top.",
            )
        )
        critical_donts.append(
            "Do not pull out embedded glass or metal objects from a wound"
        )
        critical_donts.append(
            "Do not lift soaked bandages once pressure clotting has started"
        )

    if triage.chest_trauma_risk:
        steps.append(
            FirstAidStep(
                id="chest_breathing",
                title="Ease tight clothing and monitor breathing",
                instruction="Loosen collars or chest straps carefully without pulling the victim upright. Watch for rapid shallow breaths, coughing blood, or pale clammy skin.",
                priority="urgent",
                trigger_reason="Airbag deployment with sharp speed drop",
                voice_text="Carefully loosen tight clothing around the chest and watch for shallow or labored breathing.",
            )
        )

    if telemetry.occupant_count >= 3:
        steps.append(
            FirstAidStep(
                id="multi_triage",
                title="Check silent occupants first",
                instruction=f"With {telemetry.occupant_count} occupants involved, identify anyone who is silent, unresponsive, or bleeding heavily first, and relay the exact count to the arriving ambulance.",
                priority="urgent",
                trigger_reason=f"{telemetry.occupant_count} occupants detected",
                voice_text=f"This crash involves {telemetry.occupant_count} occupants. Check silent or unresponsive occupants first and report the count to paramedics.",
            )
        )

    steps.append(
        FirstAidStep(
            id="warmth_reassure",
            title="Prevent shock and stay on line",
            instruction="Cover the victim lightly with a jacket or blanket to keep them warm, speak calmly to reduce panic, and keep your phone speaker clear for responder instructions.",
            priority="monitor",
            trigger_reason="Shock prevention while awaiting ambulance",
            voice_text="Keep the victim warm with a jacket or blanket, speak calmly, and wait with them until paramedics arrive.",
        )
    )

    if triage.spinal_risk:
        headline = "Spinal trauma protocol — do not move victim"
    elif triage.triage_level == "Critical":
        headline = "Critical trauma stabilization while ambulance is en route"
    elif triage.triage_level == "Severe":
        headline = "Priority hemorrhage and airway check"
    else:
        headline = "Basic crash safety and injury monitoring"

    return FirstAidGuide(
        headline=headline,
        spinal_warning_active=triage.spinal_risk,
        steps=steps,
        critical_donts=critical_donts,
        full_voice_script=" ".join(step.voice_text for step in steps),
    )

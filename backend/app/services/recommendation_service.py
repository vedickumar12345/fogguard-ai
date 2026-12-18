"""Rule-based safety recommendation engine driven strictly by risk assessment results."""

from __future__ import annotations

from typing import List

from app.models.risk import FogRiskResultModel, SafetyRecommendationModel
from app.models.weather import WeatherDataModel


def generate_safety_recommendations(
    weather: WeatherDataModel,
    risk: FogRiskResultModel,
) -> List[SafetyRecommendationModel]:
    """Generate practical, rule-based travel precautions from the calculated fog risk."""
    recs: List[SafetyRecommendationModel] = []
    category = risk.risk_category

    if category == "CRITICAL":
        recs.append(
            SafetyRecommendationModel(
                id="critical-delay-travel",
                priority="ESSENTIAL",
                title="Strongly advise delaying non-essential travel until visibility improves",
                detail=(
                    "Critical fog-risk conditions significantly shorten stopping margins on highways "
                    "and undivided roads. Postpone trips where possible."
                ),
            )
        )
        recs.append(
            SafetyRecommendationModel(
                id="critical-official-advisories",
                priority="ESSENTIAL",
                title="Follow official local authorities and traffic advisories",
                detail=(
                    "Check verified highway police or district advisories before departure. "
                    "FogGuard AI estimates fog risk from meteorological data and does not issue "
                    "road-closure notices."
                ),
            )
        )
        recs.append(
            SafetyRecommendationModel(
                id="critical-lighting-distance",
                priority="ESSENTIAL",
                title="If travel is unavoidable, reduce speed sharply and use low-beam headlights",
                detail=(
                    "Keep a wide following distance and use low-beam headlights or fog lamps. "
                    "Never rely on hazard lights while driving."
                ),
            )
        )
    elif category == "HIGH":
        recs.append(
            SafetyRecommendationModel(
                id="high-avoid-unnecessary",
                priority="ESSENTIAL",
                title="Avoid unnecessary travel during peak fog hours",
                detail=(
                    "High fog-risk conditions increase collision risk on open corridors, bridges, "
                    "and dawn commutes."
                ),
            )
        )
        recs.append(
            SafetyRecommendationModel(
                id="high-following-distance",
                priority="ESSENTIAL",
                title="Increase following distance and reduce speed",
                detail=(
                    "Maintain a speed that lets you stop cleanly within your clear sight range, "
                    "and use low-beam headlights rather than high beams or moving hazard lights."
                ),
            )
        )
        recs.append(
            SafetyRecommendationModel(
                id="high-traffic-advisories",
                priority="ADVISORY",
                title="Follow local traffic advisories",
                detail="Monitor local traffic and meteorological updates for sudden visibility changes.",
            )
        )
    elif category == "MODERATE":
        recs.append(
            SafetyRecommendationModel(
                id="moderate-reduce-speed",
                priority="ADVISORY",
                title="Reduce driving speed when visibility decreases",
                detail=(
                    "Expect patchy mist near rivers, low-lying fields, and highway junctions."
                ),
            )
        )
        recs.append(
            SafetyRecommendationModel(
                id="moderate-following-distance",
                priority="ADVISORY",
                title="Maintain safe following distance",
                detail="Leave extra braking room for two-wheelers and slow heavy vehicles.",
            )
        )
        recs.append(
            SafetyRecommendationModel(
                id="moderate-vehicle-lights",
                priority="PRECAUTION",
                title="Use appropriate vehicle lights",
                detail=(
                    "Switch on low-beam headlights and fog lamps when mist develops; avoid high "
                    "beams and do not drive with hazard flashers on."
                ),
            )
        )
    elif category == "LOW":
        recs.append(
            SafetyRecommendationModel(
                id="low-normal-precautions",
                priority="PRECAUTION",
                title="Normal travel precautions",
                detail=(
                    "Current meteorological indicators suggest low fog risk. Follow standard road "
                    "speed limits and safe driving practices."
                ),
            )
        )
        recs.append(
            SafetyRecommendationModel(
                id="low-continue-monitoring",
                priority="PRECAUTION",
                title="Continue monitoring weather conditions",
                detail=(
                    "Localized winter mist can still develop overnight or near water bodies; "
                    "re-check conditions before early-morning departures."
                ),
            )
        )
    else:  # INDETERMINATE
        recs.append(
            SafetyRecommendationModel(
                id="indeterminate-verify-locally",
                priority="ESSENTIAL",
                title="Verify local road visibility directly before travelling",
                detail=(
                    "Essential atmospheric measurements are unavailable, so fog risk cannot be "
                    "scored reliably. Exercise caution and check official weather advisories."
                ),
            )
        )

    if weather.temperature_c is not None and weather.temperature_c <= 3.0:
        recs.append(
            SafetyRecommendationModel(
                id="cold-frost-traction",
                priority="ADVISORY",
                title="Watch for frost and reduced road traction",
                detail=(
                    f"Ambient temperature is {weather.temperature_c:.1f}°C; bridges and shaded "
                    "stretches may become slick."
                ),
            )
        )

    if weather.wind_gusts_kmh is not None and weather.wind_gusts_kmh >= 35.0:
        recs.append(
            SafetyRecommendationModel(
                id="wind-gust-caution",
                priority="PRECAUTION",
                title="Account for crosswind gusts on exposed highways",
                detail=(
                    f"Wind gusts around {weather.wind_gusts_kmh:.1f} km/h can affect high-profile "
                    "vehicles and two-wheelers."
                ),
            )
        )

    return recs

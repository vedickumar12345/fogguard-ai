"""Deterministic fog risk calculation engine for FogGuard AI.

Scoring methodology (0 to 100 scale across available parameters):
- Visibility: up to 40 points
- Relative Humidity: up to 18 points
- Dew Point Spread (T - Td): up to 18 points
- Temperature Regime: up to 10 points
- Wind Speed (calm air traps fog in moist conditions): up to 8 points
- Recent Precipitation: up to 6 points

Risk interpretation bands:
- 0-24:   LOW
- 25-49:  MODERATE
- 50-74:  HIGH
- 75-100: CRITICAL

Safeguards:
- Missing weather parameters are NEVER treated as zero; weights are normalized strictly over measured fields.
- If essential parameters are missing, returns INDETERMINATE with risk_score=None.
- Never confirms fog solely because humidity is high when visibility remains clear.
- Completely independent of any AI language model.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import List

from app.models.risk import (
    ConfidenceLevel,
    FogRiskResultModel,
    ParameterContributionModel,
    RiskCategory,
    RiskThresholdsModel,
)
from app.models.weather import WeatherDataModel

THRESHOLDS = RiskThresholdsModel(low_max=24, moderate_max=49, high_max=74, critical_min=75)


def classify_risk_score(score: int) -> RiskCategory:
    if score <= THRESHOLDS.low_max:
        return "LOW"
    if score <= THRESHOLDS.moderate_max:
        return "MODERATE"
    if score <= THRESHOLDS.high_max:
        return "HIGH"
    return "CRITICAL"


def calculate_fog_risk(weather: WeatherDataModel) -> FogRiskResultModel:
    factors: List[ParameterContributionModel] = []
    missing: List[str] = []

    earned_points = 0
    available_max = 0

    # 1. Visibility (max 40 pts)
    if weather.visibility_meters is not None:
        available_max += 40
        v = weather.visibility_meters
        if v < 200:
            pts, impact = 40, "CRITICAL"
            desc = "Visibility under 200 m indicates dense fog where stopping distance exceeds sight distance."
        elif v < 500:
            pts, impact = 32, "HIGH"
            desc = "Visibility between 200 m and 500 m severely limits highway reaction windows."
        elif v < 1000:
            pts, impact = 22, "MODERATE"
            desc = "Visibility between 500 m and 1 km indicates moderate fog or thick mist."
        elif v < 2500:
            pts, impact = 12, "MODERATE"
            desc = "Visibility between 1 km and 2.5 km indicates light mist or patchy low-lying fog."
        elif v < 5000:
            pts, impact = 5, "LOW"
            desc = "Mild atmospheric haze (2.5-5 km visibility)."
        else:
            pts, impact = 0, "LOW"
            desc = "Horizontal surface visibility is clear (>= 5 km)."

        earned_points += pts
        v_label = f"{v / 1000:.2f} km" if v >= 1000 else f"{round(v)} m"
        factors.append(
            ParameterContributionModel(
                parameter="Visibility",
                measured_value=v_label,
                points=pts,
                max_points=40,
                weight_pct=40.0,
                impact=impact,
                explanation=desc,
            )
        )
    else:
        missing.append("Visibility measurement unavailable")

    # 2. Relative Humidity (max 18 pts)
    if weather.relative_humidity_pct is not None:
        available_max += 18
        h = weather.relative_humidity_pct
        if h >= 95:
            pts, impact = 18, "CRITICAL"
            desc = "Near-saturated air (>= 95% RH) favors fog persistence, though high humidity alone does not confirm fog."
        elif h >= 90:
            pts, impact = 14, "HIGH"
            desc = "Very high relative humidity (90-94% RH) supports radiation fog formation when cooling occurs."
        elif h >= 85:
            pts, impact = 9, "MODERATE"
            desc = "Elevated moisture (85-89% RH) increases localized mist potential near water bodies."
        elif h >= 75:
            pts, impact = 4, "LOW"
            desc = "Moderately humid air (75-84% RH)."
        else:
            pts, impact = 0, "LOW"
            desc = "Relative humidity is below fog-sustaining saturation levels."

        earned_points += pts
        factors.append(
            ParameterContributionModel(
                parameter="Relative Humidity",
                measured_value=f"{round(h)}%",
                points=pts,
                max_points=18,
                weight_pct=18.0,
                impact=impact,
                explanation=desc,
            )
        )
    else:
        missing.append("Relative humidity unavailable")

    # 3. Dew Point Spread T - Td (max 18 pts)
    if weather.dew_point_spread_c is not None:
        available_max += 18
        spread = weather.dew_point_spread_c
        if spread <= 1.0:
            pts, impact = 18, "CRITICAL"
            desc = "Temperature is within 1.0°C of dew point, indicating active near-surface condensation."
        elif spread <= 2.0:
            pts, impact = 14, "HIGH"
            desc = "Narrow dew point spread (1.1-2.0°C) strongly favors mist or fog thickening."
        elif spread <= 3.5:
            pts, impact = 8, "MODERATE"
            desc = "Moderate dew point spread (2.1-3.5°C) can produce patchy cooling fog overnight."
        elif spread <= 5.0:
            pts, impact = 3, "LOW"
            desc = "Mild condensation margin (3.6-5.0°C)."
        else:
            pts, impact = 0, "LOW"
            desc = "Wide temperature-to-dew-point spread inhibits surface fog formation."

        earned_points += pts
        dp_text = f"{spread:.1f}°C (Td {weather.dew_point_c:.1f}°C)" if weather.dew_point_c is not None else f"{spread:.1f}°C"
        factors.append(
            ParameterContributionModel(
                parameter="Dew Point Spread",
                measured_value=dp_text,
                points=pts,
                max_points=18,
                weight_pct=18.0,
                impact=impact,
                explanation=desc,
            )
        )
    else:
        missing.append("Dew point unavailable")

    # 4. Temperature Regime (max 10 pts)
    if weather.temperature_c is not None:
        available_max += 10
        temp = weather.temperature_c
        if temp <= 2.0:
            pts, impact = 10, "HIGH"
            desc = "Near-freezing temperature (<= 2°C) elevates freezing fog and surface frost hazards."
        elif temp <= 10.0:
            pts, impact = 6, "MODERATE"
            desc = "Cool winter temperature (2-10°C) promotes nocturnal radiative cooling."
        elif temp <= 16.0:
            pts, impact = 2, "LOW"
            desc = "Cool conditions (10-16°C) with minor early-morning mist potential."
        else:
            pts, impact = 0, "LOW"
            desc = "Ambient temperature is above primary winter radiation-fog thresholds."

        earned_points += pts
        factors.append(
            ParameterContributionModel(
                parameter="Temperature",
                measured_value=f"{temp:.1f}°C",
                points=pts,
                max_points=10,
                weight_pct=10.0,
                impact=impact,
                explanation=desc,
            )
        )
    else:
        missing.append("Temperature unavailable")

    # 5. Wind Speed (max 8 pts)
    if weather.wind_speed_kmh is not None:
        available_max += 8
        wind = weather.wind_speed_kmh
        moist_regime = (
            (weather.relative_humidity_pct is not None and weather.relative_humidity_pct >= 80)
            or weather.weather_code in (45, 48)
            or (weather.visibility_meters is not None and weather.visibility_meters < 2500)
        )
        if wind <= 5.0 and moist_regime:
            pts, impact = 8, "HIGH"
            desc = "Calm winds (<= 5 km/h) in moist air prevent vertical mixing and trap fog."
        elif wind <= 10.0 and moist_regime:
            pts, impact = 5, "MODERATE"
            desc = "Light breeze (5-10 km/h) allows ground fog layers to persist."
        elif wind <= 10.0:
            pts, impact = 1, "LOW"
            desc = "Light winds, though current moisture levels limit fog accumulation."
        else:
            pts, impact = 0, "LOW"
            desc = "Wind speed (> 10 km/h) promotes atmospheric mixing and fog dispersal."

        earned_points += pts
        factors.append(
            ParameterContributionModel(
                parameter="Wind Speed",
                measured_value=f"{wind:.1f} km/h",
                points=pts,
                max_points=8,
                weight_pct=8.0,
                impact=impact,
                explanation=desc,
            )
        )
    else:
        missing.append("Wind speed unavailable")

    # 6. Recent Precipitation (max 6 pts)
    if weather.precipitation_mm is not None:
        available_max += 6
        precip = weather.precipitation_mm
        if 0.0 < precip <= 2.0:
            pts, impact = 6, "MODERATE"
            desc = "Light precipitation/drizzle adds surface moisture and increases windshield glare."
        elif precip > 2.0:
            pts, impact = 3, "LOW"
            desc = "Heavier rain often washes out suspended radiation fog droplets while reducing traction."
        else:
            pts, impact = 0, "LOW"
            desc = "No current precipitation."

        earned_points += pts
        factors.append(
            ParameterContributionModel(
                parameter="Precipitation",
                measured_value=f"{precip:.1f} mm",
                points=pts,
                max_points=6,
                weight_pct=6.0,
                impact=impact,
                explanation=desc,
            )
        )
    else:
        missing.append("Precipitation unavailable")

    # Essential-parameter safety guard: NEVER treat missing data as zero / LOW risk
    essential_missing = (
        weather.visibility_meters is None
        and weather.relative_humidity_pct is None
        and weather.dew_point_spread_c is None
    ) or available_max < 35

    if essential_missing:
        return FogRiskResultModel(
            risk_score=None,
            risk_category="INDETERMINATE",
            data_sufficient=False,
            confidence="LOW",
            contributing_factors=factors,
            missing_parameters=missing,
            explanation=(
                "Essential atmospheric parameters (visibility, relative humidity, and dew point) "
                "are unavailable. Missing values are never treated as zero, so FogGuard AI marks "
                "this assessment as INDETERMINATE rather than LOW risk."
            ),
            thresholds=THRESHOLDS,
            calculated_at=datetime.now(timezone.utc).isoformat(),
        )

    score = round((earned_points / available_max) * 100)

    # Guardrail: do NOT claim fog/critical risk solely from high humidity when visibility is clearly high
    humidity_only_caution = False
    if (
        weather.visibility_meters is not None
        and weather.visibility_meters >= 5000
        and weather.weather_code not in (45, 48)
    ):
        if score >= 50:
            score = 44
        humidity_only_caution = (
            weather.relative_humidity_pct is not None and weather.relative_humidity_pct >= 85
        )

    # Safety floor when actual measured visibility or WMO fog code indicates active fog
    if weather.visibility_meters is not None and weather.visibility_meters < 200:
        score = max(score, 78)
    elif weather.visibility_meters is not None and weather.visibility_meters < 500:
        score = max(score, 56)
    elif weather.weather_code in (45, 48):
        score = max(score, 52)

    score = max(0, min(100, int(score)))
    category = classify_risk_score(score)

    confidence: ConfidenceLevel = "HIGH"
    if weather.is_stale or len(missing) >= 2 or weather.visibility_meters is None:
        confidence = "MEDIUM"
    if weather.is_stale and len(missing) >= 2:
        confidence = "LOW"

    top_drivers = sorted(
        [f for f in factors if f.points > 0],
        key=lambda item: item.points,
        reverse=True,
    )[:3]

    driver_summary = (
        "Primary contributors: "
        + ", ".join(f"{f.parameter} ({f.measured_value})" for f in top_drivers)
        + "."
        if top_drivers
        else "All measured parameters are currently within clear-visibility ranges."
    )

    humidity_note = (
        " Note: Relative humidity is elevated, but surface visibility remains clear (>= 5 km) — high humidity alone does not confirm active fog."
        if humidity_only_caution
        else ""
    )
    missing_note = (
        f" Missing parameter(s) excluded from weighting (not treated as zero): {', '.join(missing)}."
        if missing
        else ""
    )
    stale_note = (
        " Note: Calculated from cached weather data because the live refresh failed."
        if weather.is_stale
        else ""
    )

    explanation = (
        f"Estimated fog risk score is {score}/100 ({category}) for {weather.location.display_name}. "
        f"{driver_summary}{humidity_note}{missing_note}{stale_note}"
    )

    return FogRiskResultModel(
        risk_score=score,
        risk_category=category,
        data_sufficient=True,
        confidence=confidence,
        contributing_factors=factors,
        missing_parameters=missing,
        explanation=explanation,
        thresholds=THRESHOLDS,
        calculated_at=datetime.now(timezone.utc).isoformat(),
    )

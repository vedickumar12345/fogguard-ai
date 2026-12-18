"""Pydantic models for deterministic fog risk scoring, explanations, and safety recommendations."""

from __future__ import annotations

from typing import List, Literal, Optional
from pydantic import BaseModel, Field

from app.models.weather import GeoLocationModel, WeatherDataModel

RiskCategory = Literal["LOW", "MODERATE", "HIGH", "CRITICAL", "INDETERMINATE"]
ConfidenceLevel = Literal["LOW", "MEDIUM", "HIGH"]


class ParameterContributionModel(BaseModel):
    parameter: str
    measured_value: str
    points: int
    max_points: int
    weight_pct: float
    impact: Literal["LOW", "MODERATE", "HIGH", "CRITICAL"]
    explanation: str


class RiskThresholdsModel(BaseModel):
    low_max: int = 24
    moderate_max: int = 49
    high_max: int = 74
    critical_min: int = 75


class SafetyRecommendationModel(BaseModel):
    id: str
    priority: Literal["ESSENTIAL", "ADVISORY", "PRECAUTION"]
    title: str
    detail: str


class FogRiskResultModel(BaseModel):
    risk_score: Optional[int] = Field(None, ge=0, le=100)
    risk_category: RiskCategory
    data_sufficient: bool = True
    confidence: ConfidenceLevel
    contributing_factors: List[ParameterContributionModel] = Field(default_factory=list)
    missing_parameters: List[str] = Field(default_factory=list)
    explanation: str
    disclaimer: str = (
        "Estimated fog-risk indicator calculated from available atmospheric parameters — "
        "not an official meteorological warning."
    )
    thresholds: RiskThresholdsModel = Field(default_factory=RiskThresholdsModel)
    calculated_at: str


class RiskEndpointResponse(BaseModel):
    weather: WeatherDataModel
    risk: FogRiskResultModel


class AssessmentRequestModel(BaseModel):
    location: Optional[str] = Field(None, min_length=2, max_length=120)
    latitude: Optional[float] = Field(None, ge=-90, le=90)
    longitude: Optional[float] = Field(None, ge=-180, le=180)
    label: Optional[str] = Field(None, max_length=120)


class AssessmentResponseModel(BaseModel):
    location: GeoLocationModel
    weather: WeatherDataModel
    risk: FogRiskResultModel
    recommendations: List[SafetyRecommendationModel]
    data_timestamp: str
    data_status: Literal["current", "cached"]
    disclaimer: str

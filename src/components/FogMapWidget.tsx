import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { MapMarkerItem, RouteCheckpoint } from '../types/fogguard';
import { getRiskTokens } from '../utils/formatters';

interface FogMapWidgetProps {
  markers: MapMarkerItem[];
  routeCheckpoints?: RouteCheckpoint[];
  routePolyline?: Array<[number, number]>;
  isHighwayGeometry?: boolean;
  center?: [number, number];
  zoom?: number;
  selectedMarkerId?: string | null;
  onSelectMarker?: (marker: MapMarkerItem) => void;
  heightClass?: string;
}

export function FogMapWidget({
  markers,
  routeCheckpoints = [],
  routePolyline = [],
  isHighwayGeometry = false,
  center = [25.6, 85.1],
  zoom = 5,
  selectedMarkerId = null,
  onSelectMarker,
  heightClass = 'h-[420px]',
}: FogMapWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onSelectMarkerRef = useRef(onSelectMarker);
  const lastFitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    onSelectMarkerRef.current = onSelectMarker;
  }, [onSelectMarker]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current) return;
    mapRef.current.setView(center, zoom, { animate: true });
  }, [center[0], center[1], zoom]);

  useEffect(() => {
    const group = layerGroupRef.current;
    const map = mapRef.current;
    if (!group || !map) return;
    group.clearLayers();

    if (routeCheckpoints.length >= 2) {
      if (isHighwayGeometry && routePolyline.length >= 2) {
        const segCount = routeCheckpoints.length - 1;
        for (let i = 0; i < segCount; i++) {
          const a = routeCheckpoints[i];
          const b = routeCheckpoints[i + 1];
          const segScore = Math.max(a.risk_score ?? 0, b.risk_score ?? 0);
          const segLevel =
            segScore >= 75
              ? 'CRITICAL'
              : segScore >= 50
                ? 'HIGH'
                : segScore >= 25
                  ? 'MODERATE'
                  : 'LOW';
          const segColor = getRiskTokens(segLevel).hex;
          const startIdx = Math.floor((i / segCount) * (routePolyline.length - 1));
          const endIdx = Math.ceil(((i + 1) / segCount) * (routePolyline.length - 1));
          const slice = routePolyline.slice(startIdx, endIdx + 1);

          if (slice.length >= 2) {
            L.polyline(slice, {
              color: '#08111E',
              weight: 8,
              opacity: 0.55,
            }).addTo(group);
            L.polyline(slice, {
              color: segColor,
              weight: 5,
              opacity: 0.94,
            }).addTo(group);
          }
        }
      } else {
        for (let i = 0; i < routeCheckpoints.length - 1; i++) {
          const a = routeCheckpoints[i];
          const b = routeCheckpoints[i + 1];
          const segScore = Math.max(a.risk_score ?? 0, b.risk_score ?? 0);
          const segLevel =
            segScore >= 75
              ? 'CRITICAL'
              : segScore >= 50
                ? 'HIGH'
                : segScore >= 25
                  ? 'MODERATE'
                  : 'LOW';
          const segColor = getRiskTokens(segLevel).hex;

          L.polyline(
            [
              [a.latitude, a.longitude],
              [b.latitude, b.longitude],
            ],
            {
              color: segColor,
              weight: 5,
              opacity: 0.85,
              dashArray: '8 6',
            }
          ).addTo(group);
        }
      }

      routeCheckpoints.forEach((cp) => {
        const tokens = getRiskTokens(cp.risk_category);
        const pin = L.circleMarker([cp.latitude, cp.longitude], {
          radius: cp.role === 'checkpoint' ? 8 : 11,
          color: '#E0F2FE',
          weight: 2,
          fillColor: tokens.hex,
          fillOpacity: 0.95,
        });

        const popupRoot = document.createElement('div');
        popupRoot.style.minWidth = '195px';

        const titleEl = document.createElement('div');
        titleEl.style.fontWeight = '600';
        titleEl.style.fontSize = '13px';
        titleEl.style.color = '#F8FAFC';
        titleEl.textContent = cp.location;
        popupRoot.appendChild(titleEl);

        const metaEl = document.createElement('div');
        metaEl.style.fontSize = '11px';
        metaEl.style.marginTop = '4px';
        metaEl.style.color = tokens.hex;
        metaEl.style.fontWeight = '600';
        metaEl.textContent = `${cp.risk_category}${cp.risk_score !== null ? ` (${cp.risk_score}/100)` : ''}`;
        popupRoot.appendChild(metaEl);

        if (cp.distance_km !== undefined || cp.eta_minutes !== undefined) {
          const etaEl = document.createElement('div');
          etaEl.style.fontSize = '11px';
          etaEl.style.marginTop = '3px';
          etaEl.style.color = '#BAE6FD';
          etaEl.textContent = `Km ${Math.round(cp.distance_km ?? 0)} · +${cp.eta_minutes ?? 0} min ETA`;
          popupRoot.appendChild(etaEl);
        }

        const visEl = document.createElement('div');
        visEl.style.fontSize = '11px';
        visEl.style.marginTop = '3px';
        visEl.style.color = '#CBD5E1';
        visEl.textContent = `Visibility: ${
          cp.visibility_meters !== null
            ? cp.visibility_meters >= 1000
              ? `${(cp.visibility_meters / 1000).toFixed(1)} km`
              : `${Math.round(cp.visibility_meters)} m`
            : 'Unavailable'
        }`;
        popupRoot.appendChild(visEl);

        pin.bindPopup(popupRoot);
        pin.addTo(group);
      });

      const fitPoints =
        routePolyline.length >= 2
          ? routePolyline
          : routeCheckpoints.map((cp) => [cp.latitude, cp.longitude] as [number, number]);
      const firstPt = fitPoints[0];
      const lastPt = fitPoints[fitPoints.length - 1];
      const fitKey = `${routeCheckpoints[0].location}|${routeCheckpoints[routeCheckpoints.length - 1].location}|${fitPoints.length}|${firstPt[0]},${firstPt[1]}|${lastPt[0]},${lastPt[1]}`;
      if (lastFitKeyRef.current !== fitKey) {
        lastFitKeyRef.current = fitKey;
        map.fitBounds(L.latLngBounds(fitPoints), { padding: [42, 42] });
      }
    } else {
      lastFitKeyRef.current = null;
    }

    markers.forEach((item) => {
      const tokens = getRiskTokens(item.riskLevel);
      const isSelected = item.id === selectedMarkerId;

      const circle = L.circleMarker([item.latitude, item.longitude], {
        radius: isSelected ? 12 : item.type === 'community-report' ? 8 : 10,
        color: isSelected ? '#7DD3FC' : tokens.hex,
        weight: isSelected ? 3 : 2,
        fillColor: tokens.hex,
        fillOpacity: item.type === 'community-report' ? 0.55 : 0.78,
      });

      const popupRoot = document.createElement('div');
      popupRoot.style.minWidth = '180px';

      const titleEl = document.createElement('div');
      titleEl.style.fontWeight = '600';
      titleEl.style.fontSize = '13px';
      titleEl.style.color = '#F8FAFC';
      titleEl.textContent = item.location;
      popupRoot.appendChild(titleEl);

      const metaEl = document.createElement('div');
      metaEl.style.fontSize = '11px';
      metaEl.style.marginTop = '4px';
      metaEl.style.color = tokens.hex;
      metaEl.style.fontWeight = '600';
      metaEl.textContent =
        item.type === 'community-report'
          ? `${item.fogIntensity ?? item.riskLevel} · ${item.verificationStatus ?? 'Community Report'}`
          : `${tokens.label}${item.riskScore !== null ? ` (${item.riskScore}/100)` : ''}`;
      popupRoot.appendChild(metaEl);

      const descEl = document.createElement('div');
      descEl.style.fontSize = '11px';
      descEl.style.marginTop = '4px';
      descEl.style.color = '#CBD5E1';
      descEl.textContent = item.explanation.slice(0, 130);
      popupRoot.appendChild(descEl);

      circle.bindPopup(popupRoot);
      circle.on('click', () => {
        onSelectMarkerRef.current?.(item);
      });
      circle.addTo(group);
    });
  }, [markers, routeCheckpoints, routePolyline, isHighwayGeometry, selectedMarkerId]);

  return (
    <div
      ref={containerRef}
      className={`w-full ${heightClass} rounded-lg overflow-hidden border border-sky-200/14`}
      aria-label="Interactive Fog Risk Map"
    />
  );
}

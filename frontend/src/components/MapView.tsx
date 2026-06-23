import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { chartTheme } from '../lib/chart-theme.js';

interface MapViewProps {
  latitude: number;
  longitude: number;
  city?: string;
  country?: string;
  ip?: string;
}

export function MapView({ latitude, longitude, city, country, ip }: MapViewProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!mapRef.current) return;

    // Clean up existing map
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
    }

    // Create new map
    const map = L.map(mapRef.current, {
      center: [latitude, longitude],
      zoom: 10,
      zoomControl: true,
      scrollWheelZoom: false,
    });

    // Add dark tile layer
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    // Custom marker icon
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const customIcon = L.divIcon({
      className: 'custom-marker',
      html: `
        <div class="relative">
          <div class="absolute -top-4 -left-4 w-8 h-8 rounded-full opacity-30 ${reduce ? '' : 'animate-ping'}" style="background: ${chartTheme.scan};"></div>
          <div class="absolute -top-3 -left-3 w-6 h-6 rounded-full flex items-center justify-center" style="background: ${chartTheme.scan};">
            <div class="w-3 h-3 bg-white rounded-full"></div>
          </div>
        </div>
      `,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });

    // Add marker
    const locationParts = [city, country].filter(Boolean).join(', ');
    const popupContent = `
      <div class="text-text bg-glass p-2 rounded">
        <div class="font-bold">${ip || 'IP Location'}</div>
        <div class="text-sm text-text-muted">${locationParts || 'Unknown location'}</div>
        <div class="text-xs text-text-muted mt-1 font-mono">${latitude.toFixed(4)}, ${longitude.toFixed(4)}</div>
      </div>
    `;

    L.marker([latitude, longitude], { icon: customIcon })
      .addTo(map)
      .bindPopup(popupContent, {
        className: 'dark-popup',
      })
      .openPopup();

    // Add accuracy circle (approximate)
    L.circle([latitude, longitude], {
      color: chartTheme.scan,
      fillColor: chartTheme.scan,
      fillOpacity: 0.1,
      radius: 10000, // 10km radius
      weight: 1,
    }).addTo(map);

    mapInstanceRef.current = map;

    // Cleanup on unmount
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [latitude, longitude, city, country, ip]);

  const ariaLabel = ip
    ? `Map showing approximate location of ${ip}`
    : `Map showing approximate location of ${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;

  return (
    <div className="relative">
      <div
        ref={mapRef}
        role="region"
        aria-label={ariaLabel}
        className="h-64 w-full rounded-lg overflow-hidden border border-border"
        style={{ background: chartTheme.void }}
      />
      <div className="absolute bottom-2 left-2 z-[1000] bg-glass/80 px-2 py-1 rounded text-xs text-text-muted font-mono">
        {latitude.toFixed(4)}, {longitude.toFixed(4)}
      </div>
    </div>
  );
}

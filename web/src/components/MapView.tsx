import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { CompressIcon, ExpandIcon, LocateIcon } from './Icons';
import 'leaflet/dist/leaflet.css';
import { OSM_ATTRIBUTION, OSM_TILE_URL } from '../lib/constants';
import { toast, haptic } from '../lib/toast';
import type { LatLng } from '../lib/types';

export interface MapMarker extends LatLng {
  /** Stable id: markers with an id are reused between renders so they glide to their new position. */
  id?: string;
  label?: string;
  kind?: 'pickup' | 'drop' | 'driver' | 'track' | 'sleep';
  /** Custom pin HTML (presence badges). */
  html?: string;
  /** Rich popup HTML (trusted, caller-escaped). Overrides label when set. */
  popupHtml?: string;
  /** Icon box size for html markers. */
  size?: [number, number];
  /** Icon anchor for html markers (defaults to the centre). */
  anchor?: [number, number];
  /** Extra class on the marker element (e.g. for animation styles). */
  markerClass?: string;
  /** data-presence-action id for a popup action button. */
  actionId?: string;
  actionLabel?: string;
  /** Skip the popup (use with onMarkerTap for custom panels). */
  noPopup?: boolean;
}

export type MapTheme = 'streets' | 'warm' | 'light' | 'dark' | 'satellite';

const THEMES: Record<MapTheme, { url: string; attribution: string }> = {
  streets: { url: OSM_TILE_URL, attribution: OSM_ATTRIBUTION },
  warm: {
    url: 'https://tile-{s}.openstreetmap.fr/hot/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Tiles: Humanitarian OSM Team',
  },
  light: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; <a href="https://www.esri.com">Esri</a> — Esri, HERE, Garmin, OpenStreetMap contributors',
  },
  dark: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; <a href="https://www.esri.com">Esri</a> — Esri, HERE, Garmin, OpenStreetMap contributors',
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; <a href="https://www.esri.com">Esri</a> — Esri, Maxar, Earthstar Geographics',
  },
};

/** Leaflet throws (blanking the whole app) on NaN coordinates — never feed it any. */
function finite<T extends { lat: number; lng: number }>(pts: T[]): T[] {
  return pts.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat !== 0 && p.lng !== 0);
}
function finiteRoute(route?: number[][]): number[][] {
  return (route ?? []).filter((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]));
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

interface Props {
  center: LatLng;
  zoom?: number;
  markers?: MapMarker[];
  /** GeoJSON LineString coordinates [lng, lat][]. */
  route?: number[][];
  /** Live GPS trace to draw. */
  track?: LatLng[];
  /** Called when user clicks the map. */
  onPick?: (p: LatLng) => void;
  /** Called when a marker popup action button (data-presence-action) is tapped. */
  onMarkerAction?: (id: string) => void;
  height?: number;
  /** Follow (re-center on) first marker of kind 'driver'. */
  followDriver?: boolean;
  className?: string;
  /** Show recenter + fullscreen controls. */
  controls?: boolean;
  /** Auto-fit the view to the markers (default true). Turn off for polling maps. */
  autoFit?: boolean;
  /** Base map style. */
  theme?: MapTheme;
  /** Marker id to pan to (and open) when it changes. */
  focusId?: string;
  /** Called with a marker id when it is tapped. */
  onMarkerTap?: (id: string) => void;
}

const KIND_COLOR: Record<string, string> = {
  pickup: '#0b6b3a',
  drop: '#cf222e',
  driver: '#0969da',
  track: '#8250df',
  sleep: '#6b7280',
};

export function MapView({
  center,
  zoom = 16,
  markers = [],
  route,
  track,
  onPick,
  onMarkerAction,
  height = 260,
  followDriver = false,
  className,
  controls = false,
  autoFit = true,
  theme = 'streets',
  focusId,
  onMarkerTap,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [isFs, setIsFs] = useState(false);
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<L.LayerGroup | null>(null);
  const stableRef = useRef<Map<string, L.Marker>>(new Map());
  const iconHtmlRef = useRef<Map<string, string>>(new Map());
  const focusIdRef = useRef<string | undefined>(undefined);
  const tilesRef = useRef<L.TileLayer | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const onMarkerActionRef = useRef(onMarkerAction);
  onMarkerActionRef.current = onMarkerAction;
  const onMarkerTapRef = useRef(onMarkerTap);
  onMarkerTapRef.current = onMarkerTap;

  const safeCenter = Number.isFinite(center.lat) && Number.isFinite(center.lng) ? center : { lat: 17.3299, lng: 78.467 };

  // init once
  useEffect(() => {
    if (!elRef.current || mapRef.current) return;
    const map = L.map(elRef.current, { zoomControl: true, attributionControl: true }).setView(
      [safeCenter.lat, safeCenter.lng],
      zoom,
    );
    tilesRef.current = L.tileLayer(THEMES.streets.url, { attribution: THEMES.streets.attribution, maxZoom: 19 }).addTo(map);
    const group = L.layerGroup().addTo(map);
    // Tap-to-pick attached once at creation, always calling the latest handler.
    map.on('click', (e: L.LeafletMouseEvent) => {
      onPickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng });
    });
    map.on('popupopen', (ev: L.PopupEvent) => {
      const el = ev.popup?.getElement() as HTMLElement | undefined;
      const btn = el?.querySelector?.('[data-presence-action]');
      btn?.addEventListener('click', () => {
        const id = btn.getAttribute('data-presence-action');
        if (id) onMarkerActionRef.current?.(id);
      });
      const copy = el?.querySelector?.('[data-copy]') as HTMLElement | null;
      copy?.addEventListener('click', () => {
        const text = copy.getAttribute('data-copy') || '';
        const done = () => { toast.success('Coordinates copied', text); haptic(); };
        const fail = () => toast.error('Could not copy', 'Select the coordinates and copy manually.');
        if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(text).then(done).catch(fail);
        else fail();
      });
    });
    mapRef.current = map;
    layersRef.current = group;
    return () => {
      map.remove();
      mapRef.current = null;
      layersRef.current = null;
      stableRef.current.clear();
      tilesRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // swap the base map style (setUrl replaces the tiles in place)
  useEffect(() => {
    const layer = tilesRef.current;
    if (!layer) return;
    const t = THEMES[theme];
    layer.setUrl(t.url, false);
    layer.options.attribution = t.attribution;
    layer.redraw();
  }, [theme]);

  // re-center when center changes
  useEffect(() => {
    if (Number.isFinite(safeCenter.lat) && Number.isFinite(safeCenter.lng)) {
      mapRef.current?.setView([safeCenter.lat, safeCenter.lng], mapRef.current.getZoom());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeCenter.lat, safeCenter.lng]);

  // redraw layers
  useEffect(() => {
    const map = mapRef.current;
    const group = layersRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const safeMarkers = finite(markers);
    const safeRoute = finiteRoute(route);
    const safeTrack = finite(track ?? []);
    const seen = new Set<string>();

    for (const m of safeMarkers) {
      const color = KIND_COLOR[m.kind ?? 'pickup'] ?? '#0969da';
      const icon = m.html
        ? L.divIcon({
            className: 'presence-marker' + (m.markerClass ? ' ' + m.markerClass : ''),
            html: m.html,
            iconSize: m.size ?? [30, 30],
            iconAnchor: m.anchor ?? [15, 15],
          })
        : L.divIcon({
            className: 'map-marker',
            html: `<span style="background:${color}"></span>`,
            iconSize: [16, 16],
            iconAnchor: [8, 8],
          });
      const popup = m.popupHtml
        ? m.popupHtml
        : esc(m.label ?? m.kind ?? '')
          + (m.actionId && m.actionLabel
            ? `<br/><button type="button" class="btn primary small" style="margin-top:6px" data-presence-action="${esc(m.actionId)}">${esc(m.actionLabel)}</button>`
            : '');

      if (m.id) {
        seen.add(m.id);
        const existing = stableRef.current.get(m.id);
        if (existing) {
          // clearLayers() detached it; put it back before moving it so the
          // CSS transform transition animates the bus to its new position.
          group.addLayer(existing);
          existing.setLatLng([m.lat, m.lng]);
          const prevHtml = iconHtmlRef.current.get(m.id);
          if (prevHtml !== (m.html || '')) {
            const el = existing.getElement();
            // Patch the pin in place (keeps the outer element and its glide
            // transition); fall back to setIcon when there is no element yet.
            if (el && m.html) el.innerHTML = m.html;
            else existing.setIcon(icon);
            iconHtmlRef.current.set(m.id, m.html || '');
          }
          existing.setPopupContent(popup);
        } else {
          const mk = L.marker([m.lat, m.lng], { icon });
          if (!m.noPopup) mk.bindPopup(popup);
          const mid = m.id;
          mk.on('click', () => onMarkerTapRef.current?.(mid));
          mk.addTo(group);
          stableRef.current.set(m.id, mk);
          iconHtmlRef.current.set(m.id, m.html || '');
        }
      } else {
        L.marker([m.lat, m.lng], { icon }).bindPopup(popup).addTo(group);
      }
    }

    // drop stable markers that are no longer present
    for (const [id, mk] of stableRef.current) {
      if (!seen.has(id)) {
        mk.remove();
        stableRef.current.delete(id);
        iconHtmlRef.current.delete(id);
      }
    }

    if (safeRoute.length > 1) {
      const latlngs = safeRoute.map((c) => [c[1] as number, c[0] as number] as [number, number]);
      L.polyline(latlngs, { color: '#0b6b3a', weight: 4, opacity: 0.85 }).addTo(group);
    } else if (safeMarkers.length > 1) {
      // thin dashed connector when no routed geometry yet
      const first = safeMarkers[0];
      const second = safeMarkers[1];
      if (first && second) {
        L.polyline([[first.lat, first.lng], [second.lat, second.lng]], { color: '#0b6b3a', weight: 1.5, opacity: 0.6, dashArray: '4 6' }).addTo(group);
      }
    }

    if (safeTrack.length > 1) {
      L.polyline(safeTrack.map((p) => [p.lat, p.lng] as [number, number]), {
        color: '#8250df',
        weight: 3,
        opacity: 0.8,
        dashArray: '4 4',
      }).addTo(group);
    }

    // focus a marker selected in a list beside the map
    if (!focusId) focusIdRef.current = undefined;
    else if (focusIdRef.current !== focusId) {
      const mk = stableRef.current.get(focusId);
      if (mk) {
        focusIdRef.current = focusId;
        map.panTo(mk.getLatLng(), { animate: true });
        mk.openPopup();
      }
    }

    // fit bounds to everything we have
    const pts: [number, number][] = [];
    for (const m of safeMarkers) pts.push([m.lat, m.lng]);
    for (const c of safeRoute) pts.push([c[1] as number, c[0] as number]);
    for (const p of safeTrack) pts.push([p.lat, p.lng]);

    const driver = safeMarkers.find((m) => m.kind === 'driver');
    if (followDriver && driver) {
      map.setView([driver.lat, driver.lng], Math.max(map.getZoom(), 15));
    } else if (!autoFit) {
      // polling maps keep the user's pan/zoom
    } else if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16 });
    } else if (pts.length === 1 && pts[0]) {
      map.setView(pts[0], map.getZoom());
    }
  }, [markers, route, track, followDriver, autoFit, focusId]);

  useEffect(() => {
    if (!controls) return;
    const onFs = () => {
      setIsFs(!!document.fullscreenElement);
      setTimeout(() => mapRef.current?.invalidateSize(), 350);
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, [controls]);

  function toggleFullscreen() {
    const wrap = wrapRef.current;
    if (!wrap) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void wrap.requestFullscreen?.().catch(() => {});
  }
  function recenter() {
    const map = mapRef.current;
    if (!map) return;
    map.setView([safeCenter.lat, safeCenter.lng], Math.max(map.getZoom(), 16), { animate: true });
    setTimeout(() => map.invalidateSize(), 300);
  }

  return (
    <div ref={wrapRef} className={`map-wrap ${className ?? ''}`}>
      <div ref={elRef} className="map" style={{ height, cursor: onPick ? 'crosshair' : undefined }} />
      {controls && (
        <div className="map-controls">
          <button type="button" className="map-ctl" onClick={recenter} aria-label="Recenter map" title="Recenter"><LocateIcon size={17} /></button>
          <button type="button" className="map-ctl" onClick={toggleFullscreen} aria-label={isFs ? 'Minimize map' : 'Fullscreen map'} title={isFs ? 'Minimize' : 'Fullscreen'}>
            {isFs ? <CompressIcon size={17} /> : <ExpandIcon size={17} />}
          </button>
        </div>
      )}
    </div>
  );
}

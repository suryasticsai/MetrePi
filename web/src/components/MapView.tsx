import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet-rotate';
import type { RotatableMap } from '../types/leaflet-rotate';
import { CompressIcon, ExpandIcon, LocateIcon, InfoIcon, XIcon, PinIcon, RefreshIcon } from './Icons';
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
  /** Called when the Edit tag inside a bus popup is tapped. */
  onBusEdit?: (reg: string) => void;
  /** Inline bus-tile actions: field = route | occ | type | follow | remind. */
  onBusField?: (reg: string, field: string, value: string) => void;
  /** Called with the marker id when its popup opens / closes. */
  onPopupOpen?: (id: string) => void;
  onPopupClose?: (id: string) => void;
  /** Map data sources shown behind the (i) button. */
  sources?: string[];
  /** Reload the data behind the map (the refresh control). */
  onRefresh?: () => void;
}

const DEFAULT_SOURCES = [
  'Map data © OpenStreetMap contributors',
  'Base map styles: CARTO · Esri World Imagery',
  'Buses: TGSRTC live GPS feed via reclaim.city',
  'Routes & stops: TGSRTC open-data GTFS (Sep 2026)',
  'Bus capacity: MetrePi passenger reports, reputation-weighted',
];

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
  onBusEdit,
  onBusField,
  onPopupOpen,
  onPopupClose,
  sources = DEFAULT_SOURCES,
  onRefresh,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [isFs, setIsFs] = useState(false);
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<RotatableMap | null>(null);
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
  const onBusEditRef = useRef(onBusEdit);
  onBusEditRef.current = onBusEdit;
  const onBusFieldRef = useRef(onBusField);
  onBusFieldRef.current = onBusField;
  const onPopupOpenRef = useRef(onPopupOpen);
  onPopupOpenRef.current = onPopupOpen;
  const onPopupCloseRef = useRef(onPopupClose);
  onPopupCloseRef.current = onPopupClose;
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const [showSources, setShowSources] = useState(false);

  const safeCenter = Number.isFinite(center.lat) && Number.isFinite(center.lng) ? center : { lat: 17.3299, lng: 78.467 };

  const attachPopupActions = (el?: HTMLElement) => {
    if (!el) return;
    const btn = el.querySelector('[data-presence-action]') as HTMLElement | null;
    if (btn && !btn.dataset.bound) {
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-presence-action');
        if (id) onMarkerActionRef.current?.(id);
      });
    }
    const tile = el.querySelector('.bus-tile') as HTMLElement | null;
    const reg = tile?.getAttribute('data-reg') || '';
    const bind = (node: Element | null, fn: () => void) => {
      if (!node) return;
      const n = node as HTMLElement;
      if (n.dataset.bound) return;
      n.dataset.bound = '1';
      n.addEventListener('click', fn);
    };
    bind(el.querySelector('[data-bus-edit-toggle]'), () => {
      const ed = el.querySelector('.bus-tile-editor') as HTMLElement | null;
      if (ed) ed.hidden = !ed.hidden;
    });
    bind(el.querySelector('[data-bus-save]'), () => {
      const inp = el.querySelector('[data-bus-input="route"]') as HTMLInputElement | null;
      const v = inp?.value.trim();
      if (v && reg) onBusFieldRef.current?.(reg, 'route', v);
    });
    el.querySelectorAll('[data-bus-occ]').forEach((btn) => {
      bind(btn, () => {
        const v = btn.getAttribute('data-bus-occ') || '';
        if (reg && v) onBusFieldRef.current?.(reg, 'occ', v);
      });
    });
    el.querySelectorAll('[data-bus-pick]').forEach((btn) => {
      bind(btn, () => {
        const v = btn.getAttribute('data-bus-pick') || '';
        if (reg && v) onBusFieldRef.current?.(reg, 'route', v);
      });
    });
    bind(el.querySelector('[data-bus-follow]'), () => { if (reg) onBusFieldRef.current?.(reg, 'follow', '1'); });
    bind(el.querySelector('[data-bus-remind]'), () => { if (reg) onBusFieldRef.current?.(reg, 'remind', '1000'); });
    const typeSel = el.querySelector('[data-bus-input="type"]') as HTMLSelectElement | null;
    if (typeSel && !typeSel.dataset.bound) {
      typeSel.dataset.bound = '1';
      typeSel.addEventListener('change', () => { if (reg) onBusFieldRef.current?.(reg, 'type', typeSel.value); });
    }
    const edit = el.querySelector('[data-bus-edit]') as HTMLElement | null;
    if (edit && !edit.dataset.bound) {
      edit.dataset.bound = '1';
      edit.addEventListener('click', () => onBusEditRef.current?.(edit.getAttribute('data-bus-edit') || ''));
    }
    const copy = el.querySelector('[data-copy]') as HTMLElement | null;
    if (copy && !copy.dataset.bound) {
      copy.dataset.bound = '1';
      copy.addEventListener('click', () => {
        const text = copy.getAttribute('data-copy') || '';
        const done = () => { toast.success('Coordinates copied', text); haptic(); };
        const fail = () => toast.error('Could not copy', 'Select the coordinates and copy manually.');
        if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(text).then(done).catch(fail);
        else fail();
      });
    }
  };

  // init once
  useEffect(() => {
    if (!elRef.current || mapRef.current) return;
    const map = L.map(elRef.current, { zoomControl: true, attributionControl: false, rotate: true, rotateControl: false }).setView(
      [safeCenter.lat, safeCenter.lng],
      zoom,
    );
    tilesRef.current = L.tileLayer(THEMES.streets.url, { attribution: THEMES.streets.attribution, maxZoom: 19 }).addTo(map);
    const group = L.layerGroup().addTo(map);
    // Tap-to-pick attached once at creation, always calling the latest handler.
    map.on('click', (e: L.LeafletMouseEvent) => {
      onPickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng });
    });
    const popupMarkerId = (ev: L.PopupEvent): string => {
      const src = (ev.popup as unknown as { _source?: L.Marker })?._source;
      return src?.getElement()?.getAttribute('data-marker-id') || '';
    };
    map.on('popupopen', (ev: L.PopupEvent) => {
      attachPopupActions(ev.popup?.getElement() as HTMLElement | undefined);
      const id = popupMarkerId(ev);
      if (id) onPopupOpenRef.current?.(id);
    });
    map.on('popupclose', (ev: L.PopupEvent) => {
      const id = popupMarkerId(ev);
      if (id) onPopupCloseRef.current?.(id);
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
          if (existing.getPopup()?.isOpen()) {
            setTimeout(() => {
              const el = existing.getPopup()?.getElement() as HTMLElement | undefined;
              el?.querySelectorAll('[data-bound]').forEach((n) => delete (n as HTMLElement).dataset.bound);
              attachPopupActions(el);
            }, 0);
          }
        } else {
          const mk = L.marker([m.lat, m.lng], { icon });
          if (!m.noPopup) mk.bindPopup(popup);
          const mid = m.id;
          mk.on('click', () => onMarkerTapRef.current?.(mid));
          mk.addTo(group);
          if (m.id) mk.getElement()?.setAttribute('data-marker-id', m.id);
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
  function locate() {
    const map = mapRef.current;
    if (!map || !navigator.geolocation) { toast.error('Location unavailable'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        map.setView([p.coords.latitude, p.coords.longitude], Math.max(map.getZoom(), 15), { animate: true });
        toast.success('Centred on your location');
      },
      () => toast.error('Could not get your location', 'Allow location access and try again.'),
      { timeout: 8000, maximumAge: 60000 },
    );
  }

  return (
    <div ref={wrapRef} className={`map-wrap ${className ?? ''}`}>
      <div ref={elRef} className="map" style={{ height, cursor: onPick ? 'crosshair' : undefined }} />
      {controls && (
        <div className="map-controls">
          <button type="button" className="map-ctl" onClick={locate} aria-label="Go to my live location" title="My location"><LocateIcon size={17} /></button>
          <button type="button" className="map-ctl" onClick={recenter} aria-label="Recenter map" title="Recenter"><PinIcon size={17} /></button>
          <button type="button" className="map-ctl" onClick={() => { if (onRefreshRef.current) onRefreshRef.current(); else { tilesRef.current?.redraw(); mapRef.current?.invalidateSize(); } }} aria-label="Refresh map data" title="Refresh"><RefreshIcon size={17} /></button>
          <button type="button" className="map-ctl" onClick={toggleFullscreen} aria-label={isFs ? 'Minimize map' : 'Fullscreen map'} title={isFs ? 'Minimize' : 'Fullscreen'}>
            {isFs ? <CompressIcon size={17} /> : <ExpandIcon size={17} />}
          </button>
          <button type="button" className="map-ctl rotate-ctl" onClick={() => { mapRef.current?.setBearing?.(0); toast.info('Map rotation reset'); }} aria-label="Reset map rotation" title="Reset rotation">N</button>
          <button type="button" className="map-ctl" onClick={() => setShowSources((v) => !v)} aria-label="Map data sources" aria-expanded={showSources} title="Sources"><InfoIcon size={17} /></button>
        </div>
      )}
      {showSources && (
        <div className="map-sources" role="dialog" aria-label="Map data sources">
          <div className="map-sources-head">
            <b>Map data</b>
            <button type="button" className="icon-btn" aria-label="Close sources" onClick={() => setShowSources(false)}><XIcon size={13} /></button>
          </div>
          <ul>{sources.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

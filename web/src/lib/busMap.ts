/* Shared bus map pins + popups for the TGSRTC layers (Transit and Home). */

import { BUS_TYPE_META, OCCUPANCY_META } from './crowd';
import type { BusType, Occupancy } from './crowd';

export const BRAND_MARK = '𑣲pi';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** Top-view bus with a heading chevron at the front (the whole pin rotates with the bearing). */
const TOP_BUS_SVG = `<svg width="20" height="36" viewBox="0 0 20 36" fill="none" aria-hidden="true">
  <rect x="1" y="2" width="18" height="32" rx="5" fill="currentColor"/>
  <rect x="2.5" y="3.5" width="15" height="29" rx="4" fill="#fff" fill-opacity=".22"/>
  <rect x="14.5" y="3.5" width="3" height="29" rx="1.5" fill="#000" fill-opacity=".16"/>
  <rect x="4" y="5" width="12" height="5" rx="2" fill="#0b1220" fill-opacity=".62"/>
  <path d="M10 6 L12.6 9.4 H7.4 Z" fill="#fff" fill-opacity=".92"/>
  <rect x="4" y="13" width="12" height="2" rx="1" fill="#fff" fill-opacity=".45"/>
  <rect x="4" y="17" width="12" height="2" rx="1" fill="#fff" fill-opacity=".35"/>
  <rect x="4" y="21" width="12" height="2" rx="1" fill="#fff" fill-opacity=".3"/>
  <rect x="4" y="27" width="12" height="3" rx="1.5" fill="#fff" fill-opacity=".28"/>
  <circle cx="5.5" cy="33.5" r="1.1" fill="#0b1220" fill-opacity=".5"/>
  <circle cx="14.5" cy="33.5" r="1.1" fill="#0b1220" fill-opacity=".5"/>
</svg>`;

/** "TS07Z4106" → "TS 07 Z 4106" for the plate style. */
export const plate = (reg: string) => String(reg || '').toUpperCase().replace(/^([A-Z]{2})(\d{2})([A-Z]{1,3})(\d+)$/, '$1 $2 $3 $4');

/** The pulsing blue "you are here" pin. */
export function livePinHtml(): string {
  return '<span class="live-pin" aria-hidden="true"><i class="live-pulse"></i><i class="live-dot"></i></span>';
}

/** Bus-stop indicator with an optional route-count badge. */
export function stopPinHtml(routes = 0): string {
  const badge = routes > 0 ? `<i class="pin-badge">${routes > 99 ? '99+' : routes}</i>` : '';
  return `<span class="stop-pin-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v10H4z"/><path d="M4 9h16"/><path d="M8 20h8M12 14v6"/></svg>${badge}</span>`;
}

/** Bus-stop sign (pole + sign + tiny bus) for stop markers. */
export const STOP_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <rect x="3" y="2" width="18" height="10" rx="2.5"/>
  <rect x="7" y="4.5" width="10" height="5" rx="1.2"/>
  <path d="M8.5 9.5h.01M15.5 9.5h.01"/>
  <path d="M12 12v10"/>
</svg>`;

export function gpsAge(fix?: number): string {
  if (fix == null) return 'live';
  if (fix < 60) return Math.round(fix) + ' sec old';
  return Math.round(fix / 60) + ' min old';
}

export function distLabel(m?: number): string {
  if (m == null) return '';
  return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km';
}

export interface PinBus {
  reg: string;
  lat: number;
  lon: number;
  bearing?: number;
  route?: string;
  speed?: number;
  fix?: number;
  distance?: number;
  occupancy?: Occupancy;
}

/** Route-number badge under a top-view bus; the bus itself carries the heading. */
export function busPinHtml(b: PinBus, sleeping = false, occupancy: Occupancy = b.occupancy || 'none'): string {
  const occ = OCCUPANCY_META[occupancy] || OCCUPANCY_META.none;
  const color = sleeping ? '#6b7280' : occ.color;
  const stale = b.fix != null && b.fix > 600;
  const moving = !sleeping && b.speed != null && b.speed > 3;
  const deg = b.bearing != null ? Math.round(b.bearing) : 0;
  const rot = b.bearing != null ? `transform:rotate(${deg}deg);` : '';
  const label = sleeping ? 'P' : b.route || BRAND_MARK;
  return `<div class="bus-pin${stale ? ' stale' : ''}${sleeping ? ' sleeping' : ''}" data-occ="${occupancy}">
    <span class="bus-pin-veh${moving ? ' moving' : ''}" style="color:${color};${rot}">
      ${TOP_BUS_SVG}
    </span>
    <span class="bus-pin-no" aria-hidden="true">${esc(label)}</span>
  </div>`;
}

export interface TileInfo {
  routeText?: string;
  nearestStop?: string;
  nearestDistM?: number;
  fromYouM?: number;
  typeLabel?: string;
  occLabel?: string;
  occColor?: string;
  lastUpdate?: string;
  votes?: number;
  confidence?: number;
  suggestions?: string[];
  type?: BusType;
  occ?: Occupancy;
  /** Walk-vs-wait hint for this bus. */
  walkWait?: string;
  /** Other routes serving the nearest stop (quick-pick chips). */
  recommended?: string[];
}

/** Rich, editable bus popup (route no, plate, route, type, location, capacity, GPS). */
export function busTileHtml(b: PinBus, info: TileInfo = {}): string {
  const lat = b.lat.toFixed(5);
  const lon = b.lon.toFixed(5);
  const occ = OCCUPANCY_META[info.occ || b.occupancy || 'none'] || OCCUPANCY_META.none;
  const occLabel = info.occLabel || (info.occ && info.occ !== 'none' ? occ.label : 'No recent report');
  const typeLabel = info.typeLabel || (info.type ? BUS_TYPE_META[info.type].label : 'Not reported');
  const safeReg = String(b.reg || '').replace(/[^A-Za-z0-9]/g, '');
  const listId = 'bus-routes-' + safeReg;
  const suggestions = Array.from(new Set(info.suggestions || []));

  return `<div class="bus-tile" data-reg="${esc(b.reg)}">
    <div class="bus-tile-head">
      <span class="bus-tile-no">${esc(b.route || BRAND_MARK)}</span>
      <b>${esc(b.route ? 'Bus No. ' + b.route : 'Bus number not added')}</b>
      <button type="button" class="bus-tile-edit" data-bus-edit-toggle="1">Edit</button>
    </div>
    <div class="bus-tile-plate">${esc(plate(b.reg))}</div>
    <div class="bus-tile-row"><span>Route</span><b>${esc(info.routeText || (b.route ? 'Route ' + b.route : 'Add the bus number to see it'))}</b></div>
    <div class="bus-tile-row"><span>Type</span><b>${esc(typeLabel)}</b></div>
    <div class="bus-tile-row"><span>Current location</span><b>${esc(info.nearestStop || `${lat}, ${lon}`)}${info.fromYouM != null ? ` · ${distLabel(info.fromYouM)} from you` : info.nearestDistM != null ? ` · ${distLabel(info.nearestDistM)}` : ''}</b></div>
    <div class="bus-tile-row"><span>Capacity</span><b><i class="occ-dot" style="background:${occ.color}"></i>${esc(occLabel)}${info.votes ? ` · ${info.votes} vote${info.votes === 1 ? '' : 's'}` : ''}${info.confidence ? ` · ${info.confidence}% agree` : ''}</b></div>
    ${info.lastUpdate ? `<div class="bus-tile-row"><span>Last update</span><b>${esc(info.lastUpdate)}</b></div>` : ''}
    <div class="bus-tile-row"><span>GPS &amp; speed</span><b>${gpsAge(b.fix)} · ${b.speed != null ? Math.round(b.speed) + ' km/h' : 'stopped'}</b></div>
    ${info.walkWait ? `<div class="bus-tile-row"><span>Walk vs wait</span><b>${esc(info.walkWait)}</b></div>` : ''}

    <div class="bus-tile-editor" hidden>
      <label class="bus-tile-field">Bus number
        <input type="text" data-bus-input="route" list="${listId}" value="${esc(b.route || '')}" placeholder="Type 8 to see 8, 8A, 8B…" />
        <datalist id="${listId}">${suggestions.map((r) => `<option value="${esc(r)}"></option>`).join('')}</datalist>
      </label>
      <div class="bus-tile-field">How full?
        <span class="occ-btns">
          ${(['seats', 'busy', 'full'] as Occupancy[]).map((o) => `<button type="button" class="occ-btn ${o}" data-bus-occ="${o}"><i class="occ-dot" style="background:${OCCUPANCY_META[o].color}"></i>${OCCUPANCY_META[o].short}</button>`).join('')}
        </span>
      </div>
      <label class="bus-tile-field">Bus type
        <select data-bus-input="type">
          ${(Object.keys(BUS_TYPE_META) as BusType[]).map((t) => `<option value="${t}"${info.type === t ? ' selected' : ''}>${BUS_TYPE_META[t].label}</option>`).join('')}
        </select>
      </label>
      ${info.recommended && info.recommended.length ? `<div class="bus-tile-rec">Nearby routes:
        ${info.recommended.slice(0, 8).map((r) => `<button type="button" data-bus-pick="${esc(r)}">${esc(r)}</button>`).join('')}
      </div>` : ''}
      <button type="button" class="btn primary small" data-bus-save="1">Save</button>
    </div>

    <div class="bus-tile-foot">
      <a href="https://maps.reclaim.city/tgsrtc/b/${encodeURIComponent(b.reg)}" target="_blank" rel="noreferrer">Open in Map</a>
      <button type="button" class="bus-pop-coord" data-bus-follow="1">Follow</button>
      <button type="button" class="bus-pop-coord" data-bus-remind="1000">Remind</button>
      <button type="button" class="bus-pop-coord" data-copy="${lat},${lon}">${lat}, ${lon}</button>
    </div>
  </div>`;
}

export function busPopupHtml(b: PinBus): string {
  const lat = b.lat.toFixed(5);
  const lon = b.lon.toFixed(5);
  const occ = OCCUPANCY_META[b.occupancy || 'none'] || OCCUPANCY_META.none;
  return `<div class="bus-pop">
    <div class="bus-pop-head"><span class="bus-pop-no">${esc(b.route || 'TGS')}</span><b>${esc(b.route ? 'Route ' + b.route : 'City bus')}</b></div>
    <div class="bus-pop-row"><span>Vehicle</span><b>${esc(b.reg)}</b></div>
    <div class="bus-pop-row"><span>Occupancy</span><b><span class="occ-dot" style="background:${occ.color}"></span>${esc(occ.label)}</b></div>
    <div class="bus-pop-row"><span>Speed</span><b>${b.speed != null ? Math.round(b.speed) + ' km/h' : 'stopped'}</b></div>
    <div class="bus-pop-row"><span>GPS</span><b>${gpsAge(b.fix)}</b></div>
    ${b.distance != null ? `<div class="bus-pop-row"><span>From map centre</span><b>${distLabel(b.distance)}</b></div>` : ''}
    <div class="bus-pop-row"><span>Position</span><b><button type="button" class="bus-pop-coord" data-copy="${lat},${lon}" title="Copy coordinates">${lat}, ${lon}</button></b></div>
    <a class="bus-pop-link" href="https://maps.reclaim.city/tgsrtc/b/${encodeURIComponent(b.reg)}" target="_blank" rel="noreferrer">Open on TGSRTC map</a>
  </div>`;
}

export function sleepPopupHtml(reg: string, s: { lat: number; lon: number; ts: number }): string {
  const lat = s.lat.toFixed(5);
  const lon = s.lon.toFixed(5);
  const when = new Date(s.ts).toLocaleString([], { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' });
  return `<div class="bus-pop">
    <div class="bus-pop-head"><span class="bus-pop-no" style="border-color:#6b7280;color:#6b7280">ZZ</span><b>Parked / offline</b></div>
    <div class="bus-pop-row"><span>Vehicle</span><b>${esc(reg)}</b></div>
    <div class="bus-pop-row"><span>Last seen</span><b>${esc(when)}</b></div>
    <div class="bus-pop-row"><span>Last position</span><b><button type="button" class="bus-pop-coord" data-copy="${lat},${lon}" title="Copy coordinates">${lat}, ${lon}</button></b></div>
    <a class="bus-pop-link" href="https://maps.reclaim.city/tgsrtc/?stop=${lat},${lon}" target="_blank" rel="noreferrer">Open on TGSRTC map</a>
  </div>`;
}

export function stopPopupHtml(s: { name: string; lat: number; lon: number; routes: string[] }): string {
  const routes = s.routes.length ? s.routes.slice(0, 10).join(', ') + (s.routes.length > 10 ? ` +${s.routes.length - 10} more` : '') : 'No routes listed';
  return `<div class="bus-pop">
    <div class="bus-pop-head"><span class="bus-pop-no" style="border-color:#0b6b3a;color:#0b6b3a">S</span><b>${esc(s.name)}</b></div>
    <div class="bus-pop-row"><span>Routes</span><b>${esc(routes)}</b></div>
    <a class="bus-pop-link" href="https://maps.reclaim.city/tgsrtc/?stop=${encodeURIComponent(s.lat + ',' + s.lon)}" target="_blank" rel="noreferrer">Open stop on map</a>
  </div>`;
}

/** Great-circle distance in metres. */
export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(s)));
}

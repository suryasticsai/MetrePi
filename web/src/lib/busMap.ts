/* Shared bus map pins + popups for the TGSRTC layers (Transit and Home). */

import { OCCUPANCY_META } from './crowd';
import type { Occupancy } from './crowd';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** Top-view bus: long rounded body, heading chevron at the front and the route badge at the rear. */
const TOP_BUS_SVG = `<svg class="bus-body" width="18" height="34" viewBox="0 0 18 34" fill="none" aria-hidden="true">
  <rect x=".8" y="1" width="16.4" height="32" rx="4.5" fill="currentColor"/>
  <rect x="3" y="5" width="12" height="2" rx="1" fill="#fff" fill-opacity=".55"/>
  <rect x="3" y="9" width="12" height="2" rx="1" fill="#fff" fill-opacity=".35"/>
  <rect x="3" y="13" width="12" height="2" rx="1" fill="#fff" fill-opacity=".25"/>
  <rect x="3" y="25" width="12" height="2" rx="1" fill="#fff" fill-opacity=".3"/>
</svg>
<svg class="bus-arrow" width="9" height="7" viewBox="0 0 10 8" fill="none" aria-hidden="true"><path d="M5 0 L10 8 H0 Z" fill="#0b1220"/></svg>`;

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

/** Route-number badge on a top-view bus; the bus itself carries the heading.
 *  The body colour is the crowd-reported occupancy and the π mark brands it. */
export function busPinHtml(b: PinBus, sleeping = false, occupancy: Occupancy = b.occupancy || 'none'): string {
  const occ = OCCUPANCY_META[occupancy] || OCCUPANCY_META.none;
  const color = sleeping ? '#6b7280' : occ.color;
  const stale = b.fix != null && b.fix > 600;
  const moving = !sleeping && b.speed != null && b.speed > 3;
  const deg = b.bearing != null ? Math.round(b.bearing) : 0;
  const rot = b.bearing != null ? `transform:rotate(${deg}deg);` : '';
  const badgeRot = b.bearing != null ? ` rotate(${-deg}deg)` : '';
  const label = sleeping ? 'ZZ' : b.route || '';
  return `<div class="bus-pin${stale ? ' stale' : ''}${sleeping ? ' sleeping' : ''}" data-occ="${occupancy}">
    <span class="bus-pi" aria-hidden="true">π</span>
    <span class="bus-pin-veh${moving ? ' moving' : ''}" style="color:${color};${rot}">
      ${TOP_BUS_SVG}
      ${label ? `<span class="bus-pin-no" style="transform:translateX(-50%)${badgeRot}">${esc(label)}</span>` : ''}
    </span>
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

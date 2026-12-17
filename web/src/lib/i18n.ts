/* Small English/Telugu dictionary for the transit surfaces.
 * Distances and API place names stay in English; common labels and
 * well-known Hyderabad places get Telugu. */

import { useState } from 'react';

export type Lang = 'en' | 'te';

const KEY = 'mp.lang';

export function getLang(): Lang {
  try { return localStorage.getItem(KEY) === 'te' ? 'te' : 'en'; } catch { return 'en'; }
}

export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  try { document.documentElement.lang = l; } catch { /* ignore */ }
}

const DICT: Record<string, { en: string; te: string }> = {
  title: { en: 'TGSRTC Transit', te: 'టీజీఎస్‌ఆర్‌టీసీ రవాణా' },
  subtitle: { en: 'Plan multi-leg bus trips, track live buses, find stops, or combine bus + auto for the last mile.', te: 'బస్ ప్రయాణం ప్లాన్ చేయండి, లైవ్ బస్సులు చూడండి, స్టాప్‌లు వెతకండి లేదా చివరి దూరానికి ఆటోతో కలపండి.' },
  from: { en: 'From (e.g. Charminar)', te: 'ఎక్కడి నుండి (ఉదా. చార్మినార్)' },
  to: { en: 'To (e.g. Uppal, ECIL)', te: 'ఎక్కడికి (ఉదా. ఉప్పల్, ఈసీఐఎల్)' },
  via: { en: 'Via (optional)', te: 'ద్వారా (ఐచ్ఛికం)' },
  add: { en: 'Add', te: 'జోడించు' },
  planTrip: { en: 'Plan trip', te: 'ప్రయాణం ప్లాన్ చేయండి' },
  planning: { en: 'Planning…', te: 'ప్లాన్ చేస్తోంది…' },
  leaveNow: { en: 'Leave now', te: 'ఇప్పుడే బయలుదేరండి' },
  arriveBy: { en: 'Arrive by', te: 'ఇంత సమయానికి చేరండి' },
  liveMap: { en: 'Live map', te: 'లైవ్ మ్యాప్' },
  nearYou: { en: 'Near you', te: 'మీ దగ్గర' },
  stops: { en: 'Bus stops', te: 'బస్ స్టాప్‌లు' },
  search: { en: 'Search', te: 'వెతకండి' },
  searchPlace: { en: 'Search a place on the map', te: 'మ్యాప్‌లో ప్రదేశం వెతకండి' },
  smartSearch: { en: 'Smart search', te: 'స్మార్ట్ వెతుకుడు' },
  busesNear: { en: 'Buses near you', te: 'మీ దగ్గర బస్సులు' },
  total: { en: 'total', te: 'మొత్తం' },
  buses: { en: 'buses', te: 'బస్సులు' },
  transfers: { en: 'transfers', te: 'మార్పులు' },
  saveCommute: { en: 'Save as my commute', te: 'నా రోజువారీ ప్రయాణంగా సేవ్ చేయండి' },
  reminders: { en: 'Bus reminders', te: 'బస్ రిమైండర్లు' },
  trains: { en: 'Trains & long distance', te: 'రైళ్లు మరియు దూర ప్రయాణం' },
};

export function t(key: string, lang: Lang): string {
  const e = DICT[key];
  return e ? e[lang] : key;
}

const PLACES: Record<string, string> = {
  charminar: 'చార్మినార్',
  secunderabad: 'సికింద్రాబాద్',
  falaknuma: 'ఫలక్‌నుమా',
  uppal: 'ఉప్పల్',
  ecil: 'ఈసీఐఎల్',
  koti: 'కోఠి',
  gachibowli: 'గచ్చిబౌలి',
  warangal: 'వరంగల్',
  hanumakonda: 'హనుమకొండ',
  hitech: 'హైటెక్',
  'hitech city': 'హైటెక్ సిటీ',
  mgbs: 'ఎంజీబీఎస్',
  kukatpally: 'కూకట్‌పల్లి',
  lbnagar: 'ఎల్‌బీ నగర్',
  dilsukhnagar: 'దిల్‌సుఖ్‌నగర్',
  mehdipatnam: 'మెహదీపట్నం',
};

/** Telugu for a well-known place name, or '' when we do not know it. */
export function placeTe(name: string): string {
  const n = name.toLowerCase().replace(/\s+(twd|towards|bus station|bus stop|depot|x road|road|station)\b.*$/i, '').trim();
  return PLACES[n] || PLACES[n.split(' ')[0] || ''] || '';
}

/** Language state for a screen. */
export function useLang(): [Lang, (l: Lang) => void] {
  const [lang, setState] = useState<Lang>(getLang);
  const set = (l: Lang) => { setLang(l); setState(l); };
  return [lang, set];
}

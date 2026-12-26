import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useCursorPosition } from "./chart";
import type { Cursor } from "./chart";
import type { RouteEvent, Track, Wave } from "./model";
import { addsToSelection, DRAG_PX } from "./route/pointer";
import type { Anchor } from "./route/pointer";
import { waveColor, waveMembers } from "./route/waves";
import { paintColors } from "./trip/paint";
import type { Paint } from "./trip/paint";

export type Spot = { lat: number; lng: number };
export type MapView = Spot & { zoom: number };
/** Where a click landed: the map spot and its pixel position inside the map. */
export type MapClick = Spot & { x: number; y: number };
/** A route point on the map: the start, the destination, or a stop by its index. */
export type PointRef = "start" | "end" | number;
/**
 * Events picked on the map: a click on one, a box around several, or none for a click elsewhere.
 * `add` keeps the others selected. `clicked` is set for a click on an event: beside the map, level with it.
 */
type MapSelect = (events: RouteEvent[], add: boolean, clicked?: Anchor) => void;
const emptyTrack: Track = [];

/** Drag with the left button to draw a box, or with the right one to move the map. Touch still moves it. Returns the cleanup. */
function boxSelect(view: L.Map, selecting: () => boolean, done: (box: L.Bounds, add: boolean) => void) {
  const holder = view.getContainer();
  const press = (event: MouseEvent) => {
    if (!selecting() || event.button !== 0 && event.button !== 2 || (event.target as Element).closest(".leaflet-control")) return;
    // Leaflet would move the map with the left button, and zoom to the box with Shift.
    event.stopPropagation();
    event.preventDefault();
    holder.focus({ preventScroll: true });
    const from = view.mouseEventToContainerPoint(event);
    let last = from;
    let box: HTMLElement | null = null;
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const end = () => { listeners.abort(); box?.remove(); };
    window.addEventListener("mousemove", move => {
      // The button was released outside the window.
      if (!move.buttons) { end(); return; }
      const to = view.mouseEventToContainerPoint(move);
      if (event.button === 2) { view.panBy(last.subtract(to), { animate: false }); last = to; return; }
      if (!box && from.distanceTo(to) < DRAG_PX) return;
      box ??= L.DomUtil.create("div", "map-select-box", holder);
      last = to;
      const { min, max } = L.bounds([from, to]);
      Object.assign(box.style, { left: `${min!.x}px`, top: `${min!.y}px`, width: `${max!.x - min!.x}px`, height: `${max!.y - min!.y}px` });
    }, options);
    window.addEventListener("mouseup", up => {
      if (up.button !== event.button) return;
      const drawn = box !== null;
      end();
      if (!drawn) return;
      // The browser follows a drag with a click, which is not a click on the map.
      const swallow = (click: MouseEvent) => click.stopPropagation();
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }));
      done(L.bounds([from, last]), addsToSelection(up));
    }, options);
  };
  const mounted = new AbortController();
  holder.addEventListener("mousedown", press, { capture: true, signal: mounted.signal });
  holder.addEventListener("contextmenu", event => { if (selecting()) event.preventDefault(); }, { signal: mounted.signal });
  return () => mounted.abort();
}

/** The first track point at or past a distance. */
function indexAt(track: Track, distance: number) {
  let low = 0;
  let high = track.length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (track[middle][0] < distance) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function valueOnTrack(track: Track, distance: number): Spot {
  const index = indexAt(track, distance);
  const [to, lat, lng] = track[index];
  if (index === 0) return { lat, lng };
  const [from, startLat, startLng] = track[index - 1];
  const share = Math.min(1, (distance - from) / (to - from));
  const deltaLng = ((lng - startLng + 540) % 360) - 180;
  return { lat: startLat + (lat - startLat) * share, lng: startLng + deltaLng * share };
}

/** The part of a track between two distances. */
function stretch(track: Track, start: number, end: number): L.LatLngTuple[] {
  const first = valueOnTrack(track, start);
  const last = valueOnTrack(track, end);
  const between = track.slice(indexAt(track, start), indexAt(track, end)).filter(([distance]) => distance > start);
  return [[first.lat, first.lng], ...between.map(([, lat, lng]): L.LatLngTuple => [lat, lng]), [last.lat, last.lng]];
}

/** The place on a track closest to a spot. */
function nearestOnTrack(track: Track, { lat, lng }: Spot) {
  const shrink = Math.cos(lat * Math.PI / 180);
  let distance = 0, closest = Infinity;
  for (let i = 1; i < track.length; i++) {
    const [from, fromLat, fromLng] = track[i - 1];
    const [to, toLat, toLng] = track[i];
    const x = (toLng - fromLng) * shrink, y = toLat - fromLat;
    const dx = (lng - fromLng) * shrink, dy = lat - fromLat;
    const share = Math.min(1, Math.max(0, (dx * x + dy * y) / (x * x + y * y || 1)));
    const off = (dx - share * x) ** 2 + (dy - share * y) ** 2;
    if (off < closest) { closest = off; distance = from + share * (to - from); }
  }
  return distance;
}
/** How close to the line, in pixels, the pointer must be to follow it. */
const FOLLOW_PX = 40;

const octagon = "M7.6 2h8.8L22 7.6v8.8L16.4 22H7.6L2 16.4V7.6z";
/** Name and road sign of each route event, shared by the map and the charts. */
export const eventKinds: Record<RouteEvent["kind"], { label: string; sign: string }> = {
  traffic_light: { label: "Traffic light", sign: '<rect x="6" y="1" width="12" height="22" rx="4" fill="#26343e" stroke="#fff"/><circle cx="12" cy="6" r="2.7" fill="#f0605a"/><circle cx="12" cy="12" r="2.7" fill="#f2b84b"/><circle cx="12" cy="18" r="2.7" fill="#39bd8b"/>' },
  stop_sign: { label: "Stop sign", sign: `<path d="${octagon}" fill="#d23b35" stroke="#fff" stroke-width="1.5"/><path d="M6.5 12h11" stroke="#fff" stroke-width="3"/>` },
  give_way: { label: "Give way", sign: '<path d="M2.5 4h19L12 21z" fill="#fff" stroke="#d23b35" stroke-width="3" stroke-linejoin="round"/>' },
  level_crossing: { label: "Level crossing", sign: '<path d="M4 5l16 14M20 5L4 19" stroke="#d23b35" stroke-width="6.5"/><path d="M4 5l16 14M20 5L4 19" stroke="#fff" stroke-width="3.5"/>' },
};
const eventSign = (kind: RouteEvent["kind"]) => `<svg class="event-sign" viewBox="0 0 24 24" fill="none" aria-hidden="true">${eventKinds[kind].sign}</svg>`;

export function EventSign({ kind }: { kind: RouteEvent["kind"] }) {
  return <span aria-hidden="true" className="event-sign-holder" dangerouslySetInnerHTML={{ __html: eventSign(kind) }} />;
}

/** A stop on the map: its index in the stop list and its wait, where 0 passes through. */
export type StopSpot = Spot & { index: number; wait: number };
const noSpots: StopSpot[] = [];
const noWaves: Wave[] = [];

/** How a route point looks: play for the start, pause for a stop, a dot to pass through, a square to finish. */
export type PointKind = "start" | "stop" | "through" | "end";
const pointColors: Record<PointKind, string> = { start: "#187361", stop: "#5b4bb7", through: "#5b4bb7", end: "#9c4b08" };
const glyphs: Record<PointKind, string> = {
  start: '<path d="M6.2 4.2v7.6l6-3.8z"/>',
  stop: '<rect x="4.6" y="4.2" width="2.4" height="7.6" rx=".6"/><rect x="9" y="4.2" width="2.4" height="7.6" rx=".6"/>',
  through: "",
  end: '<rect x="4.6" y="4.6" width="6.8" height="6.8" rx="1"/>',
};
export const pointKind = (wait: number): PointKind => wait > 0 ? "stop" : "through";

/**
 * The badge as HTML, shared by the map pins and the labels beside the inputs. A stop shows
 * its number: filled with a pause mark when it halts, hollow when it passes through.
 */
function pointBadge(kind: PointKind, number?: number, mark = true) {
  const color = pointColors[kind];
  if (number !== undefined) {
    const pause = kind === "stop" && mark
      ? `<span class="route-point-pause"><svg viewBox="0 0 16 16" fill="white" aria-hidden="true">${glyphs.stop}</svg></span>` : "";
    const style = kind === "stop" ? `background:${color}` : `color:${color};border-color:${color}`;
    return `<span class="route-point numbered ${kind}" style="${style}">${number}${pause}</span>`;
  }
  return `<span class="route-point ${kind}" style="background:${color}">` +
    (glyphs[kind] ? `<svg viewBox="0 0 16 16" fill="white" aria-hidden="true">${glyphs[kind]}</svg>` : "") + "</span>";
}

export function PointBadge({ kind, number }: { kind: PointKind; number?: number }) {
  return <span className="route-point-label" aria-hidden="true" dangerouslySetInnerHTML={{ __html: pointBadge(kind, number, false) }} />;
}

/** A route map with a dot at the shared position. `toDistance` turns that position into metres. */
export function CursorMap({ cursor, toDistance, ...map }: Omit<RouteMapProps, "distance"> & {
  cursor: Cursor; toDistance: (position: number) => number;
}) {
  const position = useCursorPosition(cursor);
  return <RouteMap {...map} distance={position === null ? null : toDistance(position)} />;
}

type RouteMapProps = {
  label?: string; track?: Track; distance?: number | null; start?: Spot | null; end?: Spot | null; stops?: StopSpot[];
  distanceRange?: [number, number]; events?: RouteEvent[]; pick?: (click: MapClick) => void; center?: MapView | null; onDrag?: () => void;
  /** Makes the start, destination and stops draggable, and reports where one was dropped. */
  move?: (point: PointRef, spot: Spot) => void;
  /** The route point whose field has focus, drawn larger on the map. */
  highlight?: PointRef | null;
  /** Synced lights: the first of each wave keeps its sign, and a line runs through dots for the rest. */
  waves?: Wave[];
  selected?: ReadonlySet<RouteEvent>;
  /** Makes the events selectable, by click and by box. */
  select?: MapSelect;
  /** Colours the route line. Without it the line is blue. */
  paint?: Paint;
  /** Dragging with the left button selects the events in a box, in place of moving the map. */
  boxes?: boolean;
  /** Reports the place on the route next to the pointer. */
  hover?: (distance: number) => void;
};

export function RouteMap({ label = "Route map", track = emptyTrack, distance = null, distanceRange, events = [], waves = noWaves, start, end, stops = noSpots, pick, move, highlight = null, center, onDrag, selected, select, paint, boxes = false, hover }: RouteMapProps) {
  const holder = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const route = useRef<L.LayerGroup | null>(null);
  const picks = useRef<L.LayerGroup | null>(null);
  const eventMarkers = useRef<L.LayerGroup | null>(null);
  const eventPins = useRef(new Map<RouteEvent, L.Marker>());
  const onSelect = useRef(select);
  onSelect.current = select;
  const marker = useRef<L.CircleMarker | null>(null);
  const onPick = useRef(pick);
  onPick.current = pick;
  const pins = useRef(new Map<PointRef, L.Marker>());
  const onMove = useRef(move);
  onMove.current = move;
  const draggable = !!move;
  const onDragStart = useRef(onDrag);
  onDragStart.current = onDrag;
  const boxing = useRef(boxes);
  boxing.current = boxes;
  const onHover = useRef<(event: L.LeafletMouseEvent) => void>(null);
  onHover.current = event => {
    if (!hover || !track.length || event.originalEvent.buttons) return;
    const nearest = nearestOnTrack(track, event.latlng);
    if (map.current!.latLngToContainerPoint(valueOnTrack(track, nearest)).distanceTo(event.containerPoint) <= FOLLOW_PX) hover(nearest);
  };

  useEffect(() => {
    if (!holder.current) return;
    const view = L.map(holder.current).setView([0, 0], 2);
    map.current = view;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    }).addTo(view);
    // The route stays under the lines of synced lights, and the section in view under the route.
    view.createPane("section").style.zIndex = "380";
    view.createPane("route").style.zIndex = "390";
    route.current = L.layerGroup().addTo(view);
    picks.current = L.layerGroup().addTo(view);
    eventMarkers.current = L.layerGroup().addTo(view);
    view.on("click", event => {
      const spot = view.wrapLatLng(event.latlng);
      onPick.current?.({ lat: spot.lat, lng: spot.lng, x: event.containerPoint.x, y: event.containerPoint.y });
      onSelect.current?.([], addsToSelection(event.originalEvent));
    });
    view.on("mousemove", event => onHover.current?.(event));
    const stopSelecting = boxSelect(view, () => boxing.current, (box, add) => {
      const inside = [...eventPins.current].filter(([, pin]) => box.contains(view.latLngToContainerPoint(pin.getLatLng())));
      onSelect.current!(inside.map(([event]) => event), add);
    });
    view.on("dragstart", () => onDragStart.current?.());
    const size = new ResizeObserver(() => view.invalidateSize());
    size.observe(holder.current);
    return () => { stopSelecting(); size.disconnect(); marker.current = null; view.remove(); };
  }, []);

  useEffect(() => {
    if (center) map.current?.setView([center.lat, center.lng], center.zoom);
  }, [center]);

  useEffect(() => {
    const group = route.current;
    if (!group || !track.length) return;
    const line = (path: L.LatLngTuple[] | L.LatLngTuple[][], color: string, weight: number) =>
      L.polyline(path, { color, weight, pane: "route", interactive: false }).addTo(group);
    const whole = track.map(([, lat, lng]): L.LatLngTuple => [lat, lng]);
    if (paint) {
      line(whole, "#0b1217", 9);
      line(whole, "#8495a0", 5);
      paintColors.forEach((color, index) => line(paint.stretches.filter(part => part[2] === index).map(([start, end]) => stretch(track, start, end)), color, 5));
    } else line(whole, "#1764c3", 5);
    return () => { group.clearLayers(); };
  }, [track, paint]);

  // Fit the map to the part of the route in view.
  const [from, to] = distanceRange ?? [0, track.at(-1)?.[0] ?? 0];
  useEffect(() => {
    if (!map.current || !track.length) return;
    const shown = stretch(track, from, to);
    const frame = requestAnimationFrame(() => {
      map.current?.invalidateSize();
      map.current?.fitBounds(L.latLngBounds(shown), { padding: [24, 24], maxZoom: 17 });
    });
    const whole = to - from > .999 * track.at(-1)![0];
    const halo = whole ? undefined : L.polyline(shown, { color: "white", weight: 17, opacity: .85, pane: "section", interactive: false }).addTo(map.current);
    return () => { cancelAnimationFrame(frame); halo?.remove(); };
  }, [track, from, to]);

  useEffect(() => {
    const group = picks.current;
    if (!group) return;
    group.clearLayers();
    pins.current.clear();
    const marks: [Spot | null | undefined, string, PointKind, PointRef][] = [
      [start, "Start", "start", "start"],
      ...stops.map((stop): [Spot, string, PointKind, PointRef] => [
        stop, `Stop ${stop.index + 1} · ${stop.wait > 0 ? `waits ${stop.wait} s` : "passes through"}`, pointKind(stop.wait), stop.index,
      ]),
      [end, "Destination", "end", "end"],
    ];
    for (const [point, text, kind, ref] of marks) {
      if (!point) continue;
      const size = kind === "through" ? 18 : 22;
      const number = typeof ref === "number" ? ref + 1 : undefined;
      const pin = L.marker(point, {
        draggable, keyboard: false, title: draggable ? `${text}: drag to move` : text,
        // Pass-through dots sit under the stops and ends, so those stay easy to grab.
        zIndexOffset: kind === "through" ? 0 : 500,
        icon: L.divIcon({ className: `route-pick${draggable ? " draggable" : ""}`, html: pointBadge(kind, number), iconSize: [size, size], iconAnchor: [size / 2, size / 2] }),
      }).addTo(group).bindTooltip(text);
      pins.current.set(ref, pin);
      if (!draggable) continue;
      // A click, or a jitter of a few pixels, leaves the point and its address as they are.
      pin.on("dragend", () => {
        const view = map.current!;
        if (view.latLngToContainerPoint(point).distanceTo(view.latLngToContainerPoint(pin.getLatLng())) < 4) {
          pin.setLatLng(point);
          return;
        }
        const spot = view.wrapLatLng(pin.getLatLng());
        onMove.current?.(ref, { lat: spot.lat, lng: spot.lng });
      });
    }
  }, [start, end, stops, draggable]);

  // A class toggle rather than new markers, so a drag that blurs the field keeps going.
  useEffect(() => {
    for (const [ref, pin] of pins.current) {
      const on = ref === highlight;
      pin.getElement()?.classList.toggle("highlighted", on);
      pin.setZIndexOffset(on ? 1000 : pin.getElement()?.querySelector(".through") ? 0 : 500);
    }
  }, [highlight, start, end, stops, draggable]);

  useEffect(() => {
    const group = eventMarkers.current;
    if (!group) return;
    group.clearLayers();
    eventPins.current.clear();
    const heads = new Set<RouteEvent>();
    for (const wave of waves) {
      const members = waveMembers(events, wave.name).map(entry => entry.item);
      heads.add(members[0]);
      const line = stretch(track, members[0].distance_m, members.at(-1)!.distance_m);
      L.polyline(line, { color: "white", weight: 10, interactive: false }).addTo(group);
      L.polyline(line, { color: waveColor(waves, wave.name), weight: 6, interactive: false }).addTo(group);
    }
    for (const event of events) {
      const spot = valueOnTrack(track, event.distance_m);
      const wave = waves.find(({ name }) => name === event.wave);
      const color = wave && waveColor(waves, wave.name);
      const follows = wave && !heads.has(event);
      const size = follows ? 12 : 26;
      const pin = L.marker([spot.lat, spot.lng], {
        icon: L.divIcon({
          className: follows ? "route-event-pin wave-dot" : "route-event-pin", iconSize: [size, size], iconAnchor: [size / 2, size / 2],
          html: follows ? `<i style="--wave-color:${color}"></i>`
            : eventSign(event.kind) + (wave ? `<span class="wave-badge" style="--wave-color:${color}">${wave.name}</span>` : ""),
        }),
      }).addTo(group).bindTooltip(() => {
        const tooltip = document.createElement("span");
        tooltip.textContent = eventKinds[event.kind].label + (event.wave ? ` · wave ${event.wave}` : "") + (event.source ? " · " + event.source : "");
        return tooltip;
      });
      pin.on("click", click => onSelect.current?.([event], addsToSelection(click.originalEvent), {
        x: holder.current!.getBoundingClientRect().right, y: pin.getElement()!.getBoundingClientRect().top,
      }));
      eventPins.current.set(event, pin);
    }
  }, [events, waves, track]);

  useEffect(() => {
    for (const [event, pin] of eventPins.current) {
      const on = selected?.has(event) ?? false;
      const element = pin.getElement()!;
      element.classList.toggle("selected", on);
      pin.setZIndexOffset(on ? 1000 : element.classList.contains("wave-dot") ? -500 : 0);
    }
  }, [selected, events, waves, track]);

  useEffect(() => {
    if (!map.current) return;
    if (distance === null || !track.length) { marker.current?.remove(); return; }
    const position = valueOnTrack(track, distance);
    marker.current ??= L.circleMarker(position, {
      radius: 8, color: "white", weight: 3, fillColor: "#ec6d27", fillOpacity: 1,
      className: "route-chart-position", interactive: false,
    });
    marker.current.setLatLng(position).addTo(map.current).bringToFront();
  }, [distance, track]);

  // Leaflet adds its own classes to this element, so its className must never change.
  return <div className="map-holder" data-boxes={boxes || undefined} role="region" aria-label={label} ref={holder} />;
}

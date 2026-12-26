import { ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PointerEvent, ReactNode } from "react";
import { IconButton, Info } from "./inputs";
import { bounds, number } from "./model";

/** Visible horizontal window, in route distance or time units. */
export type View = [number, number];
export type Zoom = {
  view: View; length: number; zoomed: boolean;
  set: (view: View, forLength?: number) => void;
  zoomAt: (center: number, factor: number) => void;
  pan: (delta: number) => void;
  reset: () => void;
};

/** One shared horizontal zoom for a stack of charts. */
export function useZoom(length: number): Zoom {
  const [state, setState] = useState<{ length: number; view: View }>({ length, view: [0, length] });
  // A new length (another route or axis) shows everything unless a view was set for it.
  const view: View = state.length === length ? state.view : [0, length];
  const clampView = ([start, end]: View, total: number): View => {
    const span = bounds(end - start, Math.min(total, Math.max(total / 5000, 1e-6)), total);
    const left = bounds(start, 0, total - span);
    return [left, left + span];
  };
  const set = (next: View, forLength = length) => setState({ length: forLength, view: clampView(next, forLength) });
  return {
    view, length, zoomed: view[1] - view[0] < length * 0.999, set,
    zoomAt: (center, factor) => {
      const [start, end] = view;
      const span = (end - start) * factor;
      const share = (center - start) / (end - start);
      set([center - share * span, center + (1 - share) * span]);
    },
    pan: delta => set([view[0] + delta, view[1] + delta]),
    reset: () => set([0, length]),
  };
}

/** The hovered position, shared by a stack of charts, their axis and the map. */
export type Cursor = {
  get: () => number | null;
  set: (position: number | null) => void;
  subscribe: (listener: () => void) => () => void;
};

/** A cursor kept outside React state, so moving it redraws its readers and not the whole page. */
export function useCursor(): Cursor {
  const [cursor] = useState<Cursor>(() => {
    let position: number | null = null;
    const listeners = new Set<() => void>();
    return {
      get: () => position,
      set: next => { position = next; listeners.forEach(listener => listener()); },
      subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    };
  });
  return cursor;
}
export const useCursorPosition = (cursor: Cursor) => useSyncExternalStore(cursor.subscribe, cursor.get);

/** Horizontal position of a value inside the view, as a percentage. */
export const percentIn = (position: number, [start, end]: View) => 100 * (position - start) / (end - start);
export const visibleIn = (position: number, [start, end]: View) => position >= start && position <= end;

export type Series = {
  key: string;
  label: string;
  color: string;
  opacity?: number;
  dash?: boolean;
  step?: boolean;
  values: [number, number][];
};
export const chartColors = ["#40d4b5", "#7ea6ff", "#fbb36a", "#bb9cff"];
export function chartRange(series: Series[], padding: number): [number, number] {
  let low = Infinity;
  let high = -Infinity;
  for (const line of series) for (const [, value] of line.values) {
    if (!Number.isFinite(value)) continue;
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  if (!Number.isFinite(low)) return [0, 1];
  const margin = Math.max(padding, (high - low) * 0.12);
  return [low - margin, high + margin];
}

/** Five to seven round ticks from 0 up past ``top``: steps of 1, 2 or 5 times a power of ten. */
export function zeroBasedTicks(top: number): number[] {
  const raw = Math.max(top, 1) / 6;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(multiple => multiple * power).find(candidate => candidate >= raw)!;
  return Array.from({ length: Math.ceil(Math.max(top, 1) / step - 1e-9) + 1 }, (_, i) => i * step);
}

function fraction(event: PointerEvent, element = event.currentTarget) {
  const box = element.getBoundingClientRect();
  return bounds((event.clientX - box.left) / box.width, 0, 1);
}

/** The value of a line at a position, or undefined where it has none. */
export function seriesAt(series: Series, position: number) {
  const values = series.values;
  if (!values.length || position < values[0][0] || position > values.at(-1)![0]) return undefined;
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (values[middle][0] <= position) low = middle + 1;
    else high = middle;
  }
  const [start, value] = values[low - 1];
  if (!Number.isFinite(value)) return undefined;
  if (series.step || low === values.length) return value;
  const [end, next] = values[low];
  if (!Number.isFinite(next)) return undefined;
  return value + (next - value) * (position - start) / (end - start);
}

/** Extra labelled values shown beside the hovered position. */
export type Detail = { label: string; value: string };

/** Each line's name, and its value at the hovered position. */
function Values({ cursor, series, view, unit, tickLabel }: {
  cursor: Cursor; series: Series[]; view: View; unit: string; tickLabel?: (value: number) => string;
}) {
  const position = useCursorPosition(cursor);
  return <div className="chart-values">{series.map(line => {
    const value = position !== null && visibleIn(position, view) ? seriesAt(line, position) : undefined;
    return <div key={line.key} style={{ color: line.color }}>
      {series.length > 1 && <><i style={{ borderTopStyle: line.dash ? "dashed" : "solid", opacity: line.opacity }} /><span>{line.label}</span></>}
      {value !== undefined && <strong>{tickLabel ? tickLabel(value) : number(value, 1)}{unit && series.length === 1 ? ` ${unit}` : ""}</strong>}
    </div>;
  })}</div>;
}

/** The crosshair, the shaded span and the details at the hovered position. */
function Hover({ cursor, view, details, highlight }: {
  cursor: Cursor; view: View;
  details?: (position: number) => Detail[];
  highlight?: (position: number) => View | null;
}) {
  const position = useCursorPosition(cursor);
  if (position === null || !visibleIn(position, view)) return null;
  const rows = details?.(position) ?? [];
  const shaded = highlight?.(position);
  const left = percentIn(position, view);
  return <>
    <div className="crosshair" style={{ left: `${left}%` }} />
    {shaded && <div className="phase-band" style={{
      left: `${Math.max(0, percentIn(shaded[0], view))}%`,
      right: `${Math.max(0, 100 - percentIn(shaded[1], view))}%`,
    }} />}
    {rows.length > 0 && <div className={`chart-readout ${left > 50 ? "look-left" : ""}`} style={{ left: `${left}%` }} aria-hidden="true">
      {rows.map(row => <div key={row.label}><span>{row.label}</span><strong>{row.value}</strong></div>)}
    </div>}
  </>;
}

export function Chart({ title, unit, help, series, range, ticks, length, cursor, pointerDown, click, actions, children, zoom, details, highlight, disabled, headingAction, tickLabel }: {
  title: string; unit: string; series: Series[]; range: [number, number]; length: number; cursor: Cursor;
  help?: string;
  /** Takes over a press on the chart. Returning false leaves it to the chart: a drag zooms to a section, a click calls `click`. */
  pointerDown?: (event: PointerEvent<HTMLDivElement>) => boolean | void;
  click?: (event: PointerEvent<HTMLDivElement>) => void;
  actions?: ReactNode; children?: ReactNode; ticks?: number[];
  zoom?: Zoom;
  disabled?: boolean; headingAction?: ReactNode;
  /** Text for a tick or readout value, in place of the number. */
  tickLabel?: (value: number) => string;
  /** More about the hovered position than the values of the lines. */
  details?: (position: number) => Detail[];
  /** Span to shade around the hovered position, in axis units. */
  highlight?: (position: number) => View | null;
}) {
  const [low, high] = range;
  const view: View = zoom?.view ?? [0, length];
  const span = view[1] - view[0];
  const at = (share: number) => view[0] + share * span;
  const plot = useRef<HTMLDivElement>(null);
  const [band, setBand] = useState<[number, number] | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = disabled ? undefined : zoom;
  useEffect(() => {
    // React registers wheel listeners as passive, so preventDefault needs a native listener.
    const element = plot.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      const current = zoomRef.current;
      if (!current) return;
      const box = element.getBoundingClientRect();
      const [start, end] = current.view;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const share = bounds((event.clientX - box.left) / box.width, 0, 1);
        current.zoomAt(start + share * (end - start), Math.exp(bounds(event.deltaY, -60, 60) * 0.01));
      } else if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        if (!current.zoomed) return;
        event.preventDefault();
        const delta = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
        current.pan(delta / box.width * (end - start));
      }
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);
  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerDown && pointerDown(event) !== false) return;
    // A finger scrolls the page, unless the chart does something with a tap.
    if (event.button !== 0 || !event.isPrimary || event.pointerType === "touch" && !click) return;
    const start = fraction(event);
    setBand([start, start]);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const selectMove = (event: PointerEvent<HTMLDivElement>) => {
    if (band) setBand([band[0], fraction(event)]);
  };
  const selectUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!band || !zoom) return;
    const end = fraction(event);
    const width = event.currentTarget.getBoundingClientRect().width;
    setBand(null);
    if (Math.abs(end - band[0]) * width >= 6) zoom.set([at(Math.min(band[0], end)), at(Math.max(band[0], end))]);
    else click?.(event);
  };
  const svgY = (value: number) => 100 * (high - value) / (high - low);
  const labels = ticks ?? [high, (high + low) / 2, low];
  return <section className={`chart${disabled ? " chart-disabled" : ""}`}>
    <div className="chart-side">
      <div className="chart-title">
        <h3>{title}{unit && <small> {unit}</small>}</h3>
        {help && <Info label={title} help={help} />}
        {headingAction}
      </div>
      {actions}
      {!disabled && <Values cursor={cursor} series={series} view={view} unit={unit} tickLabel={tickLabel} />}
    </div>
    <div className="ticks" aria-hidden="true">{labels.map(value => <span key={value} style={{ top: `${svgY(value)}%` }}>{tickLabel ? tickLabel(value) : number(value, 1)}</span>)}</div>
    <div ref={plot} className={`plot ${pointerDown || click ? "editable" : "zoomable"}`} aria-label={`${title} chart`} aria-disabled={disabled || undefined}
      onPointerDown={disabled ? undefined : press} onPointerMove={disabled ? undefined : event => { cursor.set(at(fraction(event))); selectMove(event); }}
      onPointerUp={selectUp} onPointerCancel={() => setBand(null)}
      onDoubleClick={!disabled && zoom && !pointerDown && !click ? zoom.reset : undefined}>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        {[0, 250, 500, 750, 1000].map(x => <line key={x} className="gridline" x1={x} x2={x} y1="0" y2="100" />)}
        {labels.map(value => <line key={value} className="gridline" x1="0" x2="1000" y1={svgY(value)} y2={svgY(value)} />)}
        {series.map(line => {
          let prior: number | undefined;
          const path = line.values.map(([position, value]) => {
            const x = 1000 * (position - view[0]) / span;
            if (!Number.isFinite(value)) {
              const gap = line.step && prior !== undefined ? `L ${x} ${prior}` : "";
              prior = undefined;
              return gap;
            }
            const y = svgY(value);
            const command = prior === undefined ? `M ${x} ${y}` : line.step ? `L ${x} ${prior} L ${x} ${y}` : `L ${x} ${y}`;
            prior = y;
            return command;
          }).join(" ");
          const filled = series.length === 1 && line.values.length > 0 && line.values.every(([, value]) => Number.isFinite(value));
        const edge = (position: number) => 1000 * (position - view[0]) / span;
        return <g key={line.key}>
          {filled && <path d={`${path} L ${edge(line.values.at(-1)![0])} 100 L ${edge(line.values[0][0])} 100 Z`} fill={line.color} opacity=".13" />}
          <path d={path} className="series" stroke={line.color} opacity={line.opacity} strokeDasharray={line.dash ? "5 4" : undefined} />
        </g>;
        })}
      </svg>
      {!disabled && <Hover cursor={cursor} view={view} details={details} highlight={highlight} />}
      {band && <div className="zoom-band" style={{ left: `${100 * Math.min(...band)}%`, width: `${100 * Math.abs(band[1] - band[0])}%` }} />}
      {children}
    </div>
  </section>;
}

/** Zoom buttons for a stack of charts. */
export function ZoomControls({ zoom }: { zoom: Zoom }) {
  const center = (zoom.view[0] + zoom.view[1]) / 2;
  return <div className="zoom-buttons" role="group" aria-label="Chart zoom">
    <IconButton icon={ZoomOut} label="Zoom out" disabled={!zoom.zoomed} onClick={() => zoom.zoomAt(center, 2)} />
    <IconButton icon={ZoomIn} label="Zoom in" onClick={() => zoom.zoomAt(center, 0.5)} />
    <button type="button" disabled={!zoom.zoomed} onClick={zoom.reset}>Whole trip</button>
  </div>;
}

/** The whole axis with a draggable, resizable window on the part in view. `children` is drawn behind it. */
export function ZoomBar({ zoom, children }: { zoom: Zoom; children?: ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const [start, end] = zoom.view;
  function grab(event: PointerEvent<HTMLElement>, mode: "move" | "left" | "right") {
    event.stopPropagation();
    if (event.button !== 0 || !track.current) return;
    const width = track.current.getBoundingClientRect().width;
    const origin = event.clientX;
    const initial = zoom.view;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const moved = (current: globalThis.PointerEvent) => {
      const delta = (current.clientX - origin) / width * zoom.length;
      if (mode === "move") zoom.set([initial[0] + delta, initial[1] + delta]);
      else if (mode === "left") zoom.set([Math.min(initial[0] + delta, initial[1]), initial[1]]);
      else zoom.set([initial[0], Math.max(initial[1] + delta, initial[0])]);
    };
    const done = () => {
      target.removeEventListener("pointermove", moved);
      target.removeEventListener("pointerup", done);
      target.removeEventListener("pointercancel", done);
    };
    target.addEventListener("pointermove", moved);
    target.addEventListener("pointerup", done);
    target.addEventListener("pointercancel", done);
  }
  return <div className="zoom-bar" ref={track} aria-hidden="true" onPointerDown={event => {
    if (event.button !== 0) return;
    const share = fraction(event);
    const half = (end - start) / 2;
    zoom.set([share * zoom.length - half, share * zoom.length + half]);
  }}>
    {children}
    <div className="zoom-window" style={{ left: `${100 * start / zoom.length}%`, width: `${100 * (end - start) / zoom.length}%` }}
      onPointerDown={event => grab(event, "move")}>
      <span className="zoom-handle left" onPointerDown={event => grab(event, "left")} />
      <span className="zoom-handle right" onPointerDown={event => grab(event, "right")} />
    </div>
  </div>;
}

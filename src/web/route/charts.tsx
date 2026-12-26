import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, PointerEvent, RefObject } from "react";
import { Chart, chartColors, chartRange, percentIn, visibleIn, zeroBasedTicks } from "../chart";
import type { Cursor, Series, Zoom } from "../chart";
import { bounds, isSpeedField, number, offField, speedTargetValues } from "../model";
import type { Draft, Field, Route } from "../model";
import { editedRoute, fieldSamples, routeError, valueAt } from "./edit";
import { chartHelp, fieldBounds, HANDLE_LIMIT, rounded, si, snap, speedFieldGroups, speedGroup, speedHelp, ui } from "./fields";
import type { Group, Values } from "./fields";
import { PointForm } from "./pointform";
import type { Selection } from "./pointform";
import { DRAG_PX, followPointer } from "./pointer";
import type { Anchor } from "./pointer";

/** What a drag would do to a point: a new distance, and a new value for one of its fields. */
type Target = { field: Field; distance: number; value: number | null };

/** The road's own charts: click to add a point, drag to move one. Give it a new key to drop what is open. */
export function RouteCharts({ draft, groups, cursor, zoom, change, adder, addButton }: {
  draft: Draft; groups: Group[]; cursor: Cursor; zoom: Zoom;
  /** Returns whether the change was kept. */
  change: (draft: Draft) => boolean;
  /** Opens the form for a new point, from the button outside. */
  adder: RefObject<((anchor: Anchor) => void) | null>; addButton: RefObject<HTMLButtonElement | null>;
}) {
  const { route, settings } = draft;
  const [selection, select] = useState<Selection | null>(null);
  const [preview, setPreview] = useState<Target & { group: Group; original: number } | null>(null);
  const [error, setError] = useState("");
  const pointForm = useRef<HTMLFormElement>(null);
  const speedEnabled = settings.use_speed_targets;
  const editableGroups = groups.filter(group => group !== speedGroup || speedEnabled);
  const crowded = (group: Group) => group.fields.reduce((total, field) =>
    total + route.points.filter(point => point[field] != null && visibleIn(point.distance_m, zoom.view)).length, 0) > HANDLE_LIMIT;
  const pointOpen = selection !== null;
  const adding = selection?.original === null;

  const closePoint = useCallback(() => {
    if (pointForm.current?.contains(document.activeElement)) addButton.current?.focus({ preventScroll: true });
    select(null);
    setError("");
  }, []);

  useEffect(() => {
    if (!pointOpen) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closePoint(); }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [pointOpen, closePoint]);

  useEffect(() => {
    if (adding) pointForm.current?.focus({ preventScroll: true });
  }, [adding]);

  function applyRoute(next: Route) {
    const issue = routeError(next);
    if (issue) { setError(issue); return false; }
    if (!change({ ...draft, route: next })) return false;
    setError("");
    return true;
  }

  function addPoint(distance: number, anchor: Anchor, values: Values = {}) {
    setError("");
    select({ distance, original: null, values, anchor });
  }
  adder.current = !editableGroups.length ? null : anchor => addPoint(rounded(cursor.get() ?? (zoom.view[0] + zoom.view[1]) / 2), anchor);

  /** A point's own values. Measurements that blend between points also get a value where it has none. */
  function valuesAt(group: Group, distance: number): Values {
    const point = route.points.find(item => item.distance_m === distance);
    const values: Values = {};
    for (const field of group.fields) {
      if (!isSpeedField(field)) values[field] = valueAt(route, field, distance);
      else { values[field] = point?.[field] ?? null; values[offField(field)] = point?.[offField(field)] ?? null; }
    }
    return values;
  }

  function openPoint(group: Group, distance: number, anchor?: Anchor) {
    setError("");
    select({ group, distance, original: distance, values: valuesAt(group, distance), anchor });
  }

  function savePoint(event: FormEvent) {
    event.preventDefault();
    if (!selection) return;
    const { group, original, distance, values } = selection;
    const fields = group?.fields ?? editableGroups.flatMap(item => item.fields).filter(field => values[field] != null);
    if (!fields.length) {
      setError("Change at least one measurement to add a point.");
      return;
    }
    if (distance !== original && route.points.some(point => point.distance_m === distance && fields.some(field => point[field] != null))) {
      setError("A measurement you changed already has a point at that distance. Select its marker to edit it.");
      return;
    }
    if (applyRoute(editedRoute(route, fields, original, distance, values))) closePoint();
  }

  /** Move a point along the route and, with a value, change one of its measurements too. */
  function movePoint(group: Group, original: number, target: Omit<Target, "field"> & { field?: Field }, anchor?: Anchor) {
    const endpoint = original === 0 || original === route.length_m;
    const distance = endpoint ? original : target.distance;
    if (distance === original && target.value === null) return;
    if (distance !== original && route.points.some(point => point.distance_m === distance && group.fields.some(field => point[field] != null))) {
      setError("This chart already has a point at that distance.");
      return;
    }
    const values = valuesAt(group, original);
    if (target.field && target.value !== null) values[target.field] = target.value;
    if (applyRoute(editedRoute(route, group.fields, original, distance, values))) {
      select({ group, original: distance, distance, values, anchor });
    }
  }

  function toggleSpeed() {
    change({ ...draft, settings: { ...settings, use_speed_targets: !speedEnabled } });
    closePoint();
  }

  type Place = { clientX: number; clientY: number };
  const distanceAt = ({ clientX }: Place, box: DOMRect) => {
    const [start, end] = zoom.view;
    return clientX <= box.left ? start : clientX >= box.right ? end
      : bounds(rounded(start + (end - start) * (clientX - box.left) / box.width), 0, route.length_m);
  };
  const valueShown = ({ clientY }: Place, box: DOMRect, field: Field, range: [number, number]) => {
    const shown = range[1] - bounds((clientY - box.top) / box.height, 0, 1) * (range[1] - range[0]);
    return rounded(bounds(si(field, snap(field, shown)), ...fieldBounds[field]));
  };

  /** A click on an empty part of a chart adds a point there. */
  function addAt(event: PointerEvent<HTMLDivElement>, { fields }: Group, range: [number, number]) {
    const box = event.currentTarget.getBoundingClientRect();
    addPoint(distanceAt(event, box), { x: event.clientX, y: event.clientY },
      fields.length === 1 ? { [fields[0]]: valueShown(event, box, fields[0], range) } : {});
  }

  /** A press on a point: a click opens it, a drag moves it. Anywhere else the chart decides. */
  function press(event: PointerEvent<HTMLDivElement>, chartGroup: Group, range: [number, number]) {
    const marker = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-distance]");
    if (!marker) return false;
    if (event.button !== 0 || !event.isPrimary) return;
    marker.focus({ preventScroll: true });
    const box = event.currentTarget.getBoundingClientRect();
    const from = { x: event.clientX, y: event.clientY };
    const original = Number(marker.dataset.distance);
    const field = marker.dataset.field as Field;
    const group = isSpeedField(field) ? speedFieldGroups[field] : chartGroup;
    const dragged = (current: globalThis.PointerEvent) => Math.hypot(current.clientX - from.x, current.clientY - from.y) >= DRAG_PX;
    // A drag moves freely. Shift keeps only the direction that moved further. Each direction
    // needs a few pixels before it counts, so a nearly straight drag does not nudge the other value.
    const target = (current: globalThis.PointerEvent): Target => {
      const across = Math.abs(current.clientX - from.x), vertical = Math.abs(current.clientY - from.y);
      const along = across >= DRAG_PX && !(current.shiftKey && vertical > across);
      const upDown = vertical >= DRAG_PX && !(current.shiftKey && across >= vertical);
      return { field, distance: along ? distanceAt(current, box) : original, value: upDown ? valueShown(current, box, field, range) : null };
    };
    followPointer(event, {
      move: current => { if (dragged(current)) setPreview({ group, original, ...target(current) }); },
      up: current => {
        setPreview(null);
        const anchor = { x: current.clientX, y: current.clientY };
        if (dragged(current)) movePoint(group, original, target(current), anchor);
        else openPoint(group, original, anchor);
      },
      cancel: () => setPreview(null),
    });
  }

  function chart(group: Group) {
    const isSpeed = group === speedGroup;
    const editable = editableGroups.includes(group);
    const series: Series[] = group.fields.map((field, i) => ({
      key: field, label: group.names?.[i] ?? group.title,
      color: isSpeed ? chartColors[[1, 0, 2][i]] : chartColors[0], dash: isSpeed && i !== 1,
      step: isSpeed, values: isSpeedField(field) ? speedTargetValues(route, field) : fieldSamples(route, field).map(([x, y]) => [x, ui(field, y)]),
    }));
    // Speed starts at 0 with round ticks; an empty chart shows 0–100 km/h.
    const speeds = series.flatMap(line => line.values.map(([, value]) => value)).filter(Number.isFinite);
    const ticks = isSpeed ? zeroBasedTicks(speeds.length ? Math.max(...speeds) * 1.08 : 100) : undefined;
    const range: [number, number] = ticks ? [0, ticks.at(-1)!] : chartRange(series, group.padding);
    return <Chart key={group.title} title={group.title} unit={group.unit} series={series} range={range} length={route.length_m} ticks={ticks}
      help={isSpeed ? speedHelp : chartHelp[group.fields[0]]} disabled={isSpeed && !speedEnabled} cursor={cursor} zoom={zoom}
      headingAction={isSpeed ? <button type="button" role="switch" aria-label="Use speed targets"
        aria-checked={speedEnabled} className="speed-switch" onClick={toggleSpeed} /> : undefined}
      pointerDown={editable ? event => press(event, group, range) : undefined} click={editable ? event => addAt(event, group, range) : undefined}>
      {editable && !crowded(group) && route.points.flatMap(point => group.fields.flatMap((field, i) => {
        if (point[field] == null) return [];
        const owner = isSpeedField(field) ? speedFieldGroups[field] : group;
        const dragged = preview?.group === owner && preview.original === point.distance_m ? preview : null;
        const distance = dragged ? dragged.distance : point.distance_m;
        const shown = dragged?.field === field && dragged.value !== null ? dragged.value : point[field]!;
        if (!visibleIn(distance, zoom.view)) return [];
        return <button type="button" className={`marker ${selection?.group === owner && selection.original === point.distance_m ? "selected" : ""}`}
          key={`${point.distance_m}:${field}`} data-distance={point.distance_m} data-field={field}
          style={{ left: `${percentIn(distance, zoom.view)}%`, top: `${100 * (range[1] - ui(field, shown)) / (range[1] - range[0])}%`, "--marker": series[i].color } as CSSProperties}
          aria-label={`Edit ${group.names?.[i] ?? group.title} at ${number(point.distance_m, 3)} m`}
          onClick={event => { if (event.detail === 0) openPoint(owner, point.distance_m); }} />;
      }))}
    </Chart>;
  }

  return <div className="graph-group" onKeyDown={event => {
    if (!selection || selection.original === null || !["ArrowLeft", "ArrowRight"].includes(event.key) ||
        (event.target as HTMLElement).matches("input,select,textarea")) return;
    event.preventDefault();
    const step = (event.key === "ArrowRight" ? 1 : -1) * settings.step_min_m;
    movePoint(selection.group, selection.original, { distance: bounds(selection.original + step, 0, route.length_m), value: null }, selection.anchor);
  }}>
    {editableGroups.some(crowded) && <small className="graph-note">Too many points to show at once. Zoom in to see and edit them.</small>}
    {error && !selection && <p role="alert" className="error graph-note">{error}</p>}
    {groups.map(chart)}
    {selection && <PointForm route={route} selection={selection} select={select} groups={selection.group ? [selection.group] : editableGroups}
      error={error} form={pointForm} close={closePoint} save={savePoint} remove={() => {
        if (selection.group && applyRoute(editedRoute(route, selection.group.fields, selection.original, selection.distance, null))) closePoint();
      }} />}
  </div>;
}

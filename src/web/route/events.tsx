import { useEffect, useRef, useState } from "react";
import type { CSSProperties, MutableRefObject, PointerEvent } from "react";
import { Chart, percentIn, visibleIn } from "../chart";
import type { Cursor, View, Zoom } from "../chart";
import { Numeric } from "../inputs";
import { bounds, number, speedTargetAt } from "../model";
import type { Route, RouteEvent, Settings, Wave } from "../model";
import { eventKinds, EventSign } from "../routemap";
import { EventForm, newLight } from "./eventform";
import type { EditedEvent } from "./eventform";
import type { EventSelection } from "./eventselection";
import { rounded } from "./fields";
import { addsToSelection, DRAG_PX, followPointer } from "./pointer";
import type { Anchor } from "./pointer";
import { amberFromLimit, isLight, isUncertain, joinWave, leaveWave, placementIssue, retimeWaves, waveColor, waveMembers } from "./waves";

const eventCharts = [
  {
    title: "Traffic lights", add: "traffic_light",
    help: "Traffic lights along the route, mostly from OpenStreetMap at import. Yellow lights change colour, green ones are always open and red ones always stop the driver. The switch turns all events off for the simulation and keeps them in the route.",
  },
  {
    title: "Signs", add: "stop_sign",
    help: "Stop and give-way signs along the route, mostly from OpenStreetMap at import. The driver always stops at a stop sign. Give-way signs are kept for reference; the plan does not slow down for them yet.",
  },
] as const;

const lightColors = { open: "#39bd8b", closed: "#ef6868", probabilistic: "#f2b84b" };
const markerColor = (item: RouteEvent) => item.kind === "traffic_light" ? lightColors[item.mode ?? "probabilistic"]
  : item.kind === "stop_sign" ? "#ef6868" : "#a7b4c0";
const waveStyle = (waves: Wave[], name: string) => ({ "--wave-color": waveColor(waves, name) }) as CSSProperties;

/** The line over a wave's lights, with a tick at each. */
function WaveBracket({ wave, route, zoom }: { wave: Wave; route: Route; zoom: Zoom }) {
  const places = waveMembers(route.events, wave.name).map(entry => bounds(percentIn(entry.item.distance_m, zoom.view), 0, 100));
  if (places.length < 2) return null;
  const left = places[0];
  const width = Math.max(places[places.length - 1] - left, 0.1);
  return <div className="wave-bracket" aria-hidden="true" style={{ left: left + "%", width: width + "%", ...waveStyle(route.waves ?? [], wave.name) }}>
    <span className="wave-label">Wave {wave.name} · {Math.round(wave.speed_mps * 3.6)} km/h</span>
    {places.map((place, order) => <i key={order} className="wave-tick" style={{ left: ((place - left) / width) * 100 + "%" }} />)}
  </div>;
}

/** Counts the selected lights or signs, and offers to delete them or to tie lights into a green wave. */
function SelectionBar({ route, selected, change, remove, clear }: {
  route: Route; selected: ReadonlySet<RouteEvent>; change: (route: Route) => void; remove: (events: RouteEvent[]) => void; clear: () => void;
}) {
  const [speed, setSpeed] = useState(50);
  const [issue, setIssue] = useState("");
  const waves = route.waves ?? [];
  const chosen = route.events.filter(item => selected.has(item));
  const lights = route.events.flatMap((item, index) => selected.has(item) && isUncertain(item) ? [index] : []);
  if (chosen.length < 2) return null;
  const count = `${chosen.length} ${isLight(chosen[0]) ? "lights" : "signs"}`;
  function sync() {
    const name = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].find(letter => !waves.some(wave => wave.name === letter));
    if (!name) { setIssue("Every wave letter is in use."); return; }
    const next = joinWave(route.events, waves, lights, { name, speed_mps: bounds(speed, 5, 180) / 3.6 });
    const problem = placementIssue(next.events, route.length_m);
    if (problem) setIssue(problem);
    else change({ ...route, ...next });
  }
  return <div className="wave-bar">
    <span>{count} selected</span>
    {lights.length >= 2 && <>
      <Numeric label="Wave speed (km/h)" value={speed} min={5} max={180} step={1} change={value => value !== null && setSpeed(value)} />
      <button type="button" className="primary" onClick={sync}>Sync {lights.length} lights</button>
    </>}
    <button type="button" className="danger" onClick={() => remove(chosen)}>Delete {count}</button>
    <button type="button" onClick={clear}>Clear</button>
    {issue && <p className="error" role="alert">{issue}</p>}
  </div>;
}

export function EventsCharts({ route, settings, cursor, zoom, selection, change, toggle, adder }: {
  route: Route; settings: Settings; cursor: Cursor; zoom: Zoom; selection: EventSelection; change: (route: Route) => void; toggle: () => void;
  adder: MutableRefObject<((anchor: Anchor) => void) | null>;
}) {
  // Switched-off events keep their values but cannot be edited.
  const enabled = settings.use_events;
  const waves = route.waves ?? [];
  const { selected, editing, setEditing, clear } = selection;
  const [drag, setDrag] = useState<{ index: number; distance: number } | null>(null);
  const [band, setBand] = useState<{ chart: string; span: View } | null>(null);
  const dragMoved = useRef(false);
  const active = selected.size > 0 || editing !== null;
  useEffect(() => {
    if (!active) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") clear(); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [active]);

  function openNew(kind: "traffic_light" | "stop_sign", distance: number, anchor: Anchor) {
    const at = rounded(bounds(distance, 0, route.length_m));
    selection.open(null, kind === "traffic_light" ? newLight(at) : { distance_m: at, kind, wait_s: settings.stop_sign_wait_s, source: "" }, anchor);
  }
  adder.current = !enabled ? null : anchor => openNew("stop_sign", cursor.get() ?? (zoom.view[0] + zoom.view[1]) / 2, anchor);

  function save({ index, form, waveSpeed }: EditedEvent) {
    let left = { events: route.events, waves };
    const member = index === null ? null : route.events[index];
    if (member?.wave && !isUncertain(form)) {
      // The light can no longer stay in its wave: leave first, keeping the timing.
      left = leaveWave(route.events, waves, index!);
      form = { ...left.events[index!], ...form, wave: null };
    }
    const events = index === null ? [...left.events, form] : left.events.with(index, form);
    events.sort((a, b) => a.distance_m - b.distance_m);
    const issue = placementIssue(events, route.length_m) || timingIssue(form);
    if (issue) { setEditing(previous => previous && { ...previous, issue }); return; }
    change({
      ...route, events: retimeWaves(events),
      waves: left.waves.map(wave => wave.name === form.wave ? { ...wave, speed_mps: bounds(waveSpeed, 5, 180) / 3.6 } : wave),
    });
    clear();
  }
  function timingIssue(light: RouteEvent) {
    if (!isUncertain(light)) return "";
    const cycle = light.cycle_s ?? settings.traffic_light_cycle_s;
    const green = cycle * (light.green_share ?? settings.traffic_light_green_share);
    const amber = light.amber_s ?? amberFromLimit(speedTargetAt(route, "max_speed_mps", light.distance_m));
    return green < 5 || cycle - green - amber < 5 ? "A light needs at least 5 s of green and 5 s of red." : "";
  }
  function leave(index: number) {
    change({ ...route, ...leaveWave(route.events, waves, index) });
    clear();
  }
  /** Each event leaves its wave first, which hands the timing on to the lights that stay. */
  function remove(events: RouteEvent[]) {
    const gone = new Set(events.map(item => route.events.indexOf(item)));
    let left = { events: route.events, waves };
    for (const index of gone) left = leaveWave(left.events, left.waves, index);
    change({ ...route, waves: left.waves, events: left.events.filter((_, index) => !gone.has(index)) });
    clear();
  }
  /** Move an event; the event being edited follows to its new place in the sorted list. */
  function moveEvent(index: number, distance: number) {
    const moved = { ...route.events[index], distance_m: rounded(distance) };
    const events = route.events.with(index, moved).sort((a, b) => a.distance_m - b.distance_m);
    const issue = placementIssue(events, route.length_m);
    if (issue) {
      if (editing?.index === index) setEditing({ ...editing, issue });
      return;
    }
    const settled = retimeWaves(events);
    const place = events.indexOf(moved);
    change({ ...route, events: settled });
    selection.replace(route.events[index], settled[place]);
    if (editing?.index === index) {
      // The wave may have given the light another timing. Other unsaved edits stay.
      const { distance_m, cycle_s, green_share, amber_s, countdown, probability_closed } = settled[place];
      setEditing({ ...editing, index: place, issue: "", form: { ...editing.form, distance_m, cycle_s, green_share, amber_s, countdown, probability_closed } });
    }
  }

  const distanceAt = (clientX: number, plot: DOMRect) =>
    zoom.view[0] + bounds((clientX - plot.left) / plot.width, 0, 1) * (zoom.view[1] - zoom.view[0]);

  const inChart = (item: RouteEvent, chart: typeof eventCharts[number]) =>
    isLight(item) === (chart.add === "traffic_light");

  /** A press on an empty part of a chart: a click adds an event, a drag selects the ones it crosses. */
  function press(event: PointerEvent<HTMLDivElement>, chart: typeof eventCharts[number]) {
    if (event.button !== 0 || !event.isPrimary) return;
    const plot = event.currentTarget.getBoundingClientRect();
    const from = event.clientX;
    const dragged = (current: globalThis.PointerEvent) => Math.abs(current.clientX - from) >= DRAG_PX;
    const span = (current: globalThis.PointerEvent): View =>
      [distanceAt(Math.min(from, current.clientX), plot), distanceAt(Math.max(from, current.clientX), plot)];
    followPointer(event, {
      move: current => setBand(dragged(current) ? { chart: chart.title, span: span(current) } : null),
      up: current => {
        setBand(null);
        const add = addsToSelection(current);
        if (dragged(current)) selection.choose(route.events.filter(item => inChart(item, chart) && visibleIn(item.distance_m, span(current))), add);
        // With a key held, a click that just missed a marker keeps the selection.
        else if (!add) openNew(chart.add, distanceAt(current.clientX, plot), { x: current.clientX, y: current.clientY });
      },
      cancel: () => setBand(null),
    });
  }

  function marker(item: RouteEvent, index: number) {
    const distance = drag?.index === index ? drag.distance : item.distance_m;
    if (!visibleIn(distance, zoom.view)) return null;
    const follows = item.wave && waveMembers(route.events, item.wave)[0].index !== index;
    return <button key={item.source + ":" + index} type="button"
      className={["route-event-marker", (selected.has(item) || editing?.index === index) && "selected", follows && "wave-member"].filter(Boolean).join(" ")}
      style={{ left: percentIn(distance, zoom.view) + "%", top: "50%", "--event-color": markerColor(item), ...(item.wave ? waveStyle(waves, item.wave) : {}) } as CSSProperties}
      aria-label={eventKinds[item.kind].label + " at " + number(distance) + " m" + (item.wave ? ", wave " + item.wave : "") + (item.source ? ", " + item.source : "")}
      onPointerDown={press => {
        if (!enabled || press.button !== 0) return;
        // The chart behind adds or selects on every press that reaches it.
        press.stopPropagation();
        if (addsToSelection(press)) return;
        press.preventDefault();
        press.currentTarget.setPointerCapture(press.pointerId);
        press.currentTarget.focus();
        dragMoved.current = false; setDrag({ index, distance });
      }} onPointerMove={move => {
        if (drag?.index !== index || !move.currentTarget.hasPointerCapture(move.pointerId)) return;
        move.stopPropagation();
        const next = distanceAt(move.clientX, move.currentTarget.parentElement!.getBoundingClientRect());
        if (Math.abs(next - item.distance_m) > 1) dragMoved.current = true;
        setDrag({ index, distance: next }); cursor.set(next);
      }} onPointerUp={() => {
        if (drag?.index === index) { if (dragMoved.current) moveEvent(index, drag.distance); setDrag(null); }
      }} onPointerCancel={() => setDrag(null)} onClick={click => {
        if (!enabled || dragMoved.current) { dragMoved.current = false; return; }
        if (addsToSelection(click)) selection.toggle(item);
        else selection.open(index, item, { x: click.clientX, y: click.clientY });
      }}>
      <EventSign kind={item.kind} />
      {item.wave && <span className="wave-badge">{item.wave}</span>}
    </button>;
  }

  return <div className="route-events-editor" onKeyDown={event => {
    if (!enabled || editing?.index == null || !["ArrowLeft", "ArrowRight"].includes(event.key) ||
        (event.target as HTMLElement).matches("input,select,textarea")) return;
    event.preventDefault();
    const step = (event.key === "ArrowRight" ? 1 : -1) * settings.step_min_m;
    moveEvent(editing.index, bounds(route.events[editing.index].distance_m + step, 0, route.length_m));
  }}>
    {eventCharts.map((chart, chartIndex) => <Chart key={chart.title} title={chart.title} unit="" series={[]} range={[0, 1]} ticks={[]}
      length={route.length_m} help={chart.help} disabled={!enabled} cursor={cursor} zoom={zoom}
      pointerDown={enabled ? event => press(event, chart) : undefined}
      headingAction={chartIndex === 0 ? <button type="button" role="switch" aria-label="Use events" aria-checked={enabled}
        className="speed-switch" onClick={() => { clear(); toggle(); }} /> : undefined}>
      {chartIndex === 0 && waves.map(wave => <WaveBracket key={"wave:" + wave.name} wave={wave} route={route} zoom={zoom} />)}
      {route.events.map((item, index) => inChart(item, chart) ? marker(item, index) : null)}
      {band?.chart === chart.title && <div className="zoom-band" style={{
        left: percentIn(band.span[0], zoom.view) + "%", right: 100 - percentIn(band.span[1], zoom.view) + "%",
      }} />}
    </Chart>)}
    {/* Below the charts, so that showing it leaves the markers where they are. */}
    {enabled && <SelectionBar route={route} selected={selected} change={change} remove={remove} clear={clear} />}
    {editing && <EventForm editing={editing} edit={setEditing} close={clear} route={route} settings={settings} save={() => save(editing)}
      leaveWave={() => leave(editing.index!)} remove={() => remove([route.events[editing.index!]])} />}
  </div>;
}

import { Route as RouteIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCursor, useZoom, visibleIn, ZoomControls } from "../chart";
import type { View } from "../chart";
import { Info } from "../inputs";
import { number, runPath, speedTargetValues } from "../model";
import type { Draft, Result, Route, RouteEvent, Run, Scenario, Settings } from "../model";
import { convert } from "../results/axis";
import { scenarioLabels } from "../results/format";
import type { SampledTrip } from "../results/sampling";
import { tripTraces } from "../results/traces";
import { RouteCharts } from "../route/charts";
import { fieldSamples } from "../route/edit";
import { EventsCharts } from "../route/events";
import { useEventSelection } from "../route/eventselection";
import { ui } from "../route/fields";
import type { Anchor } from "../route/pointer";
import { RoadConditionChart } from "../route/road";
import { MissingData, RouteActions, RouteSettings } from "../route/settings";
import { waveMembers } from "../route/waves";
import { CursorMap } from "../routemap";
import { Details, ScenarioPicker } from "./details";
import { Figures, RunStatus } from "./figures";
import { RunGraphs } from "./graphs";
import { Locator, PaintKey } from "./mapcorner";
import { Navigator } from "./navigator";
import { paintRoute } from "./paint";
import { subjectNames, subjects } from "./subjects";
import type { SubjectName } from "./subjects";

/** The result on screen. It is stale when the draft or a running simulation has moved on from it. */
export type Shown = { run: Run; result: Result; stale: boolean };

const viewHelp = "Drag across a graph to zoom into a section: the numbers and the map follow. Ctrl + scroll or pinch zooms, Shift + scroll moves along.";
const roadHelp = "Click to add or edit a point. Drag a point to move it, with Shift in one direction only. The arrow keys nudge a selected point. ";
const lightsHelp = "Click to add or edit a light or sign. Drag one to move it. Drag across them to select several, or across the map with Ctrl or Shift. Ctrl or Shift adds to the selection. Ctrl + scroll or pinch zooms the graphs.";

/** One trip: its map, and the numbers and graphs of the chosen subject. */
export function TripPage({ project, run, runError, shown, draft, opened, defaults, subject, show, change, openMap }: {
  project: string; run?: Run;
  /** Why the run can't be opened, or empty. */
  runError: string; shown?: Shown; draft: Draft;
  /** Changes when the user opens another run or the draft, and not when an edit turns a run into the draft. */
  opened: number;
  defaults: Settings; subject: SubjectName; show: (subject: SubjectName) => void;
  /** Returns whether the change was kept. */
  change: (draft: Draft) => boolean;
  openMap: () => void;
}) {
  const { route, settings } = draft;
  const { groups, graphs, timeGraphs, paint: colouring } = subjects[subject];
  const [scenario, setScenario] = useState<Scenario>("sampled");
  const [drawn, setDrawn] = useState<{ run: string; trip: SampledTrip }>();
  const [byTime, setByTime] = useState(false);
  const [issue, setIssue] = useState("");
  // Counts the routes put in place of the draft's, by import or by reversing.
  const [replaced, setReplaced] = useState(0);
  const selection = useEventSelection(route);
  const cursor = useCursor();
  const adder = useRef<((anchor: Anchor) => void) | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  adder.current = null;

  const result = shown?.result.feasible ? shown.result : undefined;
  const request = result?.request;
  const drawnTrip = drawn?.run === shown?.run.id ? drawn?.trip : undefined;
  const sampled = drawnTrip ?? result?.scenarios?.sampled ?? result;
  const selected = scenario === "sampled" ? sampled : result?.scenarios?.[scenario] ?? result;
  const trip = selected?.feasible ? selected : undefined;
  const spread = (drawnTrip ?? result)?.signal_spread;

  const timed = byTime && !!trip;
  const length = timed ? trip.summary.travel_time_s : route.length_m;
  const zoom = useZoom(length);
  const toDistance = (position: number) => timed ? convert(trip.rpm_trace, position, false) : position;
  const fromDistance = (distance: number) => timed ? convert(trip.telemetry, distance, true) : distance;
  const range = zoom.view.map(toDistance) as View;

  const byDistance = useMemo(() => trip && request && tripTraces(trip, request, false), [trip, request]);
  const traces = useMemo(() => timed && request ? tripTraces(trip, request, true) : byDistance, [timed, trip, request, byDistance]);
  const paint = useMemo(() => {
    if ("graph" in colouring) {
      const trace = byDistance?.[colouring.graph];
      return trace && paintRoute(trace.title, trace.unit, trace.series[0], route.length_m);
    }
    const { field, title, unit } = colouring;
    const values = field === "max_speed_mps" ? speedTargetValues(route, field)
      : fieldSamples(route, field).map(([distance, value]): [number, number] => [distance, ui(field, value)]);
    return paintRoute(title, unit, { key: field, label: title, color: "", step: field === "max_speed_mps", values }, route.length_m);
  }, [colouring, byDistance, route]);
  // Only the Lights subject shows every light of a wave. Elsewhere the first one stands for all, so the colours stay visible.
  const events = useMemo(() => subject === "Lights" ? route.events
    : route.events.filter(event => !event.wave || waveMembers(route.events, event.wave)[0].item === event), [subject, route.events]);

  const [start, end] = useMemo(() => [route.track?.at(0), route.track?.at(-1)].map(point => point && { lat: point[1], lng: point[2] }), [route.track]);

  useEffect(() => { selection.clear(); setIssue(""); }, [opened]);

  /** Switch the axis and keep the same part of the trip in view. */
  function showTime(toTime: boolean) {
    if (!trip || toTime === timed) return;
    const move = (position: number) => convert(toTime ? trip.telemetry : trip.rpm_trace, position, toTime);
    if (zoom.zoomed) zoom.set(zoom.view.map(move) as View, toTime ? trip.summary.travel_time_s : route.length_m);
    const position = cursor.get();
    if (position !== null) cursor.set(move(position));
    setByTime(toTime);
  }

  function open(next: SubjectName) {
    if (next === subject) return;
    selection.clear(); setIssue("");
    if (subjects[next].groups) showTime(false);
    show(next);
  }

  const changeRoute = (next: Route) => change({ ...draft, route: next });
  function replaceRoute(next: Route) {
    if (!changeRoute(next)) return false;
    selection.clear(); setIssue(""); setReplaced(count => count + 1);
    setByTime(false); cursor.set(null); zoom.set([0, next.length_m], next.length_m);
    return true;
  }

  /** Events picked on the map. A plain click on one also opens it, as on its chart. */
  function selectOnMap(picked: RouteEvent[], add: boolean, clicked?: Anchor) {
    if (!picked.length) { if (!add) selection.clear(); return; }
    open("Lights");
    showTime(false);
    if (!clicked) {
      // Outside Lights a wave shows only its first light, so a box around that one takes the whole wave.
      const inBox = (event: RouteEvent) => picked.includes(event) || subject !== "Lights" && !!event.wave && picked.some(({ wave }) => wave === event.wave);
      selection.choose(route.events.filter(inBox), add);
      return;
    }
    const [item] = picked;
    if (!timed && !visibleIn(item.distance_m, zoom.view)) zoom.pan(item.distance_m - (zoom.view[0] + zoom.view[1]) / 2);
    if (add) selection.toggle(item);
    else if (settings.use_events) selection.open(route.events.indexOf(item), item, clicked);
    else selection.choose(picked, false);
  }

  const editing = groups ? "point" : subject === "Lights" && !timed ? "sign" : undefined;
  const canAdd = editing === "sign" ? settings.use_events : subject !== "Road" || groups!.length > 1;
  const wet = useMemo(() => trip?.telemetry.some(sample => sample.wet_road), [trip]);
  // Rain takes grip away, so on a wet trip what is left says more than the bends.
  const names = (timed && timeGraphs || graphs).map(name => subject === "Grip" && wet && name === "curvature" ? "available" : name);
  const fresh = `${subject}:${opened}:${replaced}`;
  const path = shown ? runPath(project, shown.run.id) : "";
  const settled = shown && run?.id === shown.run.id || !run && shown;
  const heading = zoom.zoomed ? `Section ${number(range[0] / 1000)} to ${number(range[1] / 1000)} km` : `Whole trip, ${number(route.length_m / 1000)} km`;

  return <div className="trip">
    <nav aria-label="Subjects" className="subjects">{subjectNames.map(name => {
      const Icon = subjects[name].icon;
      return <button key={name} type="button" aria-current={name === subject ? "page" : undefined} onClick={() => open(name)}><Icon aria-hidden="true" />{name}</button>;
    })}</nav>
    <section className="trip-map" aria-label="Map">
      {route.track?.length ? <>
        <CursorMap track={route.track} start={start} end={end} cursor={cursor} toDistance={toDistance} events={events} waves={subject === "Lights" ? route.waves : undefined}
          distanceRange={range} paint={paint} hover={distance => cursor.set(fromDistance(distance))}
          selected={selection.selected} select={selectOnMap} />
        <div className="map-corner">
          {paint && <PaintKey paint={paint} />}
          {zoom.zoomed && <Locator track={route.track} view={range} />}
        </div>
      </> : <button type="button" className="map-cta" onClick={openMap}>
        <RouteIcon aria-hidden="true" />
        <strong>Route from map</strong>
        <span>Pick a start, a destination and any stops. Motor Lab adds the roads, elevation, weather and traffic controls.</span>
        <small>Or skip this and enter the route by hand in Road.</small>
      </button>}
      <RouteActions route={route} openMap={openMap} replace={replaceRoute} report={setIssue} />
    </section>
    <section className="trip-side" aria-label={subject}>
      <div className="panel trip-head">
        <div className="trip-tools">
          {/* In place of the heading, so that the first edit does not move the graphs under the pointer. */}
          {shown?.stale ? <h2 className="warning" title={`${heading}. The settings changed since run ${shown.run.number}.`}>
            Run {shown.run.number}, {run ? `until run ${run.number} is ready` : "out of date"}
          </h2> : <h2>{heading}{scenario !== "sampled" && trip && ` · ${scenarioLabels[scenario]}`}</h2>}
          <Info label="the graphs" help={editing === "sign" ? lightsHelp : editing ? roadHelp + viewHelp : viewHelp} />
          {trip && !groups && <div className="axis-switch" role="group" aria-label="Horizontal axis">
            <button type="button" aria-pressed={!timed} onClick={() => showTime(false)}>Distance</button>
            <button type="button" aria-pressed={timed} onClick={() => showTime(true)}>Time</button>
          </div>}
          {editing && <button ref={addButton} type="button" disabled={!canAdd} onClick={event => {
            const box = event.currentTarget.getBoundingClientRect();
            adder.current?.({ x: box.left, y: box.bottom });
          }}>{editing === "sign" ? "Add light or sign" : "Add point"}</button>}
          <ZoomControls zoom={zoom} />
          {shown && result && trip && <Details run={shown.run} result={result} trip={trip} sampled={sampled!} spread={spread} path={path} defaults={defaults}
            scenario={scenario} pick={setScenario} drawn={drawnTrip} draw={next => setDrawn({ run: shown.run.id, trip: next })} />}
        </div>
        {!settled || !result ? <RunStatus run={run} error={runError} href={`/api${run ? runPath(project, run.id) : ""}`} />
          : trip ? <Figures trip={trip} result={result} spread={spread} view={zoom.view} zoomed={zoom.zoomed} byTime={timed} energy={subject === "Fuel"} />
          : <div><p>No feasible plan for this signal outcome. {selected && !selected.feasible && selected.reason}</p><ScenarioPicker scenario={scenario} pick={setScenario} /></div>}
        {subject === "Road" && <RouteSettings route={route} change={changeRoute} report={setIssue} />}
        {(subject === "Road" || subject === "Lights") && <MissingData route={route} openMap={openMap} />}
        {issue && <p role="alert" className="error">{issue}</p>}
      </div>
      <div className="graph-area"><div className="graph-stack">
        {groups && <RouteCharts key={fresh} draft={draft} groups={groups} cursor={cursor} zoom={zoom} change={change} adder={adder} addButton={addButton} />}
        {subject === "Weather" && <RoadConditionChart key={`road:${fresh}`} route={route} cursor={cursor} zoom={zoom} change={changeRoute} />}
        {editing === "sign" && <EventsCharts key={fresh} route={route} settings={settings} cursor={cursor} zoom={zoom} selection={selection} change={changeRoute} adder={adder}
          toggle={() => change({ ...draft, settings: { ...settings, use_events: !settings.use_events } })} />}
        {trip && traces ? <div className={`graph-group${shown?.stale ? " stale" : ""}`}><RunGraphs names={names} phases={subject === "Fuel"} traces={traces} trip={trip} request={request!} byTime={timed} length={length} cursor={cursor} zoom={zoom} /></div>
          : names.length > 0 && !editing && <p className="graph-note muted">The graphs of the plan appear here after a run.</p>}
      </div></div>
      <Navigator zoom={zoom} cursor={cursor} timed={timed} toDistance={toDistance}
        toTime={trip && (position => timed ? position : convert(trip.telemetry, position, true))}
        altitude={fieldSamples(route, "elevation_m").map(([distance, height]) => [fromDistance(distance), height])}
        events={route.events.map(event => ({ position: fromDistance(event.distance_m), event }))} />
    </section>
  </div>;
}

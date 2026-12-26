import { useMemo } from "react";
import { Chart, percentIn, visibleIn } from "../chart";
import type { Cursor, Zoom } from "../chart";
import { number } from "../model";
import type { Result, Trip } from "../model";
import { fitTicks } from "../results/axis";
import { elapsed } from "../results/format";
import { fuelReadout } from "../results/traces";
import type { Trace, TraceName } from "../results/traces";

function ShiftMarkers({ shifts, byTime, zoom }: { shifts: Trip["shifts"]; byTime: boolean; zoom: Zoom }) {
  return <>{shifts.map(shift => {
    const at = byTime ? shift.time_s : shift.distance_m;
    return visibleIn(at, zoom.view) && <span key={shift.time_s} className="shift-marker" style={{ left: `${percentIn(at, zoom.view)}%` }}
      title={`Shift to gear ${shift.gear} at ${number(shift.distance_m / 1000, 3)} km`} />;
  })}</>;
}

/** One lane per traffic light, coloured as the light changes. */
function SignalLanes({ timeline, zoom }: { timeline: NonNullable<Trip["signal_timeline"]>; zoom: Zoom }) {
  return <>{timeline.flatMap((signal, lane) => signal.changes.map(([start, colour], index) => {
    const end = signal.changes[index + 1]?.[0] ?? signal.departure_s;
    const left = Math.max(0, percentIn(start, zoom.view));
    const right = Math.min(100, percentIn(end, zoom.view));
    return right > left && <span key={`${lane}:${index}`} className={`signal-phase ${colour}`}
      style={{ left: `${left}%`, width: `${right - left}%`, top: `${(lane + .5) / timeline.length * 100}%` }}
      title={`${colour} at ${number(signal.distance_m / 1000, 3)} km · ${elapsed(start)} – ${elapsed(end)}`} />;
  }))}</>;
}

/** Graphs of a run. */
export function RunGraphs({ names, phases, traces, trip, request, byTime, length, cursor, zoom }: {
  names: TraceName[];
  /** Explains the fuel at the hovered position. */
  phases: boolean;
  traces: Record<TraceName, Trace>; trip: Trip; request: Result["request"]; byTime: boolean; length: number; cursor: Cursor; zoom: Zoom;
}) {
  const fuel = useMemo(() => fuelReadout(trip, request, byTime), [trip, request, byTime]);
  return <>{names.map(name => {
    const { title, unit, ticks: full, series, fits } = traces[name];
    const ticks = fits && zoom.zoomed ? fitTicks(series, zoom.view, full) : full;
    const margin = name === "gear" ? .25 : 0;
    return <Chart key={name} title={title} unit={unit} series={series} ticks={name === "signals" ? [] : ticks} range={[ticks[0] - margin, ticks.at(-1)! + margin]}
      length={length} cursor={cursor} zoom={zoom} {...(phases && name === "fuel" ? fuel : {})}>
      {name === "gear" && <ShiftMarkers shifts={trip.shifts} byTime={byTime} zoom={zoom} />}
      {name === "signals" && trip.signal_timeline && <SignalLanes timeline={trip.signal_timeline} zoom={zoom} />}
    </Chart>;
  })}</>;
}

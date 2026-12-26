import { number } from "../model";
import type { SignalResult, SignalSpread, Trip } from "../model";
import type { stretchTotals } from "./axis";
import { elapsed, lateness, volume } from "./format";

const kmPerLitre = (metres: number, litres: number) => litres > 1e-6 ? `${number(metres / 1000 / litres)} km/L` : "No fuel";

/** The numbers a run is for: how long the trip takes and what it burns. */
export function TripNumbers({ trip, result, spread }: { trip: Trip; result: Trip & Partial<SignalResult>; spread?: SignalSpread }) {
  const { summary, goal } = trip;
  const { expected } = result;
  return <>
    <div><dt>Travel time</dt><dd>{elapsed(summary.travel_time_s)}</dd>
      {goal && <dd className="key-note">{lateness(goal.difference_s)} for the {elapsed(goal.target_s)} target</dd>}
      {expected && <dd className="key-note">On average {elapsed(expected.travel_time_s)}{expected.goal && ` (${lateness(expected.goal.difference_s)})`}</dd>}
      {spread && <dd className="key-note">8 in 10 trips: {elapsed(spread.p10.travel_time_s)} – {elapsed(spread.p90.travel_time_s)}</dd>}</div>
    <div><dt>Fuel used</dt><dd>{volume(summary.fuel_l)}</dd>
      {expected && <dd className="key-note">On average {volume(expected.fuel_l)}</dd>}
      {spread && <dd className="key-note">8 in 10 trips: {volume(spread.p10.fuel_l)} – {volume(spread.p90.fuel_l)}</dd>}
      {result.fuel_stop && <dd className="key-note warning">
        More than the {number(result.fuel_stop.start_l)} L at the start: plan a fuel stop, which this trip leaves out.
      </dd>}</div>
    <div><dt>Fuel economy</dt><dd>{kmPerLitre(summary.distance_m, summary.fuel_l)}</dd>
      <dd className="key-note">{number(summary.fuel_l * 100000 / summary.distance_m, 2)} L/100 km</dd>
      <dd className="key-note">{number(summary.distance_m / summary.travel_time_s * 3.6)} km/h on average</dd></div>
  </>;
}

/** The same numbers for the part of the trip in view. */
export function SectionNumbers({ trip: { summary }, totals: { start, end, seconds, litres }, climb }: {
  trip: Trip; totals: ReturnType<typeof stretchTotals>;
  /** Height at the end over the start, in metres. */
  climb: number;
}) {
  const share = (part: number, whole: number) => `${number(100 * part / whole, 0)}% of the trip`;
  return <>
    <div><dt>Travel time</dt><dd>{elapsed(seconds)}</dd><dd className="key-note">{share(seconds, summary.travel_time_s)}</dd></div>
    <div><dt>Fuel used</dt><dd>{volume(litres)}</dd><dd className="key-note">{share(litres, summary.fuel_l)}</dd></div>
    <div><dt>Fuel economy</dt><dd>{kmPerLitre(end - start, litres)}</dd>
      {seconds > 0 && <dd className="key-note">{number((end - start) / seconds * 3.6)} km/h on average</dd>}</div>
    <div><dt>Height change</dt><dd>{climb > 0 && "+"}{number(climb, 0)} m</dd></div>
  </>;
}

const uses = [["Air", "aero_j", "#7ea6ff"], ["Rolling", "rolling_j", "#40d4b5"], ["Climbing", "grade_j", "#bb9cff"], ["Brakes", "brake_j", "#fbb36a"]] as const;

/** How the work of the engine was spent over the whole trip. */
export function EnergyBar({ energy }: { energy: Trip["summary"]["energy_j"] }) {
  const total = uses.reduce((sum, [, key]) => sum + Math.max(energy[key], 0), 0);
  const parts = uses.map(([label, key, color]) => ({ label, color, share: 100 * Math.max(energy[key], 0) / total })).filter(part => part.share >= .5);
  return <div className="energy">
    <dt>Where the energy went, whole trip</dt>
    <dd>
      <div className="energy-bar" aria-hidden="true">{parts.map(part => <i key={part.label} style={{ flexGrow: part.share, background: part.color }} />)}</div>
      <div className="energy-key">{parts.map(part => <span key={part.label}><i style={{ background: part.color }} />{part.label} {number(part.share, 0)}%</span>)}</div>
    </dd>
  </div>;
}

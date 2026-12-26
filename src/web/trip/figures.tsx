import { isPending, objectiveLabel } from "../model";
import type { Result, Run, SignalSpread, Trip } from "../model";
import type { View } from "../chart";
import { stretchTotals } from "../results/axis";
import { EnergyBar, SectionNumbers, TripNumbers } from "../results/numbers";
import { RunProgressBar } from "../results/progress";
import { valueAt } from "../route/edit";

/** Why a run has no numbers yet, or never will. */
export function RunStatus({ run, error, href }: { run?: Run; error: string; href: string }) {
  if (!run) return <p>Press <strong>Run</strong> to see the travel time, the fuel and the driving plan of this trip.</p>;
  if (error) return <div role="alert"><h3>Run {run.number} did not open</h3><p>{error}</p></div>;
  if (isPending(run.status)) return <div role="status">
    <h3><span className="spinner" />{run.status === "queued" ? "Simulation queued" : "Computing driving plan"} · {objectiveLabel[run.objective]}</h3>
    {run.status === "running" && <RunProgressBar progress={run.progress} />}
  </div>;
  if (run.status === "completed") return <p role="status">Loading saved result</p>;
  return <div>
    <h3>{run.status === "infeasible" ? "No feasible driving plan" : run.status === "interrupted" ? "Simulation interrupted" : "Simulation failed"}</h3>
    <p>{run.message}</p>
    <a href={`${href}/route`}>Export as JSON</a>
  </div>;
}

/** The numbers of the whole trip, or of the part in view. */
export function Figures({ trip, result, spread, view, zoomed, byTime, energy }: {
  trip: Trip; result: Result & Trip; spread?: SignalSpread; view: View; zoomed: boolean; byTime: boolean; energy: boolean;
}) {
  const { vehicle, effective_route: route } = result.request;
  const totals = zoomed ? stretchTotals(trip, vehicle.fuel.density_kg_l, view, byTime) : undefined;
  return <dl className="key-numbers">
    {totals ? <SectionNumbers trip={trip} totals={totals} climb={valueAt(route, "elevation_m", totals.end) - valueAt(route, "elevation_m", totals.start)} />
      : <TripNumbers trip={trip} result={result} spread={spread} />}
    {energy && <EnergyBar energy={trip.summary.energy_j} />}
  </dl>;
}

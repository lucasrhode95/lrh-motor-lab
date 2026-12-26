import { customized, setupSummary, simulationGroups } from "../advanced";
import { Balloon, Field } from "../inputs";
import type { Result, Run, Scenario, Settings, SignalSpread, Trip } from "../model";
import { scenarioHelp, scenarioLabels, scenarios } from "../results/format";
import { DrivingPlan } from "../results/plan";
import { Sampling } from "../results/sampling";
import type { SampledTrip } from "../results/sampling";

export function ScenarioPicker({ scenario, pick }: { scenario: Scenario; pick: (scenario: Scenario) => void }) {
  return <Field label="Signal outcome" help={scenarioHelp}><select value={scenario} onChange={event => pick(event.target.value as Scenario)}>
    {scenarios.map(key => <option key={key} value={key}>{scenarioLabels[key]}</option>)}
  </select></Field>;
}

/** Everything about a run that is rarely needed: its signal outcomes, every figure, and the exports. */
export function Details({ run, result, trip, sampled, spread, path, defaults, scenario, pick, drawn, draw }: {
  run: Run; result: Result & Trip; trip: Trip; sampled: Parameters<typeof DrivingPlan>[0]["sampled"]; spread?: SignalSpread; path: string; defaults: Settings;
  scenario: Scenario; pick: (scenario: Scenario) => void; drawn?: SampledTrip; draw: (trip: SampledTrip) => void;
}) {
  const { draft: { settings }, effective_route } = result.request;
  const custom = (["Driver", "Solver"] as const).filter(group => customized(settings, defaults, simulationGroups[group]));
  return <Balloon label="Run details and exports" trigger="Details" className="details-button">
    <div className="controls">
      <small>{[setupSummary(settings, effective_route), ...custom.map(group => `custom ${group.toLowerCase()} settings`)].join(" · ")}</small>
      {result.scenarios && <ScenarioPicker scenario={scenario} pick={pick} />}
      {result.signal_spread && scenario === "sampled" && <div className="actions">
        <Sampling path={path} bankSize={result.signal_spread.draws} firstSeed={settings.signal_seed} shown={drawn} open={draw} />
        {trip.signal_seed !== undefined && <small>Seed {trip.signal_seed}</small>}
      </div>}
      <DrivingPlan run={run} trip={result} selected={trip} sampled={sampled} spread={spread} href={`/api${path}`} />
    </div>
  </Balloon>;
}

import { RotateCcw } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Check, Field, IconButton, Numeric, Slider } from "./inputs";
import { goalLabel, number } from "./model";
import type { Route, Settings } from "./model";

export const simulationGroups = {
  Trip: ["fuel_weight", "sportiness", "avoid_pulse_and_glide", "start_speed_mps", "finish", "payload_kg", "initial_fuel_share", "cold_start_m"],
  Driver: ["launch_release_time_s", "launch_max_accel_mps2", "high_rpm_threshold", "lug_ceiling_fraction", "lug_load_threshold", "below_weight", "above_weight", "reference_weight", "reference_deadband"],
  "Road & weather": ["wet_grip_multiplier", "drying_time_hours"],
  "Traffic signals": ["event_visibility_m", "stop_deceleration_mps2", "traffic_light_cycle_s", "traffic_light_green_share", "traffic_light_wait_s", "stop_sign_wait_s"],
  Solver: ["step_min_m", "step_max_m", "interval_budget", "speed_step_mps", "signal_bucket_s", "signal_state_limit", "signal_draws"],
} as const satisfies Record<string, readonly (keyof Settings)[]>;

export function customized(settings: Settings, defaults: Settings, keys: readonly (keyof Settings)[]) {
  return keys.some(key => settings[key] !== undefined && settings[key] !== defaults[key]);
}

/** What the plan gives up in fuel for a minute, on the planner's scales of 14 m/s and 2.5 L/100 km. */
function goalMeaning(fuelWeight: number) {
  if (fuelWeight === 1) return "Only fuel counts. The trip takes as long as the speed targets allow.";
  if (fuelWeight === 0) return "Only time counts, whatever it burns.";
  const millilitres = 21 * (1 - fuelWeight) / fuelWeight;
  return `Worth burning ${number(millilitres, millilitres < 10 ? 1 : 0)} mL more to arrive a minute earlier.`;
}
/** The planner's limits for the gentlest and the sportiest driver, in percent. */
const styleMeaning = (sportiness: number) =>
  `Brakes with up to ${number(25 + 25 * sportiness, 0)}% of their force, and takes curves with up to ${number(25 + 20 * sportiness, 0)}% of the grip. More than that only when it pays.`;

/** The settings in a few words: the goal, the road and the engine. */
export const setupSummary = (settings: Settings, route: Route) => [
  goalLabel(settings.fuel_weight),
  route.road_condition_override ?? (route.points.some(point => point.road_condition === "wet" && (point.rain_age_hours ?? 0) < settings.drying_time_hours) ? "wet stretches" : "dry"),
  `${settings.cold_start_m === null ? "warm" : "cold"} engine`,
].join(" · ");

type Section = keyof typeof simulationGroups;
type NumericKey = { [K in keyof Settings]: Settings[K] extends number | null ? K : never }[keyof Settings];

export function Advanced({ settings, defaults, tankCapacity, automatic, update }: {
  settings: Settings; defaults: Settings; tankCapacity?: number; automatic: boolean; update: (settings: Settings) => void;
}) {
  const [section, setSection] = useState<Section>("Trip");
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => update({ ...settings, [key]: value });
  const changed = (key: keyof Settings) => customized(settings, defaults, [key]);
  const field = (key: keyof Settings, label: string, input: ReactNode) =>
    <div className="setting-row">
      {input}
      {changed(key) && <div className="setting-change">
        <span title="Custom value" aria-label="Custom value">●</span>
        <IconButton icon={RotateCcw} label={`Reset ${label}`} onClick={() => set(key, defaults[key])} />
      </div>}
    </div>;
  const numeric = (key: NumericKey, label: string, min: number, max: number, options: {
    help?: string; optional?: boolean; scale?: number; step?: number; disabled?: boolean;
  } = {}) => {
    const { scale = 1, help, optional, step, disabled } = options;
    const value = settings[key] ?? (settings[key] === null ? null : defaults[key]);
    return field(key, label, <Numeric label={label} help={help} min={min} max={max} step={step} dismiss={optional}
      value={value === null ? null : Math.round(value * scale * 1e8) / 1e8} disabled={disabled}
      change={next => { if (next !== null || optional) set(key, (next === null ? null : next / scale) as Settings[typeof key]); }} />);
  };
  const resetSolver = () => {
    const next = { ...settings };
    for (const key of simulationGroups.Solver) Object.assign(next, { [key]: defaults[key] });
    update(next);
  };
  return <div className="workspace advanced">
    <nav className="tabs simulation-tabs" aria-label="Simulation settings">
      {(Object.keys(simulationGroups) as Section[]).map(label =>
        <button type="button" key={label} aria-current={section === label ? "page" : undefined} onClick={() => setSection(label)}>
          {label}{customized(settings, defaults, simulationGroups[label]) && <span className="custom-dot" title="Custom settings"> ●</span>}
        </button>)}
    </nav>
    <section className="panel controls simulation-configuration" aria-label={section}>
      {section === "Trip" && <>
        <h3>How should it drive?</h3>
        {field("fuel_weight", "the goal", <Slider label="Economy or performance" low="Economy" high="Performance" value={1 - settings.fuel_weight} change={value => set("fuel_weight", Math.round((1 - value) * 100) / 100)}
          meaning={goalMeaning(settings.fuel_weight)} help="What the plan is for. Towards Economy it saves fuel and takes longer. Towards Performance it saves time and burns more. The speed targets count the same everywhere." />)}
        {field("sportiness", "the driving style", <Slider label="Gentle or sporty" low="Gentle" high="Sporty" value={settings.sportiness} change={value => set("sportiness", value)}
          meaning={styleMeaning(settings.sportiness)} help="How hard the plan may brake and lean on the tires in curves before it counts against it. It is about comfort, and not a limit." />)}
        {field("avoid_pulse_and_glide", "pulse and glide", <Check label="Avoid pulse and glide"
          help="Speeding up and then gliding, over and over, saves fuel, but nobody drives like that in traffic. On, the plan holds its speed on open road, and still glides towards lights, stops, curves and slower limits. Off, it may do whatever saves the most."
          checked={settings.avoid_pulse_and_glide} change={avoid => set("avoid_pulse_and_glide", avoid)} />)}
        <div className="form-grid">
          {numeric("start_speed_mps", "Starting speed (km/h)", 0, 288, { scale: 3.6, help: "Speed at the start of the route. 0 is a standing start in first gear. A higher value starts the trip already rolling." })}
          {field("finish", "Finish", <Field label="Finish" help="How the trip must end at the destination. Rolling: any speed, but at least the minimum speed target there. Finish at starting speed: at least the starting speed, so plans can't save fuel by slowing down before the line. Stopped: at a standstill."><select value={settings.finish} onChange={e => set("finish", e.target.value as Settings["finish"])}>
            <option value="rolling">Rolling finish</option><option value="start_speed">Finish at starting speed</option><option value="stop">Stopped finish</option>
          </select></Field>)}
          {numeric("payload_kg", "People and cargo (kg)", 0, 600, { help: "Everyone and everything on board besides the vehicle and its fuel, the driver included." })}
          {numeric("initial_fuel_share", "Starting fuel (% of the tank)", 1, 100, { optional: true, scale: 100, help: "How full the tank is at the start. The fuel adds mass, and the plan cannot burn more than this. Blank ignores fuel mass and the fuel limit." })}
        </div>
        {field("cold_start_m", "Cold engine", <Check label="Cold engine at the start"
          help="Adds the extra fuel a cold engine burns: about 13% when you set off at 20 °C, falling to nothing after 13 km. Colder air adds more. The numbers are averages of petrol cars. Leave it off to compare plans with a warm engine."
          checked={settings.cold_start_m !== null} change={cold => set("cold_start_m", cold ? 0 : null)} />)}
        {tankCapacity !== undefined && settings.initial_fuel_share !== null && <small>The trip starts with {number(settings.initial_fuel_share * tankCapacity)} L in the {number(tankCapacity)} L tank.</small>}
      </>}
      {section === "Driver" && <>
        <div className="form-grid">
          {!automatic && numeric("launch_release_time_s", "Minimum launch clutch release time (s)", 0.1, 10, { optional: true, step: 0.1, help: "From a standing start, the clutch slips for at least this long before it fully engages. Blank lets the solver pick the slip time." })}
          {numeric("launch_max_accel_mps2", "Comfortable launch acceleration (m/s²)", 0.1, 20, { optional: true, step: 0.1, help: "Highest acceleration at take-off, while the clutch or the torque converter slips. Blank sets no extra limit." })}
          {numeric("high_rpm_threshold", "High-RPM penalty starts at (% of redline)", 0, 100, { scale: 100, help: "Revving above this share of the redline counts against the plan, more the closer it gets to the redline. 85% of a 9,500 RPM redline starts at about 8,100 RPM." })}
          {!automatic && numeric("lug_ceiling_fraction", "Lugging zone top (% of idle-to-rated span)", 0, 100, { optional: true, scale: 100, help: "Lugging is opening the throttle wide at low RPM. This sets where low RPM ends: idle plus this share of the way from idle to peak-power RPM. The penalty is strongest at idle and fades to zero there. Blank uses 25% for a carburetor and 12.5% for injection; on the Haojue, 25% is about 3,350 RPM." })}
          {!automatic && numeric("lug_load_threshold", "Lugging penalty above throttle (%)", 0, 100, { scale: 100, help: "Lugging counts only above this throttle opening, from 0% closed to 100% full load. Gentle throttle at low RPM stays free." })}
        </div>
        <h3>Speed penalties</h3>
        <div className="form-grid">
          {numeric("below_weight", "Below minimum", 0, 10000, { disabled: !settings.use_speed_targets, help: "How strongly driving slower than the minimum speed target counts against the plan. The cost grows with the square of the shortfall and with the time spent there. 0 ignores the minimum." })}
          {numeric("above_weight", "Above maximum", 0, 10000, { disabled: !settings.use_speed_targets, help: "How strongly driving faster than the maximum speed target counts against the plan. The cost grows with the square of the excess and with the time spent there. 0 ignores the maximum." })}
          {numeric("reference_weight", "Deviation from average", 0, 10000, { disabled: !settings.use_speed_targets, help: "How strongly straying from the average speed target, beyond the tolerance, counts against the plan. Keep it low so the plan can still pulse and glide around the average. 0 ignores the average." })}
          {numeric("reference_deadband", "Average speed tolerance (±%)", 0, 100, { scale: 100, disabled: !settings.use_speed_targets,
            help: "Speeds this close to the average speed target cost nothing. At 50 km/h, 10% gives 45–55 km/h. The minimum and maximum still count." })}
        </div>
      </>}
      {section === "Road & weather" && <div className="form-grid">
        {numeric("wet_grip_multiplier", "Wet grip (% of dry)", 20, 100, { scale: 100, help: "Tire grip on a road that is still wet, as a share of dry grip. It lowers the braking and cornering limits. Set where the road is wet in Trip → Weather." })}
        {numeric("drying_time_hours", "Drying time (hours)", 0.1, 48, { help: "Hours after the rain stops until the road is dry again. Grip climbs in a straight line from the wet grip to full dry grip over this time." })}
      </div>}
      {section === "Traffic signals" && <div className="form-grid">
        {numeric("event_visibility_m", "Traffic signal visibility (m)", 20, 1000, { help: "How far before a traffic light the driver sees its colour. From there the plan reacts to what it shows: keep going, coast or brake. Longer distances let the plan adapt earlier but take longer to solve." })}
        {numeric("stop_deceleration_mps2", "Comfortable braking at amber (m/s²)", 0.1, 10, { help: "Braking the driver accepts when a light turns amber. If the vehicle can stop before the line at this rate, it stops. If not, it goes on only if it can cross before red. 3 m/s² is firm but calm." })}
        {numeric("traffic_light_cycle_s", "Signal cycle (s)", 30, 300, { help: "Default cycle of a traffic light (green + amber + red), for lights that set none." })}
        {numeric("traffic_light_green_share", "Signal green share (%)", 1, 99, { scale: 100, help: "Default share of the cycle that is green, for lights that set none. Red is what is left after green and amber." })}
        {numeric("traffic_light_wait_s", "Fixed closed signal wait (s)", 0, 600, { help: "Seconds stopped at a light set to Always closed, or a red light in the simpler model, when the light sets no wait and no cycle. With a cycle, the wait is half of the time that is not green." })}
        {numeric("stop_sign_wait_s", "Stop sign wait (s)", 0, 600, { help: "Default seconds stopped at a stop sign, for signs that set none." })}
      </div>}
      {section === "Solver" && <>
        <p className="muted">Finer grids and more signal states can improve resolution and increase solve time. Events and speed-limit changes move to the nearest multiple of the minimum distance step.</p>
        <button type="button" className="solver-reset" onClick={resetSolver} disabled={!customized(settings, defaults, simulationGroups.Solver)}>Reset to defaults</button>
        <div className="form-grid">
          {numeric("step_min_m", "Minimum distance step (m)", 0.5, Math.min(50, settings.step_max_m), { step: 0.5, help: "The solver splits the route into intervals and picks speed, gear and clutch for each one. Every interval boundary is a multiple of this step; events and speed-limit changes move to the nearest one. Shorter is more precise and slower to solve." })}
          {numeric("step_max_m", "Maximum distance step (m)", Math.max(2, settings.step_min_m), 250, { step: 0.5, help: "The longest interval, used on long steady stretches. Longer solves faster but can miss short speed changes." })}
          {numeric("interval_budget", "Interval budget", 20, 20000, { step: 1, optional: true, help: "Most intervals the route may be split into. The solver spreads them along the route: shorter where speed changes quickly, longer where it is steady, always between the minimum and maximum step. More intervals give a finer plan and a longer solve. Blank uses about one interval per 25 m, fewer when the solver would run out of room." })}
          {numeric("speed_step_mps", "Speed step (km/h)", 0.36, 18, { scale: 3.6, help: "Gap between the speeds the solver tries at each interval boundary. 1.8 km/h tries 0, 1.8, 3.6 km/h and so on. The solver then tries steps of 0.23 km/h near the best plan (0.45 km/h with traffic lights), so this mostly decides how widely it looks at first. Smaller is slower to solve." })}
          {numeric("signal_bucket_s", "Signal time bucket (s)", 0.25, 5, { help: "Time step of the traffic-light clock. The solver tracks how much of the current green, amber or red is left in steps of this size. Smaller is more precise and slower to solve." })}
          {numeric("signal_state_limit", "Maximum joint signal states", 16, 8192, { step: 1, help: "Cap on the light combinations the solver tracks when several lights are in sight at once: each light's colour and time left, combined. Past the cap, farther lights use the simpler green-or-red model. Higher handles busy streets better and solves slower." })}
          {numeric("signal_draws", "Default sampled trips", 100, 5000, { step: 1, help: "After solving, the plan is replayed on this many simulated trips, each with random light timings. They give the fuel and time spread (P10–P90) and the sample trips. More trips give a steadier spread and take longer." })}
        </div>
      </>}
    </section>
  </div>;
}

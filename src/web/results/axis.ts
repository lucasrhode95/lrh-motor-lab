import type { Series, View } from "../chart";
import type { Sample, Trip } from "../model";

/** Converts a position between the distance and time axes along the plan. */
export function convert(samples: Pick<Sample, "distance_m" | "time_s" | "speed_mps">[], position: number, toTime: boolean) {
  const from = (s: typeof samples[number]) => toTime ? s.distance_m : s.time_s;
  const to = (s: typeof samples[number]) => toTime ? s.time_s : s.distance_m;
  let low = 0, high = samples.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (from(samples[middle]) < position) low = middle + 1;
    else high = middle;
  }
  const index = low;
  if (index === 0) return to(samples[0]);
  if (index === samples.length) return to(samples.at(-1)!);
  const [a, b] = [samples[index - 1], samples[index]];
  const share = from(b) === from(a) ? 0 : (position - from(a)) / (from(b) - from(a));
  if (!toTime && a.speed_mps + b.speed_mps > 0) {
    const distanceShare = share * (2 * a.speed_mps + share * (b.speed_mps - a.speed_mps)) / (a.speed_mps + b.speed_mps);
    return a.distance_m + distanceShare * (b.distance_m - a.distance_m);
  }
  return to(a) + share * (to(b) - to(a));
}

/** Steps that make round ticks, times a power of ten. */
const roundSteps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10];

/** Three evenly spaced round ticks covering the values visible in a zoomed view. */
export function fitTicks(series: Series[], [start, end]: View, fallback: number[]) {
  let low = Infinity;
  let high = -Infinity;
  for (const line of series) line.values.forEach(([x, y], i, values) => {
    if (!Number.isFinite(y)) return;
    // Include the neighbours just outside the view so edge segments stay inside the plot.
    if (x >= start && x <= end || values[i + 1]?.[0] > start && x < start || values[i - 1]?.[0] < end && x > end) {
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
  });
  if (!Number.isFinite(low)) return fallback;
  const spread = Math.max(high - low, Math.abs(high) * 0.02, 0.4);
  const magnitude = 10 ** Math.floor(Math.log10(spread / 2));
  for (const factor of [...roundSteps, 20]) {
    const step = factor * magnitude;
    const first = Math.floor(low / step) * step;
    if (first + 2 * step >= high - 1e-6 * spread) return [first, first + step, first + 2 * step];
  }
  return fallback;
}

/** Ticks from zero to a round number above `max`. */
export function yTicks(max: number) {
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, max) / 2));
  const step = (roundSteps.find(factor => 2 * magnitude * factor >= max) ?? 10) * magnitude;
  return [0, step, step * 2];
}

/** What a stretch of the trip took. `view` is in seconds when `byTime`, else in metres. */
export function stretchTotals({ telemetry }: Trip, density: number, view: View, byTime: boolean) {
  const [from, to] = view.map(position => byTime ? position : convert(telemetry, position, true));
  const fuelAt = (time: number) => {
    const next = telemetry.findIndex(sample => sample.time_s > time);
    if (next < 0) return telemetry.at(-1)!.fuel_kg;
    const [a, b] = [telemetry[next - 1], telemetry[next]];
    return a.fuel_kg + (b.fuel_kg - a.fuel_kg) * (time - a.time_s) / (b.time_s - a.time_s);
  };
  const [start, end] = byTime ? view.map(position => convert(telemetry, position, false)) : view;
  return { start, end, seconds: to - from, litres: (fuelAt(to) - fuelAt(from)) / density };
}

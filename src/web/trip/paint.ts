import { seriesAt } from "../chart";
import type { Series } from "../chart";
import { bounds } from "../model";

/** From low to high. Readable on the light map with a dark edge around the line. */
export const paintColors = ["#3f6699", "#5b9bd0", "#a9c9bd", "#f3b65f", "#ff7d4d"];

/** How the route line is coloured on the map. */
export type Paint = {
  title: string; unit: string; low: number; high: number;
  /** Some of the route is above `high`, which leaves out short spikes. */
  capped: boolean;
  /** Start and end distance, and the index of its colour. */
  stretches: [number, number, number][];
};

/** Colour a route by the value of a line drawn against distance. Undefined when the line is empty. */
export function paintRoute(title: string, unit: string, line: Series, length: number): Paint | undefined {
  const count = Math.round(bounds(length / 25, 100, 3000));
  const step = length / count;
  const values = Array.from({ length: count }, (_, i) => seriesAt(line, (i + .5) * step));
  const sorted = values.filter(value => value !== undefined).sort((a, b) => a - b);
  if (!sorted.length) return undefined;
  const low = sorted[0];
  const high = sorted[Math.floor(.95 * (sorted.length - 1))];
  const stretches: Paint["stretches"] = [];
  values.forEach((value, i) => {
    if (value === undefined) return;
    const color = Math.floor(bounds((value - low) / (high - low || 1), 0, .999) * paintColors.length);
    const last = stretches.at(-1);
    if (last && last[2] === color && last[1] === i * step) last[1] = (i + 1) * step;
    else stretches.push([i * step, (i + 1) * step, color]);
  });
  return { title, unit, low, high, capped: sorted.at(-1)! > high * 1.02, stretches };
}

import { number } from "../model";
import type { Track } from "../model";
import { paintColors } from "./paint";
import type { Paint } from "./paint";

/** What the colours of the route line mean. */
export function PaintKey({ paint }: { paint: Paint }) {
  const digits = paint.high - paint.low < 10 ? 1 : 0;
  return <div className="paint-key">
    <span>{paint.title}</span><small>{number(paint.low, digits)}</small>
    <span className="paint-scale" aria-hidden="true">{paintColors.map(color => <i key={color} style={{ background: color }} />)}</span>
    <small>{number(paint.high, digits)}{paint.capped && "+"} {paint.unit}</small>
  </div>;
}

/** The whole route in small, with the part on the map marked. */
export function Locator({ track, view: [start, end] }: { track: Track; view: [number, number] }) {
  const shrink = Math.cos(track[0][1] * Math.PI / 180);
  // A few hundred points are plenty at this size.
  const step = Math.ceil(track.length / 400);
  const points = track.filter((_, i) => i % step === 0 || i === track.length - 1).map(([at, lat, lng]) => ({ at, x: lng * shrink, y: -lat }));
  const [xs, ys] = [points.map(point => point.x), points.map(point => point.y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const scale = 100 / Math.max(Math.max(...xs) - left, Math.max(...ys) - top);
  const path = (part: typeof points) => part.map(({ x, y }) => `${((x - left) * scale).toFixed(1)},${((y - top) * scale).toFixed(1)}`).join(" ");
  // One point past each end, so that a short part still shows.
  const first = points.findLastIndex(point => point.at <= start), last = points.findIndex(point => point.at >= end);
  return <svg className="locator" viewBox="-8 -8 116 116" role="img" aria-label="The whole route, with the part in view marked">
    <polyline points={path(points)} />
    <polyline className="in-view" points={path(points.slice(first, last < 0 ? undefined : last + 1))} />
  </svg>;
}

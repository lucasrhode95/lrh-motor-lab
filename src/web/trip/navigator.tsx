import { useCursorPosition, ZoomBar } from "../chart";
import type { Cursor, Zoom } from "../chart";
import { number } from "../model";
import type { RouteEvent } from "../model";
import { elapsed } from "../results/format";
import { isLight } from "../route/waves";

/** Where the cursor is, and the whole route with its hills, lights and signs behind the part in view. */
export function Navigator({ zoom, cursor, timed, toDistance, toTime, altitude, events }: {
  zoom: Zoom; cursor: Cursor;
  /** The axis is in seconds, not in metres. */
  timed: boolean;
  toDistance: (position: number) => number;
  /** Seconds at an axis position. Missing without a run. */
  toTime?: (position: number) => number;
  /** Position on the axis and height. */
  altitude: [number, number][]; events: { position: number; event: RouteEvent }[];
}) {
  const position = useCursorPosition(cursor);
  const heights = altitude.map(([, height]) => height);
  const low = Math.min(...heights), high = Math.max(...heights);
  const x = (at: number) => 1000 * at / zoom.length;
  const hills = altitude.map(([at, height]) => `L${x(at)} ${90 - 70 * (height - low) / (high - low || 1)}`).join("");
  const edge = (at: number) => timed ? elapsed(at) : `${number(at / 1000, 2)} km`;
  return <div className="navigator">
    <div className="navigator-place">{position !== null && <>
      <strong>{number(toDistance(position) / 1000, 2)} km</strong>
      {toTime && <small>after {elapsed(toTime(position))}</small>}
    </>}</div>
    <div className="axis"><span>{edge(zoom.view[0])}</span><span>{edge(zoom.view[1])}</span></div>
    <ZoomBar zoom={zoom}>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        <path className="hills" d={`M0 100${hills}L1000 100Z`} />
        {events.map(({ position, event }, index) => <path key={index} className={isLight(event) ? "light-tick" : "sign-tick"} d={`M${x(position)} 0V100`} />)}
      </svg>
    </ZoomBar>
  </div>;
}

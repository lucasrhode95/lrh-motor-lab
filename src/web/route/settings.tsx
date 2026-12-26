import { ArrowLeftRight, Ellipsis, FileDown, FileUp } from "lucide-react";
import { useRef } from "react";
import { Balloon, Notice, Numeric } from "../inputs";
import { api, downloadRoute } from "../model";
import type { Route } from "../model";
import { reversedRoute, routeError } from "./edit";
import { rounded } from "./fields";

/** Buttons that change the whole route, over the map. `replace` returns whether the new route was kept. */
export function RouteActions({ route, openMap, replace, report }: {
  route: Route; openMap: () => void; replace: (route: Route) => boolean; report: (issue: string) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const shown = useRef(route);
  shown.current = route;
  async function importRoute(file: File) {
    const previous = route;
    try {
      if (file.size > 20_000_000) throw new Error("Route JSON must be smaller than 20 MB.");
      const content = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
      const next = await api<Route>("/routes/validate", "POST", content);
      if (shown.current !== previous) throw new Error("The route changed during import. Import the file again to replace it.");
      if (window.confirm("Replace the current draft route with this file? Saved runs will keep their original route.")) replace(next);
    } catch (problem) { report((problem as Error).message); }
  }
  return <div className="map-tools">
    {!!route.track?.length && <button type="button" onClick={openMap}>Change route</button>}
    <Balloon label="Route actions" trigger={<Ellipsis aria-hidden="true" />} className="icon-button" dismissOnAction>
      <div className="balloon-actions">
        <button type="button" onClick={() => replace(reversedRoute(route))}><ArrowLeftRight aria-hidden="true" />Reverse route direction</button>
        <button type="button" onClick={() => fileInput.current?.click()}><FileUp aria-hidden="true" />Import from JSON</button>
        <button type="button" onClick={() => downloadRoute(route)}><FileDown aria-hidden="true" />Export as JSON</button>
      </div>
    </Balloon>
    <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={event => {
      const file = event.target.files?.[0]; event.target.value = ""; if (file) void importRoute(file);
    }} />
  </div>;
}

/** The length and arrival target of the whole route. */
export function RouteSettings({ route, change, report }: {
  route: Route; change: (route: Route) => boolean; report: (issue: string) => void;
}) {
  const mapped = !!route.track?.length;
  function setLength(length: number) {
    if (length === route.length_m) return;
    if (route.points.some(point => point.distance_m !== route.length_m && point.distance_m >= length)) {
      report("Move or delete custom points at or beyond the new endpoint before shortening the route.");
      return;
    }
    const next = { ...route, length_m: length, points: route.points.map(point => point.distance_m === route.length_m ? { ...point, distance_m: length } : point) };
    const issue = routeError(next);
    report(issue);
    if (!issue) change(next);
  }
  return <div className="route-settings">
    <Numeric label="Route length (km)" help={mapped ? "The distance follows the mapped road path." : "Total distance along the route. Editing this value moves the endpoint."}
      value={rounded(route.length_m / 1000)} min={1} max={1000} disabled={mapped}
      change={value => { if (value !== null) setLength(rounded(value * 1000)); }} />
    <Numeric label="Arrival target (min)"
      help="Optional. Arriving later than this counts against the plan, whatever its goal. Leave blank to let the goal decide."
      value={route.time_goal_s == null ? null : route.time_goal_s / 60} min={0.001} max={1440}
      dismiss change={value => { change({ ...route, time_goal_s: value === null ? null : value * 60 }); }} />
  </div>;
}

const missingData = {
  unavailable: ["Traffic controls and speed limits unavailable", "OpenStreetMap could not be reached at import."],
  cached: ["Traffic controls and speed limits from a previous lookup", "OpenStreetMap could not be reached at import, so a saved lookup for this route was used."],
};

/** Warns that the lights and speed limits of a route are missing or old. */
export function MissingData({ route, openMap }: { route: Route; openMap: () => void }) {
  const missing = missingData[route.osm_data_status as keyof typeof missingData];
  return missing && <Notice title={missing[0]} action={<button type="button" onClick={openMap}>Rebuild from map</button>}>
    <small>{missing[1]}</small>
  </Notice>;
}

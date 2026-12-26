import { CircleDot, CloudSun, createLucideIcon, Fuel, LayoutDashboard, ShipWheel } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Field } from "../model";
import type { TraceName } from "../results/traces";
import { roadGroups, weatherGroups } from "../route/fields";
import type { Group } from "../route/fields";

const TrafficLight = createLucideIcon("traffic-light", [
  ["rect", { x: "7", y: "2", width: "10", height: "20", rx: "3", key: "box" }],
  ...[7, 12, 17].map((y): ["path", { d: string; key: string }] => ["path", { d: `M12 ${y}h.01`, key: `lamp${y}` }]),
]);

const Road = createLucideIcon("road", ["M8 3 4 21", "m16 3 4 18", "M12 4v3", "M12 11v3", "M12 18v3"].map((d): ["path", { d: string; key: string }] => ["path", { d, key: d }]));

type Subject = {
  icon: LucideIcon;
  /** The run's graphs on the distance axis, and others for the time axis. */
  graphs: TraceName[]; timeGraphs?: TraceName[];
  /** Charts of the road itself, edited in place. They have no time axis. */
  groups?: Group[];
  /** Colours the route on the map: the first line of a graph, or a field of the road. */
  paint: { graph: TraceName } | { field: Field; title: string; unit: string };
};

/** What the page can be about. Each one shows about three charts, so that nothing scrolls. */
const table = {
  Overview: { icon: LayoutDashboard, graphs: ["speed", "fuel", "altitude"], paint: { graph: "speed" } },
  Fuel: { icon: Fuel, graphs: ["consumption", "fuel", "speed"], paint: { graph: "consumption" } },
  Driving: { icon: ShipWheel, graphs: ["gear", "rpm", "controls"], paint: { graph: "gear" } },
  // On the distance axis, below the charts that edit the lights and signs.
  Lights: { icon: TrafficLight, graphs: ["speed"], timeGraphs: ["signals", "speed"], paint: { graph: "speed" } },
  Grip: { icon: CircleDot, graphs: ["grip", "lateral", "curvature"], paint: { graph: "grip" } },
  Road: { icon: Road, graphs: [], groups: roadGroups, paint: { field: "max_speed_mps", title: "Speed limit", unit: "km/h" } },
  Weather: { icon: CloudSun, graphs: [], groups: weatherGroups, paint: { field: "headwind_mps", title: "Headwind", unit: "km/h" } },
} satisfies Record<string, Subject>;
export type SubjectName = keyof typeof table;
export const subjects: Record<SubjectName, Subject> = table;
export const subjectNames = Object.keys(table) as SubjectName[];

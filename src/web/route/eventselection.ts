import { useState } from "react";
import type { Route, RouteEvent } from "../model";
import type { EditedEvent } from "./eventform";
import type { Anchor } from "./pointer";
import { isLight } from "./waves";

export type EventSelection = ReturnType<typeof useEventSelection>;

/**
 * The selected events and the one open in the form, shared by the map and the charts.
 * The selection holds the events and not their places in the list: places shift with
 * every edit, while an event that was changed or removed just drops out. It is all
 * lights or all signs, never both.
 */
export function useEventSelection(route: Route) {
  const [selected, setSelected] = useState<ReadonlySet<RouteEvent>>(new Set());
  const [editing, setEditing] = useState<EditedEvent | null>(null);

  /**
   * Select these events, on top of the others or in their place. Of a mix, adding takes the
   * kind already selected and a new selection takes the lights.
   */
  function choose(events: RouteEvent[], add: boolean) {
    setEditing(null);
    setSelected(previous => {
      const kept = add ? route.events.filter(item => previous.has(item)) : [];
      if (!events.length) return new Set(kept);
      const more = kept.length ? events.filter(item => isLight(item) === isLight(kept[0])) : [];
      if (more.length) return new Set([...kept, ...more]);
      const lights = events.filter(isLight);
      return new Set(lights.length ? lights : events);
    });
  }
  return {
    selected, editing, setEditing, choose,
    clear: () => choose([], false),
    /** Add an event to the selection, or take it out. */
    toggle: (item: RouteEvent) => {
      if (selected.has(item)) choose([...selected].filter(other => other !== item), false);
      else choose([item], true);
    },
    /** Open an event in the form as the only selected one. `index` is null for a new event. */
    open: (index: number | null, form: RouteEvent, anchor: Anchor) => {
      const speed = route.waves?.find(wave => wave.name === form.wave)?.speed_mps ?? 50 / 3.6;
      choose(index === null ? [] : [form], false);
      setEditing({ index, form, anchor, waveSpeed: Math.round(speed * 3.6), issue: "" });
    },
    /** Keep a moved event selected. */
    replace: (old: RouteEvent, item: RouteEvent) =>
      setSelected(previous => previous.has(old) ? new Set([...previous].map(other => other === old ? item : other)) : previous),
  };
}

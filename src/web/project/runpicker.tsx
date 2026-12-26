import { ChevronDown } from "lucide-react";
import { SearchPicker } from "../inputs";
import { goalLabel } from "../model";
import type { Run } from "../model";

/** Opens a saved run, or the draft. */
export function RunPicker({ runs, run, pick }: { runs: Run[]; run?: Run; pick: (run?: Run) => void }) {
  const date = (item: Run) => new Date(item.created_at).toLocaleString();
  return <SearchPicker className="run-picker" searchLabel="Find a run" placeholder="Number, goal, date, or status"
    summary={<>{run ? `Run ${run.number} · ${goalLabel(run.fuel_weight)}` : "Draft"}<ChevronDown aria-hidden="true" className="caret" /></>}>
    {(query, close) => {
      const choose = (item?: Run) => { pick(item); close(); };
      const results = runs.filter(item => {
        const text = `run ${item.number} ${goalLabel(item.fuel_weight)} ${item.status} ${date(item)} ${item.created_at}`.toLowerCase();
        return query.toLowerCase().trim().split(/\s+/).every(token => text.includes(token));
      });
      return <>
        <button className="draft-choice" onClick={() => choose()}>Draft</button>
        <ul>{results.map(item => <li key={item.id}><button onClick={() => choose(item)} aria-current={item.id === run?.id ? "true" : undefined}>
          <span>Run {item.number} · {goalLabel(item.fuel_weight)}<small>{date(item)}</small></span>
          <span className={`status ${item.status}`}>{item.status}</span>
        </button></li>)}</ul>
        {!results.length && <small>{runs.length ? "No matching runs" : "No saved runs"}</small>}
      </>;
    }}
  </SearchPicker>;
}

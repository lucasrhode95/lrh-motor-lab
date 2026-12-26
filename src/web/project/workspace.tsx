import { Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import { Advanced, setupSummary } from "../advanced";
import { MapPage } from "../map/page";
import { api, isPending, projectPath, runPath } from "../model";
import type { Draft, Profile, ProjectDetail, Result, Route, Run, RunInfo, Settings } from "../model";
import { TripPage } from "../trip/page";
import type { Shown } from "../trip/page";
import type { SubjectName } from "../trip/subjects";
import { Vehicles } from "../vehicle/page";
import { useAutosave } from "./autosave";
import { Layout } from "./layout";
import type { Tab } from "./layout";
import type { Location, Navigate, Unsaved } from "./navigation";
import { RunPicker } from "./runpicker";

/** Whether the graphs of one route still line up with another: same length and same track. */
function sameRoad(a: Route, b: Route) {
  const ends = ({ length_m, track }: Route) => JSON.stringify([length_m, track?.length, track?.[0], track?.at(-1)]);
  return ends(a) === ends(b);
}

export function Workspace({ location, navigate, unsavedRef }: {
  location: Location & { project: string }; navigate: Navigate; unsavedRef: MutableRefObject<Unsaved>;
}) {
  const { project: id, run: runId } = location;
  const draftUrl = `${projectPath(id)}?view=draft`;
  const [tab, setTab] = useState<Tab>("Trip");
  const [chosenSubject, setSubject] = useState<SubjectName>();
  const [detail, setDetail] = useState<ProjectDetail>();
  const [draft, setDraft] = useState<Draft>();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [defaults, setDefaults] = useState<Settings>();
  const [runInfo, setRunInfo] = useState<RunInfo>();
  const [savedResult, setSavedResult] = useState<{ run: string; result: Result }>();
  const [error, setError] = useState("");
  const [runError, setRunError] = useState("");
  const [busy, setBusy] = useState(false);
  const [vehicleDirty, setVehicleDirty] = useState(false);
  // Counts the views opened by the user. Editing a run turns it into the draft in
  // place, so the page keeps what is selected and the count stays the same.
  const [view, setView] = useState(0);
  const forking = useRef(false);
  const pendingDraft = draft !== detail?.draft;
  const { issue: draftIssue, saving } = useAutosave(projectPath(id), pendingDraft ? draft : undefined, busy,
    saved => setDetail(previous => previous && { ...previous, draft: saved }));
  unsavedRef.current.draft = pendingDraft;
  unsavedRef.current.draftRejected = !!draftIssue;
  unsavedRef.current.vehicle = vehicleDirty;
  const current = runInfo?.status.id === runId ? runInfo : undefined;
  const run = current?.status ?? detail?.runs.find(item => item.id === runId);
  // A run that can't be opened leaves the draft in the editors.
  const displayed = runId ? current?.request.draft ?? (runError ? draft : undefined) : draft;
  // While a run loads, the settings before it stay on screen.
  const lastDisplayed = useRef<Draft>(undefined);
  if (displayed) lastDisplayed.current = displayed;
  const onScreen = displayed ?? lastDisplayed.current;
  const activeProfile = profiles.find(profile => profile.id === displayed?.vehicle_id);
  const activeRun = detail?.runs.some(item => isPending(item.status)) ?? false;
  const runVehicle = current?.request.vehicle;
  // Show the vehicle as it was only when its profile has changed since.
  const snapshot = runVehicle && JSON.stringify(runVehicle) !== JSON.stringify(activeProfile?.vehicle) ? runVehicle : undefined;

  /** The result to show. A draft or a running simulation keeps the last one opened, if it is of the same road. */
  function shownResult(): Shown | undefined {
    const from = detail?.runs.find(item => item.id === savedResult?.run);
    if (!from || !savedResult) return undefined;
    const { run: of, result } = savedResult;
    if (of === runId) return { run: from, result, stale: false };
    const waiting = !runId || run && (isPending(run.status) || run.status === "completed") && !runError;
    if (!waiting || !onScreen || !sameRoad(result.request.draft.route, onScreen.route)) return undefined;
    return { run: from, result, stale: !!runId || !(detail!.draft_was_run && detail!.runs[0].id === of) };
  }

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api<ProjectDetail>(projectPath(id), "GET", undefined, controller.signal),
      api<Profile[]>("/vehicles", "GET", undefined, controller.signal),
      api<Settings>("/settings/defaults", "GET", undefined, controller.signal),
    ]).then(([loaded, vehicles, settings]) => { setDetail(loaded); setDraft(loaded.draft); setProfiles(vehicles); setDefaults(settings); })
      .catch(problem => { if (!controller.signal.aborted) setError(problem.message); });
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    if (detail?.runs.length && !runId && !location.draft) navigate(runPath(id, detail.runs[0].id), true);
  }, [detail, id, runId, location.draft, navigate]);

  useEffect(() => {
    if (!runId) return;
    const controller = new AbortController();
    let timeout: number | undefined;
    setRunError("");
    const path = runPath(id, runId);
    async function poll() {
      try {
        const response = await api<RunInfo>(path, "GET", undefined, controller.signal);
        if (controller.signal.aborted) return;
        setRunInfo(previous => previous?.status.id === response.status.id
          ? { ...previous, status: response.status } : response);
        setDetail(previous => previous ? { ...previous, runs: previous.runs.map(item => item.id === runId ? response.status : item) } : previous);
        if (isPending(response.status.status)) timeout = window.setTimeout(poll, 600);
        else if (response.status.status === "completed" || response.status.status === "infeasible") {
          const data = await api<Result>(`${path}/result`, "GET", undefined, controller.signal);
          if (!controller.signal.aborted) setSavedResult({ run: response.status.id, result: data });
        }
      } catch (problem) {
        if (!controller.signal.aborted) setRunError((problem as Error).message);
      }
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timeout); };
  }, [id, runId]);

  useEffect(() => {
    setVehicleDirty(false);
    if (forking.current) forking.current = false;
    else setView(previous => previous + 1);
  }, [runId]);

  useEffect(() => { if (location.map) { setTab("Trip"); setSubject("Road"); } }, [location.map]);

  useEffect(() => {
    if (!activeRun || isPending(run?.status ?? "completed")) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      api<ProjectDetail>(projectPath(id), "GET", undefined, controller.signal)
        .then(next => { if (!controller.signal.aborted) setDetail(previous => previous && { ...previous, runs: next.runs }); })
        .catch(() => { /* The selected run shows network errors when opened. */ });
    }, 1200);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [id, activeRun, run?.status]);

  function permitVehicleLeave() {
    if (vehicleDirty && !window.confirm("Discard unsaved vehicle profile changes?")) return false;
    setVehicleDirty(false);
    return true;
  }

  function selectTab(next: Tab) {
    if (next === tab || busy) return;
    if (tab === "Vehicle" && !permitVehicleLeave()) return;
    setError(""); setTab(next);
  }

  function pick(item?: Run) {
    if (busy || !permitVehicleLeave()) return;
    setError("");
    navigate(item ? runPath(id, item.id) : draftUrl);
  }

  const mayReplaceDraft = () => !current || detail!.draft_was_run ||
    window.confirm(`The draft has changes you haven't run. Replace it with the settings of run ${current.status.number}?`);

  /** The profile id that holds a run's exact vehicle, even if its profile changed since. */
  async function runVehicleId(run: string) {
    const record = await api<Profile>(`${runPath(id, run)}/vehicle`, "POST");
    setProfiles(previous => [...previous.filter(item => item.id !== record.id), record]);
    return record.id;
  }

  /**
   * Every edit goes to the draft. Editing a run makes a new draft from it first.
   * Returns whether the edit was kept.
   */
  function edit(next: Draft, { newVehicle = false, url = draftUrl } = {}) {
    if (runId) {
      if (busy || !mayReplaceDraft()) return false;
      forking.current = true;
      navigate(url);
      if (current && !newVehicle) {
        setBusy(true);
        runVehicleId(runId)
          .then(vehicle_id => setDraft(previous => previous && { ...previous, vehicle_id }))
          .catch(problem => setError((problem as Error).message))
          .finally(() => setBusy(false));
      }
    }
    setError(""); setDraft(next);
    setDetail(previous => previous && { ...previous, draft_was_run: next === displayed && (!!current || previous.draft_was_run) });
    return true;
  }

  const chooseVehicle = (vehicle_id: string) => { if (displayed) edit({ ...displayed, vehicle_id }, { newVehicle: true }); };

  /** Run what is on screen: the draft, or the open run's settings again. */
  async function submit() {
    if (!displayed || busy || activeRun) return;
    if (vehicleDirty) {
      setTab("Vehicle"); setError("Save or discard the vehicle changes, then run.");
      return;
    }
    if (!mayReplaceDraft()) return;
    setBusy(true); setError("");
    try {
      const next = current ? { ...displayed, vehicle_id: await runVehicleId(current.status.id) } : displayed;
      await saving.current;
      const status = await api<Run>(`${projectPath(id)}/runs`, "POST", next);
      setDraft(next);
      setDetail(previous => previous && { ...previous, draft: next, draft_was_run: true, runs: [status, ...previous.runs] });
      setTab("Trip");
      navigate(runPath(id, status.id));
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }

  if (detail && draft && location.map) return <Layout navigate={navigate} project={detail.project}>
    <MapPage track={draft.route.track} waypoints={draft.route.waypoints}
      minSpeedFraction={draft.route.min_speed_fraction} usualSpeedFraction={draft.route.usual_speed_fraction}
      building={pending => { unsavedRef.current.map = pending; }}
      leave={() => navigate(draftUrl)}
      imported={route => {
        if (!window.confirm("Replace the current draft route with the route from the map?")) return;
        edit({ ...draft, route });
        unsavedRef.current.map = false;
        navigate(draftUrl);
      }} />
  </Layout>;
  if (!detail) return <Layout navigate={navigate}><main className="landing"><p role={error ? "alert" : "status"} className={error ? "error" : undefined}>{error || "Loading project…"}</p></main></Layout>;
  const state = runId ? { key: "readonly", label: "Saved run", help: "Edit anything to start a new draft from this run." }
    : draftIssue ? { key: "unsaved", label: "Not saved", help: draftIssue }
    : { key: "saved", label: pendingDraft ? "Saving…" : "Saved", help: "The draft saves itself." };
  return <Layout navigate={navigate} tab={tab} setTab={selectTab} project={detail.project} names={onScreen && {
    Vehicle: (snapshot ?? activeProfile?.vehicle)?.name, Simulation: setupSummary(onScreen.settings, onScreen.route),
  }} action={<>
    <span className={`draft-state ${state.key}`} title={state.help}>{state.label}</span>
    <RunPicker runs={detail.runs} run={run} pick={pick} />
    <button className="primary run-button" aria-label="Run simulation" title={activeRun ? "A simulation is already running" : undefined}
      onClick={() => void submit()} disabled={!displayed || busy || activeRun}>
      <Play aria-hidden="true" fill="currentColor" /><span>Run<span className="wide-only"> simulation</span></span>
    </button>
  </>}>
    {error && <p className="error top-error" role="alert">{error}</p>}
    {!runId && draftIssue && <p className="error top-error" role="alert">The draft is not saved. {draftIssue}</p>}
    <main className="project-main" aria-busy={busy} inert={!displayed}>
      {!onScreen && <p className={runError ? "error top-error" : "top-error"} role={runError ? "alert" : "status"}>{runError || "Loading run…"}</p>}
      {tab === "Trip" && onScreen && defaults && <TripPage project={detail.project.id} run={run} runError={runError} shown={shownResult()} draft={onScreen}
        opened={view} defaults={defaults} subject={chosenSubject ?? (detail.runs.length ? "Overview" : "Road")} show={setSubject} change={edit}
        openMap={() => {
          const map = `${projectPath(id)}/map`;
          if (runId) edit(onScreen, { url: map }); else navigate(map);
        }} />}
      {tab === "Vehicle" && onScreen && <Vehicles key={view} profiles={profiles} selected={onScreen.vehicle_id}
        snapshot={snapshot} choose={chooseVehicle} edit={setVehicleDirty} dirty={vehicleDirty}
        saved={record => {
          setProfiles(previous => [...previous.filter(item => item.id !== record.id), record]);
          chooseVehicle(record.id);
        }} />}
      {tab === "Simulation" && onScreen && defaults && <Advanced settings={onScreen.settings} defaults={defaults}
        tankCapacity={(snapshot ?? activeProfile?.vehicle)?.chassis.tank_l}
        automatic={(snapshot ?? activeProfile?.vehicle)?.drivetrain.kind === "automatic"}
        update={settings => { edit({ ...onScreen, settings }); }} />}
    </main>
  </Layout>;
}

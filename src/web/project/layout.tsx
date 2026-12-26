import { CarFront, ChevronDown, Gauge, Route as RouteIcon, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import type { MouseEvent } from "react";
import { SearchPicker } from "../inputs";
import { api, projectPath } from "../model";
import type { Project } from "../model";
import type { Navigate } from "./navigation";

const tabs = ["Trip", "Vehicle", "Simulation"] as const;
export type Tab = typeof tabs[number];
const tabIcons = { Trip: RouteIcon, Vehicle: CarFront, Simulation: SlidersHorizontal } as const;

/** The project name as a menu that searches and opens other projects. */
function ProjectSwitcher({ project, navigate }: { project: Project; navigate: Navigate }) {
  const [projects, setProjects] = useState<Project[]>();
  const [error, setError] = useState("");
  return <SearchPicker className="project-switcher" searchLabel="Find a project" placeholder="Project name"
    summaryLabel={`Project: ${project.name}. Switch project`}
    summary={<><h1>{project.name}</h1><ChevronDown aria-hidden="true" className="caret" /></>}
    onOpen={() => {
      setError("");
      api<Project[]>("/projects").then(setProjects).catch(problem => setError((problem as Error).message));
    }}>
    {(query, close) => {
      const open = (path: string) => { close(); navigate(path); };
      const shown = (projects ?? []).filter(item => item.name.toLowerCase().includes(query.toLowerCase().trim()));
      return <>
        {error && <small className="error">{error}</small>}
        {!projects && !error && <small role="status">Loading projects…</small>}
        <ul>{shown.map(item => <li key={item.id}><button aria-current={item.id === project.id ? "true" : undefined}
          onClick={() => item.id === project.id ? close() : open(projectPath(item.id))}>
          <span>{item.name}{item.vehicle_name ? <small>{item.vehicle_name}</small> : <small className="warning">Vehicle unavailable</small>}</span>
        </button></li>)}</ul>
        {projects && !shown.length && <small>No matching projects</small>}
        <button className="draft-choice" onClick={() => open("/")}>All projects</button>
      </>;
    }}
  </SearchPicker>;
}

export function Layout({ children, navigate, tab, setTab, names, action, project }: {
  children: React.ReactNode; navigate: Navigate; tab?: Tab; setTab?: (tab: Tab) => void; action?: React.ReactNode;
  /** What the tabs show in place of their own name, such as the chosen vehicle. */
  names?: Partial<Record<Tab, string>>;
  /** Inside a project, its name replaces the Motor Lab title and switches projects. */
  project?: Project;
}) {
  const home = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0) { event.preventDefault(); navigate("/"); }
  };
  return <div className="shell">
    <header className="site-header">
      <a className="brand" href="/" onClick={home} aria-label={project ? "Motor Lab projects" : undefined}><span aria-hidden="true" className="brand-mark">
        <Gauge />
      </span>{!project && "Motor Lab"}</a>
      {project && <ProjectSwitcher project={project} navigate={navigate} />}
      {tab && <nav aria-label="Project workspace" className="tabs">
        {tabs.map(next => {
          const Icon = tabIcons[next];
          return <button key={next} title={names?.[next] && `${next}: ${names[next]}`} aria-current={tab === next ? "page" : undefined}
            onClick={() => setTab?.(next)}><Icon aria-hidden="true" /><span>{names?.[next] ?? next}</span></button>;
        })}
      </nav>}
      {action && <div className="header-action">{action}</div>}
    </header>
    {children}
  </div>;
}

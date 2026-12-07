import "./polyfills";
import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Landing from "./Landing";
import { focusScan, useRoute } from "./routing";
import "../../design/components/bundle.css";
import "./app.css";

const Workflow = lazy(() => import("./Workflow"));

function Root() {
  const route = useRoute();
  const [opened, setOpened] = useState(!route.home);
  useEffect(() => { if (!route.home) setOpened(true); }, [route.home]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey) && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        focusScan();
      }
      if (event.key === "Escape" && document.activeElement?.id === "scan-address") (document.activeElement as HTMLElement).blur();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (route.home) document.title = "Candado · Quantum protection for Solana authorities";
  }, [route.home]);
  return <>
    {route.home && <Landing />}
    {(!route.home || opened) && <div hidden={route.home}><Suspense fallback={<p className="app-loading cd-muted" role="status">Opening Candado…</p>}><Workflow /></Suspense></div>}
  </>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><Root /></StrictMode>);

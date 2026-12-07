import { useSyncExternalStore, type AnchorHTMLAttributes } from "react";

export type Page = "scan" | "lock" | "use" | "recover" | "vault";
const pages: Record<string, Page> = { scan: "scan", lock: "lock", use: "use", recover: "recover", vaults: "vault", vault: "vault" };

function subscribe(notify: () => void) {
  window.addEventListener("popstate", notify);
  window.addEventListener("hashchange", notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener("hashchange", notify);
  };
}

const snapshot = () => location.pathname + location.search + location.hash;

export function useRoute() {
  const current = useSyncExternalStore(subscribe, snapshot);
  const url = new URL(current, location.origin);
  if (url.pathname === "/" && !url.hash.startsWith("#/")) return { home: true, page: "scan" as Page, key: current, param: "", hash: url.hash };
  const [, , route, param = ""] = url.hash.startsWith("#/") && url.pathname === "/"
    ? [undefined, "app", url.hash.slice(2)] : url.pathname.split("/");
  return { home: false, page: Object.hasOwn(pages, route) ? pages[route] : "scan", key: current, param, hash: url.hash };
}

export function appPath(page: Page, param = "", hash = "") {
  return "/app/" + (page === "vault" ? "vaults" : page) + (param ? "/" + encodeURIComponent(param) : "") + hash;
}

export function go(href: string) {
  if (href === snapshot()) return;
  history.pushState(null, "", href);
  window.dispatchEvent(new PopStateEvent("popstate"));
  const hash = href.split("#")[1];
  window.requestAnimationFrame(() => {
    if (hash) document.getElementById(hash)?.scrollIntoView();
    else window.scrollTo(0, 0);
  });
}

export const navigate = (page: Page, param = "", hash = "") => go(appPath(page, param, hash));

export function focusScan() {
  go("/app/scan?focus=1");
  window.requestAnimationFrame(() => document.getElementById("scan-address")?.focus());
}

export function Link({ href, onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return <a href={href} {...props} onClick={event => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || props.target) return;
    if (href === "/" || href.startsWith("/#") || href === "/app" || href.startsWith("/app/")) {
      event.preventDefault();
      go(href);
    }
  }} />;
}

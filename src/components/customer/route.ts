"use client";
// Hash routes so the back button works and the page never reloads mid-flow:
// #/ rooms · #/room/<id> · #/results · #/request · #/done
import { useSyncExternalStore } from "react";

export type CustomerRoute = { name: "rooms" } | { name: "room"; id: string } | { name: "results" } | { name: "request" } | { name: "done" };

export function parseRoute(hash: string): CustomerRoute {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "room" && parts[1]) return { name: "room", id: decodeURIComponent(parts[1]) };
  if (parts[0] === "results") return { name: "results" };
  if (parts[0] === "request") return { name: "request" };
  if (parts[0] === "done") return { name: "done" };
  return { name: "rooms" };
}

export function routeHash(r: CustomerRoute): string {
  return r.name === "room" ? `#/room/${encodeURIComponent(r.id)}` : r.name === "rooms" ? "#/" : `#/${r.name}`;
}

export function navigate(r: CustomerRoute, { replace = false } = {}) {
  const h = routeHash(r);
  if (replace) history.replaceState(null, "", h);
  else if (location.hash !== h) history.pushState(null, "", h);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
  window.scrollTo({ top: 0 });
}

const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  window.addEventListener("popstate", cb);
  return () => {
    window.removeEventListener("hashchange", cb);
    window.removeEventListener("popstate", cb);
  };
};

export function useRoute(): CustomerRoute {
  const hash = useSyncExternalStore(subscribe, () => location.hash, () => "");
  return parseRoute(hash);
}

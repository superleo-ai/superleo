import { useCallback, useEffect, useState } from "react";

export type DashboardCardId =
  | "today"
  | "needs"
  | "running"
  | "automations"
  | "agents"
  | "conversations"
  | "engine"
  | "wellbeing"
  | "finance";

export const DEFAULT_DASHBOARD_CARDS: DashboardCardId[] = [
  "today",
  "needs",
  "running",
  "automations",
];

const VALID_IDS = new Set<DashboardCardId>([
  "today",
  "needs",
  "running",
  "automations",
  "agents",
  "conversations",
  "engine",
  "wellbeing",
  "finance",
]);

const STORAGE_KEY = "superleo:dashboard-cards:v1";
const CHANGE_EVENT = "superleo:dashboard-cards-changed";

export function loadDashboardCards(): DashboardCardId[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_DASHBOARD_CARDS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_DASHBOARD_CARDS];
    const seen = new Set<DashboardCardId>();
    const out: DashboardCardId[] = [];
    for (const item of parsed) {
      if (typeof item === "string" && VALID_IDS.has(item as DashboardCardId)) {
        const id = item as DashboardCardId;
        if (!seen.has(id)) {
          seen.add(id);
          out.push(id);
        }
      }
    }
    return out;
  } catch {
    return [...DEFAULT_DASHBOARD_CARDS];
  }
}

export function saveDashboardCards(ids: DashboardCardId[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function useDashboardCards() {
  const [pinned, setPinned] = useState<DashboardCardId[]>(loadDashboardCards);

  useEffect(() => {
    const onChange = () => setPinned(loadDashboardCards());
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, []);

  const has = useCallback((id: DashboardCardId) => pinned.includes(id), [pinned]);

  const toggle = useCallback((id: DashboardCardId) => {
    const cur = loadDashboardCards();
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    saveDashboardCards(next);
    setPinned(next);
  }, []);

  const unpin = useCallback((id: DashboardCardId) => {
    const cur = loadDashboardCards();
    if (!cur.includes(id)) return;
    const next = cur.filter((x) => x !== id);
    saveDashboardCards(next);
    setPinned(next);
  }, []);

  const reset = useCallback(() => {
    const next = [...DEFAULT_DASHBOARD_CARDS];
    saveDashboardCards(next);
    setPinned(next);
  }, []);

  return { pinned, has, toggle, unpin, reset };
}

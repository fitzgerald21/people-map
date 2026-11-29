import { create } from "zustand";
import type { OrganizeMode } from "../lib/familyLayout";

function readOrganize(): OrganizeMode {
  try {
    return localStorage.getItem("pm:organize") === "groups" ? "groups" : "family";
  } catch {
    return "family";
  }
}

function readMapView(): OrganizeMode {
  try {
    const v = localStorage.getItem("pm:map-view");
    return v === "family" || v === "groups" ? v : "close";
  } catch {
    return "close";
  }
}

interface UIState {
  personForm: { open: boolean; personId?: string; initialName?: string; onCreated?: (id: string) => void };
  paletteOpen: boolean;
  openPersonForm(opts?: { personId?: string; initialName?: string; onCreated?: (id: string) => void }): void;
  closePersonForm(): void;
  setPalette(open: boolean): void;
  /** How the map and list are organized: family trees or groups (tags). */
  organize: OrganizeMode;
  setOrganize(m: OrganizeMode): void;
  /** Map view: close circle (default), all families, or groups. */
  mapView: OrganizeMode;
  setMapView(m: OrganizeMode): void;
}

export const useUI = create<UIState>((set) => ({
  personForm: { open: false },
  paletteOpen: false,
  openPersonForm: (opts = {}) => set({ personForm: { open: true, ...opts } }),
  closePersonForm: () => set({ personForm: { open: false } }),
  setPalette: (paletteOpen) => set({ paletteOpen }),
  organize: readOrganize(),
  mapView: readMapView(),
  setMapView: (mapView) => {
    try {
      localStorage.setItem("pm:map-view", mapView);
    } catch {
      /* ignore */
    }
    set({ mapView });
  },
  setOrganize: (organize) => {
    try {
      localStorage.setItem("pm:organize", organize);
    } catch {
      /* ignore */
    }
    set({ organize });
  },
}));

export type Theme = "system" | "light" | "dark";

export function getTheme(): Theme {
  try {
    return (localStorage.getItem("pm:theme") as Theme) || "system";
  } catch {
    return "system";
  }
}

export function applyTheme(t: Theme) {
  try {
    localStorage.setItem("pm:theme", t);
  } catch {
    /* ignore */
  }
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

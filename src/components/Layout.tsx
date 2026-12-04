import { CalendarDays, Cloud, HardDrive, Network, Plus, Search, Settings, Sparkles, Users } from "lucide-react";
import type { ReactNode } from "react";
import { NavLink, useLocation } from "react-router";
import { useChat } from "../ai/chat";
import { useSession } from "../data/session";
import { cx } from "../lib/util";
import { AssistantSheet } from "./AssistantSheet";
import { CommandPalette } from "./CommandPalette";
import { Composer } from "./Composer";
import { PersonFormModal } from "./PersonForm";
import { Toaster } from "./Toaster";
import { useUI } from "./uiStore";

const NAV = [
  { to: "/people", label: "People", icon: Users },
  { to: "/map", label: "Map", icon: Network },
  { to: "/assistant", label: "Assistant", icon: Sparkles },
  { to: "/upcoming", label: "Upcoming", icon: CalendarDays },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const setPalette = useUI((s) => s.setPalette);
  const openPersonForm = useUI((s) => s.openPersonForm);
  const busy = useChat((s) => s.busy);
  const setSheet = useChat((s) => s.setSheet);
  const showCapture = !pathname.startsWith("/assistant") && !pathname.startsWith("/settings");

  return (
    <div className="flex h-dvh overflow-hidden">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-zinc-200 bg-white/60 px-3 py-4 md:flex dark:border-zinc-800 dark:bg-zinc-900/40">
        <div className="mb-6 flex items-center gap-2.5 px-2">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="size-8 rounded-lg" />
          <span className="text-[15px] font-semibold tracking-tight">People Map</span>
        </div>
        <button
          onClick={() => setPalette(true)}
          className="mb-4 flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-400 transition hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
        >
          <Search className="size-4" />
          <span className="flex-1 text-left">Search</span>
          <kbd className="rounded border border-zinc-200 px-1 text-[10px] dark:border-zinc-700">⌘K</kbd>
        </button>
        <nav className="space-y-0.5">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cx(
                  "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
                  isActive
                    ? "bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800/60",
                )
              }
            >
              <Icon className="size-[18px]" />
              {label}
              {to === "/assistant" && busy && <span className="ml-auto size-2 animate-pulse rounded-full bg-brand-500" />}
            </NavLink>
          ))}
        </nav>
        <button className="btn-primary mt-4" onClick={() => openPersonForm()}>
          <Plus className="size-4" /> Add person
        </button>
        <div className="mt-auto">
          <SyncBadge />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile header */}
        <header className="pt-safe-header flex items-center gap-2 border-b border-zinc-200 bg-white/80 px-3 pb-2 backdrop-blur md:hidden dark:border-zinc-800 dark:bg-zinc-950/80">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="size-7 rounded-lg" />
          <span className="flex-1 font-semibold tracking-tight">People Map</span>
          <button className="icon-btn" onClick={() => setPalette(true)} aria-label="Search">
            <Search className="size-5" />
          </button>
          <button className="icon-btn" onClick={() => openPersonForm()} aria-label="Add person">
            <Plus className="size-5" />
          </button>
        </header>

        {showCapture && (
          <div className="border-b border-zinc-200/70 bg-zinc-50/80 px-3 py-2.5 md:px-6 md:py-3 dark:border-zinc-800/70 dark:bg-zinc-950/60">
            <div className="mx-auto max-w-3xl">
              {/* Replies show in a sheet over the page, so you can keep looking around (e.g. at the map). */}
              <Composer onSent={() => setSheet("open")} />
            </div>
          </div>
        )}

        <main className="relative min-h-0 flex-1 overflow-hidden">
          {children}
          {showCapture && <AssistantSheet />}
        </main>

        {/* Mobile tab bar */}
        <nav className="pb-safe grid grid-cols-5 border-t border-zinc-200 bg-white/90 backdrop-blur md:hidden dark:border-zinc-800 dark:bg-zinc-950/90">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cx(
                  "flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium",
                  isActive ? "text-brand-600 dark:text-brand-400" : "text-zinc-500",
                )
              }
            >
              <Icon className="size-5" />
              {label}
            </NavLink>
          ))}
        </nav>
      </div>

      <CommandPalette />
      <PersonFormModal />
      <Toaster />
    </div>
  );
}

function SyncBadge() {
  const { mode, user } = useSession();
  return (
    <NavLink to="/settings" className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800/60">
      {mode === "firebase" ? <Cloud className="size-4 text-emerald-500" /> : <HardDrive className="size-4" />}
      <span className="truncate">{mode === "firebase" ? (user?.email ?? "Synced") : "Saved on this device"}</span>
    </NavLink>
  );
}

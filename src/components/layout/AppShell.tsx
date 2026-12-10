import React from "react";
import { NavLink } from "react-router-dom";
import {
  BarChart3,
  CheckSquare,
  ClipboardList,
  LogOut,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Settings,
  Users,
  WifiOff,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useOffline } from "@/context/OfflineContext";
import { StatusBadge } from "@/components/ui/StatusBadge";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { staff, settings, signOut } = useAuth();
  const { online, unsyncedCount, syncingNow, syncNow } = useOffline();
  if (!staff) return null;

  const navItems = [
    { to: "/jobs", label: "Jobs", icon: ClipboardList },
    { to: "/jobs/new", label: "New Job", icon: PlusCircle },
    { to: "/collection", label: "Collection", icon: CheckSquare },
    { to: "/refunds", label: "Refunds", icon: RotateCcw },
    { to: "/customers", label: "Customers", icon: Users },
    ...(staff.role === "manager"
      ? [
          { to: "/dashboard", label: "Dashboard", icon: BarChart3 },
          { to: "/admin", label: "Admin", icon: Settings },
        ]
      : []),
  ];

  const handleSignOut = () => {
    if (
      unsyncedCount > 0 &&
      !window.confirm(
        `You have ${unsyncedCount} unsynced offline job(s). Sync them before signing out or they will stay only on this device. Sign out anyway?`
      )
    ) {
      return;
    }
    void signOut();
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#151922] md:flex">
      <aside className="no-print hidden w-64 shrink-0 flex-col justify-between border-r border-[#DFE3EA] bg-white p-5 md:flex">
        <div className="space-y-6">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#0F62FE]">
              {settings.company_name}
            </div>
            <div className="mt-1 text-xs text-[#5A6475]">Board Cutting System</div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/jobs"}
                  className={({ isActive }) =>
                    `flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-[#EDF4FF] font-semibold text-[#0F62FE]"
                        : "text-[#151922] hover:bg-[#F7F8FA]"
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-[#DFE3EA] pt-4">
          {unsyncedCount > 0 || !online ? (
            <div className="space-y-2 rounded-lg bg-[#FFFBEB] p-2.5 text-xs text-[#92400E]">
              <div className="flex items-center gap-1.5 font-semibold">
                <WifiOff className="h-3.5 w-3.5" />
                <span>{online ? `${unsyncedCount} unsynced job(s)` : "Offline Mode"}</span>
              </div>
              {online && unsyncedCount > 0 ? (
                <button
                  type="button"
                  disabled={syncingNow}
                  onClick={() => void syncNow()}
                  className="inline-flex items-center gap-1 font-bold text-[#0F62FE] underline cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  {syncingNow ? "Syncing..." : "Sync Now"}
                </button>
              ) : null}
            </div>
          ) : null}

          <div>
            <div className="text-sm font-semibold text-[#151922]">{staff.full_name}</div>
            <div className="mt-1">
              <StatusBadge
                label={staff.role === "manager" ? "Manager" : "Secretary / Accountant"}
                tone="accent"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-[#DFE3EA] px-3 text-xs font-semibold text-[#5A6475] hover:bg-[#F7F8FA] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="no-print sticky top-0 z-20 flex items-center justify-between border-b border-[#DFE3EA] bg-white px-4 py-3 md:hidden">
        <div>
          <div className="text-xs font-bold text-[#0F62FE]">KUNAMCROL</div>
          <div className="text-xs text-[#5A6475]">{staff.full_name}</div>
        </div>
        <div className="flex items-center gap-2">
          {online && unsyncedCount > 0 ? (
            <button
              type="button"
              onClick={() => void syncNow()}
              className="rounded-lg bg-[#FFFBEB] px-2.5 py-1.5 text-xs font-semibold text-[#92400E]"
            >
              Sync ({unsyncedCount})
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#DFE3EA] px-3 text-xs font-semibold text-[#5A6475]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 p-4 pb-24 md:p-6 md:pb-8">
        {children}
      </main>

      <nav className="no-print fixed inset-x-0 bottom-0 z-20 flex overflow-x-auto border-t border-[#DFE3EA] bg-white md:hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/jobs"}
              className={({ isActive }) =>
                `flex min-w-[64px] flex-1 flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium ${
                  isActive ? "text-[#0F62FE]" : "text-[#5A6475]"
                }`
              }
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}

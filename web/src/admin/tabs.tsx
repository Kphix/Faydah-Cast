import { Link } from "../router";

const TABS = [["/admin", "Dashboard"], ["/admin/stats", "Listening"], ["/admin/members", "Members"], ["/admin/access", "Access"]] as const;

/** Everything that is only for the owner, side by side. The server refuses all of it to anyone else. */
export function AdminTabs({ here }: { here: string }) {
  const current = TABS.some(([to]) => to === here) ? here : "/admin"; // The rest are reached from the dashboard.
  return (
    <div class="tabs admin-tabs" role="navigation" aria-label="Manage">
      {TABS.map(([to, label]) => <Link key={to} to={to} aria-current={to === current ? "page" : undefined}>{label}</Link>)}
    </div>
  );
}

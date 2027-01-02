import type { ComponentChildren } from "preact";
import { brand } from "../../../brand/brand";
import { Link } from "../router";
import { Icon } from "../ui";

/** The parts of Manage. Each has its own colour, set in brand/theme.css. */
export type Part = "audio" | "listening" | "people" | "messages" | "access" | "money";
type IconName = Parameters<typeof Icon>[0]["name"];

const PARTS: [RegExp, Part][] = [
  [/^\/admin\/(stats|searches|polls)/, "listening"], [/^\/admin\/(members|tags|segments)/, "people"], [/^\/admin\/(messages|voice|notifications|feedback|touch|live)/, "messages"],
  [/^\/admin\/(access|groups)/, "access"], [/^\/admin\/payments/, "money"],
];
const partOf = (here: string): Part => PARTS.find(([address]) => address.test(here))?.[1] ?? "audio";

const TABS: [string, string, Part, IconName][] = [
  ["/admin", "Dashboard", "audio", "home"], ["/admin/stats", "Listening", "listening", "chart"], ["/admin/members", "Members", "people", "person"], ["/admin/access", "Access", "access", "lock"],
];

/** Everything that is only for the owner. The server refuses all of it to anyone else. */
export function Manage({ here, children }: { here: string; children: ComponentChildren }) {
  const part = partOf(here);
  return (
    <div class="manage" data-part={part}>
      <div class="tabs admin-tabs" role="navigation" aria-label="Manage">
        {TABS.map(([to, label, its, icon]) => (
          // Pages without a tab of their own are reached from the dashboard.
          <Link key={to} to={to} data-part={its} aria-current={(to === "/admin" ? here === to : its === part) ? "page" : undefined}><Icon name={icon} size={20} />{label}</Link>
        ))}
      </div>
      {children}
    </div>
  );
}

const SHORTCUTS: [string, string, Part, IconName][] = [
  ["/admin/shows", "Shows and episodes", "audio", "library"], ["/admin/topics", "Topics", "audio", "bookmark"], ["/admin/posts", "Share something", "audio", "share"], ...(brand.features.trivia ? [["/admin/trivia", "Trivia", "audio", "quiz"]] satisfies [string, string, Part, IconName][] : []),
  ["/admin/live", "Live classes", "messages", "mic"], ["/admin/messages", "Messages", "messages", "message"], ["/admin/voice", "Voice messages", "messages", "mic"], ["/admin/notifications", "Send a notification", "messages", "bell"],
  ["/admin/feedback", "Read feedback", "messages", "heart"], ...(brand.features.weekly ? [["/admin/touch", "Staying in touch", "messages", "calendar"]] satisfies [string, string, Part, IconName][] : []), ["/admin/tags", "Tags", "people", "tag"], ["/admin/segments", "Segments", "people", "sliders"],
  ["/admin/access/new", "Give access", "access", "lock"], ["/admin/payments", "Payments", "money", "card"], ["/admin/stats", "See all stats", "listening", "chart"], ["/admin/searches", "What people look for", "listening", "search"], ...(brand.features.weekly ? [["/admin/polls", "Ask people", "listening", "quiz"]] satisfies [string, string, Part, IconName][] : []),
];

/** Everywhere the owner can go, coloured by what it is about. */
export function Shortcuts() {
  return <div class="shortcuts" role="navigation" aria-label="Shortcuts">{SHORTCUTS.map(([to, label, part, icon]) => <Link key={to} to={to} data-part={part}><span><Icon name={icon} size={20} /></span>{label}</Link>)}</div>;
}

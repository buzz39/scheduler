import { CalendarDays, FileText, House, Settings, Share2, type LucideIcon } from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Screens that live under this item, shown as tabs above them. */
  tabs?: { href: string; label: string }[];
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/dashboard", label: "Home", icon: House },
  { href: "/posts", label: "Posts", icon: FileText },
  {
    href: "/calendar",
    label: "Calendar",
    icon: CalendarDays,
    tabs: [
      { href: "/calendar", label: "Calendar" },
      { href: "/queue", label: "Queue" },
      { href: "/planner", label: "Plan a week" },
      { href: "/planner/month", label: "Plan a month" },
    ],
  },
  {
    href: "/accounts",
    label: "Accounts",
    icon: Share2,
    tabs: [
      { href: "/accounts", label: "Connections" },
      { href: "/groups", label: "Groups" },
      { href: "/pages", label: "Pages" },
    ],
  },
  { href: "/settings", label: "Settings", icon: Settings },
];

const within = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

export function isActive(item: NavItem, pathname: string) {
  return (item.tabs ?? [item]).some((entry) => within(pathname, entry.href));
}

import type { IconName } from "../ui/Icon.tsx";

export type PageId =
  | "dashboard"
  | "runs"
  | "markets"
  | "agent"
  | "services"
  | "holders"
  | "position"
  | "gaps"
  | "alerts";

export interface NavItem {
  id: PageId;
  label: string;
  icon: IconName;
}

export const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Monitor",
    items: [
      { id: "dashboard", label: "Overview", icon: "overview" },
      { id: "alerts", label: "Alerts", icon: "alerts" },
      { id: "runs", label: "Investigations", icon: "runs" },
      { id: "markets", label: "Markets", icon: "markets" },
      { id: "holders", label: "Holders", icon: "holders" },
    ],
  },
  {
    title: "Tools",
    items: [
      { id: "position", label: "Position Check", icon: "position" },
      { id: "gaps", label: "Gap Scanner", icon: "gaps" },
    ],
  },
  {
    title: "System",
    items: [
      { id: "agent", label: "Agent", icon: "agent" },
      { id: "services", label: "Data Sources", icon: "services" },
    ],
  },
];

export const NAV: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

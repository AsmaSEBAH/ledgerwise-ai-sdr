import {
  Building2,
  CalendarCheck,
  MailCheck,
  MessagesSquare,
  Settings,
  Sun,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

// The main menu, in the order a salesperson works through the day.
export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Today", icon: Sun },
  { href: "/leads", label: "Leads", icon: Building2 },
  { href: "/review", label: "Emails to review", icon: MailCheck },
  { href: "/conversations", label: "Conversations", icon: MessagesSquare },
  { href: "/calls", label: "Calls", icon: CalendarCheck },
  { href: "/settings", label: "Settings", icon: Settings },
];

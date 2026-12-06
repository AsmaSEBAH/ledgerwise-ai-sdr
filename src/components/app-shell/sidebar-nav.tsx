"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "./nav-items";

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

// A column of links on large screens. On a phone every link stays in sight: a scrolling row hid Calls and
// Settings, and a sales person could not tell there was more.
export function SidebarNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Main menu" className="grid grid-cols-3 gap-1 p-2 sm:grid-cols-6 md:flex md:flex-col md:p-4">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-center text-xs font-medium leading-tight transition-colors md:flex-row md:gap-3 md:px-3 md:text-left md:text-sm md:leading-normal",
              active
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

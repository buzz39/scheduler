"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS, isActive } from "@/components/layout/nav-config";
import { cn } from "@/lib/utils";

export function SectionTabs() {
  const pathname = usePathname();
  const section = NAV_ITEMS.find((item) => item.tabs && isActive(item, pathname));
  // A single Page's dashboard is a level deeper and has its own header.
  if (!section?.tabs?.some((tab) => tab.href === pathname)) return null;
  return (
    <nav aria-label={section.label} className="mb-6 flex gap-4 overflow-x-auto border-b border-border">
      {section.tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.href === pathname ? "page" : undefined}
          className={cn(
            "-mb-px shrink-0 border-b-2 pb-2 text-[13.5px]",
            tab.href === pathname
              ? "border-foreground font-medium"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

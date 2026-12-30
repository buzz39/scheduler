"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { TargetAvatar } from "@/components/shared/target-avatar";
import type { PublishTargetOption } from "@/lib/types";
import { cn } from "@/lib/utils";

const NAMES = {
  linkedin: "LinkedIn",
  facebook: "Facebook",
  instagram: "Instagram",
  youtube: "YouTube",
};

export function TargetChecklist({
  targets,
  selected,
  onChange,
  problems = {},
}: {
  targets: PublishTargetOption[];
  selected: string[];
  onChange: (selected: string[]) => void;
  /** Why a ticked target will be left out, by target value. */
  problems?: Record<string, string>;
}) {
  const platforms = (["facebook", "instagram", "youtube", "linkedin"] as const)
    .map((platform) => ({ platform, items: targets.filter((t) => t.platform === platform) }))
    .filter((group) => group.items.length > 0);

  return (
    <div className="max-h-[32rem] space-y-3 overflow-y-auto">
      {platforms.map(({ platform, items }) => (
        <fieldset key={platform}>
          <legend className="mb-1 text-[13px] font-semibold">{NAMES[platform]}</legend>
          <ul className="space-y-1">
      {items.map((target) => {
        const checked = selected.includes(target.value);
        const problem = checked ? problems[target.value] : undefined;
        return (
          <li key={target.value}>
            <label
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-lg border border-border/70 px-2.5 py-2",
                checked && "border-primary/40 bg-primary/[0.05]",
                !target.canPublish && !checked && "cursor-not-allowed opacity-60",
              )}
            >
              <Checkbox
                checked={checked}
                disabled={!target.canPublish && !checked}
                onCheckedChange={(value) =>
                  onChange(
                    value === true
                      ? [...selected, target.value]
                      : selected.filter((item) => item !== target.value),
                  )
                }
              />
              <TargetAvatar
                name={target.label}
                src={target.avatarUrl}
                provider={target.platform}
                className="size-7"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium">{target.label}</span>
                <span
                  className={cn(
                    "block text-[10.5px]",
                    problem ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground",
                  )}
                >
                  {problem
                    ? `Left out: ${problem}`
                    : target.canPublish
                      ? target.subtitle
                      : target.disabledReason}
                </span>
              </span>
            </label>
          </li>
        );
      })}
          </ul>
        </fieldset>
      ))}
    </div>
  );
}

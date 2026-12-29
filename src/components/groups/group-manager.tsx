"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TargetAvatar } from "@/components/shared/target-avatar";
import { TargetChecklist } from "@/components/shared/target-checklist";
import { deleteGroup, saveGroup } from "@/lib/actions/groups";
import type { AccountGroup } from "@/lib/data/groups";
import type { PublishTargetOption } from "@/lib/types";

type Draft = { id: string | null; name: string; targets: string[] };

export function GroupManager({
  groups,
  targets,
  demo,
}: {
  groups: AccountGroup[];
  targets: PublishTargetOption[];
  demo: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, startTransition] = useTransition();

  function run(action: () => ReturnType<typeof saveGroup>) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(result.message);
      setDraft(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {draft ? (
        <Card>
          <CardHeader>
            <CardTitle>{draft.id ? "Edit group" : "New group"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="group-name">Name</Label>
              <Input
                id="group-name"
                value={draft.name}
                maxLength={60}
                placeholder="Roovoo"
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </div>
            <TargetChecklist
              targets={targets}
              selected={draft.targets}
              onChange={(selected) => setDraft({ ...draft, targets: selected })}
            />
            <div className="flex gap-2">
              <Button
                variant="gradient"
                disabled={pending || !draft.name.trim() || draft.targets.length === 0}
                onClick={() => run(() => saveGroup(draft))}
              >
                Save group
              </Button>
              <Button variant="ghost" onClick={() => setDraft(null)}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Button
          variant="secondary"
          disabled={demo || targets.length === 0}
          onClick={() => setDraft({ id: null, name: "", targets: [] })}
        >
          <Plus className="size-4" /> New group
        </Button>
      )}

      {groups.length === 0 && !draft && (
        <p className="text-muted-foreground text-[12.5px]">
          No groups yet. Make one for each brand, then publish to all of its accounts at once.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {groups.map((group) => (
          <Card key={group.id}>
            <CardHeader className="flex-row items-center justify-between gap-2">
              <CardTitle className="truncate">{group.name}</CardTitle>
              <div className="flex shrink-0 items-center gap-1">
                <Button asChild size="sm" variant="gradient">
                  <Link href={`/composer?group=${group.id}`}>
                    <Send className="size-3.5" /> New post
                  </Link>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Edit ${group.name}`}
                  onClick={() => setDraft({ ...group })}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Delete ${group.name}`}
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm(`Delete the group "${group.name}"? Accounts and posts stay.`)) {
                      run(() => deleteGroup(group.id));
                    }
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {group.targets.length === 0 && (
                <p className="text-muted-foreground text-[12px]">No connected accounts.</p>
              )}
              {targets
                .filter((target) => group.targets.includes(target.value))
                .map((target) => (
                  <div key={target.value} className="flex items-center gap-2.5">
                    <TargetAvatar
                      name={target.label}
                      src={target.avatarUrl}
                      provider={target.platform}
                      className="size-7"
                    />
                    <span className="truncate text-[12.5px]">{target.label}</span>
                    <span className="text-muted-foreground text-[10.5px] capitalize">
                      {target.platform}
                    </span>
                  </div>
                ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bot, Copy, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LocalTime } from "@/components/shared/local-time";
import { createApiKey, deleteApiKey } from "@/lib/actions/api-keys";

export type ApiKeyRow = { id: string; last_four: string; read_only: boolean; created_at: string; last_used_at: string | null };

const subscribe = () => () => {};

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-1 text-xs text-muted-foreground">{label}</p>
      <div className="flex items-start gap-2">
        <code className="min-w-0 flex-1 rounded-md border bg-muted/40 px-2 py-1.5 text-xs break-all">{value}</code>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Copy ${label}`}
          onClick={() => navigator.clipboard.writeText(value).then(() => toast.success("Copied"))}
        >
          <Copy className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function ClaudeCard({
  keys,
  timeZone,
  demo,
}: {
  keys: ApiKeyRow[];
  timeZone: string;
  demo: boolean;
}) {
  const router = useRouter();
  const [newKey, setNewKey] = useState<{ key: string; readOnly: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const origin = useSyncExternalStore(subscribe, () => window.location.origin, () => "");
  const url = `${origin}/api/mcp`;

  function create(readOnly: boolean) {
    startTransition(async () => {
      const result = await createApiKey(readOnly);
      if (!result.ok) return void toast.error(result.error);
      setNewKey({ key: result.data!.key, readOnly });
      router.refresh();
    });
  }

  function remove(id: string) {
    startTransition(async () => {
      const result = await deleteApiKey(id);
      if (!result.ok) return void toast.error(result.error);
      setNewKey(null);
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bot className="size-4 text-primary" /> Keys for Claude and dashboards
        </CardTitle>
        <CardDescription>
          A key lets Claude draft, schedule and publish in this workspace as you. A read-only key only
          lets a dashboard such as G1 read posts and engagement. Keep keys private, and remove one to
          cut off access.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {newKey?.readOnly && (
          <div className="space-y-3 rounded-xl border border-border/70 bg-muted/30 p-3">
            <p className="text-sm font-medium">Copy this now. The key is not shown again.</p>
            <CopyRow label="Read-only key" value={newKey.key} />
          </div>
        )}
        {newKey && !newKey.readOnly && (
          <div className="space-y-3 rounded-xl border border-border/70 bg-muted/30 p-3">
            <p className="text-sm font-medium">Copy this now. The key is not shown again.</p>
            <p className="text-xs text-muted-foreground">
              Claude app: Settings, Connectors, Add custom connector. Paste the address, then add the
              header below under request headers.
            </p>
            <CopyRow label="Connector address" value={url} />
            <CopyRow label="Header name" value="Authorization" />
            <CopyRow label="Header value" value={`Bearer ${newKey.key}`} />
            <CopyRow
              label="Or, for Claude Code"
              value={`claude mcp add --transport http linkflow ${url} --header "Authorization: Bearer ${newKey.key}"`}
            />
          </div>
        )}
        {keys.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {keys.map((key) => (
              <li key={key.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="min-w-0">
                  Key ending <code>{key.last_four}</code>
                  {key.read_only && " (read-only)"}
                  <span className="block text-xs text-muted-foreground">
                    {key.last_used_at ? (
                      <>Last used <LocalTime iso={key.last_used_at} timeZone={timeZone} /></>
                    ) : (
                      "Not used yet"
                    )}
                  </span>
                </span>
                <Button variant="ghost" size="sm" disabled={pending} onClick={() => remove(key.id)}>
                  <Trash2 className="size-3.5" /> Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => create(false)} disabled={demo || pending}>
            Create key
          </Button>
          <Button type="button" variant="outline" onClick={() => create(true)} disabled={demo || pending}>
            Create read-only key
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { FileText, Search, X } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PostCard } from "@/components/posts/post-card";
import { EmptyState } from "@/components/shared/empty-state";
import { TargetFilter } from "@/components/shared/target-filter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listPosts, POST_STATUSES, type PostCounts } from "@/lib/data/posts";
import { getTargetAnalytics } from "@/lib/data/targets";
import { requireSession } from "@/lib/session";
import type { PostStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "All posts" };
export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<PostStatus, string> = {
  draft: "Drafts",
  scheduled: "Scheduled",
  processing: "Publishing",
  published: "Posted",
  failed: "Failed",
  cancelled: "Cancelled",
};

const EMPTY_COPY: Record<PostStatus | "all", { title: string; description: string }> = {
  all: {
    title: "No posts yet",
    description:
      "Write your first post in the composer, or plan a full month and let LINKFLOW publish one every day.",
  },
  draft: {
    title: "No drafts",
    description: "Drafts are posts you've written but not scheduled yet. Create one in the composer.",
  },
  scheduled: {
    title: "Nothing scheduled",
    description: "Plan a week from the 7-day planner, a month from the 30-day planner, or add a post straight to the queue.",
  },
  processing: {
    title: "Nothing publishing right now",
    description: "Posts appear here for the few seconds the publishing engine is delivering them.",
  },
  published: {
    title: "Nothing posted yet",
    description:
      "Once the engine publishes a post it appears here as Posted, with a link to the live post and its like/comment counts.",
  },
  failed: {
    title: "No failed posts",
    description: "Every publishing attempt either succeeded or is still queued. Nothing needs attention.",
  },
  cancelled: {
    title: "No cancelled posts",
    description: "Cancelled posts keep their content here so you can duplicate or retry them later.",
  },
};

function StatusTabs({
  status,
  counts,
  search,
  target,
}: {
  status: PostStatus | "all";
  counts: PostCounts;
  search?: string;
  target?: string;
}) {
  const items: (PostStatus | "all")[] = ["all", ...POST_STATUSES];
  return (
    <div className="border-border flex gap-4 overflow-x-auto border-b">
      {items.map((item) => {
        const params = new URLSearchParams();
        if (item !== "all") params.set("status", item);
        if (search) params.set("q", search);
        if (target) params.set("target", target);
        const href = `/posts${params.toString() ? `?${params.toString()}` : ""}`;
        const active = status === item;
        return (
          <Link
            key={item}
            href={href}
            className={cn(
              "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 pb-2 text-[13.5px]",
              active
                ? "border-foreground font-medium"
                : "text-muted-foreground hover:text-foreground border-transparent",
            )}
          >
            {item === "all" ? "All" : STATUS_LABELS[item]}
            <span className="text-muted-foreground text-[12px] tabular-nums">{counts[item] ?? 0}</span>
          </Link>
        );
      })}
    </div>
  );
}

export default async function PostsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; target?: string }>;
}) {
  const [session, params] = await Promise.all([requireSession(), searchParams]);
  const status: PostStatus | "all" =
    params.status && (POST_STATUSES as string[]).includes(params.status)
      ? (params.status as PostStatus)
      : "all";
  const search = params.q?.trim() || undefined;
  const [data, analytics] = await Promise.all([
    listPosts({ status, search, target: params.target, limit: 200 }),
    getTargetAnalytics(),
  ]);
  const activeTarget = analytics.targets.find((target) => target.value === params.target) ?? null;
  const timezone = session.profile.timezone || "Asia/Kolkata";
  const copy = EMPTY_COPY[status];
  const clearParams = new URLSearchParams();
  if (status !== "all") clearParams.set("status", status);
  if (activeTarget) clearParams.set("target", activeTarget.value);
  const clearHref = `/posts${clearParams.toString() ? `?${clearParams.toString()}` : ""}`;

  return (
    <div>
      <PageHeader
        title="Posts"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <TargetFilter targets={analytics.targets} ariaLabel="Filter posts by page" />
          </div>
        }
      />

      <div className="mb-4 space-y-3">
        <StatusTabs
          status={status}
          counts={data.counts}
          search={search}
          target={activeTarget?.value}
        />

        <form action="/posts" method="get" className="flex flex-wrap items-center gap-2">
          {status !== "all" && <input type="hidden" name="status" value={status} />}
          {activeTarget && <input type="hidden" name="target" value={activeTarget.value} />}
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              name="q"
              defaultValue={search}
              placeholder="Search post content…"
              className="pl-9"
              aria-label="Search posts"
            />
          </div>
          <Button type="submit" variant="outline" size="default">
            Search
          </Button>
          {search && (
            <Button asChild variant="ghost" size="sm">
              <Link href={clearHref}>
                <X className="size-3.5" /> Clear
              </Link>
            </Button>
          )}
          {search && (
            <span className="text-muted-foreground text-[11px]">
              {data.posts.length} result{data.posts.length === 1 ? "" : "s"} for “{search}”
            </span>
          )}
        </form>
      </div>

      {data.posts.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={copy.title}
          description={copy.description}
          actions={
            <>
              <Button asChild variant="gradient" size="sm">
                <Link href="/composer">Write a post</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/planner">Plan a week</Link>
              </Button>
            </>
          }
        />
      ) : (
        <div className="space-y-2">
          {data.posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              timezone={timezone}
              mediaUrl={post.media ? data.signedMedia[post.media.storage_path] ?? null : null}
            />
          ))}
        </div>
      )}

    </div>
  );
}

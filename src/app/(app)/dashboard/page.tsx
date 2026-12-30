import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { TargetFilter } from "@/components/shared/target-filter";
import { PostCard } from "@/components/posts/post-card";
import { ProfileEngagement } from "@/components/shared/profile-engagement";
import { Button } from "@/components/ui/button";
import { getDashboardData } from "@/lib/data/dashboard";
import { getTargetAnalytics } from "@/lib/data/targets";
import { requireSession } from "@/lib/session";
import { formatInZone } from "@/lib/scheduling/timezone";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ target?: string }>;
}) {
  const [session, params] = await Promise.all([requireSession(), searchParams]);
  const [data, analytics] = await Promise.all([
    getDashboardData({ target: params.target }),
    getTargetAnalytics(),
  ]);
  const timezone = data.timezone;
  const activeTarget = analytics.targets.find((target) => target.value === params.target) ?? null;
  const firstName = session.profile.full_name?.split(" ")[0] ?? "there";
  const hour = Number(formatInZone(new Date(), timezone, "H"));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  const filter = activeTarget ? `&target=${encodeURIComponent(activeTarget.value)}` : "";
  const { likes, comments, shares } = data.engagement;

  return (
    <div>
      <PageHeader
        title={`${greeting}, ${firstName}`}
        actions={
          <>
            <TargetFilter targets={analytics.targets} />
            {activeTarget?.pageId && (
              <Button asChild variant="outline">
                <Link href={`/pages/${activeTarget.pageId}`}>Page view</Link>
              </Button>
            )}
          </>
        }
      />

      <p className="text-muted-foreground mb-8 text-[14px]">
        <Link href={`/posts?status=scheduled${filter}`} className="hover:text-foreground">
          {data.counts.scheduled} scheduled
        </Link>
        {", "}
        <Link href={`/posts?status=draft${filter}`} className="hover:text-foreground">
          {data.counts.draft} draft{data.counts.draft === 1 ? "" : "s"}
        </Link>
        {", "}
        <Link href={`/posts?status=published${filter}`} className="hover:text-foreground">
          {data.counts.published} published
        </Link>
        {data.counts.published > 0 && ` with ${likes} likes, ${comments} comments, ${shares} shares`}
      </p>

      {data.counts.failed > 0 && (
        <Link
          href={`/posts?status=failed${filter}`}
          className="border-destructive/30 bg-destructive/[0.06] text-destructive mb-8 block rounded-md border px-3 py-2.5 text-[14px]"
        >
          {data.counts.failed} post{data.counts.failed === 1 ? "" : "s"} failed to publish. Review
        </Link>
      )}

      {analytics.targets.length > 0 && (
        <ProfileEngagement targets={activeTarget ? [activeTarget] : analytics.targets} />
      )}

      <section className="mb-10">
        <h2 className="mb-3 text-[15px] font-semibold">Up next</h2>
        {data.upcoming.length === 0 ? (
          <p className="text-muted-foreground text-[14px]">
            Nothing scheduled.{" "}
            <Link href="/composer" className="text-primary hover:underline">
              Write a post
            </Link>
          </p>
        ) : (
          <div className="space-y-2">
            {data.upcoming.map((post) => (
              <PostCard key={post.id} post={post} timezone={timezone} variant="row" />
            ))}
          </div>
        )}
      </section>

      {data.recent.length > 0 && (
        <section>
          <h2 className="mb-3 text-[15px] font-semibold">Recently published</h2>
          <div className="space-y-2">
            {data.recent.map((post) => (
              <PostCard key={post.id} post={post} timezone={timezone} variant="row" mediaUrl={null} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

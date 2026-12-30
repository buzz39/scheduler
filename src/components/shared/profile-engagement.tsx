import Link from "next/link";
import { TargetAvatar } from "@/components/shared/target-avatar";
import type { TargetSummary } from "@/lib/targets";

const NAMES = { linkedin: "LinkedIn", facebook: "Facebook", instagram: "Instagram", youtube: "YouTube" };

export function ProfileEngagement({ targets }: { targets: TargetSummary[] }) {
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-[15px] font-semibold">Engagement by profile</h2>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-[13.5px]">
          <thead className="text-muted-foreground border-b text-[12px]">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium">Profile</th>
              {["Published", "Likes", "Comments", "Shares"].map((heading) => (
                <th key={heading} scope="col" className="px-3 py-2 text-right font-medium">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {targets.map((target) => (
              <tr key={target.value}>
                <th scope="row" className="px-3 py-2 text-left font-normal">
                  <Link
                    href={`/dashboard?target=${encodeURIComponent(target.value)}`}
                    className="flex items-center gap-2.5 hover:underline"
                  >
                    <TargetAvatar
                      name={target.label}
                      src={target.avatarUrl}
                      provider={target.provider}
                      className="size-7"
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{target.label}</span>
                      <span className="text-muted-foreground block text-[11.5px]">
                        {NAMES[target.provider]}
                      </span>
                    </span>
                  </Link>
                </th>
                {[
                  target.counts.published,
                  target.engagement.likes,
                  target.engagement.comments,
                  // Only Facebook reports shares; elsewhere a 0 would only mislead.
                  target.provider === "facebook" || target.engagement.shares
                    ? target.engagement.shares
                    : null,
                ].map((value, index) => (
                  <td key={index} className="px-3 py-2 text-right tabular-nums">
                    {value === null ? (
                      <span className="text-muted-foreground" title="Not reported">–</span>
                    ) : (
                      value.toLocaleString()
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-muted-foreground mt-2 text-[12px]">
        Posts published from LINKFLOW, refreshed for 30 days after publishing. A 0 can also mean the
        platform didn’t share the number.
      </p>
    </section>
  );
}

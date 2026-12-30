import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Facebook,
  Instagram,
  Youtube,
  FlaskConical,
  KeyRound,
  Linkedin,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  ThumbsUp,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { TargetAvatar } from "@/components/shared/target-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DisconnectAccountButton } from "@/components/accounts/disconnect-account-button";
import { getAccountsOverview } from "@/lib/data/accounts";
import { getTargetAnalytics, type TargetSummary } from "@/lib/data/targets";
import { requireSession } from "@/lib/session";
import {
  getLinkedInScopes,
  isFacebookConfigured,
  isYouTubeConfigured,
  isFacebookMockMode,
  isLinkedInConfigured,
  isLinkedInPagesConfigured,
  isLinkedInMockMode,
} from "@/lib/env";
import {
  isLinkedInPagesAccount,
  hasOrganizationAdminScope,
  hasOrganizationPublishScope,
  splitRequestedScopes,
} from "@/lib/linkedin/scopes";
import { isMockProviderAccountId } from "@/lib/linkedin/mock-account";
import { isMockFacebookAccountId } from "@/lib/facebook/mock-account";
import type { AccountStatus, SocialAccount, SocialPage } from "@/lib/types";
import { cn, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Accounts" };
export const dynamic = "force-dynamic";

const STATUS: Record<AccountStatus, { label: string; variant: "success" | "warning" | "muted" }> = {
  connected: { label: "Connected", variant: "success" },
  needs_reconnect: { label: "Needs reconnect", variant: "warning" },
  disconnected: { label: "Disconnected", variant: "muted" },
};



function formatRole(role: string | null) {
  if (!role) return "No role reported";
  return role
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function ConnectButton({
  demo,
  configured,
  mock,
  size = "default",
}: {
  demo: boolean;
  configured: boolean;
  mock: boolean;
  size?: "default" | "sm";
}) {
  if (demo) {
    return (
      <Button asChild variant="outline" size={size}>
        <Link href="/setup">
          <ShieldCheck className="size-4" /> Sign in first
        </Link>
      </Button>
    );
  }
  if (!configured && mock) {
    return (
      <Button asChild variant="gradient" size={size}>
        <a href="/api/linkedin/connect">
          <FlaskConical className="size-4" /> Connect mock LinkedIn
        </a>
      </Button>
    );
  }
  if (!configured) {
    return (
      <Button asChild variant="outline" size={size}>
        <Link href="/setup">
          <KeyRound className="size-4" /> Add LinkedIn credentials
        </Link>
      </Button>
    );
  }
  return (
    <Button asChild variant="gradient" size={size}>
      <a href="/api/linkedin/connect">
        <Linkedin className="size-4" /> Connect LinkedIn
      </a>
    </Button>
  );
}

function ConnectFacebookButton({
  demo,
  configured,
  mock,
  size = "default",
}: {
  demo: boolean;
  configured: boolean;
  mock: boolean;
  size?: "default" | "sm";
}) {
  if (demo) {
    return (
      <Button asChild variant="outline" size={size}>
        <Link href="/setup">
          <ShieldCheck className="size-4" /> Sign in first
        </Link>
      </Button>
    );
  }
  if (!configured && mock) {
    return (
      <Button asChild variant="secondary" size={size}>
        <a href="/api/facebook/connect">
          <FlaskConical className="size-4" /> Connect mock Facebook
        </a>
      </Button>
    );
  }
  if (!configured) {
    return (
      <Button asChild variant="outline" size={size}>
        <Link href="/setup">
          <KeyRound className="size-4" /> Add Facebook credentials
        </Link>
      </Button>
    );
  }
  return (
    <Button asChild variant="secondary" size={size}>
      <a href="/api/facebook/connect">
        <Facebook className="size-4" /> Connect Facebook
      </a>
    </Button>
  );
}

function PageRow({ page, summary }: { page: SocialPage; summary?: TargetSummary }) {
  const isInstagram = page.provider === "instagram";
  const isFacebook = page.provider === "facebook";
  return (
    <Link
      href={`/pages/${page.id}`}
      className="group flex items-start gap-2.5 rounded-xl border border-border/70 bg-muted/25 px-3 py-2.5 transition-colors hover:border-primary/25 hover:bg-muted/45"
    >
      <TargetAvatar
        name={page.name}
        src={page.logo_url}
        type="organization"
        provider={page.provider}
        className="size-7"
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="truncate text-[12px] font-semibold">{page.name}</p>
          {page.can_publish ? (
            <Badge variant="success" className="px-1.5 py-0 text-[9px]">
              <Check className="size-2.5" /> Can publish
            </Badge>
          ) : (
            <Badge variant="warning" className="px-1.5 py-0 text-[9px]">
              <X className="size-2.5" /> Read only
            </Badge>
          )}
        </div>
        <p className="text-muted-foreground mt-0.5 truncate text-[10.5px]">
          {isInstagram || isFacebook ? "" : `${formatRole(page.role)} · `}
          {page.vanity_name
            ? `${isInstagram ? "instagram.com/" : isFacebook ? "facebook.com/" : "linkedin.com/company/"}${page.vanity_name}`
            : ""}
        </p>
        {summary && (
          <div className="text-muted-foreground mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] tabular-nums">
            <span className="inline-flex items-center gap-1" title="Published posts">
              <Send className="size-2.5 text-emerald-500" /> {formatNumber(summary.counts.published)}
            </span>
            <span className="inline-flex items-center gap-1" title="Pending posts">
              <Clock3 className="size-2.5 text-blue-500" /> {formatNumber(summary.counts.scheduled)}
            </span>
            <span className="inline-flex items-center gap-1" title="Likes">
              <ThumbsUp className="size-2.5 text-blue-400" /> {formatNumber(summary.engagement.likes)}
            </span>
            <span className="inline-flex items-center gap-1" title="Comments">
              <MessageCircle className="size-2.5 text-violet-400" />{" "}
              {formatNumber(summary.engagement.comments)}
            </span>
          </div>
        )}
        {!page.can_publish && (
          <p className="mt-1 text-[10.5px] leading-relaxed text-amber-600 dark:text-amber-400">
            {isInstagram
              ? "Reconnect Facebook and allow Instagram publishing."
              : isFacebook
              ? "Your Facebook user needs an Admin or Editor role on this Page. Ask a Page admin to update your role, then reconnect."
              : "Your LinkedIn member needs a Super Admin or Content Admin role on this page. Ask a page admin to update your role, then reconnect."}
          </p>
        )}
      </div>
      <ChevronRight className="mt-1 size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
    </Link>
  );
}

function YouTubeCard({ account, demo }: { account: SocialAccount; demo: boolean }) {
  const status = STATUS[account.status];
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <TargetAvatar
            name={account.display_name}
            src={account.avatar_url}
            provider="youtube"
            className="size-11"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <CardTitle className="truncate">{account.display_name}</CardTitle>
              <Badge variant={status.variant}>{status.label}</Badge>
            </div>
            <CardDescription>Publishes Shorts from the composer.</CardDescription>
          </div>
        </div>
        <DisconnectAccountButton
          accountId={account.id}
          accountName={account.display_name}
          disabled={demo}
        />
      </CardHeader>
    </Card>
  );
}

function PlatformSection({
  icon: Icon,
  title,
  count,
  empty,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  count: number;
  empty: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="pt-4">
      <h2 className="border-border mb-3 flex items-center gap-2 border-b pb-2 text-[17px] font-semibold">
        <Icon className="size-4" /> {title}
        <span className="text-muted-foreground text-[13px] font-normal tabular-nums">{count}</span>
      </h2>
      {count === 0 ? (
        <p className="text-muted-foreground text-[13.5px]">{empty}</p>
      ) : (
        <div className="space-y-3">{children}</div>
      )}
    </section>
  );
}

function AccountCard({
  account,
  pages,
  summaries,
  demo,
  organizationScopesConfigured,
}: {
  account: SocialAccount;
  pages: SocialPage[];
  summaries: Record<string, TargetSummary>;
  demo: boolean;
  organizationScopesConfigured: boolean;
}) {
  const status = STATUS[account.status];
  // Instagram has its own section, so a Facebook login lists only its Pages here.
  const accountPages = pages.filter(
    (page) => page.social_account_id === account.id && page.provider !== "instagram",
  );
  const scopes = new Set(account.scopes ?? []);
  const isFacebook = account.provider === "facebook";
  const mockAccount = isFacebook
    ? isMockFacebookAccountId(account.provider_account_id)
    : isMockProviderAccountId(account.provider_account_id);
  const platform = isFacebook ? "Facebook" : "LinkedIn";

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <TargetAvatar
            name={account.display_name}
            src={account.avatar_url}
            provider={account.provider}
            className="size-11"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <CardTitle className="truncate">{account.display_name}</CardTitle>
              <Badge variant={status.variant}>{status.label}</Badge>
              {mockAccount && <Badge variant="outline">Mock</Badge>}
            </div>
            <CardDescription className="truncate">
              {mockAccount
                ? `Simulated account — no real ${platform} token`
                : `${account.email ?? (isLinkedInPagesAccount(account.provider_account_id) ? "Company pages only" : `${platform} login`)} · ${accountPages.length} ${
                    isFacebook ? "Page" : "company page"
                  }${accountPages.length === 1 ? "" : "s"}`}
            </CardDescription>
          </div>
        </div>
        <DisconnectAccountButton
          accountId={account.id}
          accountName={account.display_name}
          disabled={demo}
        />
      </CardHeader>
      <CardContent className="space-y-4">
        {account.status !== "connected" && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2.5 text-[11.5px] leading-relaxed text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            {account.last_error ??
              `${platform} needs you to reconnect this account before it can publish again.`}
          </div>
        )}

        <div>
          {!isFacebook &&
            organizationScopesConfigured &&
            !mockAccount &&
            !hasOrganizationPublishScope(account.scopes) && (
              <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2.5 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">Waiting on LinkedIn approval.</span> LINKFLOW
                  asked for the company-page scopes, but this connection was granted personal
                  permissions only. Personal posting works now; once the Community Management API is
                  approved for the app, click{" "}
                  <a
                    href="/api/linkedin/connect"
                    className="font-semibold underline underline-offset-2"
                  >
                    Reconnect
                  </a>{" "}
                  to unlock page publishing — no code or env change needed.
                </span>
              </div>
            )}
          {isFacebook && !mockAccount && !scopes.has("pages_manage_posts") && (
            <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2.5 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="font-semibold">Facebook publishing is blocked.</span> This
                connection was granted{" "}
                {scopes.has("pages_show_list") ? "Page listing" : "no Page"} permissions but not{" "}
                <code className="font-semibold">pages_manage_posts</code>, so every Page post fails
                with <span className="font-semibold">(#200) Permissions error</span>. Add{" "}
                <code className="font-semibold">pages_manage_posts</code> and{" "}
                <code className="font-semibold">pages_read_engagement</code> to your Facebook Login
                for Business configuration (or remove{" "}
                <code className="font-semibold">FACEBOOK_LOGIN_CONFIG_ID</code> so FACEBOOK_SCOPES is
                used), then click{" "}
                <a
                  href="/api/facebook/connect"
                  className="font-semibold underline underline-offset-2"
                >
                  Reconnect
                </a>{" "}
                and approve the Page.
              </span>
            </div>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-center gap-1.5">
            {isFacebook ? (
              <Facebook className="size-3 text-muted-foreground" />
            ) : (
              <Building2 className="size-3 text-muted-foreground" />
            )}
            <p className="text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">
              {isFacebook ? "Facebook Pages" : "Company pages"}
            </p>
          </div>
          {accountPages.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed border-border px-3 py-2.5 text-[11px]">
              {isFacebook
                ? "No Facebook Pages returned. LINKFLOW only lists Pages where your role can create content."
                : "No company pages returned. LINKFLOW only lists pages where you are an Administrator or Content Admin."}
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {accountPages.map((page) => (
                <PageRow key={page.id} page={page} summary={summaries[page.id]} />
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

type AccountsSearchParams = {
  error?: string;
  notice?: string;
  connected?: string;
  provider?: string;
  mock?: string;
};

/**
 * A short, honest checklist for the one workflow that always causes support
 * questions: publishing as a company page. Each row is derived from live state
 * (env scopes, granted token scopes, page ACLs) so the next action is obvious.
 */
function CompanyPageChecklist({
  organizationScopesConfigured,
  accounts,
  pages,
  hasConnectedAccount,
}: {
  organizationScopesConfigured: boolean;
  accounts: SocialAccount[];
  pages: SocialPage[];
  hasConnectedAccount: boolean;
}) {
  const orgGranted = accounts.some(
    (account) =>
      account.status === "connected" &&
      hasOrganizationPublishScope(account.scopes) &&
      hasOrganizationAdminScope(account.scopes),
  );
  const publishable = pages.filter((page) => page.can_publish).length;

  const steps = [
    {
      label: "App requests company-page scopes",
      ready: organizationScopesConfigured,
      detail: organizationScopesConfigured
        ? "LINKEDIN_SCOPES includes w_organization_social + r_organization_admin."
        : "Add both org scopes to LINKEDIN_SCOPES. Safe to do now: while approval is pending LINKFLOW falls back to personal scopes instead of failing.",
    },
    {
      label: "LinkedIn approved the app",
      ready: orgGranted,
      detail: orgGranted
        ? "The connected account carries the organization scopes."
        : "Request the Community Management API under Products in the LinkedIn developer app, then reconnect. Review can take days to weeks.",
    },
    {
      label: "Your LinkedIn member is a page admin",
      ready: pages.length > 0,
      detail:
        pages.length > 0
          ? `${pages.length} page${pages.length === 1 ? "" : "s"} visible to this account.`
          : "A page admin must add you as Super Admin or Content Admin (Page → Admin tools → Manage admins), then reconnect.",
    },
    {
      label: "Page can publish",
      ready: publishable > 0,
      detail:
        publishable > 0
          ? `${publishable} page${publishable === 1 ? "" : "s"} ready — choose it as the target in Planner or Composer.`
          : "Every visible page is read-only or still pending approval.",
    },
  ];

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2">
            <Building2 className="size-4 text-primary" /> Company page checklist
          </CardTitle>
          <CardDescription>
            Four conditions must line up before a page can publish. This updates live from your
            connection.
          </CardDescription>
        </div>
        {publishable > 0 ? (
          <Badge variant="success">Ready</Badge>
        ) : (
          <Badge variant="warning">In progress</Badge>
        )}
      </CardHeader>
      <CardContent className="space-y-2">
        {steps.map((step, index) => (
          <div
            key={step.label}
            className="flex items-start gap-2.5 rounded-xl border border-border/70 bg-muted/25 px-3 py-2.5"
          >
            {step.ready ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
            ) : (
              <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-border text-[9px] font-bold text-muted-foreground">
                {index + 1}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-semibold">{step.label}</p>
              <p className="text-muted-foreground mt-0.5 text-[10.5px] leading-relaxed">
                {step.detail}
              </p>
            </div>
          </div>
        ))}
        {organizationScopesConfigured && !orgGranted && hasConnectedAccount && (
          <Button asChild variant="outline" size="sm" className="mt-1">
            <a href="/api/linkedin/connect">
              <RefreshCw className="size-3.5" /> Reconnect to retry the org scopes
            </a>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function OAuthResultBanner({
  error,
  notice,
  connected,
  provider,
  mock,
}: AccountsSearchParams) {
  if (!error && connected !== "1" && !notice) return null;

  const message = error || notice;
  const success = !error && connected === "1";
  const platform =
    provider === "youtube" ? "YouTube" : provider === "facebook" ? "Facebook" : "LinkedIn";

  return (
    <div
      role={error ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[11.5px] leading-relaxed",
        success
          ? "border-emerald-500/25 bg-emerald-500/[0.06] text-emerald-700 dark:text-emerald-300"
          : error
            ? "border-destructive/25 bg-destructive/[0.06] text-destructive"
            : "border-blue-500/25 bg-blue-500/[0.06] text-blue-700 dark:text-blue-300",
      )}
    >
      {success ? (
        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
      ) : error ? (
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
      ) : (
        <RefreshCw className="mt-0.5 size-3.5 shrink-0" />
      )}
      <span className="min-w-0 flex-1">
        <span className="font-semibold">
          {success
            ? mock === "1"
              ? `Mock ${platform} connected.`
              : `${platform} connected.`
            : error
              ? `${platform} connection failed.`
              : `${platform} connection update.`}
        </span>{" "}
        {message ??
          "Your account is connected. Reload this page if it does not appear below."}
      </span>
      <Link
        href="/accounts"
        className="shrink-0 font-semibold underline underline-offset-2 hover:no-underline"
      >
        Dismiss
      </Link>
    </div>
  );
}

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<AccountsSearchParams>;
}) {
  const [session, overview, analytics, params] = await Promise.all([
    requireSession(),
    getAccountsOverview(),
    getTargetAnalytics(),
    searchParams,
  ]);
  const summaries: Record<string, TargetSummary> = {};
  for (const target of analytics.targets) {
    if (target.pageId) summaries[target.pageId] = target;
  }
  const configured = isLinkedInConfigured();
  const mock = isLinkedInMockMode();
  const facebookConfigured = isFacebookConfigured();
  const facebookMock = isFacebookMockMode();
  const requestedScopes = getLinkedInScopes().split(/\s+/).filter(Boolean);
  const requestedSplit = splitRequestedScopes(requestedScopes);
  const organizationScopesConfigured =
    hasOrganizationPublishScope(requestedSplit.organization) &&
    hasOrganizationAdminScope(requestedSplit.organization);
  const youtubeConfigured = isYouTubeConfigured();
  const accountsOn = (provider: SocialAccount["provider"]) =>
    overview.accounts.filter((account) => account.provider === provider);
  const instagramPages = overview.pages.filter((page) => page.provider === "instagram");
  const linkedinAccounts = overview.accounts.filter((account) => account.provider === "linkedin");
  const linkedinPages = overview.pages.filter((page) => page.provider === "linkedin");

  return (
    <div>
      <PageHeader
        title="Accounts"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ConnectButton demo={session.demo} configured={configured} mock={mock} size="sm" />
            <ConnectFacebookButton
              demo={session.demo}
              configured={facebookConfigured}
              mock={facebookMock}
              size="sm"
            />
            {isLinkedInPagesConfigured() && !session.demo && (
              <Button asChild variant="secondary" size="sm">
                <a href="/api/linkedin/pages/connect">
                  <Linkedin className="size-4" /> Connect LinkedIn Page
                </a>
              </Button>
            )}
            {youtubeConfigured && !session.demo && (
              <Button asChild variant="secondary" size="sm">
                <a href="/api/youtube/connect">
                  <Youtube className="size-4" /> Connect YouTube
                </a>
              </Button>
            )}
          </div>
        }
      />

      <div className="space-y-4">
        <OAuthResultBanner {...params} />

        {mock && !session.demo && (
          <div className="flex items-start gap-2.5 rounded-xl border border-blue-500/25 bg-blue-500/[0.06] px-4 py-3 text-[11.5px] leading-relaxed text-blue-700 dark:text-blue-300">
            <RefreshCw className="mt-0.5 size-3.5 shrink-0" />
            <span>
              <span className="font-semibold">Mock publishing is enabled.</span> Posts are simulated
              and marked with a mock provider ID. This is for workflow testing only — nothing reaches
              LinkedIn. Set <code className="rounded bg-blue-500/10 px-1">LINKEDIN_MOCK_MODE=false</code>{" "}
              to publish for real.
            </span>
          </div>
        )}

        {facebookMock && !session.demo && (
          <div className="flex items-start gap-2.5 rounded-xl border border-blue-500/25 bg-blue-500/[0.06] px-4 py-3 text-[11.5px] leading-relaxed text-blue-700 dark:text-blue-300">
            <Facebook className="mt-0.5 size-3.5 shrink-0" />
            <span>
              <span className="font-semibold">Mock Facebook is enabled.</span> Facebook posts are
              simulated and marked with a mock provider ID. Nothing reaches Meta. Set{" "}
              <code className="rounded bg-blue-500/10 px-1">FACEBOOK_MOCK_MODE=false</code> to publish
              for real.
            </span>
          </div>
        )}

        {!configured && !session.demo && mock && (
          <div className="flex items-start gap-2.5 rounded-xl border border-blue-500/25 bg-blue-500/[0.06] px-4 py-3 text-[11.5px] leading-relaxed text-blue-700 dark:text-blue-300">
            <FlaskConical className="mt-0.5 size-3.5 shrink-0" />
            <span>
              <span className="font-semibold">No LinkedIn app configured — mock connect is active.</span>{" "}
              <em>Connect mock LinkedIn</em> creates a simulated account so you can test scheduling,
              the queue and the every-minute publisher. Add{" "}
              <code className="rounded bg-blue-500/10 px-1">LINKEDIN_CLIENT_ID</code> and{" "}
              <code className="rounded bg-blue-500/10 px-1">LINKEDIN_CLIENT_SECRET</code> to use real
              OAuth.
            </span>
          </div>
        )}

        {!configured && !session.demo && !mock && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-4 py-3 text-[11.5px] leading-relaxed text-amber-700 dark:text-amber-300">
            <KeyRound className="mt-0.5 size-3.5 shrink-0" />
            <span>
              <span className="font-semibold">LinkedIn credentials are missing.</span> Add{" "}
              <code className="rounded bg-amber-500/10 px-1">LINKEDIN_CLIENT_ID</code> and{" "}
              <code className="rounded bg-amber-500/10 px-1">LINKEDIN_CLIENT_SECRET</code> to your
              environment, then restart the app. Read the{" "}
              <Link href="/setup" className="font-semibold underline underline-offset-2">
                setup guide
              </Link>
              .
            </span>
          </div>
        )}

        {overview.accounts.length === 0 ? (
          <EmptyState
            icon={Facebook}
            title="No social account connected"
            description="Connect your LinkedIn profile or company page, or a Facebook Page you manage. LINKFLOW requests only the permissions it needs."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <ConnectButton demo={session.demo} configured={configured} mock={mock} />
                <ConnectFacebookButton
                  demo={session.demo}
                  configured={facebookConfigured}
                  mock={facebookMock}
                />
              </div>
            }
          />
        ) : (
          <div className="space-y-6">
            <PlatformSection
              icon={Facebook}
              title="Facebook"
              count={accountsOn("facebook").length}
              empty="No Facebook login connected."
            >
              {accountsOn("facebook").map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  pages={overview.pages}
                  summaries={summaries}
                  demo={session.demo}
                  organizationScopesConfigured={organizationScopesConfigured}
                />
              ))}
            </PlatformSection>

            <PlatformSection
              icon={Instagram}
              title="Instagram"
              count={instagramPages.length}
              empty="Connect Facebook and select a Page that has an Instagram professional account."
            >
              <p className="text-muted-foreground text-[13px]">Connected through Facebook.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {instagramPages.map((page) => (
                  <PageRow key={page.id} page={page} summary={summaries[page.id]} />
                ))}
              </div>
            </PlatformSection>

            <PlatformSection
              icon={Youtube}
              title="YouTube"
              count={accountsOn("youtube").length}
              empty="No YouTube channel connected."
            >
              {accountsOn("youtube").map((account) => (
                <YouTubeCard key={account.id} account={account} demo={session.demo} />
              ))}
            </PlatformSection>

            <PlatformSection
              icon={Linkedin}
              title="LinkedIn"
              count={accountsOn("linkedin").length}
              empty="No LinkedIn account connected."
            >
              {accountsOn("linkedin").map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  pages={overview.pages}
                  summaries={summaries}
                  demo={session.demo}
                  organizationScopesConfigured={organizationScopesConfigured}
                />
              ))}
              {!session.demo && !isLinkedInPagesConfigured() && (
                <details className="text-[13.5px]">
                  <summary className="text-muted-foreground hover:text-foreground cursor-pointer">
                    Posting to a LinkedIn company page
                  </summary>
                  <div className="mt-3">
                <CompanyPageChecklist
                  organizationScopesConfigured={organizationScopesConfigured}
                  accounts={linkedinAccounts}
                  pages={linkedinPages}
                  hasConnectedAccount={linkedinAccounts.length > 0}
                />
                  </div>
                </details>
              )}

            </PlatformSection>
          </div>
        )}
      </div>
    </div>
  );
}

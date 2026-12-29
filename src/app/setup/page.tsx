import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  getAppUrl,
  isBackendConfigured,
  isFacebookConfigured,
  isYouTubeConfigured,
  isLinkedInConfigured,
} from "@/lib/env";
import { getLinkedInRedirectUri } from "@/lib/linkedin/oauth";
import { getFacebookRedirectUri } from "@/lib/facebook/oauth";
import { getYouTubeRedirectUri } from "@/lib/youtube/oauth";
import { isStorageConfigured } from "@/lib/storage";
import { isTokenKeyConfigured } from "@/lib/tokens/crypto";

export const metadata: Metadata = { title: "Setup guide" };
export const dynamic = "force-dynamic";

export default function SetupPage() {
  const appUrl = getAppUrl();
  const backendReady = isBackendConfigured();
  const checks = [
    {
      label: "Amplify backend",
      ready: backendReady,
      detail: "Database and sign-in. Amplify sets this up on every deployment.",
    },
    {
      label: "Media storage",
      ready: isStorageConfigured(),
      detail: "An S3 bucket connected to the app as an Amplify integration.",
    },
    {
      label: "Token encryption",
      ready: isTokenKeyConfigured(),
      detail: "The TOKEN_ENCRYPTION_KEY secret, at least 32 random characters.",
    },
    {
      label: "Publisher",
      ready: Boolean(process.env.PUBLISHER_URL?.trim() && process.env.CRON_SECRET?.trim()),
      detail: "The Lambda function, as PUBLISHER_URL and CRON_SECRET.",
    },
    {
      label: "LinkedIn app",
      ready: isLinkedInConfigured(),
      detail: `Redirect URL: ${getLinkedInRedirectUri(appUrl)}`,
    },
    {
      label: "Facebook app (optional)",
      ready: isFacebookConfigured(),
      detail: `Redirect URL: ${getFacebookRedirectUri(appUrl)}`,
    },
    {
      label: "YouTube app (optional)",
      ready: isYouTubeConfigured(),
      detail: `Redirect URL: ${getYouTubeRedirectUri(appUrl)}`,
    },
  ];

  return (
    <div className="min-h-dvh">
      <header className="border-b border-border/70 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" aria-label="LINKFLOW home">
            <Logo />
          </Link>
          <Badge variant="outline" className="ml-1">
            Setup
          </Badge>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Button asChild variant="gradient" size="sm">
              <Link href={backendReady ? "/dashboard" : "/"}>
                {backendReady ? "Open dashboard" : "Home"} <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle>What this deployment has</CardTitle>
            <CardDescription>
              The steps for anything missing are in docs/DEPLOYMENT.md in the repository.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {checks.map((check) => (
              <div
                key={check.label}
                className="flex items-start gap-2.5 rounded-xl border border-border/70 px-3 py-2.5"
              >
                {check.ready ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                ) : (
                  <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground/40" />
                )}
                <div className="min-w-0">
                  <p className="text-[11.5px] font-semibold">
                    {check.label}: {check.ready ? "ready" : "missing"}
                  </p>
                  <p className="text-muted-foreground mt-0.5 text-[10.5px] break-words">
                    {check.detail}
                  </p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

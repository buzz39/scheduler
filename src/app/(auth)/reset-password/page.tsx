import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { Button } from "@/components/ui/button";
import { isBackendConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Choose a new password" };
// Read the environment and the emailed token at request time.
export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  if (!isBackendConfigured()) {
    redirect("/setup");
  }

  // The emailed link lands here with ?token=, or ?error= once it has expired.
  const { token, error } = await searchParams;
  if (!token || error) {
    return (
      <div className="text-center">
        <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-amber-500/12 text-amber-500">
          <ShieldAlert className="size-6" />
        </div>
        <h1 className="font-display text-2xl font-bold tracking-[-0.03em]">Reset link expired</h1>
        <p className="text-muted-foreground mt-2 text-[12.5px] leading-relaxed">
          Password reset links are single-use and expire after one hour. Request a new one and we
          will email you a fresh link.
        </p>
        <Button asChild variant="gradient" className="mt-6 w-full">
          <Link href="/forgot-password">Request a new link</Link>
        </Button>
      </div>
    );
  }

  return <ResetPasswordForm token={token} />;
}

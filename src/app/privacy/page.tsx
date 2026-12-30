import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Privacy policy" };
export const dynamic = "force-dynamic";

/** Public. The platforms' app reviews ask for a link to it. */
export default function PrivacyPage() {
  const company = process.env.LEGAL_ENTITY_NAME?.trim();
  const email = process.env.PRIVACY_CONTACT_EMAIL?.trim();
  const address = process.env.LEGAL_ADDRESS?.trim();
  // A policy that names nobody is worse than none.
  if (!company || !email) notFound();

  const link = "text-primary underline underline-offset-2";

  return (
    <main className="mx-auto max-w-2xl px-5 py-12 text-[15px] leading-relaxed [&_h2]:mt-8 [&_h2]:mb-2 [&_h2]:text-[17px] [&_h2]:font-semibold [&_li]:mt-1 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
      <h1 className="text-[28px] font-bold">Privacy policy</h1>
      <p>
        LINKFLOW is a tool for writing, scheduling and publishing social media posts, operated by{" "}
        {company}
        {address ? `, ${address}` : ""}.
      </p>

      <h2>What we store</h2>
      <ul>
        <li>Your sign-in email address and name.</li>
        <li>
          For each account you connect: its ID, name, picture, email where the platform provides it,
          the pages or channels you manage, the permissions you granted and your role.
        </li>
        <li>Access tokens issued by the platform, encrypted. We never receive your password.</li>
        <li>Your posts, the images and videos you upload, and when and where they were published.</li>
        <li>Like, comment and share counts for posts published through LINKFLOW.</li>
      </ul>

      <h2>How we use it</h2>
      <p>
        Only to show you your accounts and posts, to publish what you ask us to publish, and to keep
        the service working and secure. We do not sell it, use it for advertising or combine it with
        data from elsewhere.
      </p>

      <h2>Who receives it</h2>
      <p>
        The platforms you connect (LinkedIn, Meta for Facebook and Instagram, and Google for YouTube)
        receive what you publish. Amazon Web Services hosts the service and its data.
      </p>
      <p>
        YouTube features use YouTube API Services, so the{" "}
        <a className={link} href="https://www.youtube.com/t/terms">YouTube Terms of Service</a> and the{" "}
        <a className={link} href="https://policies.google.com/privacy">Google Privacy Policy</a> also
        apply. You can remove access at{" "}
        <a className={link} href="https://myaccount.google.com/permissions">Google permissions</a>.
      </p>

      <h2>Cookies</h2>
      <p>We use cookies only to keep you signed in and to remember your display preferences.</p>

      <h2>Keeping and deleting data</h2>
      <p>
        Disconnecting an account on the Accounts screen deletes its stored tokens and account details.
        You can delete posts at any time; this does not remove what is already published on a
        platform. To have your LINKFLOW account and all its data deleted, or to get a copy, email{" "}
        <a className={link} href={`mailto:${email}`}>{email}</a>.
      </p>

      <h2>Changes and contact</h2>
      <p>
        We will update this page when the policy changes. Questions:{" "}
        <a className={link} href={`mailto:${email}`}>{email}</a>.
      </p>
    </main>
  );
}

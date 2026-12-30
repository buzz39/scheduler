import { signedUrls } from "@/lib/storage";
import type { BackendClient } from "@/lib/backend/server";
import type { Post, PostWithRelations } from "@/lib/types";

type AccountRow = {
  id: string;
  display_name: string;
  avatar_url: string | null;
  provider: "linkedin" | "facebook";
  provider_account_id: string;
  status: "connected" | "needs_reconnect" | "disconnected";
};

type PageRow = {
  id: string;
  name: string;
  logo_url: string | null;
  provider_page_id: string;
  provider: "linkedin" | "facebook" | "instagram";
};

type MediaRow = {
  id: string;
  workspace_id: string;
  post_id: string;
  user_id: string;
  storage_path: string;
  cover_path: string | null;
  mime_type: string;
  alt_text: string | null;
  size_bytes: number | null;
  created_at: string;
};

export async function hydratePosts(
  backend: BackendClient,
  posts: Post[],
): Promise<PostWithRelations[]> {
  if (posts.length === 0) return [];

  const accountIds = Array.from(
    new Set(posts.map((post) => post.social_account_id).filter(Boolean)),
  ) as string[];
  const pageIds = Array.from(
    new Set(posts.map((post) => post.social_page_id).filter(Boolean)),
  ) as string[];
  const postIds = posts.map((post) => post.id);

  const [accountsResult, pagesResult, mediaResult] = await Promise.all([
    accountIds.length
      ? backend
          .from("social_accounts")
          .select("id, display_name, avatar_url, provider, provider_account_id, status")
          .in("id", accountIds)
      : Promise.resolve({ data: [], error: null }),
    pageIds.length
      ? backend
          .from("social_pages")
          .select("id, name, logo_url, provider_page_id, provider")
          .in("id", pageIds)
      : Promise.resolve({ data: [], error: null }),
    backend
      .from("post_media")
      .select("id, workspace_id, post_id, user_id, storage_path, cover_path, mime_type, alt_text, size_bytes, created_at")
      .in("post_id", postIds),
  ]);

  const accountMap = new Map(
    ((accountsResult.data ?? []) as AccountRow[]).map((account) => [account.id, account]),
  );
  const pageMap = new Map(
    ((pagesResult.data ?? []) as PageRow[]).map((page) => [page.id, page]),
  );
  const mediaMap = new Map(
    ((mediaResult.data ?? []) as MediaRow[]).map((media) => [media.post_id, media]),
  );

  return posts.map((post) => {
    const account = post.social_account_id ? accountMap.get(post.social_account_id) : null;
    const page = post.social_page_id ? pageMap.get(post.social_page_id) : null;
    const media = mediaMap.get(post.id) ?? null;
    return {
      ...post,
      media,
      account: account
        ? {
            id: account.id,
            display_name: account.display_name,
            avatar_url: account.avatar_url,
            provider: account.provider,
            provider_account_id: account.provider_account_id,
            status: account.status,
          }
        : null,
      page: page
        ? {
            id: page.id,
            name: page.name,
            logo_url: page.logo_url,
            provider_page_id: page.provider_page_id,
            provider: page.provider,
          }
        : null,
    };
  });
}

/** The posts come from RLS-filtered queries, which is the access check. */
export async function signedMediaUrls(
  posts: PostWithRelations[],
): Promise<Record<string, string>> {
  const paths = posts
    .flatMap((post) => [post.media?.storage_path, post.media?.cover_path])
    .filter((path): path is string => Boolean(path));
  return signedUrls(paths);
}

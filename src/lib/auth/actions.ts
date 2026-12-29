"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  authRequest,
  isSessionCookieName,
  readSessionCookie,
  sessionCookieHeader,
  sessionCookieOptions,
} from "@/lib/backend/auth";
import { getAppUrl } from "@/lib/env";
import { safeNextPath } from "@/lib/auth/redirect";

const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address");
const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(72, "Password is too long");

export type AuthState = { error?: string; message?: string; fieldErrors?: Record<string, string> };

const UNAVAILABLE = "Sign-in is unavailable right now. Please try again in a moment.";

/** Calls the backend's auth API; `error` is a message fit to show. */
async function callAuth(path: string, body: unknown, cookie?: string) {
  let response: Response;
  try {
    response = await authRequest(path, { method: "POST", body, cookie, origin: getAppUrl() });
  } catch {
    return { response: null, code: "", error: UNAVAILABLE };
  }
  if (response.ok) return { response, code: "", error: null };

  const failure = (await response.json().catch(() => null)) as {
    code?: string;
    message?: string;
  } | null;
  const code = failure?.code ?? "";
  return { response, code, error: parseAuthError(response.status, code, failure?.message) };
}

function parseAuthError(status: number, code: string, message?: string) {
  if (status === 429) return "Too many attempts. Please wait a moment and try again.";
  if (code === "INVALID_EMAIL_OR_PASSWORD") return "Incorrect email or password.";
  if (code === "EMAIL_NOT_VERIFIED")
    return "Please confirm your email address before signing in. We've sent you a new link.";
  if (code.startsWith("USER_ALREADY_EXISTS")) return "An account with this email already exists.";
  if (code === "PASSWORD_TOO_SHORT") return "Choose a stronger password (at least 8 characters).";
  if (code === "INVALID_TOKEN") return "That reset link is invalid or has expired. Request a new one.";
  return status >= 500 ? UNAVAILABLE : (message ?? UNAVAILABLE);
}

const verificationUrl = () => `${getAppUrl()}/login?reason=confirmed`;

export async function signInAction(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const parsed = z
    .object({ email: emailSchema, password: z.string().min(1, "Password is required") })
    .safeParse({ email: formData.get("email"), password: formData.get("password") });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] = issue.message;
    return { error: "Please check the highlighted fields.", fieldErrors };
  }

  const { response, code, error } = await callAuth("/sign-in/email", parsed.data);
  if (code === "EMAIL_NOT_VERIFIED") {
    await callAuth("/send-verification-email", {
      email: parsed.data.email,
      callbackURL: verificationUrl(),
    });
  }
  if (error) return { error };

  const session = readSessionCookie(response!);
  if (!session) return { error: UNAVAILABLE };
  (await cookies()).set(session.name, session.value, sessionCookieOptions(session));

  redirect(safeNextPath(formData.get("next")));
}

export async function signUpAction(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const parsed = z
    .object({
      fullName: z.string().trim().min(2, "Enter your full name").max(80),
      email: emailSchema,
      password: passwordSchema,
      acceptTerms: z.literal("on", { message: "Please accept the terms to continue" }),
    })
    .safeParse({
      fullName: formData.get("fullName"),
      email: formData.get("email"),
      password: formData.get("password"),
      acceptTerms: formData.get("acceptTerms"),
    });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] = issue.message;
    return { error: "Please check the highlighted fields.", fieldErrors };
  }

  const { error } = await callAuth("/sign-up/email", {
    email: parsed.data.email,
    password: parsed.data.password,
    name: parsed.data.fullName,
    callbackURL: verificationUrl(),
  });
  if (error) return { error };

  return {
    message: "Check your inbox to confirm your email address, then sign in.",
  };
}

async function clearSession() {
  const store = await cookies();
  for (const { name } of store.getAll()) {
    if (!isSessionCookieName(name)) continue;
    // A __Host- cookie is only cleared by a Set-Cookie that is also Secure.
    store.set(name, "", sessionCookieOptions({ name, value: "", maxAge: 0 }));
  }
}

export async function signOutAction() {
  const cookie = sessionCookieHeader((await cookies()).getAll());
  if (cookie) await callAuth("/sign-out", {}, cookie);
  await clearSession();
  revalidatePath("/", "layout");
  redirect("/login");
}

export async function forgotPasswordAction(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) return { error: "Enter a valid email address." };

  const { error } = await callAuth("/request-password-reset", {
    email: parsed.data,
    redirectTo: `${getAppUrl()}/reset-password`,
  });
  if (error) return { error };

  return {
    message:
      "If an account exists for that email, a secure reset link is on its way. The link expires in one hour.",
  };
}

export async function updatePasswordAction(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const parsed = z
    .object({
      password: passwordSchema,
      confirm: z.string(),
    })
    .refine((value) => value.password === value.confirm, {
      message: "Passwords do not match",
      path: ["confirm"],
    })
    .safeParse({ password: formData.get("password"), confirm: formData.get("confirm") });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] = issue.message;
    return { error: "Please check the highlighted fields.", fieldErrors };
  }

  const token = z.string().min(1).safeParse(formData.get("token"));
  if (!token.success) return { error: "Your reset session has expired. Request a new link." };

  const { error } = await callAuth("/reset-password", {
    token: token.data,
    newPassword: parsed.data.password,
  });
  if (error) return { error };

  await clearSession();
  redirect("/login?reason=password_updated");
}

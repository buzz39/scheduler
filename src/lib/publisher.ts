/**
 * Tells the publisher that what is due has changed, so it can book its next
 * wake-up. Best-effort: its six-hourly run picks up anything a failed call
 * leaves behind.
 */
export async function wakePublisher() {
  const url = process.env.PUBLISHER_URL?.trim();
  const secret = process.env.CRON_SECRET?.trim();
  if (!url || !secret) return;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "x-cron-secret": secret },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error(`Publisher wake-up failed: HTTP ${response.status}`);
  } catch (error) {
    console.error("Publisher wake-up failed", error instanceof Error ? error.message : error);
  }
}

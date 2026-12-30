import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { QueueView } from "@/components/queue/queue-view";
import { getQueueData } from "@/lib/data/queue";

export const metadata: Metadata = { title: "Queue" };
export const dynamic = "force-dynamic";

export default async function QueuePage() {
  const data = await getQueueData();

  return (
    <div>
      <PageHeader
        title="Queue"
      />
      <QueueView data={data} />
    </div>
  );
}

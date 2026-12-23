import { ListApp } from "../../components/review/ListApp.tsx";
import { Trouble } from "../../components/review/Trouble.tsx";
import { attempt } from "../../server/attempt.ts";
import { queue } from "../../server/reviews.ts";

export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ why?: string }> }) {
  const { why } = await searchParams, loaded = attempt(queue);
  if ("problem" in loaded) return <Trouble title="The reviews could not be opened." reason={loaded.problem} />;
  return <ListApp initial={loaded.ok} why={why} />;
}

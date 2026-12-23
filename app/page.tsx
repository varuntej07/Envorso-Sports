import { StadiumApp } from "../components/review/StadiumApp.tsx";
import { Trouble } from "../components/review/Trouble.tsx";
import { attempt } from "../server/attempt.ts";
import { queue } from "../server/reviews.ts";
import { shots } from "../server/shots.ts";

export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ fan?: string }> }) {
  const { fan } = await searchParams, loaded = attempt(queue);
  if ("problem" in loaded) return <Trouble title="The reviews could not be opened." reason={loaded.problem} />;
  return <StadiumApp initial={loaded.ok} photos={shots()} focus={loaded.ok.rows.some((r) => r.fan === fan) ? fan! : null} />;
}

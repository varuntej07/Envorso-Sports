import type { Metadata } from "next";
import { FanSeat } from "../../../components/review/FanSeat.tsx";
import { Trouble } from "../../../components/review/Trouble.tsx";
import { soldShares } from "../../../lib/sections.ts";
import { attempt } from "../../../server/attempt.ts";
import { seatPass } from "../../../server/reviews.ts";
import { shots } from "../../../server/shots.ts";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your view, Seattle Seawolves", robots: { index: false } };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, loaded = attempt(() => seatPass(token, true));
  // The full reason goes to the server log. It names files, which a fan has no use for.
  if ("problem" in loaded) return <Trouble title="Your seats could not be loaded." reason="The club's ticket records are not available right now. Your link still works, so try it again in a few minutes." />;
  if (!loaded.ok) return <Trouble title="This link does not work." reason="It may have been copied without its last characters. Open it again from your message.">{null}</Trouble>;
  return <FanSeat token={token} initial={loaded.ok} photos={shots()} sold={soldShares} />;
}

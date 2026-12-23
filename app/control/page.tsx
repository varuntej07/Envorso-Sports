import { ControlApp } from "../../components/review/ControlApp.tsx";
import { Trouble } from "../../components/review/Trouble.tsx";
import { attempt } from "../../server/attempt.ts";
import { control } from "../../server/reviews.ts";

export const dynamic = "force-dynamic";
export default function Page() {
  const loaded = attempt(control);
  return "problem" in loaded ? <Trouble title="The control page could not be opened." reason={loaded.problem} /> : <ControlApp initial={loaded.ok} />;
}

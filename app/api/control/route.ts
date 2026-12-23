import { attempt } from "../../../server/attempt.ts";
import { refuseOtherSites } from "../../../server/origin.ts";
import { configure, control, queue, Refusal } from "../../../server/reviews.ts";

export const dynamic = "force-dynamic";
export function GET() {
  const page = attempt(control);
  return "problem" in page ? Response.json({ error: page.problem, code: "failed" }, { status: 500 }) : Response.json(page.ok);
}

export async function POST(request: Request) {
  const refused = refuseOtherSites(request);
  if (refused) return refused;
  try {
    configure(await request.json());
    return Response.json({ control: control(), queue: queue() });
  } catch (error) {
    if (error instanceof Refusal) return Response.json({ error: error.message, code: error.code }, { status: 409 });
    console.error(error);
    return Response.json({ error: error instanceof Error ? error.message : "Unknown error.", code: "failed" }, { status: 500 });
  }
}

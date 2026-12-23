import { attempt } from "../../../server/attempt.ts";
import { refuseOtherSites } from "../../../server/origin.ts";
import { act, queue, Refusal, Unconfirmed } from "../../../server/reviews.ts";

export const dynamic = "force-dynamic";
export function GET() {
  const list = attempt(queue);
  return "problem" in list ? Response.json({ error: list.problem, code: "failed" }, { status: 500 }) : Response.json(list.ok);
}

export async function POST(request: Request) {
  const refused = refuseOtherSites(request);
  if (refused) return refused;
  const body = await request.text();
  if (body.length > 8192) return Response.json({ error: "Request too large.", code: "too_large" }, { status: 413 });
  try {
    return Response.json(await act(JSON.parse(body)));
  } catch (error) {
    if (error instanceof Refusal) return Response.json({ error: error.message, code: error.code }, { status: 409 });
    if (error instanceof SyntaxError) return Response.json({ error: "The request was not valid JSON.", code: "bad_json" }, { status: 400 });
    console.error(error);
    if (error instanceof Unconfirmed) return Response.json({ error: error.message, code: "unconfirmed" }, { status: 500 });
    return Response.json({ error: `Nothing was sent. ${error instanceof Error ? error.message : "Unknown error."}`, code: "failed" }, { status: 500 });
  }
}

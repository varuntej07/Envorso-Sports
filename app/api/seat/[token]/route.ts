import { refuseOtherSites } from "../../../../server/origin.ts";
import { buy, Refusal } from "../../../../server/reviews.ts";

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const refused = refuseOtherSites(request);
  if (refused) return refused;
  try {
    return Response.json(buy((await params).token));
  } catch (error) {
    if (error instanceof Refusal) return Response.json({ error: error.message, code: error.code }, { status: 409 });
    console.error(error);
    return Response.json({ error: "The ticket records could not be saved, so the purchase did not go through. Nothing was charged. Try again in a minute.", code: "failed" }, { status: 500 });
  }
}

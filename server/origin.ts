/** Browsers say where a request came from. Another website must not be able to approve or buy through this server. */
export function refuseOtherSites(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  return site && site !== "same-origin" ? Response.json({ error: "This request came from another site, so it was refused.", code: "other_site" }, { status: 403 }) : null;
}

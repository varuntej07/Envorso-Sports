/** One way to ask the server for a change. A failure always throws a sentence a person can act on. */
export async function post<T>(url: string, body?: unknown): Promise<T> {
  let response: Response;
  try { response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw Error("The server did not answer, so this may not have been saved. Reload the page before you try again."); }
  const reply = await response.json();
  if (!response.ok) throw Error(reply.error ?? `The server answered ${response.status}.`);
  return reply as T;
}

/** A page that could not load says why, and offers the one thing worth trying. */
export function Trouble({ title, reason, children }: { title: string; reason: string; children?: React.ReactNode }) {
  return <main className="lost"><h1>{title}</h1><p>{reason}</p>{children === undefined ? <p><a href="">Try again</a></p> : children}</main>;
}

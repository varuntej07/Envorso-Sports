import Link from "next/link";

export function Header({ here, stopped = false }: { here: "stadium" | "list" | "control"; stopped?: boolean }) {
  const links = [["stadium", "/", "Stadium"], ["list", "/list", "List"], ["control", "/control", "Control"]] as const;
  return (
    <header className="top">
      <Link href="/" className="mark">Matchday</Link>
      <nav aria-label="Views">{links.map(([id, href, name]) => <Link key={id} href={href} aria-current={here === id ? "page" : undefined}>{name}</Link>)}</nav>
      <p className={stopped ? "sending off" : "sending"}>{stopped ? "Sending is stopped" : "Seattle Seawolves front office"}</p>
    </header>
  );
}

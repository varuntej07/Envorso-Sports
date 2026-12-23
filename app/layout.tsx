import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";

export const metadata: Metadata = { title: "Matchday: fan offers", description: "Review win-back offers from the seat the fan left behind.", robots: { index: false } };
export const viewport: Viewport = { themeColor: "#14233b" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}

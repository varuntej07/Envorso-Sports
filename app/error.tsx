"use client";
import { Trouble } from "../components/review/Trouble.tsx";

export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  return <Trouble title="This page stopped working." reason={`${error.message}${error.digest ? ` The server log has the details under ${error.digest}.` : ""}`} />;
}

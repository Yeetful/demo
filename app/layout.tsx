import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "yeetful · x402 travel agent",
  description:
    "An agent that pays for TripAdvisor data and Anthropic inference over x402 — one wallet, two services.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

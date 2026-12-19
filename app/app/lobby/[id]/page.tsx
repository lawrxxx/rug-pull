import type { Metadata } from "next";
import { Suspense } from "react";
import Game from "@/components/Game";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const title = `Join Rug Pull lobby #${id}`;
  const description = "One of us is the dev. Join the lobby, stake, and help find them before they rug us.";
  return {
    title,
    description,
    openGraph: { title, description, images: ["/opengraph-image"] },
    twitter: { card: "summary_large_image", title, description, images: ["/opengraph-image"] },
  };
}

export default async function LobbyPage({ params }: Props) {
  const { id } = await params;
  return (
    <Suspense>
      <Game id={id} />
    </Suspense>
  );
}

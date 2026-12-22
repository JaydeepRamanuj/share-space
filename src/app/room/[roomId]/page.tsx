import { Suspense } from "react";
import { RoomLoading } from "@/components/room/room-status-screen";
import { RoomView } from "@/components/room/room-view";

export const metadata = { title: "Room · share-space" };

async function RoomFromParams({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  return <RoomView roomId={roomId} />;
}

export default function RoomPage({ params }: PageProps<"/room/[roomId]">) {
  return (
    <Suspense fallback={<RoomLoading />}>
      <RoomFromParams params={params} />
    </Suspense>
  );
}

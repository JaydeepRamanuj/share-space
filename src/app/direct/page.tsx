import { DirectHeader } from "@/components/direct/direct-header";
import { DirectView } from "@/components/direct/direct-view";
import { DirectTransferCard } from "@/components/home/direct-transfer-card";

export const metadata = { title: "Direct transfer · share-space" };

/** `/direct?role=host|guest` (docs/specs/10-ui.md). Without a role: pick one. */
export default async function DirectPage({ searchParams }: PageProps<"/direct">) {
  const { role } = await searchParams;
  return (
    <div className="flex min-h-dvh flex-col">
      <DirectHeader />
      {role === "host" || role === "guest" ? (
        <DirectView role={role} />
      ) : (
        <main className="mx-auto w-full max-w-xl flex-1 px-4 py-10 md:py-16">
          <h1 className="sr-only">Direct transfer</h1>
          <DirectTransferCard />
        </main>
      )}
    </div>
  );
}

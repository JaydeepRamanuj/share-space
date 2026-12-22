import { Smartphone } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

const STEPS = ["Your phone shows a 6-digit PIN", "Type it on your computer", "Check the codes match, approve, send"];

export function DirectTransferCard() {
  return (
    <section
      aria-labelledby="direct-title"
      className="flex flex-col gap-6 rounded-2xl border bg-card p-6 sm:p-8"
    >
      <div className="flex gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-info-bg text-info">
          <Smartphone className="size-6" aria-hidden />
        </span>
        <div className="space-y-1">
          <h2 id="direct-title" className="text-2xl font-semibold tracking-tight">
            Direct transfer
          </h2>
          <p className="text-muted-foreground">
            Phone to computer, straight from one device to the other. Nothing is stored anywhere.
          </p>
        </div>
      </div>

      <ol className="space-y-4">
        {STEPS.map((step, i) => (
          <li key={step} className="flex items-center gap-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">
              {i + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>

      <div className="mt-auto space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Button asChild size="lg" className="h-12 rounded-xl text-base">
            <Link href="/direct?role=host">Show a PIN</Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-12 rounded-xl text-base">
            <Link href="/direct?role=guest">Enter a PIN</Link>
          </Button>
        </div>
        <p className="text-center text-sm text-caption">Tip: open this page on your phone and tap Show a PIN</p>
      </div>
    </section>
  );
}

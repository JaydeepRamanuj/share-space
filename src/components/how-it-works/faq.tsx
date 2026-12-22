import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";

/** FAQ for /how-it-works (spec 08). Each answer must stay true of the implementation. */
const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: "Can you read my files?",
    a: (
      <>
        No. Room messages and files are encrypted in your browser with a key that never reaches our server, so we
        only store scrambled data. Direct transfer goes from device to device and is never stored at all.
      </>
    ),
  },
  {
    q: "What if I lose the link?",
    a: (
      <>
        We can&apos;t give it back: we never had the key. Ask someone who is still in the room to send it again
        with Copy link or the QR code. If no one has it, the room can&apos;t be opened and is deleted when its timer ends.
      </>
    ),
  },
  {
    q: "Why is there a 10 MB limit?",
    a: (
      <>
        Files are encrypted and decrypted in your browser&apos;s memory in one go, and direct transfer keeps the
        whole file in memory too, so the limit keeps phones responsive. It also keeps the free service free. A room
        holds up to 20 files and 50 MB in total.
      </>
    ),
  },
  {
    q: "What happens when the timer ends?",
    a: (
      <>
        The room&apos;s messages and files are deleted. The room owner can also delete it earlier. For a short
        while afterwards we keep only the room&apos;s ID and its times, so people who open the link see
        &quot;This room has expired&quot; instead of an error. Then that goes too.
      </>
    ),
  },
  {
    q: "Does direct transfer work on any network?",
    a: (
      <>
        On most home and office Wi-Fi, yes. Some strict networks, like certain offices or mobile data, block direct
        connections. Those need a TURN relay, and if none is set up you&apos;ll see &quot;Couldn&apos;t connect
        directly&quot; after about 15 seconds. Try both devices on the same Wi-Fi, or use a room instead.
      </>
    ),
  },
];

export function HowItWorksFaq() {
  return (
    <Accordion type="multiple" className="rounded-[14px] border bg-card px-5">
      {FAQ.map(({ q, a }, i) => (
        <AccordionItem key={q} value={`faq-${i}`}>
          <AccordionTrigger className="min-h-12 items-center py-3 text-base">{q}</AccordionTrigger>
          <AccordionContent className="max-w-[680px] text-sm leading-relaxed text-muted-foreground">
            {a}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

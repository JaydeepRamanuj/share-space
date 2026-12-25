import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";

/** FAQ for /how-it-works (spec 08). Each answer must stay true of the implementation. */
const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: "Can you read my files?",
    a: (
      <>
        No. Room messages and files are encrypted in your browser with a key that never reaches our server, so we
        only store scrambled data. Direct transfer goes from device to device and is never stored on a server.
      </>
    ),
  },
  {
    q: "What if I lose the link?",
    a: (
      <>
        We can&apos;t give it back: we never had the key. Ask someone who is still in the room to send it again
        with Copy link or the QR code. If no one has it, the room can&apos;t be opened and is deleted when its timer ends.
        If this device remembers your rooms, open it again from &quot;Your rooms&quot; on the home page.
      </>
    ),
  },
  {
    q: "What's stored on my device?",
    a: (
      <>
        Only in this browser: your display name and avatar, and, while &quot;Remember rooms on this device&quot; is
        on, the rooms you created or joined with their keys, so you can open them again from the home page. None of it
        is sent to our server. When a room expires its key is deleted and only its name and dates stay under
        &quot;Past rooms&quot;. Forget removes one room, the switch removes them all, and &quot;Clear everything on
        this device&quot; or clearing your browser&apos;s site data removes the rest. Large files you receive by direct
        transfer also wait here until you save them. They are deleted when you leave the page, or the next time you
        open share-space if the browser was closed first.
      </>
    ),
  },
  {
    q: "Why is there a 10 MB limit?",
    a: (
      <>
        In rooms, files are encrypted and decrypted in your browser&apos;s memory in one go, so the limit keeps
        phones responsive. It also keeps the free service free. A room holds up to 20 files and 50 MB in total. Direct
        transfer over the internet has the same 10 MB limit per file. On the same Wi-Fi there is no limit: only the
        free space on the receiving device counts.
      </>
    ),
  },
  {
    q: "What happens when the timer ends?",
    a: (
      <>
        The room&apos;s messages and files are deleted. Before that, the room owner can extend the time (a room
        never has more than 2 hours left) or delete it earlier. For a short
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
        directly&quot; after about 15 seconds. Try both devices on the same Wi-Fi, or use a room instead. Some
        guest Wi-Fi networks stop devices from reaching each other at all.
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

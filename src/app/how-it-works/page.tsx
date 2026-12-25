import { Globe, Monitor, Server, Smartphone } from "lucide-react";
import Link from "next/link";
import { SiteHeader } from "@/components/common/site-header";
import { Flow, FlowNode, FlowWire } from "@/components/how-it-works/flow";
import { HowItWorksFaq } from "@/components/how-it-works/faq";
import { cn } from "@/lib/utils";

export const metadata = {
  title: "How it works · share-space",
  description:
    "How share-space rooms and direct transfer work, what happens to your data, and what WebRTC, STUN and TURN mean.",
};

/*
 * Every statement here must be true of the implementation (spec 08). Sources:
 * rooms + encryption: specs 02, 03, 06, src/lib/crypto.ts, src/lib/limits.ts, D-009, D-032;
 * direct transfer: specs 07 and 13, src/lib/direct/*, D-033 to D-036.
 */

const TOC = [
  { href: "#use-rooms", label: "Using rooms" },
  { href: "#use-direct", label: "Using direct transfer" },
  { href: "#encryption", label: "Encryption" },
  { href: "#webrtc", label: "WebRTC, STUN and TURN" },
  { href: "#glossary", label: "Glossary" },
  { href: "#faq", label: "Questions" },
];

const GLOSSARY = [
  ["WebRTC", "Browser feature for direct device-to-device connections."],
  ["Signaling", "Swapping connection details before the direct link exists."],
  ["NAT", "How routers share one public address among many devices."],
  ["STUN", "Server that tells a device its public address."],
  ["TURN", "Relay used when a direct path is blocked. Sees only encrypted data."],
  ["ICE", "Tries all paths (local, public, relay) and picks the best."],
  ["DTLS", "Encryption that protects every WebRTC connection."],
  ["AES-GCM", "The lock we use on room messages and files."],
  ["End-to-end", "Only the people with the key can read it, not us."],
] as const;

export default function HowItWorksPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-[1040px] flex-1 flex-col gap-16 px-4 pt-10 pb-20 sm:gap-[72px] sm:px-6 sm:pt-14">
        <div className="flex flex-col gap-4">
          <h1 className="text-4xl leading-[1.1] font-bold tracking-tight sm:text-[44px]">How share-space works</h1>
          <p className="max-w-[680px] text-lg leading-relaxed text-muted-foreground">
            A plain-language tour: how to use it, what happens to your data, and how a file travels from your phone
            to your computer without being stored anywhere.
          </p>
          <nav aria-label="On this page" className="mt-2">
            <ul className="flex flex-wrap gap-2">
              {TOC.map((t) => (
                <li key={t.href}>
                  <a
                    href={t.href}
                    className="inline-flex min-h-10 items-center rounded-full border bg-card px-3 text-sm text-zinc-700 hover:border-zinc-300 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    {t.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <Section
          id="use-rooms"
          eyebrow="Using rooms"
          title="Share with a group in four steps"
          lead="A room is a temporary shared feed. Everyone with the link can read and post, even after the person who sent something has left."
        >
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Step n={1} title="Create a room">
              Choose how long it lasts. Your browser makes a secret key.
            </Step>
            <Step n={2} title="Share the link or QR">
              The key is inside the link, after the #. Send it only to people you trust.
            </Step>
            <Step n={3} title="Friends pick a nickname">
              No sign-up. They open the link, type a name and they&apos;re in.
            </Step>
            <Step n={4} title="Post text, code and files">
              Up to 10 MB per file. Everything is deleted when the timer ends.
            </Step>
          </ol>
        </Section>

        <Section
          id="use-direct"
          eyebrow="Using direct transfer"
          title="Phone to computer, no cables, no cloud"
          lead="Best for moving photos or files between your own devices. They connect to each other directly, so nothing is uploaded."
        >
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Step
              n={1}
              title="Phone: Show a PIN"
              visual={
                <div className="rounded-lg border bg-background p-2 text-center font-mono text-[22px] font-semibold">
                  482 917
                </div>
              }
            >
              A new PIN every 2 minutes. Only one device can use it.
            </Step>
            <Step
              n={2}
              title="Computer: Enter the PIN"
              visual={
                <div className="flex justify-center gap-1">
                  {["4", "8", "2", ""].map((d, i) => (
                    <span
                      key={i}
                      className={cn(
                        "flex h-[34px] w-[26px] items-center justify-center rounded-md border font-mono font-semibold",
                        d ? "border-zinc-300" : "border-brand",
                      )}
                    >
                      {d}
                    </span>
                  ))}
                </div>
              }
            >
              The two devices find each other.
            </Step>
            <Step
              n={3}
              title="Compare codes, approve"
              visual={
                <div className="rounded-lg bg-brand-bg p-2 text-center font-mono text-lg font-semibold text-teal-800">
                  7KQ4-M2XP
                </div>
              }
            >
              Same 8 characters on both screens? Tap Approve on the phone. The phone also shows the
              computer&apos;s browser, system and network address.
            </Step>
            <Step
              n={4}
              title="Send either way"
              visual={
                <div className="my-3 h-2 rounded-full bg-muted">
                  <div className="h-2 w-[64%] rounded-full bg-brand" />
                </div>
              }
            >
              Files, photos and text. Any size on the same Wi-Fi, up to 10 MB each over the internet. Tap End
              session when you&apos;re done.
            </Step>
          </ol>
        </Section>

        <Section
          id="encryption"
          eyebrow="What happens to your data"
          title="We store your room, but we can't read it"
          lead="Everything is locked in your browser before it is sent. The key lives in the link, and browsers never send the part after # to a server. So our server only ever holds scrambled data, and deletes even that when time is up."
        >
          <figure className="rounded-[14px] border bg-card px-6 py-8">
            <Flow className="mx-auto max-w-3xl">
              <FlowNode icon={Monitor} label="Your browser" value={'"see you at 6"'} tone="brand" />
              <FlowWire label="locks with key" sublabel="AES-256-GCM" className="sm:pt-[18px]" />
              <FlowNode icon={Server} label="Our server" value={'"q8Zr…xT2="'} />
              <FlowWire label="unlocks with same key" sublabel="from the #link" className="sm:pt-[18px]" />
              <FlowNode icon={Smartphone} label="Friend's phone" value={'"see you at 6"'} tone="pink" />
            </Flow>
            <figcaption className="sr-only">
              Your browser locks the message &quot;see you at 6&quot; with the room key using AES-256-GCM. Our server
              stores only scrambled text. Your friend&apos;s phone unlocks it with the same key, which it reads from
              the part of the link after the #.
            </figcaption>
          </figure>

          <div className="flex flex-col gap-2 rounded-[14px] border bg-card px-5 py-[18px]">
            <h3 className="text-[13px] font-medium text-zinc-500">Anatomy of a room link</h3>
            <p className="font-mono text-[15px] break-all">
              <span className="text-muted-foreground">share-space.app/room/</span>
              <span className="rounded bg-info-bg px-1 text-info">k7QpVb2x</span>
              <span className="text-muted-foreground">#</span>
              <span className="rounded bg-brand-bg px-1 text-teal-800">Hq3…secret-key…Zp</span>
            </p>
            <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
              <li>
                <b className="font-semibold text-info">Room ID</b>: sent to the server so it knows which room
              </li>
              <li>
                <b className="font-semibold text-teal-800">Key</b>: stays in your browser, never sent
              </li>
            </ul>
            <p className="text-[13px] text-muted-foreground">
              Once the page has read the key, it removes it from the address bar, so it doesn&apos;t end up in
              screenshots or your browser history. Copy link and the QR code put it back.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2 rounded-[14px] border bg-card p-5">
              <h3 className="font-semibold">What our server can see</h3>
              <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-muted-foreground">
                <li>The room ID and when the room expires</li>
                <li>When each item was posted, how many there are and how big they are</li>
                <li>IP addresses, briefly, to limit abuse</li>
              </ul>
            </div>
            <div className="flex flex-col gap-2 rounded-[14px] border bg-card p-5">
              <h3 className="font-semibold">What it can&apos;t see</h3>
              <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-muted-foreground">
                <li>Your messages, code and file contents</li>
                <li>File names and types</li>
                <li>Nicknames and avatars</li>
                <li>The key</li>
                <li>
                  In direct transfer, the browser, system and address shown when a device connects: they go device to
                  device, never through our server
                </li>
              </ul>
            </div>
          </div>
        </Section>

        <Section
          id="webrtc"
          eyebrow="How direct transfer works"
          title="WebRTC: browsers talking directly"
          lead="WebRTC is built into every modern browser, the same tech behind video calls. It lets two devices open a private channel to each other. The hard part is finding each other on the internet, which takes three helpers."
        >
          <div className="grid gap-3 md:grid-cols-2">
            <Card>
              <CardTitle n={1}>Signaling: the introduction</CardTitle>
              <figure>
                <Flow>
                  <FlowNode icon={Smartphone} label="Phone" size="sm" />
                  <FlowWire variant="dashed" label={'"here\'s how to reach me"'} className="sm:pt-[21px]" />
                  <FlowNode icon={Globe} label="PeerJS server" size="sm" tone="amber" />
                  <FlowWire variant="dashed" label="passes it on" className="sm:pt-[21px]" />
                  <FlowNode icon={Monitor} label="Computer" size="sm" />
                </Flow>
                <figcaption className="sr-only">
                  The phone sends a note saying how to reach it to the PeerJS server, which passes it on to the
                  computer.
                </figcaption>
              </figure>
              <Small>
                The PIN is like a meeting point. A small connection server (PeerJS) passes short notes between the
                devices: how to reach each other, including network addresses. It never sees your files or text.
                Once the devices are connected, the PIN is released and no one else can use it.
              </Small>
            </Card>
            <Card>
              <CardTitle n={2}>STUN: &quot;what&apos;s my address?&quot;</CardTitle>
              <p className="rounded-[10px] bg-background p-3.5 font-mono text-xs leading-[1.7] text-zinc-700">
                Phone: &quot;What do I look like from outside?&quot;
                <br />
                STUN: &quot;You&apos;re 203.0.113.7, port 51820&quot;
              </p>
              <Small>
                Your Wi-Fi router hides your device behind one shared address (this is called NAT). A STUN server
                tells each device its public address so the other can aim for it. We use Google&apos;s public STUN
                server.
              </Small>
            </Card>
          </div>

          <Card className="gap-5">
            <CardTitle n={3}>Connect: direct when possible, relayed when not</CardTitle>
            <div className="grid gap-4 md:grid-cols-2">
              <figure className="flex flex-col gap-3.5 rounded-xl border border-brand-border bg-brand-bg p-5">
                <h4 className="text-[13px] font-semibold text-teal-800 uppercase">Usually (most networks)</h4>
                <Flow>
                  <FlowNode icon={Smartphone} label="Phone" size="sm" tone="white" />
                  <FlowWire variant="thick" label="direct, encrypted" labelTone="brand" className="sm:pt-[3px]" />
                  <FlowNode icon={Monitor} label="Computer" size="sm" tone="white" />
                </Flow>
                <figcaption className="text-sm leading-relaxed text-teal-800">
                  Data goes straight between devices. Fastest, nothing in the middle.
                </figcaption>
              </figure>
              <figure className="flex flex-col gap-3.5 rounded-xl border border-amber-200 bg-warning-bg p-5">
                <h4 className="text-[13px] font-semibold text-warning uppercase">
                  Strict networks (some offices, mobile data)
                </h4>
                <Flow>
                  <FlowNode icon={Smartphone} label="Phone" size="sm" tone="white" />
                  <FlowWire variant="amber" className="sm:pt-5" />
                  <FlowNode icon={Server} label="TURN relay" size="sm" tone="white-amber" />
                  <FlowWire variant="amber" className="sm:pt-5" />
                  <FlowNode icon={Monitor} label="Computer" size="sm" tone="white" />
                </Flow>
                <figcaption className="text-sm leading-relaxed text-amber-900">
                  If a firewall blocks the direct path, a TURN server can forward the data, when one is set up for
                  this site. It&apos;s still encrypted end to end, so the relay can&apos;t read it. Without one,
                  you&apos;ll see &quot;Couldn&apos;t connect directly&quot;. Use a room instead.
                </figcaption>
              </figure>
            </div>
            <Small>
              Trying every possible path and picking the best one is called{" "}
              <b className="font-semibold text-foreground">ICE</b>. It happens automatically in a second or two. On the
              same Wi-Fi the path normally stays inside your network, and both screens say so.
            </Small>
            <Small>
              Want to be sure? Turn on <b className="font-semibold text-foreground">Same Wi-Fi only</b> under the PIN.
              The phone then refuses any connection that isn&apos;t on your local network, and ends the session if it
              leaves it. The page itself and the introduction in step 1 still use the internet; your files and text
              don&apos;t.
            </Small>
          </Card>

          <div className="grid gap-3 md:grid-cols-2">
            <Card className="gap-3.5">
              <h3 className="text-[17px] font-semibold">Why compare the 8-character code?</h3>
              <Small>
                Anyone could try guessing a PIN. Each device&apos;s connection has a unique fingerprint, and the
                code is made from both. If someone sneaked in between, the codes would differ, so you&apos;d decline.
                No files or text are sent either way until the phone approves. Before that, the computer only tells
                the phone its browser, system and device type, and the phone reads the computer&apos;s network
                address from the connection. Both can be faked, so the code is what counts. We never look up a
                location.
              </Small>
              <p className="flex items-center justify-center gap-2">
                <span className="sr-only">For example, both screens show 7KQ4-M2XP.</span>
                <CodeChip />
                <span aria-hidden className="text-lg text-brand">
                  =
                </span>
                <CodeChip />
              </p>
            </Card>
            <Card className="gap-3.5">
              <h3 className="text-[17px] font-semibold">How a file travels</h3>
              <Small>
                The file is cut into small pieces (16 KB each), sent in order, and put back together on the other
                side. If the receiver falls behind, the sender waits, so big files don&apos;t choke the connection.
                At the end, a checksum confirms the file arrived intact. Until you save them, received files wait in
                the browser on the receiving device, and are deleted when you leave.
              </Small>
              <div aria-hidden className="flex items-center gap-[3px]">
                {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                  <span
                    key={i}
                    className={cn(
                      "h-[18px] flex-1 rounded-[3px]",
                      i < 4 ? "bg-brand" : i === 4 ? "bg-teal-300" : "bg-border",
                    )}
                  />
                ))}
              </div>
            </Card>
          </div>
        </Section>

        <Section id="glossary" eyebrow="Glossary" title="The jargon, in one line each">
          <dl className="grid rounded-[14px] border bg-card sm:grid-cols-2 lg:grid-cols-3">
            {GLOSSARY.map(([term, def]) => (
              <div key={term} className="flex flex-col gap-1 p-4">
                <dt className="font-mono text-sm font-bold">{term}</dt>
                <dd className="text-sm leading-relaxed text-muted-foreground">{def}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section id="faq" eyebrow="Questions" title="Common questions">
          <HowItWorksFaq />
        </Section>

        <div className="flex flex-col items-start gap-3 rounded-[14px] border bg-card p-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-semibold">Ready to share something?</p>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/"
              className="inline-flex h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              Create a room
            </Link>
            <Link
              href="/direct"
              className="inline-flex h-11 items-center rounded-lg border bg-card px-4 text-sm font-medium hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              Direct transfer
            </Link>
          </div>
        </div>
      </main>
    </>
  );
}

function Section({
  id,
  eyebrow,
  title,
  lead,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  lead?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-6 flex-col gap-5">
      <p className="text-xs font-semibold tracking-[0.08em] text-brand uppercase">{eyebrow}</p>
      <h2 id={`${id}-title`} className="-mt-2 text-[26px] leading-[1.15] font-bold tracking-tight sm:text-3xl">
        {title}
      </h2>
      {lead && <p className="max-w-[680px] leading-relaxed text-muted-foreground">{lead}</p>}
      {children}
    </section>
  );
}

function Step({
  n,
  title,
  visual,
  children,
}: {
  n: number;
  title: string;
  visual?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <li className="flex flex-col gap-2.5 rounded-[14px] border bg-card p-[18px]">
      <Num n={n} />
      <h3 className="font-semibold">{title}</h3>
      {visual && <div aria-hidden>{visual}</div>}
      <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
    </li>
  );
}

function Num({ n }: { n: number }) {
  return (
    <span
      aria-hidden
      className="flex size-[26px] shrink-0 items-center justify-center rounded-full bg-primary text-[13px] font-semibold text-primary-foreground"
    >
      {n}
    </span>
  );
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-4 rounded-[14px] border bg-card p-6", className)}>{children}</div>;
}

function CardTitle({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <h3 className="flex items-center gap-2.5 text-[17px] font-semibold">
      <Num n={n} />
      <span>
        <span className="sr-only">Step {n}: </span>
        {children}
      </span>
    </h3>
  );
}

function Small({ children }: { children: React.ReactNode }) {
  return <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>;
}

function CodeChip() {
  return (
    <span aria-hidden className="rounded-lg bg-brand-bg px-2.5 py-2 font-mono font-semibold text-teal-800">7KQ4-M2XP</span>
  );
}

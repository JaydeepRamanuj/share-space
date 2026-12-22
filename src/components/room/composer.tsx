"use client";

import { ArrowRight, Plus } from "lucide-react";
import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { SendResult } from "@/hooks/use-room-feed";
import { KB, LIMITS } from "@/lib/limits";
import { utf8Bytes } from "@/lib/validation";

type Props = {
  onSend: (text: string) => Promise<SendResult>;
  disabled?: boolean;
};

const TOO_LONG = `This message is too long (max ${LIMITS.maxTextPlaintextBytes / KB} KB). Send long text as a file.`;

/** Shared state and checks for both layouts. */
function useComposer({ onSend, disabled }: Props) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const canSend = !disabled && text.trim().length > 0;

  async function submit() {
    if (!canSend) return;
    if (utf8Bytes(text) > LIMITS.maxTextPlaintextBytes) {
      setError(TOO_LONG);
      return;
    }
    const value = text;
    // Clear at once: the message shows in the feed as "Sending…" and can be retried there.
    setText("");
    setError(null);
    const res = await onSend(value);
    if (!res.ok) toast.error(res.message);
  }

  return {
    text,
    error,
    canSend,
    submit,
    onChange: (v: string) => {
      setText(v);
      if (error) setError(null);
    },
  };
}

/** Desktop composer (room-desktop.png): Tabs, text area, "Send". Enter sends, Shift+Enter adds a line. */
export function DesktopComposer(props: Props) {
  const id = useId();
  const c = useComposer(props);

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void c.submit();
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void c.submit();
  }

  return (
    <form
      onSubmit={onSubmit}
      aria-label="Post to the room"
      className="sticky bottom-4 z-10 rounded-2xl border bg-card p-3 shadow-lg shadow-black/5"
    >
      <Tabs defaultValue="text">
        <TabsList className="h-10 gap-1 bg-transparent p-0">
          <TabsTrigger value="text" className="h-9 flex-none px-4 data-active:bg-muted data-active:shadow-none">
            Text
          </TabsTrigger>
          <TabsTrigger value="snippet" disabled title="Coming soon" className="h-9 flex-none px-4">
            Code snippet
          </TabsTrigger>
          <TabsTrigger value="file" disabled title="Coming soon" className="h-9 flex-none px-4">
            File
          </TabsTrigger>
        </TabsList>
        <TabsContent value="text" className="flex flex-col gap-2">
          <label htmlFor={id} className="sr-only">
            Message
          </label>
          <Textarea
            id={id}
            value={c.text}
            onChange={(e) => c.onChange(e.target.value)}
            onKeyDown={onKeyDown}
            disabled={props.disabled}
            placeholder="Write something"
            aria-invalid={c.error ? true : undefined}
            aria-describedby={c.error ? `${id}-error` : `${id}-hint`}
            className="max-h-72 min-h-20 resize-none border-0 bg-transparent px-3 text-base shadow-none focus-visible:ring-0 md:text-base dark:bg-transparent"
          />
          {c.error && (
            <p id={`${id}-error`} role="alert" className="px-3 text-sm text-destructive">
              {c.error}
            </p>
          )}
          <div className="flex items-center justify-between gap-3 pl-3">
            <p id={`${id}-hint`} className="text-sm text-caption">
              Encrypted before it leaves this device
            </p>
            <Button type="submit" disabled={!c.canSend} className="h-11 rounded-xl px-6 text-base">
              Send
            </Button>
          </div>
        </TabsContent>
      </Tabs>
    </form>
  );
}

/**
 * Phone composer (room-phone-joined.png): + button, message field, round send button.
 * Enter adds a new line on phones; the send button sends (D-017).
 */
export function PhoneComposer(props: Props) {
  const id = useId();
  const c = useComposer(props);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void c.submit();
  }

  return (
    <form
      onSubmit={onSubmit}
      aria-label="Post to the room"
      className="sticky bottom-0 z-10 border-t bg-card px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      {c.error && (
        <p id={`${id}-error`} role="alert" className="px-1 pb-2 text-sm text-destructive">
          {c.error}
        </p>
      )}
      <div className="flex items-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled
          title="Snippets and files are coming soon"
          aria-label="Add a snippet or file (coming soon)"
          className="size-11 shrink-0 rounded-full"
        >
          <Plus aria-hidden />
        </Button>
        <label htmlFor={id} className="sr-only">
          Message
        </label>
        <Textarea
          id={id}
          value={c.text}
          onChange={(e) => c.onChange(e.target.value)}
          disabled={props.disabled}
          placeholder="Message"
          rows={1}
          aria-invalid={c.error ? true : undefined}
          aria-describedby={c.error ? `${id}-error` : undefined}
          className="max-h-40 min-h-11 flex-1 resize-none rounded-3xl bg-muted/40 px-4 py-2.5 text-base md:text-base"
        />
        <Button
          type="submit"
          size="icon"
          disabled={!c.canSend}
          aria-label="Send"
          className="size-11 shrink-0 rounded-full"
        >
          <ArrowRight aria-hidden />
        </Button>
      </div>
    </form>
  );
}

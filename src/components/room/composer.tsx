"use client";

import { ArrowRight, Plus, Upload } from "lucide-react";
import { useId, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { SendResult } from "@/hooks/use-room-feed";
import { KB, LIMITS, MB } from "@/lib/limits";
import { utf8Bytes } from "@/lib/validation";

type Props = {
  onSend: (text: string) => Promise<SendResult>;
  /** Files picked with the file chooser. */
  onFiles: (files: File[]) => void;
  disabled?: boolean;
};

/** A hidden multi-file input and a function that opens it. */
function useFilePicker(onFiles: (files: File[]) => void) {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref}
      type="file"
      multiple
      hidden
      data-testid="file-input"
      onChange={(e: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        // Reset so picking the same file again still fires a change.
        e.target.value = "";
        if (files.length > 0) onFiles(files);
      }}
    />
  );
  return { input, open: () => ref.current?.click() };
}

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
  const picker = useFilePicker(props.onFiles);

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
          <TabsTrigger value="file" className="h-9 flex-none px-4 data-active:bg-muted data-active:shadow-none">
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
            placeholder="Write something, or drop files anywhere on the page"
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
        <TabsContent value="file" className="flex flex-col gap-2">
          {picker.input}
          <button
            type="button"
            onClick={picker.open}
            disabled={props.disabled}
            className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/30 px-4 py-6 text-center transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
          >
            <Upload className="size-5 text-caption" aria-hidden />
            <span className="font-medium">Choose files</span>
            <span className="text-sm text-caption">or drop them anywhere on the page</span>
          </button>
          <p className="px-3 text-sm text-caption">
            Max {LIMITS.maxFileBytes / MB} MB per file. Encrypted before it leaves this device
          </p>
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
  const picker = useFilePicker(props.onFiles);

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
        {picker.input}
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={props.disabled}
          onClick={picker.open}
          aria-label="Add files"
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

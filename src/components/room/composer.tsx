"use client";

import { ArrowRight, Code2, Paperclip, Plus, Upload, X } from "lucide-react";
import { useId, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { SendResult } from "@/hooks/use-room-feed";
import { KB, LIMITS, MB } from "@/lib/limits";
import { SNIPPET_LANGUAGES, type SnippetLanguageId } from "@/lib/preview";
import { utf8Bytes } from "@/lib/validation";

type Props = {
  /** `snippet` is a language id for code snippets; unset for plain messages. */
  onSend: (text: string, snippet?: SnippetLanguageId) => Promise<SendResult>;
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
const SNIPPET_TOO_LONG = `This snippet is too long (max ${LIMITS.maxTextPlaintextBytes / KB} KB). Send it as a file.`;

/** Shared state and checks for both layouts. `snippet` is the language when sending code. */
function useComposer({ onSend, disabled }: Props, snippet?: SnippetLanguageId) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const canSend = !disabled && text.trim().length > 0;

  async function submit() {
    if (!canSend) return;
    if (utf8Bytes(text) > LIMITS.maxTextPlaintextBytes) {
      setError(snippet ? SNIPPET_TOO_LONG : TOO_LONG);
      return;
    }
    const value = text;
    // Clear at once: the message shows in the feed as "Sending…" and can be retried there.
    setText("");
    setError(null);
    const res = await onSend(value, snippet);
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

/** Snippet language picker (shadcn Select, spec 05). */
function LanguageSelect({
  value,
  onChange,
  disabled,
  className,
}: {
  value: SnippetLanguageId;
  onChange: (v: SnippetLanguageId) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as SnippetLanguageId)} disabled={disabled}>
      <SelectTrigger aria-label="Snippet language" className={className} data-testid="snippet-language">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {SNIPPET_LANGUAGES.map((l) => (
          <SelectItem key={l.id} value={l.id}>
            {l.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const SNIPPET_TEXTAREA =
  "max-h-72 min-h-28 resize-none border-0 bg-transparent px-3 font-mono text-sm shadow-none focus-visible:ring-0 md:text-sm dark:bg-transparent";

/** Desktop composer (room-desktop.png): Tabs, text area, "Send". Enter sends, Shift+Enter adds a line. */
export function DesktopComposer(props: Props) {
  const id = useId();
  const snippetId = useId();
  const [language, setLanguage] = useState<SnippetLanguageId>("plaintext");
  const c = useComposer(props);
  const sn = useComposer(props, language);
  const picker = useFilePicker(props.onFiles);

  // Snippets keep Enter for new lines; Ctrl/Cmd+Enter sends (spec 10).
  function onSnippetKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void sn.submit();
    }
  }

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
          <TabsTrigger value="snippet" className="h-9 flex-none px-4 data-active:bg-muted data-active:shadow-none">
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
            data-composer-input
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
        <TabsContent value="snippet" className="flex flex-col gap-2">
          <div className="flex items-center gap-2 px-3 pt-1">
            <LanguageSelect value={language} onChange={setLanguage} disabled={props.disabled} className="h-9 min-w-40" />
          </div>
          <label htmlFor={snippetId} className="sr-only">
            Code snippet
          </label>
          <Textarea
            id={snippetId}
            value={sn.text}
            onChange={(e) => sn.onChange(e.target.value)}
            onKeyDown={onSnippetKeyDown}
            disabled={props.disabled}
            placeholder="Paste or type code"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-invalid={sn.error ? true : undefined}
            aria-describedby={sn.error ? `${snippetId}-error` : `${snippetId}-hint`}
            className={SNIPPET_TEXTAREA}
          />
          {sn.error && (
            <p id={`${snippetId}-error`} role="alert" className="px-3 text-sm text-destructive">
              {sn.error}
            </p>
          )}
          <div className="flex items-center justify-between gap-3 pl-3">
            <p id={`${snippetId}-hint`} className="text-sm text-caption">
              Ctrl+Enter to send. Encrypted before it leaves this device
            </p>
            <Button
              type="button"
              onClick={() => void sn.submit()}
              disabled={!sn.canSend}
              className="h-11 rounded-xl px-6 text-base"
            >
              Send snippet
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
  const [language, setLanguage] = useState<SnippetLanguageId | null>(null);
  const text = useComposer(props);
  const snippet = useComposer(props, language ?? undefined);
  const c = language ? snippet : text;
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
      {language && (
        <div className="flex items-center gap-2 pb-2">
          <Code2 className="size-4 text-caption" aria-hidden />
          <span className="text-sm font-medium">Code snippet</span>
          <LanguageSelect value={language} onChange={setLanguage} disabled={props.disabled} className="ml-auto h-11 min-w-36 text-base" />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setLanguage(null)}
            aria-label="Back to message"
            className="size-11"
          >
            <X aria-hidden />
          </Button>
        </div>
      )}
      <div className="flex items-end gap-2">
        {picker.input}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={props.disabled}
              aria-label="Add files or a snippet"
              className="size-11 shrink-0 rounded-full"
            >
              <Plus aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="min-w-48">
            <DropdownMenuItem onSelect={picker.open} className="min-h-11 text-base">
              <Paperclip aria-hidden />
              Files
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setLanguage((l) => l ?? "plaintext")} className="min-h-11 text-base">
              <Code2 aria-hidden />
              Code snippet
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <label htmlFor={id} className="sr-only">
          {language ? "Code snippet" : "Message"}
        </label>
        <Textarea
          id={id}
          data-composer-input
          value={c.text}
          onChange={(e) => c.onChange(e.target.value)}
          disabled={props.disabled}
          placeholder={language ? "Paste or type code" : "Message"}
          rows={1}
          spellCheck={language ? false : undefined}
          aria-invalid={c.error ? true : undefined}
          aria-describedby={c.error ? `${id}-error` : undefined}
          className={
            language
              ? "max-h-56 min-h-24 flex-1 resize-none rounded-2xl bg-muted/40 px-4 py-2.5 font-mono text-base md:text-base"
              : "max-h-40 min-h-11 flex-1 resize-none rounded-3xl bg-muted/40 px-4 py-2.5 text-base md:text-base"
          }
        />
        <Button
          type="submit"
          size="icon"
          disabled={!c.canSend}
          aria-label={language ? "Send snippet" : "Send"}
          className="size-11 shrink-0 rounded-full"
        >
          <ArrowRight aria-hidden />
        </Button>
      </div>
    </form>
  );
}

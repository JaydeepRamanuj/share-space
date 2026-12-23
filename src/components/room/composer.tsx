"use client";

import { ArrowRight, Code2, Paperclip, Plus, Upload, X } from "lucide-react";
import {
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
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
import { looksLikeMarkdown } from "@/lib/detect-markdown";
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

/** Text after pasting `e`'s plain text into its textarea at the selection. */
function textAfterPaste(e: ClipboardEvent<HTMLTextAreaElement>): { pasted: string; next: string } {
  const el = e.currentTarget;
  const pasted = e.clipboardData.getData("text/plain");
  const next = el.value.slice(0, el.selectionStart) + pasted + el.value.slice(el.selectionEnd);
  return { pasted, next };
}

const AUTO = "auto";

/**
 * Snippet language with highlight.js auto-detection (spec 12 §11.2). Until the user picks a
 * language, each paste re-detects it; picking "Detect automatically" detects again. The
 * detector is a dynamic import, so it loads on first paste, not with the room page.
 */
function useSnippetLanguage(initial: SnippetLanguageId) {
  const [language, setLanguage] = useState<SnippetLanguageId>(initial);
  const [hint, setHint] = useState(false);
  const auto = useRef(true);
  const run = useRef(0);

  function detect(text: string) {
    if (!auto.current) return;
    const id = ++run.current;
    void import("@/lib/detect-language")
      .then((m) => m.detectLanguage(text))
      .then(
        (lang) => {
          if (id === run.current && auto.current) setLanguage(lang);
        },
        () => {
          // Detection is a convenience: on failure the language just stays as it is.
        },
      );
  }

  return {
    language,
    /** "Sent as Markdown · Change" is showing. */
    hint,
    detect,
    /** From the Select: a language, or AUTO to detect `text` now. */
    pick(v: string, text: string) {
      setHint(false);
      if (v === AUTO) {
        auto.current = true;
        detect(text);
        return;
      }
      auto.current = false;
      run.current++;
      setLanguage(v as SnippetLanguageId);
    },
    /** Pasted markdown in a plain message: send it as a Markdown snippet. */
    markdown() {
      auto.current = true;
      run.current++;
      setLanguage("markdown");
      setHint(true);
    },
    clearHint: () => setHint(false),
  };
}

/** "Sent as Markdown · Change" (spec 12 §11.1). Change turns it back into a plain message. */
function MarkdownHint({ onChange }: { onChange: () => void }) {
  return (
    <p className="text-sm text-caption" data-testid="markdown-hint">
      Sent as Markdown ·{" "}
      <button
        type="button"
        onClick={onChange}
        className="font-medium text-foreground underline underline-offset-4 hover:no-underline"
        aria-label="Change: send as a plain message"
      >
        Change
      </button>
    </p>
  );
}

/** Snippet language picker (shadcn Select, spec 05), plus "Detect automatically". */
function LanguageSelect({
  value,
  onChange,
  disabled,
  className,
}: {
  value: SnippetLanguageId;
  onChange: (v: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label="Snippet language" className={className} data-testid="snippet-language">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={AUTO}>Detect automatically</SelectItem>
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
  const [tab, setTab] = useState("text");
  const lang = useSnippetLanguage("plaintext");
  const c = useComposer(props);
  const sn = useComposer(props, lang.language);
  const picker = useFilePicker(props.onFiles);
  const snippetRef = useRef<HTMLTextAreaElement>(null);

  // Markdown pasted as a message goes to the snippet tab as Markdown (spec 12 §11.1).
  function onTextPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const { pasted, next } = textAfterPaste(e);
    if (!looksLikeMarkdown(pasted)) return;
    e.preventDefault();
    sn.onChange(next);
    c.onChange("");
    lang.markdown();
    setTab("snippet");
    requestAnimationFrame(() => snippetRef.current?.focus());
  }

  function backToText() {
    c.onChange(sn.text);
    sn.onChange("");
    lang.clearHint();
    setTab("text");
  }

  function sendSnippet() {
    lang.clearHint();
    void sn.submit();
  }

  // Snippets keep Enter for new lines; Ctrl/Cmd+Enter sends (spec 10).
  function onSnippetKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      sendSnippet();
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
      <Tabs value={tab} onValueChange={setTab}>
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
            onPaste={onTextPaste}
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
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-1">
            <LanguageSelect
              value={lang.language}
              onChange={(v) => lang.pick(v, sn.text)}
              disabled={props.disabled}
              className="h-9 min-w-40"
            />
            {lang.hint && <MarkdownHint onChange={backToText} />}
          </div>
          <label htmlFor={snippetId} className="sr-only">
            Code snippet
          </label>
          <Textarea
            id={snippetId}
            ref={snippetRef}
            value={sn.text}
            onChange={(e) => sn.onChange(e.target.value)}
            onKeyDown={onSnippetKeyDown}
            onPaste={(e) => lang.detect(textAfterPaste(e).next)}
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
              onClick={sendSnippet}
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
  const [snippetMode, setSnippetMode] = useState(false);
  const lang = useSnippetLanguage("plaintext");
  const text = useComposer(props);
  const snippet = useComposer(props, lang.language);
  const c = snippetMode ? snippet : text;
  const picker = useFilePicker(props.onFiles);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    lang.clearHint();
    void c.submit();
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const { pasted, next } = textAfterPaste(e);
    if (snippetMode) {
      lang.detect(next);
      return;
    }
    // Markdown pasted as a message becomes a Markdown snippet (spec 12 §11.1).
    if (!looksLikeMarkdown(pasted)) return;
    e.preventDefault();
    snippet.onChange(next);
    text.onChange("");
    lang.markdown();
    setSnippetMode(true);
  }

  function backToText() {
    text.onChange(snippet.text);
    snippet.onChange("");
    lang.clearHint();
    setSnippetMode(false);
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
      {snippetMode && lang.hint && (
        <div className="px-1 pb-2">
          <MarkdownHint onChange={backToText} />
        </div>
      )}
      {snippetMode && (
        <div className="flex items-center gap-2 pb-2">
          <Code2 className="size-4 text-caption" aria-hidden />
          <span className="text-sm font-medium">Code snippet</span>
          <LanguageSelect
            value={lang.language}
            onChange={(v) => lang.pick(v, snippet.text)}
            disabled={props.disabled}
            className="ml-auto h-11 min-w-36 text-base"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              lang.clearHint();
              setSnippetMode(false);
            }}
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
            <DropdownMenuItem onSelect={() => setSnippetMode(true)} className="min-h-11 text-base">
              <Code2 aria-hidden />
              Code snippet
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <label htmlFor={id} className="sr-only">
          {snippetMode ? "Code snippet" : "Message"}
        </label>
        <Textarea
          id={id}
          data-composer-input
          value={c.text}
          onChange={(e) => c.onChange(e.target.value)}
          onPaste={onPaste}
          disabled={props.disabled}
          placeholder={snippetMode ? "Paste or type code" : "Message"}
          rows={1}
          spellCheck={snippetMode ? false : undefined}
          aria-invalid={c.error ? true : undefined}
          aria-describedby={c.error ? `${id}-error` : undefined}
          className={
            snippetMode
              ? "max-h-56 min-h-24 flex-1 resize-none rounded-2xl bg-muted/40 px-4 py-2.5 font-mono text-base md:text-base"
              : "max-h-40 min-h-11 flex-1 resize-none rounded-3xl bg-muted/40 px-4 py-2.5 text-base md:text-base"
          }
        />
        <Button
          type="submit"
          size="icon"
          disabled={!c.canSend}
          aria-label={snippetMode ? "Send snippet" : "Send"}
          className="size-11 shrink-0 rounded-full"
        >
          <ArrowRight aria-hidden />
        </Button>
      </div>
    </form>
  );
}

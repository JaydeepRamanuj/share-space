"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseRoomLink } from "@/lib/validation";

/** Join by pasted link. The pasted text is parsed here and never sent to the server. */
export function JoinRoomForm() {
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseRoomLink(value);
    if (!parsed.ok) {
      setError(
        parsed.reason === "missing_key"
          ? "This link is missing its key. Ask for the full link."
          : "That doesn't look like a room link. Paste the full link you were sent.",
      );
      return;
    }
    setError(null);
    // Clear the field: this page stays mounted (hidden) after navigating, and the link holds the key.
    setValue("");
    router.push(`/room/${parsed.roomId}#${parsed.key}`);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-2">
      <div className="flex gap-3">
        <label htmlFor={id} className="sr-only">
          Room link
        </label>
        <Input
          id={id}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(null);
          }}
          placeholder="Paste a room link"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="h-12 rounded-xl bg-card px-4 text-base"
        />
        <Button type="submit" variant="outline" className="h-12 rounded-xl px-5 text-base">
          Join
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

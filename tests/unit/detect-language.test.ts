import { describe, expect, it } from "vitest";
import { detectLanguage } from "@/lib/detect-language";
import { looksLikeMarkdown, markdownSignals } from "@/lib/detect-markdown";
import { SNIPPET_LANGUAGES, type SnippetLanguageId } from "@/lib/preview";

/** One realistic paste per detectable snippet language (spec 12 §11.2). */
const FIXTURES: Partial<Record<SnippetLanguageId, string>> = {
  javascript: `const express = require("express");
const app = express();

app.get("/", function (req, res) {
  res.send("Hello World");
});

module.exports = app;`,
  typescript: `interface User {
  id: number;
  name: string;
}

export function greet(user: User): string {
  const label: string = \`Hello, \${user.name}\`;
  return label;
}

type Maybe<T> = T | undefined;`,
  json: `{
  "name": "share-space",
  "private": true,
  "version": "1.0.0",
  "scripts": { "dev": "next dev", "build": "next build" },
  "tags": ["a", "b"],
  "enabled": false
}`,
  css: `.card {
  display: flex;
  padding: 1rem 2rem;
  border-radius: 8px;
  color: #333;
}

@media (max-width: 640px) {
  .card { padding: 0.5rem; }
}`,
  html: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Hello</title>
  </head>
  <body>
    <div class="box"><p>Hi there</p></div>
  </body>
</html>`,
  python: `import os

def read_config(path):
    """Read a config file."""
    if not os.path.exists(path):
        return None
    with open(path) as f:
        return f.read()

class Config:
    def __init__(self, data):
        self.data = data`,
  markdown: `# Release notes

Some **important** changes:

- Faster uploads
- See [the docs](https://example.com/docs)`,
  bash: `#!/bin/bash
set -euo pipefail

for f in *.log; do
  if [ -f "$f" ]; then
    echo "Compressing $f"
    gzip "$f"
  fi
done`,
  sql: `SELECT u.id, u.name, COUNT(o.id) AS orders
FROM users u
LEFT JOIN orders o ON o.user_id = u.id
WHERE u.created_at > '2024-01-01'
GROUP BY u.id, u.name
ORDER BY orders DESC;`,
  go: `package main

import (
	"fmt"
	"net/http"
)

func main() {
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "Hello")
	})
	err := http.ListenAndServe(":8080", nil)
	if err != nil {
		panic(err)
	}
}`,
  rust: `use std::collections::HashMap;

fn main() {
    let mut scores: HashMap<String, i32> = HashMap::new();
    scores.insert(String::from("blue"), 10);
    for (key, value) in &scores {
        println!("{}: {}", key, value);
    }
}

impl Point {
    pub fn new(x: f64) -> Self { Self { x } }
}`,
  java: `package com.example;

import java.util.List;

public class Greeter {
    private final String name;

    public Greeter(String name) {
        this.name = name;
    }

    public static void main(String[] args) {
        System.out.println("Hello " + args[0]);
    }
}`,
  csharp: `using System;
using System.Collections.Generic;

namespace Demo
{
    public class Program
    {
        public static void Main(string[] args)
        {
            var items = new List<string> { "a", "b" };
            Console.WriteLine($"Count: {items.Count}");
        }
    }
}`,
  yaml: `name: CI
on:
  push:
    branches: [main]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci`,
};

describe("detectLanguage", () => {
  for (const [id, code] of Object.entries(FIXTURES)) {
    it(`detects ${id}`, async () => {
      expect(await detectLanguage(code)).toBe(id);
    });
  }

  it("every fixture id is a snippet language", () => {
    const ids = new Set<string>(SNIPPET_LANGUAGES.map((l) => l.id));
    for (const id of Object.keys(FIXTURES)) expect(ids.has(id)).toBe(true);
  });

  it("short or ambiguous text is plain text", async () => {
    expect(await detectLanguage("")).toBe("plaintext");
    expect(await detectLanguage("hello")).toBe("plaintext");
    expect(await detectLanguage("x = 1")).toBe("plaintext");
    expect(await detectLanguage("Meet at 5 by the station, bring the keys please.")).toBe("plaintext");
    expect(
      await detectLanguage("Thanks for the update.\nI will look at it tomorrow morning.\nSee you then."),
    ).toBe("plaintext");
  });
});

describe("looksLikeMarkdown", () => {
  it("needs at least 3 lines and 2 signals", () => {
    expect(looksLikeMarkdown("# Title\n\n- one\n- two")).toBe(true);
    // 2 signals but only 2 lines.
    expect(looksLikeMarkdown("# Title\n- one")).toBe(false);
    // 3 lines, 1 signal.
    expect(looksLikeMarkdown("- milk\n- eggs\n- bread")).toBe(false);
    // Plain prose.
    expect(looksLikeMarkdown("Hi,\nsee you at 5.\nBring snacks.")).toBe(false);
  });

  it("finds each signal", () => {
    expect(markdownSignals("# Heading")).toEqual(["heading"]);
    expect(markdownSignals("* item")).toEqual(["list"]);
    expect(markdownSignals("1. first")).toEqual(["list"]);
    expect(markdownSignals("```js\nx\n```")).toEqual(["fence"]);
    expect(markdownSignals("see [docs](https://x.y)")).toEqual(["link"]);
    expect(markdownSignals("| a | b |\n|---|---|")).toEqual(["table"]);
    expect(markdownSignals("a **bold** word")).toEqual(["bold"]);
  });

  it("does not count look-alikes", () => {
    expect(markdownSignals("#hashtag")).toEqual([]);
    expect(markdownSignals("-5 degrees")).toEqual([]);
    expect(markdownSignals("2*3*4")).toEqual([]);
    expect(markdownSignals("[not a link]")).toEqual([]);
  });

  it("a table plus a heading is markdown", () => {
    expect(looksLikeMarkdown("## Prices\n\n| item | cost |\n|---|---|\n| tea | 2 |")).toBe(true);
  });
});

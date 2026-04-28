#!/usr/bin/env bun
import { Effect } from "effect"
import { discover } from "/root/.bun/install/global/node_modules/webpull/src/discover.ts"
import { WorkerPool } from "/root/.bun/install/global/node_modules/webpull/src/pool.ts"
import { write } from "/root/.bun/install/global/node_modules/webpull/src/write.ts"
import { frontmatter } from "/root/.bun/install/global/node_modules/webpull/src/convert.ts"
import { resolve } from "node:path"
import { cpus } from "node:os"

// Proxy fetch through allorigins.win for roboracer.ai URLs
const originalFetch = globalThis.fetch
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
  if (rawUrl.includes("roboracer.ai")) {
    const proxied = `https://api.allorigins.win/raw?url=${encodeURIComponent(rawUrl)}`
    return originalFetch(proxied, init)
  }
  return originalFetch(input, init)
}

const url = "https://roboracer.ai"
const out = resolve("./roboracer-ai")
const max = 500
const workerCount = Math.max(8, cpus().length * 2)

const program = Effect.gen(function* () {
  process.stderr.write(`\n  ⚡ webpull (library mode) · discovering pages...\n\n`)

  const urls = yield* discover(url, max)
  if (!urls.length) {
    process.stderr.write("  No pages found.\n")
    process.exit(1)
  }

  process.stderr.write(`  Found ${urls.length} pages. Fetching...\n`)

  const pool = new WorkerPool(workerCount)

  try {
    let ok = 0
    let err = 0

    yield* Effect.tryPromise(() =>
      pool.pullAll(
        urls,
        (_idx) => {},
        (result, idx) => {
          if (result.ok) {
            ok++
            const finalUrl = result.url ?? urls[idx]!
            const title = result.title || new URL(finalUrl).pathname

            let filepath = new URL(finalUrl).pathname
            if (filepath.endsWith("/")) filepath += "index"
            filepath = filepath.replace(/\.html?$/, "").replace(/^\//, "")
            if (!filepath.endsWith(".md")) filepath += ".md"

            const page = {
              url: finalUrl,
              title,
              markdown: frontmatter(title, finalUrl) + (result.content ?? ""),
            }

            Effect.runPromise(write(page, out))
            process.stderr.write(`  ✓ ${filepath}\n`)
          } else {
            err++
            process.stderr.write(`  ✗ ${urls[idx]}\n`)
          }
        },
      )
    )

    process.stderr.write(`\n  Done! ${ok} pages saved to ${out}\n`)
    if (err) process.stderr.write(`  ${err} failed\n`)
  } finally {
    pool.terminate()
  }
})

Effect.runPromise(program).catch((e) => {
  console.error(e)
  process.exit(1)
})

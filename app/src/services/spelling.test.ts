import { readFileSync } from "fs";
import { join } from "path";
import { ORDINARY } from "./ordinary-words";
import { fixSpelling, isOrdinary } from "./spelling";

// buildHints' lists for four made-up conversations, joined, and a few more that ordinary speech could match
const HINTS = "AgentScreen.tsx, Composer.tsx, voice.ts, ModelPin.kt, HarnsWatch, operations.md, --children, EXPO_PUBLIC_COMMIT, S24, benchmarks, murmur, herdr-core, harns, macbook, " +
  "CrashLoopBackOff, TLS, nginx.conf, gpu-power-cap.service, nvidia-smi, llama-server, site.yml, strata, grafana, traefik, docker, vps, " +
  "Next.js, useCheckout.ts, DATABASE_URL, localhost:5432, checkout.spec.ts, tsconfig.json, billing-api, storefront, " +
  "DuckDB, stg_orders.sql, daily_rollup, BigQuery, FastAPI, reports, ClickHouse, models.py, TODO, README, api-docs, phase-2, warehouse01, eBPF, homelab";

describe("a name heard right, spelled as the hint", () => {
  it.each([
    ["Open agentscreen.tsx and move the composer.", "Open AgentScreen.tsx and move the composer."],
    ["Update the hash in model pin.kt, then rerun.", "Update the hash in ModelPin.kt, then rerun."],
    ["Ask the worker on Home Lab for its status.", "Ask the worker on homelab for its status."],
    ["Copy it to the home lab.", "Copy it to the homelab."],
    ["Debounce it in use checkout.ts and memoize.", "Debounce it in useCheckout.ts and memoize."],
    ["Why is the pod in Crash Loop Back Off?", "Why is the pod in CrashLoopBackOff?"],
    ["Restart (Grafana), then herdr core.", "Restart (grafana), then herdr-core."],
    ["Run the upgrade on Warehouse 01.", "Run the upgrade on warehouse01."],
    ["Is the EBPF probe loaded?", "Is the eBPF probe loaded?"],
    ["Does hc ls take --Children here?", "Does hc ls take --children here?"],
  ])("%s", (heard, fixed) => expect(fixSpelling(heard, HINTS)).toBe(fixed));
});

describe("ordinary words never become flags, files or symbols", () => {
  it.each([
    "Wait for the children to finish.", // --children
    "Children, wait.",
    "Read me the list of things to do.", // README, TODO
    "The daily roll-up is late.", // daily_rollup
    "We need a fast API for the reports.", // FastAPI
    "Update the API docs in phase 2.", // api-docs, phase-2
    "The site. YML is a format.", // a sentence ends inside
    "Show the GPU power cap service.", // gpu-power-cap.service
    "The llama server is down.", // llama-server
    "Quiero todo para mis hijos en el homelab hoy mismo, por favor, Grafana.", // another language: left alone
  ])("%s", (text) => expect(fixSpelling(text, HINTS)).toBe(text));

  it("a word with a file of its own isn't swallowed by a longer name", () => {
    expect(fixSpelling("Please use checkout.ts here.", "useCheckout.ts, checkout.ts")).toBe("Please use checkout.ts here.");
  });
  it("200 LibriSpeech transcripts come out as they went in, even with hints made of their own words", () => {
    const texts = readFileSync(join(__dirname, "../testing/fixtures/librispeech-nano.txt"), "utf8").trim().split("\n").slice(1);
    expect(texts).toHaveLength(200);
    for (const text of texts) {
      expect(fixSpelling(text, HINTS)).toBe(text);
      const words = text.toLowerCase().match(/[a-z]+/g)!.filter(isOrdinary);
      const own = words.flatMap((w, i) => [`--${w}`, `.${w}`, w.toUpperCase(), ...(words[i + 1] ? [`${w}-${words[i + 1]}`, `${w}_${words[i + 1]}`, `${w}.${words[i + 1]}`] : [])]);
      for (const h of own) if (fixSpelling(text, h) !== text) throw new Error(`${h} changed: ${text}`);
    }
  });
});

it("finds every listed word, its plain endings, acronyms and numbers; not names of code", () => {
  const all = ORDINARY.trim().split(" ");
  expect(all.length).toBeGreaterThan(30_000);
  expect(all.filter((w, i) => i % 50 === 0 && !isOrdinary(w))).toEqual([]);
  expect(["Children", "waiting", "stories", "it's", "don’t", "API", "2", "well-known"].filter((w) => !isOrdinary(w))).toEqual([]);
  expect(["harns", "grafana", "01", "zzz", "todo"].filter(isOrdinary)).toEqual([]);
});

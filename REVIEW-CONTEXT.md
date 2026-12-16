# SortedWill — Context for Independent Review

This document is written for an independent reviewer (Claude) assessing SortedWill
**before it goes live**. It describes the architecture, the design philosophy, what
has been validated so far, the key risks, and the fail-safes — grounded in the code
in this repository, not in notes. Line references are to the state of `main` at the
time of writing; treat them as pointers, not gospel.

---

## 0. Scope of this review (read first)

- You are reviewing the **basic app that is going live**: the iOS app, the shared
  will engine, and the print/payment backend. This is a will-drafting and
  print-and-post product for **England & Wales only**.
- You are **not** reviewing any LLM-/agent-facing API. A separate "agentic" layer
  (an `/v1/*` HTTP API, `/.well-known/*` discovery files, `llms.txt`, and an MCP
  server) exists in development but is **deliberately parked**: it is not on this
  branch and is not deployed. If you see any passing reference to it, ignore it —
  it is out of scope and is not what ships.
- Two production fail-safes (emailing the customer their own PDF, and a print-failure
  alert to the operator) are **live on the deployed Cloudflare Worker but not yet
  committed to this repo**. They are described in §6 and flagged again in §8 so you
  are not surprised to find them absent from the worker source here.

**The product promise that governs everything below:** *never produce a signable
document that is legally wrong, and never let a user sign a draft by accident.*

---

## 1. Architecture

A single repository with three deployables that share one will engine:

| Part | Where | What |
|---|---|---|
| **iOS app** | `App.tsx`, `src/screens/*` | Expo / React Native. The intake wizard, review, pay, and the two fulfilment paths. |
| **Static web** | `public/`, deployed to GitHub Pages (`sortedwill.co.uk`) | Marketing + privacy/terms. |
| **Backend** | `worker/` (Cloudflare Worker, `sortedwill-print`) | Stripe checkout, print submission to Intelliprint, auth, webhooks. |

**Shared will engine** (`src/`, imported by the app):

- `src/questions.ts` — the intake schema and `buildQuestions()`. Single source of
  truth for what we ask.
- `src/validation.ts` — `blockingProblems()` (hard stops) and `warnings()` (soft),
  plus percentage parsing/totalling. The legal brain. (~950 lines.)
- `src/pdfGen.ts` — `generateWillPdf(will, { draft })`. The only thing that renders a
  will. Draft-mode safety lives here. (~1450 lines.)
- `src/scope.ts` — the out-of-scope tripwire (`scopeWarnings()`).
- `src/types.ts` — the `WillData` shape; `src/family.ts` / `people.ts` / `text.ts` —
  people-graph and clause-text helpers.

**Data flow (the whole product in one paragraph):** the user answers the intake
on-device → a `WillData` object → `blockingProblems()`/`warnings()` run → the Review
screen → pay via Stripe → the PDF is generated **on-device** → then either the user
downloads it, or the app POSTs it to the worker `/send` which forwards it to
Intelliprint for print-and-post. **The will PDF is generated and held on the device.
The backend sees it for exactly one print request and never stores it** (see §5,
zero-storage).

---

## 2. Design philosophy (the rules the code is built around)

1. **Whole-document validation on every path.** Validation runs on *all* routes into
   Review **and again at generation** — a rule that only fires on one code path is
   not a rule. The same `blockingProblems()` gate stands between the user and a clean
   PDF no matter how they got to the end.
2. **A draft can never be mistaken for a will.** Every page of a draft/preview PDF is
   watermarked `DRAFT — DO NOT SIGN`, and the attestation block carries a red notice:
   *"DO NOT SIGN — this draft is incomplete. Signing it would revoke any earlier Will
   you have made."* (`src/pdfGen.ts:1365`). `generateWillPdf` will not emit draft
   markers outside draft mode, and will not emit a clean will while the document is
   invalid.
3. **One kind of will, done properly — nothing it can't do honestly.** The app writes
   exactly one structure: **outright gifts of an England & Wales estate** with simple
   executors, optional guardians, specific gifts, and a residuary split. It must
   **not pretend** to create trusts, handle business/company shareholdings, foreign
   property, tax planning (IHT/APR/BPR), provision for a disabled/vulnerable
   beneficiary, or conditional gifts. `src/scope.ts` scans free-text fields for the
   vocabulary of those out-of-scope intentions and **warns** the user (it never
   blocks) with a pointer to a solicitor. The tripwire is deliberately **targeted,
   not greedy** — one warning per category per field, with a documented aversion to
   crying wolf.
4. **One date, in one place.** The will carries a single, hand-written signing date
   in the attestation — not a machine date at the top plus a blank line. Two
   different dates on one will invites the Probate Registry to demand affidavit
   evidence and raises page-substitution suspicion (`src/pdfGen.ts:1378–1394`).
5. **Server trusts nothing from the client.** Prices are set by the worker, not the
   app (see §4). The will content is never trusted to, or stored by, the server.

---

## 3. Validation so far (legal grounding)

The legal rules are concentrated in `src/validation.ts` (hard stops and warnings) and
expressed in the document by `src/pdfGen.ts`. What is implemented today:

- **Wills Act 1837 s.7 — capacity by age.** The testator's date of birth is checked
  for validity and for age ≥ 18; a will for an under-18 is blocked as void.
- **s.18 / s.18A — marriage and divorce.** Marital status is required; the engine
  reflects that a later marriage revokes a will and that divorce treats a former
  spouse as having predeceased.
- **s.18(3) — will made in expectation of marriage.** A will survives a subsequent
  marriage only if it was made in expectation of marriage to a **named particular
  person**; when the user declares this, validation requires that named person.
- **s.33 — substitution for the testator's own children — explicitly disapplied.**
  The document spells out its own substitution rules rather than relying on the
  statutory implication, to remove ambiguity (handled in `pdfGen`).
- **Residuary estate must total exactly 100%.** `percentageTotal()` with
  `PERCENT_TOLERANCE = 0.01`; `parsePercentage()` is strict and rejects malformed
  input (`"50abc"`, `"50."`, etc.) rather than silently coercing.
- **Intestacy fallbacks.** Where a residuary gift could fail (e.g. all named
  beneficiaries predecease with no substitution), the user is warned about a partial
  intestacy rather than it passing silently.
- **Clean named fields.** Name / address / executors / beneficiaries are checked for
  unprintable characters and legal-name plausibility; **funeral wishes are
  deliberately excluded** from that check (free expression, not a legal party).
- **Attestation clause.** Proper two-witness, simultaneous-presence wording — *"SIGNED
  by the above-named Testator as their last Will in our presence and then by us in the
  presence of the Testator and of each other"* (`src/pdfGen.ts:1372`). The signing
  guide tells the user both witnesses must be 18+, of sound mind, and **in the room at
  the same time — not one after the other** (`src/pdfGen.ts:664`).
- **Children Act 1989 s.5(5).** A guardian appointment must be dated — satisfied by
  the single hand-written signing date (§2.4).

**Test coverage.** There is a hand-built scenario harness under `audit/`
(`break-probe.mjs`, `scenarios.js` + `expectations.js`, `run.mjs`, `people-test.mjs`,
`storage-test.mjs`, `scope-inline.test.mjs`, plus a regression write-up). Be honest
with yourself about what this is: a curated set of adversarial scenarios, **not**
exhaustive or property-based coverage. This is a good place to push (see §7).

---

## 4. Payments & fulfilment

- **Stripe Checkout, server-priced.** The worker `/order` handler sets the amount
  itself (`PRICE_PENCE=1499` print, `DOWNLOAD_PENCE=1000` download) and builds the
  `line_items` — the client cannot choose the price (`worker/src/index.js:125–141`).
- **Two products:** *Printed & posted will pack* £14.99 (first-class), and *Will PDF
  download* £10.
- **Apple Guideline 3.1.1 (digital goods).** On iOS the £10 PDF download is **hidden**
  — a downloadable digital good would require Apple IAP. The shipped path (Path A) is:
  iOS offers only the **physical** printed-and-posted will, paid via external Stripe
  checkout (a physical good, outside IAP). The £10 download remains available on web.
- **Print path.** `/send` takes the PDF as multipart and forwards it to Intelliprint
  (`POST /prints`, first-class), `confirmed:true`, `testmode` in dev.

---

## 5. Zero-storage data model

The worker **never persists the will**. The PDF is in the `/send` request body for the
duration of that one request and is then gone. KV (`ORDERS`) holds only operational
keys, never will content, names, or addresses:

- `fulfilled:<sessionId>` → `letterId` or the `RESERVED` sentinel (idempotency; 90-day TTL)
- `letter:<letterId>` → `{ email }` (to send the dispatch note; 30-day TTL)
- `count:<yyyy-mm-dd>` → daily counter (circuit-breaker)
- `paid:<sessionId>` → timestamp (auto-refund sweep window)
- account-order records → `{ id, date, product }` only — never the will/name/address

The tradeoff is deliberate and worth probing (§7): maximum privacy, at the cost of the
server being unable to reconstruct a will after the fact.

---

## 6. Fail-safes

All of these are in the worker unless noted:

- **Idempotency — one letter per paid session, ever.** `fulfilled:<session>` holds the
  real `letterId` once printed, or a `RESERVED` sentinel while a print is in flight. A
  repeat `/send` for a finished session returns the existing letter (`reused:true`); a
  concurrent `/send` for an in-flight session is told to wait rather than double-print
  (`worker/src/index.js:216–246`).
- **Print failure never strands a paid customer.** If Intelliprint rejects the submit,
  the reservation is **released** so the app can safely retry, and the handler returns
  `502 print_failed` (`worker/src/index.js:280–290`). *(Deployed, not yet in this
  repo: it also emails the operator — the most likely cause is Intelliprint prepay
  running dry.)*
- **Auto-refund sweep.** A paid-but-never-claimed print session is recorded (`paid:<session>`,
  14-day queue TTL) and an hourly scheduled Cron sweep (`scheduled` handler →
  `sweepUnclaimed`) refunds it via Stripe once past the grace window (`REFUND_AFTER_HOURS`,
  default 48h, hard cap 12 days), so no one is left paid-but-unprinted. Refunds carry a
  per-session Idempotency-Key, the order is then marked `REFUNDED` and `/send` refuses it
  with `410`; capped at 20 Stripe calls per run (`worker/src/index.js`: `scheduled` export,
  `sweepUnclaimed`, `POST /v1/refunds`). *(Landed in PR #2; the crons are uncommented in
  `wrangler.toml`.)*
- **Daily circuit-breaker.** `count:<day>` enforces `DAILY_CAP` (50) independently of
  Intelliprint's own controls → `429 daily_cap` (`worker/src/index.js:248–254`).
- **Auth rate-limiting.** Magic-link + OTP via Resend; repeated OTP attempts return
  `429 too_many_attempts`.
- **Draft watermark + do-not-sign attestation** (see §2.2) — the document-level
  fail-safe against a user signing something incomplete.
- *(Deployed, not yet in this repo)* **Customer gets their own copy** of the exact PDF
  that went to print, with signing guidance in the email body — best-effort, and a
  failed email can never fail an already-committed order.

---

## 7. Key risks — where to push hardest

1. **Legal correctness is the entire product.** A wrong clause ships a void or
   misdirected will. Highest-value targets: the Wills Act rules in `validation.ts`, the
   attestation wording, the s.18(3) expectation-of-marriage logic, the s.33
   disapplication text, and the intestacy fallbacks.
2. **The scope tripwire only warns, it never blocks.** A determined user can type an
   out-of-scope intention (trust, foreign property, business succession, conditional
   gift) in free text and still proceed to a will the app isn't designed to express.
   Is warn-not-block the right posture for each category?
3. **Draft vs final gating.** Confirm there is no path — including reload, resume, or
   the preview — to a clean, un-watermarked PDF while the will is invalid or incomplete.
4. **Percentage / residuary edge cases.** Rounding at the tolerance boundary (99.99 vs
   100), empty residue, a single 100% beneficiary who predeceases, substitution chains.
5. **Zero-storage vs recoverability.** By design the server cannot reconstruct a will.
   Is there any failure mode where that bites a paid customer that the auto-refund
   doesn't cover?
6. **iOS 3.1.1 compliance.** Confirm no in-app affordance on iOS reaches the £10 digital
   download — hiding the row is not enough if a deep link or web view exposes it.
7. **Test coverage is curated, not exhaustive.** The `audit/` harness encodes known
   scenarios; it will not catch a class of bug no one thought to script. Property-based
   or fuzzing on the intake → validation → PDF pipeline would be a strong addition.
8. **Single-operator fulfilment.** Intelliprint has no balance API and no auto-top-up;
   fulfilment relies on the print-fail alert + a manual top-up. The auto-refund protects
   the customer, but a drained prepay halts printing until the operator acts.

---

## 8. Things to know before you start

- **The repo is public.** iOS builds run in GitHub Actions; the worker is deployed
  imperatively with `wrangler` (not CI), so "what's in `worker/`" is the intent, and the
  deployed worker is slightly ahead (the two email fail-safes in §6).
- **Ignore the parked agentic layer** — it is not on this branch and not deployed (§0).
- **England & Wales only.** Scotland and Northern Ireland have materially different
  succession law; the app does not claim to serve them.
- If a finding turns on behaviour rather than static reading, say so and give a repro —
  we'd rather reproduce the mechanism than patch a hypothesis.

Thank you for the review. The bar we're holding ourselves to is simple: a will this app
produces, signed correctly, should stand up at probate — and nothing it can't do
honestly should ever reach a signature.

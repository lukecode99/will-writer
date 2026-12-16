# SortedWill pre-launch review

Reviewed 16 December 2026 against commit `8e842dc`.

- Living version of this review: [SortedWill pre-launch review](https://claude.ai/artifact/WfAZrJWS2o3oaY6k2db7tT)
- Wireframes of every current screen, plus four proposed ones: [SortedWill wireframes](https://claude.ai/artifact/LPqnuKAnWjqRUu7NLbmRgv)

This is a careful read of the code and the generated will text, not legal advice.

## Verdict

Not ready to take real money on iOS yet. The will engine is unusually careful and I found no clause that would make a correctly signed will invalid, but the only paid path on iOS cannot complete, and the auto-refund safety net described in the review brief does not exist in the code.

Fix these four before launch, in this order:

1. **iOS print orders never get printed.** The app opens Stripe in Safari and has no way back. The customer pays £14.99 and nothing happens (details below).
2. **There is no auto-refund sweep.** The worker records paid sessions but nothing ever reads them. The cron is commented out in `wrangler.toml` and the worker has no `scheduled` handler.
3. **Hitting the daily cap strands the order for 90 days.** `/send` writes the RESERVED lock before it checks the cap and never releases it.
4. **Make the minor-trust clause unconditional** and widen it to cover substitutes and specific gifts, so a grandchild or an unflagged child under 18 is always covered.

Everything else is a should-fix or an opportunity. The repo was reviewed at commit `8e842dc` (16 Dec 2026). The existing tests pass: 58 of 58 checks, plus the scenario harness.

## Launch blockers

### 1. The iOS print path is a dead end

On iOS, `beginCheckout` calls `Linking.openURL(url)` and stops (`src/print.ts`). The comment there says a return path needs `expo-web-browser` and a deep-link scheme, and calls it "the native follow-up". `app.json` has no `scheme`, and the only code that finishes an order, the effect in `App.tsx` that reads `?session_id=`, uses `peekReturnedSession()`, which returns `null` on native.

What the customer sees:

1. They tap "Pay £14.99 & post" in the app. Safari opens Stripe and they pay.
2. Stripe redirects to `sortedwill.co.uk/?session_id=...` in Safari. That is the web build, whose storage has no pending order and no will, so it quietly clears the parameter.
3. Back in the app, nothing happens. The modal comment says "we can complete on next foreground", but no code does this.

Result: the money is taken, nothing is printed, and no refund is issued (see blocker 2). Apple's reviewer will probably hit this too (Guideline 2.1). The fix is `expo-web-browser`'s `openAuthSessionAsync` with a `sortedwill://paid` return URL, or a universal link, plus an `AppState` handler that finishes any pending order when the app comes back to the foreground.

### 2. The auto-refund sweep does not exist

The review brief says the sweep is at `worker/src/index.js:334–341`. In this repo, those lines are the dispatch-email function. The Stripe webhook writes `paid:<session>` with a 14-day TTL, but nothing reads it. The cron trigger in `wrangler.toml` is commented out with "handler TODO", and the worker has no `scheduled` export. Because blocker 1 strands every iOS order, this is the net that would have caught them, and it is missing. If the deployed worker has a sweep that is not in the repo, it needs committing. Either way, it needs a test.

### 3. A daily-cap hit leaves the order locked for 90 days

In `handleSend`, step 2b writes `fulfilled:<session> = RESERVED` (90-day TTL) and step 3 then checks `DAILY_CAP`. On a cap hit it returns `429 daily_cap` without deleting the reservation. Every retry then gets `409 processing`. The client does not tell these errors apart, so it shows "reload to try again" forever. Move the cap check above the reservation, or delete the key on that branch. This also applies to any unexpected error thrown between reserve and print (for example a network error from `fetch` to Intelliprint): the outer `catch` returns 500 and the lock stays. Wrap the print call in a `try/finally` that releases it.

### 4. Minor beneficiaries are only protected if someone ticks a box

The "Trusts for minor beneficiaries" clause is only printed when at least one residuary beneficiary is flagged `isMinor`. It also only covers "any share of my residuary estate". So:

- Grandchildren taking a share by substitution (per stirpes or "my children equally") get no receipt or maintenance machinery when nobody is flagged. That is the most common way a minor ends up inheriting.
- Specific gifts to a child ("£5,000 to my niece") are never covered.
- The warning when a child is under 18 but not flagged is good, but it is only a warning.

The will is still valid without the clause: executors can fall back on section 42 of the Administration of Estates Act 1925. But it is clumsy and not what parents expect. The standard approach is to always include a short general clause covering "any person entitled under this Will who has not attained 18", including specific gifts. See the law section for one decision to make about the contingency in (d).

## The will wording against England & Wales law

I found no clause that would make a correctly signed will invalid. The engine already handles the things template wills usually get wrong: s.7 age, s.18(3) expectation of marriage to a named person, s.33 disapplied with explicit wording, 30-day survivorship with the double limb, a residue that must total 100% (written as "proportions", so 33.33 + 33.33 + 33.34 is safe), a single hand-written date, and a correct two-witness attestation. I read the generated text of the scenario wills (for example `audit/out/baseline.txt`) rather than relying on the comments. This is a careful read, not legal advice, and a practising wills solicitor should sign off the clause bank before launch.

The risks sit in two places: how the will gets signed, and gaps where the will does what it says but not what the user meant.

### Risks to validity (all about how the will is signed)

| Risk | Why it matters | Suggested change |
| --- | --- | --- |
| Testator who cannot read or sign | Wills Act s.9(a) allows signing "by direction", but that needs a different attestation clause, and a will that was not read over invites a knowledge-and-approval challenge. The "for someone else" flow is exactly where elderly or frail testators will appear. | Ask "Can the person read this and sign it themselves?" If the answer is no, stop and refer them to a solicitor. |
| Wills made by someone else for the testator | If the person typing benefits, the court treats it as a suspicious circumstance (Barry v Butlin). Capacity follows Banks v Goodfellow. The app shows a good notice on capacity but never checks who benefits. The notice also says "Nobody can sign it for them", which is not quite right (s.9 allows signing by direction). | In the "for someone else" flow, ask who is filling it in. Warn strongly if that person is a beneficiary, and tell the testator to read the final will alone before signing. |
| Page substitution | The testator signs only on the last page. Numbered footers help, but there are no initials on each page. | Add "Testator initials / Witness initials" boxes to every page footer. |
| Under-18 or blind witnesses, beneficiary witnesses | The guidance covers these well, on the guide page and in the dispatch email. | No change. Consider a printed checklist the witnesses tick. |

### Where the will may not do what the user expects

1. **The revocation clause wipes out foreign wills.** "I revoke all former Wills" also revokes a Spanish or French will made for property there. The overseas tripwire only matches "overseas", "abroad" and "foreign". My probe of `scopeNotesForText` found no warning for "my villa in Spain", "my apartment in Portugal" or "my house in France". Ask outright: "Do you have a will in another country?" If yes, refer them on, or limit the clause to England and Wales property.
2. **"Their children" on a spouse's share.** In the baseline will, Jane's 50% passes to "Jane Elizabeth Smith's children" if she dies first. In a blended family that includes her children from another relationship and excludes his children from a previous one, with no warning. The "my children equally" option is the one most people mean for a spouse. Warn when per stirpes is chosen for a spouse or partner, and ask about stepchildren, who are never "children" in law.
3. **The minor-trust clause makes the gift contingent on reaching 18.** Clause (d) sends a child's share elsewhere if they die at 17, even if they leave a child of their own. For gifts to someone other than the testator's own child, a contingent trust like this is a relevant property trust for inheritance tax. That is fine for most estates but should be a deliberate choice. Simpler option: make the share vested, with the executors holding it as bare trustees until 18.
4. **Specific gifts fail or shrink quietly.** If the guitar is sold before death, the gift fails (ademption). Cash gifts are paid before the residue and can swallow it in a small estate. A gift of "my house" carries its mortgage with it (s.35 AEA 1925), and a jointly owned home passes outside the will entirely. Add an inline note on gifts that look like property or cash, and show the total cash given against the estate.
5. **Executors under 18 are not checked.** A minor can be named but cannot take out probate. A simple "they must be 18 or over" confirmation is enough.
6. **Residuary beneficiaries have no address or date-of-birth field.** Substitutes and gift recipients can have an address, but the main beneficiaries cannot. Two cousins called James Smith make the gift ambiguous. Add optional address and date of birth.
7. **No registered charity number.** "The British Heart Foundation" is fine. "The local hospice" is not, and the inheritance tax exemption depends on the charity qualifying. Add an optional charity number, plus a warning when it is blank.
8. **The tripwire has gaps and one false positive.** It misses "provided she marries" (a conditional gift) and "my Tesla shares". It fires on "my limited edition print". The trust warning also says "this will cannot set up a trust" while the will can contain the minor trust, which reads as a contradiction.
9. **Funeral wishes are in the will.** Wills are often read after the funeral. Keep the clause, but add a line telling the user to share their wishes with family as well.

### Law that is moving

- **Wills reform is recommended but not law.** The [Law Commission's May 2025 report](https://lawcom.gov.uk/news/recommendations-to-modernise-wills-law-to-promote-testamentary-freedom/) recommends ending revocation by marriage, lowering the age to 16, and allowing electronic wills. The [government has accepted the case for reform](https://assets.publishing.service.gov.uk/media/6825f46985c0250741b014f6/law-commission-wills-report-govt-response.pdf), but [Parliament's Justice and Home Affairs Committee has criticised the delay](https://www.macfarlanes.com/insights/102o9hj/the-justice-and-home-affairs-committee-calls-out-the-government-delays-on-wills-l/). Today's rules still apply. Several of them are hard-coded in user-facing copy, so keep them in one place so the change is a single edit.
- **Pensions come into inheritance tax from April 2027** ([gov.uk policy paper](https://www.gov.uk/government/publications/inheritance-tax-unused-pension-funds-and-death-benefits/inheritance-tax-unused-pension-funds-and-death-benefits)). More estates will cross the nil-rate band, so "who pays the tax on this gift" will matter more. A rough estate-size question that points larger estates to advice would be worth adding.

## Backend, security and operations

The worker is well built for its size: prices are set on the server, both webhooks are signature-checked with a replay window, comparisons are timing-safe, and OTP codes are hashed. These are the remaining gaps, most serious first.

| # | Severity | Finding | Fix |
| --- | --- | --- | --- |
| 1 | High | **The web return flow prints whatever is in storage now, not what was reviewed.** `App.tsx` regenerates the PDF from the current draft when the user returns from Stripe. If the draft was edited in another tab and is now invalid, `generateWillPdf` throws and the user sees "reload to try again" forever, with no refund. | Snapshot a hash of the reviewed will in the pending record. On return, if it differs or is now invalid, say so plainly and offer "print the version I paid for" or a refund. |
| 2 | High | **Nothing in CI runs the tests.** `deploy.yml` and `ios.yml` build and ship on every push to `main` without running `npm test`. The legal regression harness only protects you if someone remembers to run it. | Add a test job that both deploy workflows depend on. |
| 3 | Medium | **Dependencies float.** Both workflows use `pnpm install --no-frozen-lockfile`, so a production build can pull versions that nobody has tested. | Use `--frozen-lockfile`. |
| 4 | Medium | **The repo and the deployed worker have drifted.** The two email fail-safes exist only in the deployed worker, it is deployed by hand with `wrangler`, and the review brief cites line numbers and a `src/questions.ts` that do not match the repo. | Commit the deployed code, and deploy the worker from CI. |
| 5 | Medium | **OTP attempt limits can be raced.** The attempt counter and rate limits are read-modify-write on eventually consistent KV, so many parallel guesses can each see `attempts: 0`. The prize is small (an order list), but it is still account takeover. | Put the counter in a Durable Object, or add a per-IP limit with Cloudflare's rate-limiting binding. |
| 6 | Medium | **`/send` accepts any file.** There is no PDF type or size check, so a paid session could print anything, up to Intelliprint's page pricing. | Check the `%PDF` header and a maximum size or page count. |
| 7 | Medium | **Single-operator fulfilment.** If the Intelliprint prepay runs dry, printing stops until someone tops it up. | Add a daily health check that submits a `testmode` letter and alerts on failure, plus a status line in the app when printing is paused. |
| 8 | Low | **A paid download session can be reused.** `/verify` is stateless, so a £10 session id unlocks a download on any device that has a matching pending record. | Bind the session to a hash of the will id, or accept it as a minor leak. |
| 9 | Low | **The backup-exclusion plugin will break on the next Expo upgrade.** It patches the Objective-C `AppDelegate.mm`. Newer Expo SDKs use a Swift AppDelegate. The anchor will not match there (I expect \`mergeContents\` to fail the build), and if the plugin is removed to get a build through, drafts go into iCloud backups. Expo SDK 52 is several versions old, so this upgrade is coming. | Write the Swift version now, and add a post-build check that the backup flag is set. |
| 10 | Low | **Web drafts live in `localStorage`, unencrypted.** On a shared or library computer the next person can open the will. | Add a "this is a shared computer" mode, or a clear-all on sign-out, and say so on the landing page. |

## Terms, liability and privacy

The biggest commercial exposure is liability for a will that fails. A cap of £14.99 is unlikely to hold, and it does not bind the people who would actually sue.

- **The liability cap and the validity exclusion.** The terms cap liability at the price paid and exclude "the legal validity or consequences of a will you create". Under the Consumer Rights Act 2015, a trader cannot exclude the duty to provide a service with reasonable care and skill (s.57), and a term like this is open to a fairness challenge. More importantly, disappointed beneficiaries can sue a negligent will-drafter directly (White v Jones), and your terms do not bind them. Get professional indemnity insurance before launch, and have the terms reviewed.
- **The download consent.** The 14-day cancellation right for digital content is lost only with the consumer's express consent and acknowledgement before supply. A line of Stripe submit text is weak evidence of that. Add an explicit tick box in the app before checkout, or use Stripe's terms-of-service consent collection.
- **"We keep no copy" depends on Intelliprint.** The privacy page lists Intelliprint as a processor, which is right. It says nothing about how long Intelliprint keeps the PDF. Confirm their retention, ask for deletion after dispatch if their API allows it, and state the period on the privacy page. The privacy page also mentions only the £14.99 payment, not the £10 download.
- **Promised refunds have no mechanism.** The Stripe notice says "we refund in full if it has not yet printed". With no sweep, that is a manual job with no alert. Once the sweep exists, link to it here.

## Opportunities

The best near-term win is a free watermarked preview, because the engine already supports it and it lets people see the product before they pay.

Each of these is drawn as a screen on the [SortedWill wireframes](https://claude.ai/artifact/LPqnuKAnWjqRUu7NLbmRgv) canvas, next to wireframes of all 12 current screens.

| Opportunity | Why | Effort |
| --- | --- | --- |
| **Free "see my will" preview** | `generateWillPdf(data, { draft: true })` already renders a watermarked DRAFT, but no screen uses it. The landing page already promises "Nothing to pay to see your finished will", which is not true today, because no screen shows the document. Showing it before payment keeps that promise and should lift conversion. On iOS, show it on screen rather than offering a download. | Small |
| **Couples: mirror wills** | The engine already has a `mirror-will` scenario. One tap to "make my partner's matching will", and a two-will price (for example £24.99 printed), is the most common upsell in this market. | Medium |
| **Fixed-fee solicitor review** | Every scope warning currently ends with "see a solicitor". A partner firm's fixed-fee check turns that dead end into revenue and reduces your liability exposure. | Medium (partnership) |
| **Life-event reminders** | Marriage revokes the will, and divorce changes it. With an opted-in email you can send a yearly "has anything changed?" check and a nudge after a marriage. That fits the zero-storage promise, because it needs no will content. | Small |
| **Will register** | Offer registration with the Certainty National Will Register so executors can find the original. That fixes the biggest weakness of keeping no copy. | Small |
| **Executor and family pack** | Add a printable letter of wishes, an asset and account list, and a "where my will is" card. All of it is non-legal, low-risk add-on value for the print pack. | Small |
| **Property-based testing** | The review brief asks for this. Generate random `WillData` with `fast-check` and assert invariants: no clean PDF while there are blocking problems, every residuary share accounted for, and no `[...]` placeholders in a final will. | Medium |
| **Signing-day support** | A short video or interactive checklist, and an optional "we'll check your signed will" photo review. Most homemade-will failures happen at signing. | Medium |
| **Funnel analytics without content** | You cannot see where people drop out of the eight steps. Count step views only, with no answers recorded, so the privacy promise holds. | Small |

## Cost of a per-will solicitor review

Researched 16 December 2026. The ranges are estimates from published prices, not quotes.

| Route | Likely cost per will | Basis |
| --- | --- | --- |
| One-off check by a high-street firm | about £100 to £350 + VAT | Firms quote after a free call. [Levi Solicitors](https://levisolicitors.co.uk/wills-prices/) charges from £350 + VAT to write a standard will, with hourly rates of £210 to £300. The courts' [2026 guideline hourly rates](https://judiciary.uk/guideline-hourly-rates-2026/) are about £200 an hour for a junior solicitor and £295 for a senior one. A structured will should take 30 to 60 minutes. |
| Volume partner rate on your format | about £30 to £75 | [Make a Will Online](https://www.makeawillonline.co.uk/) sells a solicitor-checked will for £60 all-in. [Which? Wills](https://moneytothemasses.com/tax/inheritance-tax/which-wills-review) charges £119 with a specialist check (supervised by a solicitor). The check itself must cost them well under £50. |

Points to agree with a partner firm:

- Each customer usually becomes the firm's client, so ID and conflict checks add cost and time.
- A turnaround time.
- Who carries professional indemnity insurance for the advice.
- Any referral payment to SortedWill must be disclosed to the customer.

Suggested next step: get per-will quotes from three firms, and price the add-on at about £49 to £79.

## What is already strong

- The validation engine runs again at generation time, so there is no path to a clean PDF while blocking problems remain. I checked `generateWillPdf`, which throws `WillIncompleteError`, and both download paths.
- The Review screen reads the estate back as a chain ("Samantha → her children → the others → backstop"). That is better than most paid services.
- Idempotent printing, server-side prices, a session bound to its price, and a webhook replay window are all done properly.
- The iOS 3.1.1 handling is correct as written. The £10 row is hidden on iOS on both Landing and Review.

How this was done: I read the worker, the app shell, the Review and checkout screens, the validation and PDF engine, and the generated text of the scenario wills, then ran `npm test` and probed the scope tripwire directly. I did not run the iOS app or make a live Stripe payment. The iOS dead end comes from reading the code, so reproduce it on TestFlight with a test-mode key before fixing it.

# PRD — TriageOS: Complaint Prioritization API

## 1. Problem statement

Online stores receive hundreds of complaints a day. A customer charged twice for one order and a customer asking about gift wrap arrive in the same inbox, and agents answer them first-come, first-served. Urgent money and security problems wait behind trivial ones. Customers repeat themselves, SLAs are missed, and nobody can explain why a ticket was handled in the order it was.

**Build a Complaint Prioritization API** that:
1. accepts a complaint over HTTP,
2. classifies its **category** and **severity**,
3. assigns a **priority** (P0–P4) and routes it to the right **team**,
4. replies automatically and starts an **SLA timer**,
5. escalates when the SLA is breached, and
6. lets an agent resolve it while the customer is kept informed.

The engine must be written as **Unix shell programs (Part A)** and **C programs using Unix system-call APIs (Part B)**, and demonstrated through a live public website.

## 2. Names

| Thing | Name |
|---|---|
| Product / repo | **TriageOS** |
| Fictional store in the demo | **Kova**: electronics and lifestyle, prices in ₹ |
| Simulated hero customer | **Riya Sharma** (fictional) |
| Support agent (presenter) | **You**, signed in as "Desk agent" |
| Academic title | Complaint Prioritization API |

## 3. Users

| User | Goal | Screen |
|---|---|---|
| Presenter (team member) | Run a flawless live story in front of examiners | Desk (director controls), Stage |
| Examiner / audience | Understand what happens inside the API, try it themselves | Stage on projector, Live on phone |
| GitHub visitor | Try the demo alone without breaking anyone else's | Private room |

## 4. The three screens (plus two helpers)

| Route | Screen | What it shows |
|---|---|---|
| `/store` | **Customer** | Kova store. A ghost cursor (Riya) browses, buys, sees a problem, opens Help, types the complaint, reads replies, answers back, rates. |
| `/pipeline` | **API** | The request travelling through the system, step by step: HTTP request, validation, duplicate check, `fork/exec` of the classifier, Naive Bayes scores, priority matrix, file write with lock, auto-reply, SLA timer. Each step names the shell/C program and shows its real output. Live terminal at the bottom. |
| `/desk` | **Admin / Desk** | Priority-sorted queue with SLA rings, ticket detail, reply composer with suggested replies, resolve. **Director panel**: scenario, speed, play/pause/step, reset, rush hour, room QR. |
| `/stage` | Projector | All three screens side by side, large type, one keyboard shortcut set. |
| `/live` | Audience | Phone form: pick a problem or type one; the ticket appears on the projector. |
| `/` | Landing | 3D triage core, project title, team, "Start demo", links to GitHub. |

## 5. Hero story (default scenario, about 90 seconds at 1×)

1. **Customer**: Riya opens Kova, hovers two products, adds *Aero ANC headphones, ₹2,499* to cart, pays by UPI.
2. A bank SMS toast slides in: *"₹2,499 debited… ₹2,499 debited"*: charged twice.
3. She opens *Orders → Get help*, picks the order, types: *"I was charged twice for order KV-20931. ₹4,998 left my account for one pair of headphones. Please refund the extra amount."*
4. **API**: `POST /api/complaints` appears; steps light up one by one; result **Payment · High · P1 · Billing · 94%**; reasons: "charged twice", "refund", amount ≥ ₹2,000.
5. Auto-reply reaches the customer: *"We've got your complaint (TKT-1042). Priority P1: Billing will reply within 2 minutes."*
6. **Desk**: the ticket drops into the top of the queue with a red P1 chip and a 2:00 SLA ring.
7. The presenter sends the highlighted reply *"Sorry about that. I can see two debits… refunding the extra one now."* The API screen plays the outbound call **Desk → API → Customer** and ends on "Delivered to Riya ✓". Riya's mood goes from Angry to Hopeful and she answers *"Okay, please do. That is a lot of money for me."*
8. The presenter clicks **Issue refund ₹2,499** → `POST /api/payments/refund`. The API screen plays 7 steps (verify duplicate debit, refund lock, bank refund call, save reference, deliver). Riya gets a green refund receipt and a bank SMS *"₹2,499 refund initiated… Ref RF-558xx"*, her mood turns Relieved, and she types *"Got the refund SMS! Thank you so much, that was really quick."*
9. The presenter clicks **Resolve** → PATCH → delivered. Riya rates ★★★★★, her mood shows **Delighted**, and the desk counters update (first reply, SLA met, CSAT).

Customer-screen details: UPI PIN sheet with dots filling in, an animated success check, a mood face in the caption (Happy → Excited → Angry → Waiting → Hopeful → Relieved → Delighted), typing indicators on both sides, and in-app "Kova support" notifications.

**Twist (optional):** pause before step 7. The SLA ring runs out, `sla_daemon` gets `SIGALRM`, the ticket jumps **P1 → P0**, "Manager notified" banner. Then resolve.

## 6. Scenario catalog

| # | Scenario | Sample text (shortened) | Expected result |
|---|---|---|---|
| S1 | Double charge (hero) | "charged twice… refund the extra" | Payment · High · **P1** · Billing |
| S2 | Account hacked | "someone changed my password and placed an order" | Security · Critical · **P0** · Trust & Safety |
| S3 | Late delivery | "order was due Monday, still not delivered" | Delivery · Medium · **P2** · Logistics |
| S4 | Wrong item | "received a black case instead of the blue one" | Product · Medium · **P3** · Fulfilment |
| S5 | Refund pending | "returned 10 days ago, refund not received" | Refund · High · **P2** · Billing |
| S6 | Feedback | "would love a gift-wrap option" | Feedback · Low · **P4** · Customer care |

**Rush hour:** S1–S6 submitted in random order within 3 seconds; the queue re-sorts live by priority, then by SLA remaining.

## 7. Features in scope

- Ghost-cursor playback with click ripples, character-by-character typing, speed 0.5×–3×, pause and step.
- Real classifier and real C engine on the server; the API screen shows their genuine output.
- Live escalation by signal (`SIGALRM`) when an SLA runs out.
- Rush hour, audience mode (QR), offline replay.
- Private room per visitor; a shared `live` room for the presentation.
- Desk metrics: open by priority, median first response, SLA met %, CSAT.

## 8. Out of scope

Real payments, real email/SMS, user accounts and passwords, persistent database (data resets when Render sleeps, which suits a demo), multi-language complaints.

## 9. Success criteria

| Criterion | Measure |
|---|---|
| Correct triage | All 6 scenarios give the expected priority; ≥85% hold-out accuracy |
| Real Unix | Every API-screen step maps to a named shell or C program from the report |
| Live demo | Hero story + twist + rush hour in under 7 minutes, twice in rehearsal |
| Resilient | Demo runs from offline replay with Wi-Fi off |
| Public | Working Render URL, GitHub repo with README and screenshots |

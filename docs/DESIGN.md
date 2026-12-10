# Design — TriageOS

## Idea

**A sorting machine for problems.** Every complaint is a physical packet that enters a machine, is weighed and read, and drops into a lane by priority. The same packet is visible across all three screens: it leaves the customer's Help form, travels the API pipeline as a glowing token through a 3D classifier prism, and lands as a card in the Desk queue. One object, one journey.

## Two worlds, one system

| World | Screens | Ground | Ink | Accent |
|---|---|---|---|---|
| **Kova** (the store) | Customer | Pure white `#ffffff` / night `#111214` | `#111214` | Kova cobalt `#2f5bff` |
| **TriageOS** (the machine) | API, Desk, Stage, Landing | Graphite `#0e0f12` in both themes on Stage; light theme `#f3f3f0` elsewhere | `#f5f5f2` / `#141518` | Signal red-orange `#ff4d2e` |

Priority scale (always paired with the text label, never colour alone):
`P0 #ff3b30` · `P1 #ff7a1a` · `P2 #f5b700` · `P3 #3d8bff` · `P4 #8e9196`.

## Type

- **Geist** 400/600/700 for everything; titles 32–52 px, line-height 1.05, tracking −0.02em.
- **Geist Mono** for JSON, syscalls, trace, terminal, IDs.
- Four sizes per screen. Nothing below 13 px; Stage scales the whole UI ×1.4 for projectors.

## Motion (GSAP)

| Moment | Motion |
|---|---|
| Ghost cursor | Eased paths (`power2.inOut`), 4 px click ripple, slight overshoot on target |
| Typing | 28–60 ms per character with natural jitter, pauses at punctuation |
| Bank SMS | Slides from top, second SMS stacks with a shake: the "charged twice" moment |
| Packet | Leaves the Help form, flies to the API screen (on Stage it crosses panes) |
| API calls | The step list starts empty. Each step slides in one after another with a spinner, a connector line drawing down from the previous step, its system call typed out, and its µs counter counting up, then it settles to a check. Request, Decision and Response boxes appear only when that step is reached |
| Call direction | A Customer · API · Desk strip above the steps: a glowing dot travels the path (inbound left→right, outbound right→left) and the final node turns mint on "Delivered ✓" |
| Outbound packet | In 3D, a reply, refund or resolve packet rises from its priority rail, passes through the prism, turns mint and flies out to the customer |
| Queue | FLIP re-sort when priorities change; escalation flashes and jumps the card up |
| SLA ring | Conic ring drains; last 10 s pulses |

All motion stops under `prefers-reduced-motion` (instant states, no 3D rotation), and the Director has an "Instant" speed.

## 3D (Three.js)

- **Landing**: the triage core, a slowly turning glass prism with six coloured rails beneath; packets drift in, refract, drop into rails. Mouse parallax.
- **API screen**: the same core at smaller scale above the step rail; the live packet lights up the rail of its priority.
- Budget: one scene per page, < 60 meshes, `devicePixelRatio ≤ 2`, pauses when the tab is hidden; a static SVG fallback when WebGL is missing.

## Screen layouts

**Customer (`/store`)**: a phone-sized or full-width Kova storefront: top bar (logo, search, cart), hero product, grid of 6 products, product sheet, cart drawer, UPI checkout, Orders, Help form, ticket thread. The ghost cursor is a black arrow with a small "Riya" label.

**API (`/pipeline`)**: top: the 3D core (≈40% height). Middle: the step rail, 12 stations in one horizontal track (vertical below 720 px), each with name, program file and µs. Right: request JSON, response JSON, Naive Bayes bars. Bottom: live terminal (`event_tail`).

**Desk (`/desk`)**: left: queue (priority chip, SLA ring, title, team, age). Centre: ticket thread + suggested replies + composer. Right: Director panel (scenario select, speed, play/pause/step, rush hour, reset, QR) and four metrics.

**Stage (`/stage`)**: three panes 30/40/30 (Customer / API / Desk) with large captions naming each step, which the presenter reads from.

**Live (`/live`)**: one calm column: six big problem buttons, a text box, Send. After sending: "Look at the screen: your ticket is TKT-1051."

## Leave out

Purple gradients, neon on navy, emoji icons, glassmorphism everywhere, stock photos. Product images are drawn (SVG/CSS 3D renders of headphones, watch, speaker, phone case, backpack, lamp).

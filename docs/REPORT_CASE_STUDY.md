# Report / Case Study — college format (do this last, phase P9)

One report for the whole team of 4. Delivered as **Word (.docx)** and **PDF**. Content comes from the other docs; screenshots from `docs/screens/`.

## Formatting (from the given format)

| Item | Value |
|---|---|
| Font | Times New Roman |
| Chapter label ("CHAPTER 1") | 18 pt bold, left |
| Chapter title ("INTRODUCTION") | 16 pt bold, centred |
| Body | 12 pt, justified, line spacing 1.5 |
| Margins | left 1.25", right 1", top/bottom 1" |
| Header | right: "Unix System Programming (BCS515C)" over a double rule |
| Footer | double rule; left "Dept. Of CSE(AI&ML)", centre page number, right "2026-27" |
| Code | Courier New 10 pt, single spacing, in a bordered box |
| Figures/tables | numbered per chapter: "Fig 3.1", "Table 4.2", caption below figures, above tables |

## Front matter (exactly as given)

1. **Cover sheet**: VTU, "Jnana Sangama, Belagavi-590018, Karnataka", VTU logo, "IA COMPONENT-2 PROBLEM BASED LEARNING", "PART-A SHELL PROGRAMMING", "PART-B API PROGRAMMING", "UNIX SYSTEM PROGRAMMING - BCS515C", "By", Name/USN table with **4 empty rows**, "Under the Guidance of Mrs. Anitha M C, Assistant Professor, Department of CSE (AI & ML), Sai Vidya Institute of Technology", SVIT logo, department and institute name. Page border as in the PDF.
2. **Certificate**: institute block (autonomous, AICTE, NBA, NAAC "A", Rajanukunte, Bengaluru 560 119, 2026-2027), SVIT logo, "CERTIFICATE" text with the names line rewritten for the team: *"…carried out by [Name 1] (USN: 1VA24CI___), [Name 2] (…), [Name 3] (…), [Name 4] (…), bonafide students…"*. Marks tables: Part A (3/3/4 = 10), Part B (5/3/6 = 15), Grand total ___/25, Examiner 1 and 2 name/signature lines.
3. **Contents**: Part A 1–6, Part B 1–6 with page numbers, as on page 1 of the format.

## Part A

| Ch. | Title | Source | Length |
|---|---|---|---|
| 1 | Problem Statement | PART_A_SHELL.md §Problem + PRD §1 | 1 page |
| 2 | Introduction | Unix shell, pipes/filters, awk, Naive Bayes basics, role in the system | 2 pages |
| 3 | Design and System Architecture | ARCHITECTURE §1–2 (shell side), priority matrix, flowchart of `triage.sh` | 2–3 pages, 2 figures |
| 4 | Shell Programs Code & Solution | A1–A8: aim, logic, full code, explanation of key commands; commands-used table | 8–12 pages |
| 5 | Result Screenshots | Terminal runs of each program + website pipeline/desk screens; test-case table with "Actual" filled | 4–6 pages |
| 6 | Conclusion | What was achieved, learnings, limitations, future scope | 1 page |

## Part B

| Ch. | Title | Source | Length |
|---|---|---|---|
| 1 | Problem Statement | PART_B_UNIX_API.md §Problem | 1 page |
| 2 | Introduction | System calls, file descriptors, processes, IPC, signals | 2 pages |
| 3 | Design and System Architecture | Full architecture diagram, request life cycle table, process model, record layout | 3 pages, 3 figures |
| 4 | API Programs (Code) Solution | B1–B5: aim, system calls used, full code, explanation; system-calls table | 10–14 pages |
| 5 | Result Screenshots | Terminal runs, concurrency test, escalation by signal, website screens; test table | 5–7 pages |
| 6 | Conclusion | Achievements, learnings, future scope | 1 page |

## Back matter

References (Stevens & Rago *Advanced Programming in the UNIX Environment*; Terrence Chan *UNIX System Programming Using C++*; POSIX.1-2017; GNU awk manual), and the public URL + GitHub link.

## Build method

Write `report.md` from these sections → generate `.docx` with the docx skill (real Word styles, header/footer, TOC field) → export PDF from that same file so both match. The cover and certificate are rebuilt in Word to match the given PDF; the logos come from the team.

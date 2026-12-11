// Builds deliverables/TriageOS_Report.docx and TriageOS_Report.pdf (T-901..T-903) in the
// college format of docs/REPORT_CASE_STUDY.md. Code listings are read from the repository
// and screenshots from docs/screens, so the report always shows what is really there.
// Two passes: the first PDF tells us on which page each chapter starts; the second fills
// the Contents page with those numbers.
//
// run: cd deliverables/report && npm install && node build_report.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const sharp = require('sharp');
const {
  AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, ImageRun, LevelFormat,
  NumberFormat, Packer, PageBorderDisplay, PageBorderOffsetFrom, PageBreak, PageNumber, Paragraph,
  ShadingType, Tab, Table, TableCell, TableRow, TabStopType, TextRun, VerticalAlign, WidthType,
} = require('docx');
const makeDiagrams = require('./diagrams');
const C = require('./content');

const ROOT = path.resolve(__dirname, '../..');
const OUT_DOCX = path.join(ROOT, 'deliverables', 'TriageOS_Report.docx');
const OUT_PDF = path.join(ROOT, 'deliverables', 'TriageOS_Report.pdf');
const SCREENS = path.join(ROOT, 'docs', 'screens');
const SVIT = path.join(__dirname, 'assets', 'svit-logo.png');

// ---------------------------------------------------------------- page geometry (A4, DXA)
const PAGE_W = 11906;
const PAGE_H = 16838;
const M = { left: 1800, right: 1440, top: 1440, bottom: 1440, header: 709, footer: 709 };
const TEXT_W = PAGE_W - M.left - M.right;          // 8666 DXA = 6.02 in
const TNR = 'Times New Roman';
const MONO = 'Courier New';

// ---------------------------------------------------------------- inline text: `code` and **bold**
function runs(text, o = {}) {
  const out = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let m;
  const base = { font: o.font || TNR, size: o.size || 24, bold: o.bold, italics: o.italics, color: o.color };
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ ...base, text: text.slice(last, m.index) }));
    const t = m[0];
    if (t.startsWith('`')) out.push(new TextRun({ ...base, text: t.slice(1, -1), font: MONO, size: Math.max(18, (o.size || 24) - 3) }));
    else out.push(new TextRun({ ...base, text: t.slice(2, -2), bold: true }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(new TextRun({ ...base, text: text.slice(last) }));
  return out;
}

const para = (text, o = {}) => new Paragraph({
  children: typeof text === 'string' ? runs(text, o) : text,
  alignment: o.align || AlignmentType.JUSTIFIED,
  spacing: { line: o.line || 360, before: o.before || 0, after: o.after ?? 120 },
  keepNext: o.keepNext,
  indent: o.indent,
  pageBreakBefore: o.pageBreakBefore,
});
const center = (text, o = {}) => para(text, { align: AlignmentType.CENTER, after: 60, line: 276, ...o });

// ---------------------------------------------------------------- tables
const thin = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const BORDERS = { top: thin, bottom: thin, left: thin, right: thin };
const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const NOBORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE };

function cell(content, width, o = {}) {
  const kids = (Array.isArray(content) ? content : [content]).map((t) => (t instanceof Paragraph ? t : new Paragraph({
    children: runs(String(t), { size: o.size || (o.mono ? 18 : 22), bold: o.bold, font: o.mono ? MONO : TNR }),
    alignment: o.align || AlignmentType.LEFT,
    spacing: { line: 252, before: 20, after: 20 },
  })));
  return new TableCell({
    children: kids,
    width: { size: width, type: WidthType.DXA },
    borders: o.borders || BORDERS,
    shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: o.fill } : undefined,
    margins: { top: 50, bottom: 50, left: 100, right: 100 },
    verticalAlign: o.valign || VerticalAlign.CENTER,
    columnSpan: o.span,
  });
}

function table(head, rows, fractions, o = {}) {
  const width = o.width || TEXT_W;
  const widths = fractions.map((f) => Math.round(f * width));
  widths[widths.length - 1] = width - widths.slice(0, -1).reduce((a, b) => a + b, 0);
  const trs = [];
  if (head) trs.push(new TableRow({ tableHeader: true, children: head.map((h, i) => cell(h, widths[i], { bold: true, fill: 'D9D9D9', align: o.headAlign })) }));
  rows.forEach((r) => trs.push(new TableRow({ cantSplit: true, children: r.map((v, i) => cell(v, widths[i], { mono: o.mono && o.mono.includes(i), align: o.align && o.align[i] })) })));
  return new Table({ rows: trs, width: { size: width, type: WidthType.DXA }, columnWidths: widths, alignment: AlignmentType.CENTER });
}

// ---------------------------------------------------------------- code box
function codeBlock(text) {
  const lines = text.replace(/\t/g, '    ').replace(/\s+$/, '').split('\n');
  const b = { style: BorderStyle.SINGLE, size: 6, color: '000000', space: 4 };
  return lines.map((l, i) => new Paragraph({
    keepNext: i < 3,                                   // the label and the first lines stay together
    children: [new TextRun({ text: l.length ? l : ' ', font: MONO, size: 20 })],
    spacing: { line: 240, before: 0, after: 0 },
    border: { top: b, bottom: b, left: b, right: b },
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F7F7F7' },
    alignment: AlignmentType.LEFT,
  }));
}

// ---------------------------------------------------------------- images
async function image(file, widthIn, maxHeightIn = 8.2) {
  const meta = await sharp(file).metadata();
  let w = widthIn * 96;
  let h = (w * meta.height) / meta.width;
  if (h > maxHeightIn * 96) { h = maxHeightIn * 96; w = (h * meta.width) / meta.height; }
  return new ImageRun({ type: 'png', data: fs.readFileSync(file), transformation: { width: Math.round(w), height: Math.round(h) } });
}

// ---------------------------------------------------------------- header / footer
const dbl = { style: BorderStyle.DOUBLE, size: 6, color: '000000', space: 1 };
const header = () => new Header({ children: [new Paragraph({
  alignment: AlignmentType.RIGHT,
  border: { bottom: dbl },
  spacing: { after: 0 },
  children: [new TextRun({ text: 'Unix System Programming (BCS515C)', font: TNR, size: 22, bold: true })],
})] });
const footer = () => new Footer({ children: [new Paragraph({
  border: { top: dbl },
  tabStops: [{ type: TabStopType.CENTER, position: Math.round(TEXT_W / 2) }, { type: TabStopType.RIGHT, position: TEXT_W }],
  children: [new TextRun({ font: TNR, size: 22, bold: true, children: ['Dept. Of CSE(AI&ML)', new Tab(), PageNumber.CURRENT, new Tab(), '2026-27'] })],
})] });

// ---------------------------------------------------------------- front matter
async function coverPage() {
  const big = (t, size, o = {}) => center(t, { size, bold: true, after: o.after ?? 40, before: o.before || 0 });
  const team = table(['Name', 'USN'], C.TEAM.map(([n, u]) => [n, u]), [0.62, 0.38], { width: 5600, headAlign: AlignmentType.CENTER });
  return [
    big('VISVESVARAYA TECHNOLOGICAL UNIVERSITY', 30, { before: 0 }),
    center('"Jnana Sangama", Belagavi-590018, Karnataka', { size: 24, after: 360 }),
    big('IA COMPONENT-2', 26),
    big('PROBLEM BASED LEARNING', 26, { after: 120 }),
    big('PART-A SHELL PROGRAMMING', 24),
    big('PART-B API PROGRAMMING', 24, { after: 120 }),
    big('UNIX SYSTEM PROGRAMMING - BCS515C', 26, { after: 120 }),
    center('on', { size: 22, italics: true }),
    big('TriageOS: Complaint Prioritization API', 28, { after: 160 }),
    center('By', { size: 24, after: 80 }),
    team,
    center('Under the Guidance of', { size: 24, before: 200, italics: true }),
    big('Mrs. Anitha M C', 24),
    center('Assistant Professor, Department of CSE (AI & ML)', { size: 24 }),
    center('Sai Vidya Institute of Technology', { size: 24, after: 120 }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 120 }, children: [await image(SVIT, 3.3)] }),
    big('DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING', 22),
    big('(ARTIFICIAL INTELLIGENCE AND MACHINE LEARNING)', 22),
    big('SAI VIDYA INSTITUTE OF TECHNOLOGY', 24),
    center('Rajanukunte, Bengaluru – 560 119', { size: 22 }),
    big('2026-2027', 24, { before: 60 }),
  ];
}

async function certificatePage() {
  const names = C.TEAM.map(([n, u]) => `${n} (USN: ${u})`);
  const nameLine = `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const marks = (title, rows, total) => [
    para(title, { bold: true, align: AlignmentType.LEFT, after: 60, line: 276, keepNext: true }),
    table(['Criteria', 'Max. Marks', 'Marks Obtained'], [...rows.map(([c, m]) => [c, String(m), '']), ['Total', String(total), '']], [0.56, 0.2, 0.24], { width: 7600, align: [null, AlignmentType.CENTER, null] }),
  ];
  const sig = (l, r) => new Table({
    width: { size: TEXT_W, type: WidthType.DXA }, columnWidths: [TEXT_W / 2, TEXT_W / 2],
    rows: [new TableRow({ children: [l, r].map((t) => cell([
      new Paragraph({ spacing: { before: 400, after: 0 }, children: [new TextRun({ text: '______________________________', font: TNR, size: 22 })] }),
      new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: t, font: TNR, size: 22, bold: true })] }),
      new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: 'Name and Signature', font: TNR, size: 20 })] }),
    ], TEXT_W / 2, { borders: NOBORDERS })) })],
  });
  return [
    new Paragraph({ children: [new PageBreak()] }),
    center('SAI VIDYA INSTITUTE OF TECHNOLOGY', { size: 30, bold: true }),
    center('(An Autonomous Institution under VTU, Belagavi · Approved by AICTE, New Delhi)', { size: 20 }),
    center('(Accredited by NBA, New Delhi · NAAC "A" Grade)', { size: 20 }),
    center('Rajanukunte, Bengaluru – 560 119', { size: 22 }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 80, after: 80 }, children: [await image(SVIT, 2.2)] }),
    center('DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING (AI & ML)', { size: 22, bold: true }),
    center('2026-2027', { size: 22, bold: true, after: 120 }),
    center('CERTIFICATE', { size: 32, bold: true, after: 120 }),
    para(`Certified that the Problem Based Learning work of IA Component-2 in **Unix System Programming (BCS515C)**, Part-A Shell Programming and Part-B API Programming, entitled **"TriageOS: Complaint Prioritization API"**, has been carried out by ${nameLine}, bonafide students of Sai Vidya Institute of Technology, during the academic year 2026-2027. The work has been examined and the marks awarded are recorded below.`, { line: 312, after: 120 }),
    ...marks('Part A: Shell Programming', C.MARKS_A, 10),
    para('', { after: 0, line: 160 }),
    ...marks('Part B: API Programming', C.MARKS_B, 15),
    para('**Grand Total:  ________ / 25**', { align: AlignmentType.RIGHT, before: 120, after: 0 }),
    sig('Examiner 1', 'Examiner 2'),
  ];
}

function contentsPage(pages) {
  const pg = (k) => (pages && pages[k] ? String(pages[k]) : '–');
  const w = [0.16, 0.66, 0.18].map((f) => Math.round(f * TEXT_W));
  w[2] = TEXT_W - w[0] - w[1];
  const rows = [new TableRow({ tableHeader: true, children: ['Chapter', 'Contents', 'Page No.'].map((h, i) => cell(h, w[i], { bold: true, fill: 'D9D9D9', align: AlignmentType.CENTER })) })];
  for (const part of ['A', 'B']) {
    rows.push(new TableRow({ children: [cell(part === 'A' ? 'PART-A: SHELL PROGRAMMING' : 'PART-B: API PROGRAMMING', TEXT_W, { bold: true, span: 3, fill: 'F2F2F2' })] }));
    C.CHAPTERS[part].forEach((t, i) => rows.push(new TableRow({ children: [
      cell(String(i + 1), w[0], { align: AlignmentType.CENTER }), cell(t, w[1]), cell(pg(`${part}${i + 1}`), w[2], { align: AlignmentType.CENTER }),
    ] })));
  }
  rows.push(new TableRow({ children: [cell('', w[0]), cell('References', w[1], { bold: true }), cell(pg('REF'), w[2], { align: AlignmentType.CENTER })] }));
  return [
    center('CONTENTS', { size: 32, bold: true, after: 240 }),
    new Table({ rows, width: { size: TEXT_W, type: WidthType.DXA }, columnWidths: w }),
  ];
}

// ---------------------------------------------------------------- body from content blocks
async function body(diagrams) {
  const out = [];
  let ch = 0;
  let fig = 0;
  let tab = 0;
  let listId = 0;
  const spacers = new Set();                          // empty paragraphs after lists, tables and code
  const spacer = (o) => { const x = para('', o); spacers.add(x); return x; };
  const dropSpacer = () => { while (out.length && spacers.has(out[out.length - 1])) out.pop(); };   // never let one spill onto a page of its own before a break
  for (const b of C.blocks(diagrams, { ROOT, SCREENS })) {
    const [kind, ...a] = b;
    if (kind === 'part' || kind === 'chapter' || kind === 'refs') dropSpacer();
    if (kind === 'part') {
      out.push(new Paragraph({ pageBreakBefore: a[0] !== 'PART-A', alignment: AlignmentType.CENTER, spacing: { after: 240 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: '000000', space: 4 } },
        children: [new TextRun({ text: `${a[0]}: ${a[1]}`, font: TNR, size: 34, bold: true })] }));
    } else if (kind === 'chapter') {
      ch = a[0]; fig = 0; tab = 0;
      out.push(new Paragraph({ keepNext: true, spacing: { before: ch === 1 ? 120 : 480, after: 60 }, children: [new TextRun({ text: `CHAPTER ${ch}`, font: TNR, size: 36, bold: true })] }));
      out.push(new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, children: [new TextRun({ text: a[1].toUpperCase(), font: TNR, size: 32, bold: true })] }));
    } else if (kind === 'refs') {
      out.push(new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, spacing: { before: 480, after: 240 }, children: [new TextRun({ text: 'REFERENCES', font: TNR, size: 32, bold: true })] }));
    } else if (kind === 'h2') {
      out.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: runs(a[0], { size: 28, bold: true }) }));
    } else if (kind === 'h3') {
      out.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: runs(a[0], { size: 24, bold: true }) }));
    } else if (kind === 'p') {
      out.push(para(a[0], a[1] || {}));
    } else if (kind === 'ul' || kind === 'ol') {
      listId++;
      a[0].forEach((t) => out.push(new Paragraph({
        children: runs(t),
        numbering: { reference: kind === 'ul' ? 'bul' : 'num', level: 0, instance: kind === 'ol' ? listId : undefined },
        alignment: AlignmentType.JUSTIFIED,
        spacing: { line: 360, after: 60 },
      })));
      out.push(spacer({ after: 0, line: 120 }));
    } else if (kind === 'table') {
      const [caption, head, rows, fr, opts] = a;
      tab++;
      out.push(center(`**Table ${ch}.${tab}:** ${caption}`, { size: 22, before: 120, after: 80, keepNext: true }));
      out.push(table(head, rows, fr, opts || {}));
      out.push(spacer({ after: 60, line: 200 }));
    } else if (kind === 'fig') {
      const [file, caption, widthIn, maxH] = a;
      fig++;
      out.push(new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 60 }, children: [await image(file, widthIn || 6.0, maxH || 8.0)] }));
      out.push(center(`**Fig ${ch}.${fig}:** ${caption}`, { size: 22, after: 200 }));
    } else if (kind === 'code') {
      const [rel, label, cut] = a;
      let text = rel.includes('\n') ? rel : fs.readFileSync(path.join(ROOT, rel), 'utf8');
      if (cut) {
        const all = text.split('\n');
        const at = all.findIndex((l) => l.includes(cut.from));
        if (at < 0) throw new Error(`excerpt start not found in ${rel}: ${cut.from}`);
        text = all.slice(at, at + cut.lines).join('\n');
      }
      out.push(para(label || `\`${rel}\``, { bold: true, align: AlignmentType.LEFT, keepNext: true, after: 60, before: 120, size: 22 }));
      out.push(...codeBlock(text));
      out.push(spacer({ after: 120, line: 200 }));
    } else if (kind === 'pb') {
      out.push(new Paragraph({ children: [new PageBreak()] }));
    } else throw new Error(`unknown block ${kind}`);
  }
  return out;
}

// ---------------------------------------------------------------- document
async function build(pages, diagrams) {
  const borderLine = { style: BorderStyle.DOUBLE, size: 12, color: '000000', space: 24 };
  const framed = {
    size: { width: PAGE_W, height: PAGE_H },
    margin: M,
    borders: {
      pageBorders: { display: PageBorderDisplay.ALL_PAGES, offsetFrom: PageBorderOffsetFrom.PAGE },
      pageBorderTop: borderLine, pageBorderBottom: borderLine, pageBorderLeft: borderLine, pageBorderRight: borderLine,
    },
  };
  const heading = (size, o = {}) => ({ run: { font: TNR, size, bold: true }, paragraph: { spacing: { before: o.before ?? 240, after: o.after ?? 120, line: 300 }, keepNext: true, keepLines: true, alignment: o.align } });
  const doc = new Document({
    creator: 'TriageOS team',
    title: 'TriageOS: Complaint Prioritization API — IA Component-2 Report',
    description: 'Unix System Programming (BCS515C), Part-A Shell Programming and Part-B API Programming',
    styles: {
      default: { document: { run: { font: TNR, size: 24 }, paragraph: { spacing: { line: 360 } } } },
      paragraphStyles: [
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, ...heading(32, { before: 120, after: 360, align: AlignmentType.CENTER }), paragraph: { ...heading(32).paragraph, spacing: { before: 120, after: 360 }, alignment: AlignmentType.CENTER, outlineLevel: 0 } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: TNR, size: 28, bold: true }, paragraph: { spacing: { before: 280, after: 120, line: 300 }, keepNext: true, keepLines: true, outlineLevel: 1 } },
        { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: TNR, size: 24, bold: true }, paragraph: { spacing: { before: 200, after: 80, line: 300 }, keepNext: true, keepLines: true, outlineLevel: 2 } },
      ],
    },
    numbering: { config: [
      { reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } }] },
      { reference: 'num', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 360 } } } }] },
    ] },
    sections: [
      { properties: { page: framed }, children: [...await coverPage(), ...await certificatePage()] },
      { properties: { page: { size: { width: PAGE_W, height: PAGE_H }, margin: M, pageNumbers: { start: 1, formatType: NumberFormat.LOWER_ROMAN } } },
        headers: { default: header() }, footers: { default: footer() }, children: contentsPage(pages) },
      { properties: { page: { size: { width: PAGE_W, height: PAGE_H }, margin: M, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } } },
        headers: { default: header() }, footers: { default: footer() }, children: await body(diagrams) },
    ],
  });
  fs.writeFileSync(OUT_DOCX, await Packer.toBuffer(doc));
  try { execFileSync('zip', ['-d', OUT_DOCX, '*/'], { stdio: 'ignore' }); } catch { /* no folder entries */ }
}

// ---------------------------------------------------------------- PDF + page map
const SOFFICE = process.env.SOFFICE_PY;     // the docx skill's scripts/office/soffice.py (sandbox-safe wrapper)
function toPdf() {
  const outdir = path.dirname(OUT_PDF);
  if (SOFFICE) execFileSync(process.env.PYTHON || 'python3', [SOFFICE, '--headless', '--convert-to', 'pdf', '--outdir', outdir, OUT_DOCX], { stdio: 'ignore' });
  else execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', outdir, OUT_DOCX], { stdio: 'ignore' });
}
function pageMap() {
  const n = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [OUT_PDF]).toString())[1]);
  const text = (p) => execFileSync('pdftotext', ['-f', String(p), '-l', String(p), '-layout', OUT_PDF, '-']).toString();
  const pages = {};
  let first = 0;
  let part = '';
  let k = 0;
  for (let p = 1; p <= n; p++) {
    const t = text(p);
    if (/^\s*CONTENTS\s*$/m.test(t)) continue;
    if (/^\s*PART-A: SHELL/m.test(t)) { part = 'A'; first = first || p; }
    if (/^\s*PART-B: API/m.test(t)) part = 'B';
    for (const m of t.matchAll(/^\s*CHAPTER (\d)\s*$/gm)) if (part) { k = Number(m[1]); pages[`${part}${k}`] = p - first + 1; }
    if (/^\s*REFERENCES\s*$/m.test(t)) pages.REF = p - first + 1;
  }
  return { pages, total: n };
}

(async () => {
  const diagrams = await makeDiagrams();
  await build(null, diagrams);
  toPdf();
  const { pages } = pageMap();
  await build(pages, diagrams);
  toPdf();
  const check = pageMap();
  const drift = Object.keys(pages).filter((k) => pages[k] !== check.pages[k]);
  console.log(`wrote ${path.relative(ROOT, OUT_DOCX)} and ${path.relative(ROOT, OUT_PDF)}: ${check.total} pages`);
  console.log('chapter pages', JSON.stringify(check.pages), drift.length ? `(drift in ${drift})` : '');
})().catch((e) => { console.error(e); process.exit(1); });

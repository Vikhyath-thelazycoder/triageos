// trace.mjs: print triage_worker's JSON result as a readable table (report screenshots).
// usage: node tests/screens/trace.mjs result.json
import { readFileSync } from 'node:fs';

const j = JSON.parse(readFileSync(process.argv[2] || 0, 'utf8'));
const t = j.ticket;
console.log(`ok=${j.ok}  ticket=${t ? `${t.id} ${t.category}/${t.severity} ${t.priority} -> ${t.team}  confidence ${t.confidence}` : '-'}`);
console.log(`worker pid ${j.trace.pid}, total ${j.trace.total_us} µs, ${j.trace.steps.length} steps\n`);
const w = (s, n) => { const v = String(s ?? ''); return (v.length >= n ? v.slice(0, n - 2) + '… ' : v).padEnd(n); };
console.log(`${w('#', 3)}${w('step', 20)}${w('pid', 7)}${w('system call', 52)}${w('ret', 8)}µs`);
for (const s of j.trace.steps) console.log(`${w(s.n, 3)}${w(s.name, 20)}${w(s.pid, 7)}${w(s.call, 52)}${w(s.ret, 8)}${s.us ?? ''}`);

// Landing (/): the 3D triage core, the title, and the three ways in.
import { CONFIG } from '../config';
import { esc } from '../lib/util';

export function mountLanding(root: HTMLElement) {
  root.innerHTML = `<main class="landing">
    <div class="hero3d" aria-hidden="true"></div>
    <div class="lcopy">
      <p class="kicker">${esc(CONFIG.course)}${CONFIG.college ? ` · ${esc(CONFIG.college)}` : ''}</p>
      <h1>TriageOS</h1>
      <p class="lead">A Complaint Prioritization API. Every complaint is read by a Naive Bayes classifier written in <b>awk</b>, stored by a <b>C</b> engine with <code>fork</code>, <code>pipe</code> and <code>fcntl</code> locks, and escalated by <code>SIGALRM</code> when its SLA runs out.</p>
      <div class="cta">
        <a class="btn pri big" href="/admin" title="The presentation room: phones on /live and the customer site join it">Start demo</a>
        <a class="btn big" href="/stage?replay=1">Watch a recorded run</a>
        <a class="btn big" href="/live">Join the live room</a>
      </div>
      <p class="mut small">Rehearsing? <a href="/admin?new=1">Open a private room</a>: only screens opened from its links join it.</p>
      <ul class="facts">
        <li><b>Part A · shell</b><span>triage.sh, train.sh, queue and SLA reports in POSIX sh + awk</span></li>
        <li><b>Part B · C</b><span>triage_worker, sla_daemon, event_tail, ticketctl on POSIX system calls</span></li>
        <li><b>Live</b><span>Every step on the API screen is a real call, timed in µs</span></li>
      </ul>
      ${CONFIG.team.length ? `<p class="team">${CONFIG.team.map(esc).join(' · ')}</p>` : ''}
      ${CONFIG.repo ? `<p><a class="ghlink" href="${esc(CONFIG.repo)}" rel="noopener">Source on GitHub</a></p>` : ''}
    </div></main>`;
  // three.js arrives in its own chunk after the text has painted
  import('../lib/core3d').then(({ createCore }) => createCore(root.querySelector('.hero3d')!, { hero: true }));
}

// "Note Catch" — an original mini game. Notes fly out from the middle; spin the ring to move
// your catcher around the edge and grab them before they escape. Miss three and it's game over.
import * as sound from './sound.js';

const TAU = Math.PI * 2;
const BEST_KEY = 'pd.notecatch.best';

export class NoteCatch {
  constructor(canvas, { onState } = {}) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.onState = onState || (() => {});
    this.best = Number(localStorage.getItem(BEST_KEY) || 0) || 0;
    this.angle = -Math.PI / 2;
    this.mode = 'ready'; // ready | playing | paused | over
    this.reset();
    this.raf = 0;
    this.last = 0;
    this.loop = this.loop.bind(this);
    this.colors = { fg: '#222', accent: '#a24cff', bg: '#fff', gold: '#e0a400', miss: '#e5484d' };
  }

  setColors(c) { Object.assign(this.colors, c); this.draw(); }

  reset() {
    this.notes = [];
    this.score = 0;
    this.lives = 3;
    this.spawnIn = 0.6;
    this.time = 0;
    this.pops = [];
  }

  resize() {
    const r = this.c.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.c.width = Math.max(1, Math.round(r.width * dpr));
    this.c.height = Math.max(1, Math.round(r.height * dpr));
    this.scale = dpr;
    this.draw();
  }

  rotate(deg) {
    this.angle = (this.angle + (deg * Math.PI) / 180) % TAU;
    if (this.mode !== 'playing') this.draw();
  }

  press() {
    if (this.mode === 'playing') this.pause();
    else if (this.mode === 'over') { this.reset(); this.start(); }
    else this.start();
  }

  start() {
    this.mode = 'playing';
    this.last = performance.now();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.loop);
    this.onState(this.mode);
  }

  pause() {
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    cancelAnimationFrame(this.raf);
    this.draw();
    this.onState(this.mode);
  }

  stop() { cancelAnimationFrame(this.raf); if (this.mode === 'playing') this.mode = 'paused'; }

  get paddleHalf() { return Math.max(0.28, 0.52 - this.score * 0.004); }

  loop(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.update(dt);
    this.draw();
    if (this.mode === 'playing') this.raf = requestAnimationFrame(this.loop);
  }

  update(dt) {
    this.time += dt;
    const level = 1 + this.score / 12;
    this.spawnIn -= dt;
    if (this.spawnIn <= 0) {
      const gold = Math.random() < 0.12;
      this.notes.push({ a: Math.random() * TAU, r: 0.08, v: (0.28 + Math.random() * 0.1) * Math.min(level, 3.2), gold });
      this.spawnIn = Math.max(0.42, 1.5 / Math.sqrt(level)) * (0.7 + Math.random() * 0.6);
    }
    const ringR = 0.86;
    for (const n of this.notes) {
      n.r += n.v * dt;
      if (n.r >= ringR && !n.done) {
        n.done = true;
        let diff = Math.abs(((n.a - this.angle + Math.PI * 3) % TAU) - Math.PI);
        if (diff <= this.paddleHalf) {
          this.score += n.gold ? 3 : 1;
          this.pops.push({ a: n.a, t: 0, good: true, gold: n.gold });
          sound.blip(n.gold ? 1320 : 990, 0.05, 0.12);
        } else {
          this.lives -= 1;
          this.pops.push({ a: n.a, t: 0, good: false });
          sound.blip(180, 0.15, 0.15);
          if (this.lives <= 0) this.gameOver();
        }
      }
    }
    this.notes = this.notes.filter((n) => !n.done);
    for (const p of this.pops) p.t += dt;
    this.pops = this.pops.filter((p) => p.t < 0.45);
  }

  gameOver() {
    this.mode = 'over';
    if (this.score > this.best) {
      this.best = this.score;
      try { localStorage.setItem(BEST_KEY, String(this.best)); } catch { /* ignore */ }
    }
    this.onState(this.mode);
  }

  draw() {
    const { ctx, c } = this;
    const W = c.width;
    const H = c.height;
    const s = this.scale || 1;
    const col = this.colors;
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2;
    const cy = H / 2 + 4 * s;
    const R = Math.min(W, H) * 0.44;

    // play field
    ctx.strokeStyle = col.fg;
    ctx.globalAlpha = 0.15;
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.86, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 1;

    // center
    ctx.fillStyle = col.accent;
    ctx.globalAlpha = 0.25;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.1, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;

    // notes
    for (const n of this.notes) {
      const x = cx + Math.cos(n.a) * n.r * R;
      const y = cy + Math.sin(n.a) * n.r * R;
      drawNote(ctx, x, y, R * 0.07, n.gold ? col.gold : col.fg);
    }

    // catcher
    ctx.strokeStyle = col.accent;
    ctx.lineCap = 'round';
    ctx.lineWidth = R * 0.09;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.93, this.angle - this.paddleHalf, this.angle + this.paddleHalf);
    ctx.stroke();

    // pops
    for (const p of this.pops) {
      const k = p.t / 0.45;
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = p.good ? (p.gold ? col.gold : col.accent) : col.miss;
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(p.a) * R * 0.88, cy + Math.sin(p.a) * R * 0.88, R * (0.06 + k * 0.12), 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // HUD
    ctx.fillStyle = col.fg;
    ctx.font = `600 ${Math.round(12 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`Score ${this.score}`, 8 * s, 6 * s);
    ctx.textAlign = 'right';
    ctx.fillText('♥'.repeat(Math.max(0, this.lives)) + '♡'.repeat(Math.max(0, 3 - this.lives)), W - 8 * s, 6 * s);

    if (this.mode !== 'playing') {
      ctx.fillStyle = col.bg;
      ctx.globalAlpha = 0.82;
      ctx.fillRect(0, cy - 30 * s, W, 60 * s);
      ctx.globalAlpha = 1;
      ctx.fillStyle = col.fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(15 * s)}px system-ui, sans-serif`;
      const title = { ready: 'Note Catch', paused: 'Paused', over: 'Game Over' }[this.mode];
      ctx.fillText(title, cx, cy - 10 * s);
      ctx.font = `500 ${Math.round(11 * s)}px system-ui, sans-serif`;
      const sub = this.mode === 'over' ? `Score ${this.score} · Best ${this.best} · Press center` : (this.mode === 'ready' ? `Spin the ring to catch · Best ${this.best}` : 'Press center to keep going');
      ctx.fillText(sub, cx, cy + 12 * s);
    }
  }
}

function drawNote(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.75, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = r * 0.32;
  ctx.beginPath();
  ctx.moveTo(x + r * 0.85, y);
  ctx.lineTo(x + r * 0.85, y - r * 2.6);
  ctx.stroke();
}

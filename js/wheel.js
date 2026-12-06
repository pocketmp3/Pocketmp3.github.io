// The control ring: slide around it to scroll, tap its edges for Menu / Prev / Next / Play, tap the middle to select.
// Also maps the keyboard for computers.

const TICK_DEG = 22;         // degrees of finger travel per scroll step
const TAP_MAX_DEG = 10;      // less movement than this = a tap
const LONG_PRESS_MS = 550;

export function attachWheel({ wheel, center, onTick, onButton, onCenter, onCenterLong, onAngle, onDragEnd, isLocked, onLockedPoke }) {
  let tracking = null;

  const centerOf = () => {
    const r = wheel.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const angleOf = (e) => {
    const c = centerOf();
    return (Math.atan2(e.clientY - c.y, e.clientX - c.x) * 180) / Math.PI;
  };
  const zoneOf = (deg) => {
    // deg: 0 = right, 90 = bottom, -90 = top, 180 = left
    if (deg > -135 && deg <= -45) return 'menu';
    if (deg > -45 && deg <= 45) return 'next';
    if (deg > 45 && deg <= 135) return 'play';
    return 'prev';
  };

  wheel.addEventListener('pointerdown', (e) => {
    if (e.target === center || center.contains(e.target)) return;
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    if (isLocked()) { onLockedPoke(); return; }
    wheel.setPointerCapture(e.pointerId);
    const a = angleOf(e);
    tracking = { id: e.pointerId, last: a, acc: 0, travel: 0, startAngle: a };
    wheel.classList.add('touching');
  });

  wheel.addEventListener('pointermove', (e) => {
    if (!tracking || e.pointerId !== tracking.id) return;
    const a = angleOf(e);
    let d = a - tracking.last;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    tracking.last = a;
    tracking.travel += Math.abs(d);
    tracking.acc += d;
    if (onAngle) onAngle(a, d);
    while (tracking.acc >= TICK_DEG) { tracking.acc -= TICK_DEG; onTick(1); }
    while (tracking.acc <= -TICK_DEG) { tracking.acc += TICK_DEG; onTick(-1); }
  });

  const end = (e) => {
    if (!tracking || e.pointerId !== tracking.id) return;
    const wasTap = tracking.travel < TAP_MAX_DEG && e.type === 'pointerup';
    const zone = zoneOf(tracking.startAngle);
    tracking = null;
    wheel.classList.remove('touching');
    if (onDragEnd) onDragEnd();
    if (wasTap) {
      flash(wheel.querySelector(`[data-zone="${zone}"]`));
      onButton(zone);
    }
  };
  wheel.addEventListener('pointerup', end);
  wheel.addEventListener('pointercancel', end);

  // Keyboard / screen-reader activation of the ring buttons (pointer taps are handled above).
  wheel.querySelectorAll('.ring-btn').forEach((b) => {
    b.addEventListener('click', (e) => {
      if (e.detail !== 0) return;
      if (isLocked()) { onLockedPoke(); return; }
      onButton(b.dataset.zone);
    });
  });

  // Center button with long-press.
  let pressTimer = 0;
  let longFired = false;
  let pressing = false;
  center.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isLocked()) { onLockedPoke(); return; }
    pressing = true;
    longFired = false;
    center.classList.add('pressed');
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => { longFired = true; onCenterLong(); }, LONG_PRESS_MS);
  });
  const centerEnd = (e) => {
    if (!pressing) return;
    pressing = false;
    clearTimeout(pressTimer);
    center.classList.remove('pressed');
    if (!longFired && e.type === 'pointerup') onCenter();
  };
  center.addEventListener('pointerup', centerEnd);
  center.addEventListener('pointercancel', centerEnd);
  center.addEventListener('pointerleave', centerEnd);
  center.addEventListener('click', (e) => {
    if (e.detail !== 0) return;
    if (isLocked()) { onLockedPoke(); return; }
    onCenter();
  });
  center.addEventListener('contextmenu', (e) => e.preventDefault());
  wheel.addEventListener('contextmenu', (e) => e.preventDefault());
}

function flash(el) {
  if (!el) return;
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 160);
}

/** Keyboard shortcuts for computers. */
export function attachKeys({ onTick, onButton, onCenter, onCenterLong, onHold, enabled }) {
  let enterDown = 0;
  let enterLong = false;
  let enterTimer = 0;
  window.addEventListener('keydown', (e) => {
    if (!enabled()) return;
    if (e.target.closest && e.target.closest('input, textarea, select, .sheet')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.key) {
      case 'ArrowDown': case 'j': onTick(1); break;
      case 'ArrowUp': case 'k': onTick(-1); break;
      case 'ArrowRight': onButton('next'); break;
      case 'ArrowLeft': onButton('prev'); break;
      case 'Escape': case 'Backspace': case 'm': onButton('menu'); break;
      case ' ': onButton('play'); break;
      case 'h': onHold(); break;
      case 'Enter':
        if (!enterDown) {
          enterDown = Date.now();
          enterLong = false;
          enterTimer = setTimeout(() => { enterLong = true; onCenterLong(); }, LONG_PRESS_MS);
        }
        break;
      default: return;
    }
    e.preventDefault();
  });
  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Enter' || !enterDown) return;
    clearTimeout(enterTimer);
    enterDown = 0;
    if (!enterLong && enabled()) onCenter();
  });
}

/* =========================================================
   Hero ID card on a lanyard

   - The lanyard hangs from the top edge of the hero; the whole badge
     (ribbon + clip + card) swings about that point like a pendulum.
   - The card also twists a little on its clip, lagging behind the swing,
     and turns slightly toward the direction it moves (a light 3D turn),
     with a gloss that slides across it.
   - Drag the card and let go: it keeps the speed you gave it and swings
     back. A mouse brushing past nudges it. On phones, sideways drags swing
     it and vertical swipes still scroll the page.
   - Reduced motion: it hangs still, no dragging.
   The ribbon's length (--strap) is measured here: from the hero's top
   edge down to the clip, so it always reaches the top whatever the layout.
   ========================================================= */
(() => {
  const hero = document.querySelector('.hero');
  const badge = hero && hero.querySelector('.badge');
  if (!badge) return;
  const card = badge.querySelector('.badge-card');
  const visual = hero.querySelector('.hero-visual');
  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const CLIP = 26;   // the ribbon ends this far above the card (style.css)

  // ---------- Feel: tweak these to taste ----------
  const SWING = {
    gravity: 14,     // pull back to vertical (higher = faster swing)
    damping: 0.9,    // how quickly the swing dies down
    twist: 90,       // card's spring on its clip
    twistDamp: 7,
    twistLag: 1.1,   // how much the card lags behind the swing
    turn: 0.3,       // 3D turn per unit of swing speed
    maxAngle: 1.25,  // furthest it can be dragged (radians, ~70°)
    maxSpeed: 7,     // fastest it can be thrown
    brush: 0.0016,   // nudge from a mouse brushing past
    entrance: 0.55,  // starting angle when it drops in
  };

  // ---------- Measure: pivot and ribbon length ----------
  const pivotX = { v: 0 };   // pivot's x, relative to the hero
  const measure = () => {
    const prev = badge.style.transform;
    badge.style.transform = 'none';
    const h = hero.getBoundingClientRect();
    const b = badge.getBoundingClientRect();
    badge.style.transform = prev;
    const strap = Math.max(60, b.top - h.top - CLIP);
    badge.style.setProperty('--strap', `${Math.round(strap)}px`);
    pivotX.v = b.left + b.width / 2 - h.left;
  };
  measure();
  const ro = new ResizeObserver(measure);
  ro.observe(hero);
  ro.observe(visual);

  if (reduceMotion) return;

  // ---------- State ----------
  let a = 0, va = 0, acc = 0;   // swing angle (rad, + = card to the left), speed, acceleration
  let r = 0, vr = 0;            // card's twist on its clip
  let y = 0;                    // 3D turn
  let dragging = false, grab = 0, lastMove = 0;
  let frame = 0, last = 0;

  const clamp = (v, m) => Math.max(-m, Math.min(m, v));

  // Angle of a pointer seen from the pivot (0 = straight down)
  const angleAt = (e) => {
    const h = hero.getBoundingClientRect();
    return Math.atan2(-(e.clientX - (h.left + pivotX.v)), e.clientY - h.top);
  };

  const render = () => {
    badge.style.transform = `rotate(${a.toFixed(4)}rad)`;
    card.style.transform = `rotate(${r.toFixed(4)}rad) rotateY(${y.toFixed(4)}rad)`;
    card.style.setProperty('--sheen', (a * 55 + y * 90).toFixed(2));
  };

  const step = (dt) => {
    if (!dragging) {
      acc = -SWING.gravity * Math.sin(a) - SWING.damping * va;
      va += acc * dt;
      a += va * dt;
    } else {
      acc *= 0.85;   // held still: the push on the card fades
    }
    const accR = -SWING.twist * r - SWING.twistDamp * vr - clamp(acc, 30) * SWING.twistLag * 0.1;
    vr += accR * dt;
    r = clamp(r + vr * dt, 0.5);
    y += (clamp(va * SWING.turn, 0.6) - y) * Math.min(1, dt * 10);
  };

  const settled = () => !dragging && Math.abs(a) < 0.0008 && Math.abs(va) < 0.002
    && Math.abs(r) < 0.0008 && Math.abs(vr) < 0.002 && Math.abs(y) < 0.0008;

  const tick = (now) => {
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    // fixed small steps keep the springs stable
    while (dt > 0) {
      const h = Math.min(dt, 1 / 120);
      step(h);
      dt -= h;
    }
    render();
    if (settled()) {
      a = va = r = vr = y = 0;
      render();
      frame = 0;
      return;
    }
    frame = requestAnimationFrame(tick);
  };

  const wake = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  // ---------- Dragging ----------
  card.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.pointerType === 'mouse') e.preventDefault();   // no text/image drag
    dragging = true;
    grab = angleAt(e) - a;
    lastMove = performance.now();
    badge.classList.add('is-dragging');
    card.setPointerCapture(e.pointerId);
    wake();
  });

  card.addEventListener('pointermove', (e) => {
    if (!dragging) {
      // a mouse brushing past gives it a small push
      if (e.pointerType === 'mouse') {
        va = clamp(va - e.movementX * SWING.brush, SWING.maxSpeed);
        wake();
      }
      return;
    }
    const now = performance.now();
    const dt = Math.max(0.008, (now - lastMove) / 1000);
    lastMove = now;
    const next = clamp(angleAt(e) - grab, SWING.maxAngle);
    const nv = (next - a) / dt;
    acc = clamp((nv - va) / dt, 60);
    va = va * 0.4 + nv * 0.6;   // smoothed, so a jittery hand doesn't fling it
    a = next;
  });

  const release = (e) => {
    if (!dragging) return;
    dragging = false;
    badge.classList.remove('is-dragging');
    // held still before letting go: no throw
    if (performance.now() - lastMove > 90) va *= 0.2;
    va = clamp(va, SWING.maxSpeed);
    acc = 0;
    if (card.hasPointerCapture(e.pointerId)) card.releasePointerCapture(e.pointerId);
    wake();
  };
  card.addEventListener('pointerup', release);
  card.addEventListener('pointercancel', release);   // e.g. the page started scrolling

  // ---------- Entrance: swings in once the preloader lifts ----------
  const start = () => {
    measure();
    a = SWING.entrance;
    va = 0;
    r = -0.12;
    wake();
  };
  if (root.classList.contains('is-loading')) {
    document.addEventListener('preloader:done', start, { once: true });
  } else {
    start();
  }
})();

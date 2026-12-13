/* =========================================================
   About: scroll-driven Polaroid (Blender render + HTML portrait)

   Built like js/showcase.js (the laptop):
   - The render (images/about/{lg,sm}/frame_0001-0316.webp) is drawn onto a
     <canvas>; one GSAP timeline, scrubbed by ScrollTrigger, picks the frame.
     Scrolling back plays it backwards.
   - Canvas and portrait live in one "stage" in the render's own 1920x1080
     pixels, scaled and placed with a single transform, so the portrait
     stays locked to the Polaroid's photo area at any screen size.
   - The portrait is mapped onto the photo area's four measured corners
     with a CSS matrix3d (the print is turned very slightly).
   - The text is normal HTML beside the stage (below it on phones).

   Burn: the frames are the combined render, so the fire can't draw over
   the portrait. Instead the portrait fades and is wiped away from the
   bottom up while the fire climbs. (A layered version with base/fx/matte
   passes would replace updateBurn's job: matte as the portrait's mask, fx
   drawn on a second canvas above it.)

   Render facts (from the frames themselves)
     1-10    empty            100-134  Polaroid flies left, camera drops out
     10-45   camera rises     134-196  Polaroid still on the left (the hold)
     52-60   shutter + flash  196-262  bottom ignites, fire climbs
     62-100  print ejects     258-312  chars, breaks up, embers fade
                              312-316  empty
   The frames are cropped to where anything is ever visible (CROP).
   ========================================================= */
(() => {
  const section = document.querySelector('.about');
  if (!section) return;

  // Without GSAP the section stays in its plain form (see style.css)
  if (!window.gsap || !window.ScrollTrigger) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  gsap.registerPlugin(ScrollTrigger);
  document.documentElement.classList.add('has-about');
  section.classList.toggle('is-static', reduceMotion);

  // ---------- Render constants (render pixels, 1920x1080, origin top-left) ----------
  const FRAME_COUNT = 316;
  const HOLD_FRAME = 134;    // Polaroid settles on the left
  const BURN_FRAME = 196;    // bottom edge ignites
  const STATIC_FRAME = 180;  // shown when motion is reduced
  const RENDER = { w: 1920, h: 1080 };
  const CROP = { x: 256, y: 24, w: 1192, h: 1056 };      // frames are cropped to this box
  const POLAROID = { x0: 329, y0: 242, x1: 707, y1: 839 };
  const TEXT_X = 787;                                    // free space for the text starts here
  // Photo area corners [TL, TR, BR, BL] during the hold
  const PHOTO_QUAD = [356.89, 284.5, 676.25, 283.81, 678.86, 711.32, 359.52, 714.10];
  const PHOTO_W = 460, PHOTO_H = 620;                    // the portrait element before mapping
  const CAMERA_CX = 960;                                 // camera rises centred in the render
  const FLASH_FRAME = 55;                                // shutter fires (render flash: 54-57)
  const FLASH_AT = { x: 990, y: 805 };                   // the camera's flash window at that moment
  const POLAROID_CX = (POLAROID.x0 + POLAROID.x1) / 2;
  const HORIZON_Y = 950;                                 // studio floor line, behind the camera body
  const ACTION_X1 = 1210;                              // right edge of anything clearly visible
  const ACTION_Y0 = 100;                                 // top edge of anything clearly visible

  // ---------- Timeline layout (1 unit = one viewport height of scroll) ----------
  const T_INTRO = 1.6;   // 1 -> 134: camera rises, prints, Polaroid flies left
  const T_HOLD = 2.4;    // 134 -> 196: portrait develops, text arrives (reading time)
  const T_BURN = 1.6;    // 196 -> 316: burns away, ends on an empty frame
  const HOLD_AT = T_INTRO;
  const BURN_AT = T_INTRO + T_HOLD;
  // After the burn the empty, dark studio holds for a little over a screen:
  // the "Let's talk" liquid rises over it (js/liquid.js), so it never
  // floods in over a Polaroid that is still burning, even on a fast scroll
  const T_EMPTY = 1.2;
  const total = BURN_AT + T_BURN + 0.1 + T_EMPTY;
  const burnTime = (f) => BURN_AT + ((f - BURN_FRAME) / (FRAME_COUNT - BURN_FRAME)) * T_BURN;

  // ---------- Elements ----------
  const pin = section.querySelector('.about-pin');
  const stage = section.querySelector('.about-stage');
  const canvas = section.querySelector('.about-canvas');
  const ctx = canvas.getContext('2d');
  const photo = section.querySelector('.about-photo');
  const portrait = photo.querySelector('img');
  const reflection = section.querySelector('.about-reflection');   // the Polaroid on the floor
  const sheen = section.querySelector('.about-sheen');
  const glow = section.querySelector('.about-glow');
  const firelight = section.querySelector('.about-firelight');
  const firespill = section.querySelector('.about-firespill');
  const backdrop = section.querySelector('.about-backdrop');
  const rays = section.querySelector('.about-rays');   // god rays onto the Polaroid
  const flashWash = section.querySelector('.about-flash');
  const flashBloom = section.querySelector('.about-flash-bloom');
  const copy = [...section.querySelectorAll('.about-lead, .about-body, .skills')];
  const text = section.querySelector('.about-text');

  // Viewport size, measured on the page rather than on the pinned element:
  // while pinned, ScrollTrigger fixes the pin's width and height inline, so
  // on a window resize the pin still reports the old size and the layout
  // would be computed for the wrong window
  const vpProbe = document.createElement('div');
  vpProbe.setAttribute('aria-hidden', 'true');
  vpProbe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none';
  document.body.appendChild(vpProbe);
  const viewportW = () => document.documentElement.clientWidth;
  const viewportH = () => vpProbe.offsetHeight || window.innerHeight;

  // ---------- Layout: scale and place the render for this viewport ----------
  let isPortrait = false;
  const place = { s: 1, tx: 0, ty: 0, entranceShift: 0 };
  const layout = () => {
    const vw = viewportW();
    // (static mode sets the pin's min-height itself, so measure the window)
    const vh = reduceMotion ? window.innerHeight : viewportH();
    const gutter = Math.min(56, Math.max(16, vw * 0.04));
    isPortrait = vw < 820 || vw / vh < 1.1;
    section.classList.toggle('is-portrait', isPortrait);
    let s, tx, ty, shift = 0;
    if (!isPortrait) {
      // The full render height fills the screen (the camera rises from the
      // bottom edge), centred so the camera comes up mid-screen; the text
      // takes the free space right of the Polaroid
      s = vh / RENDER.h;
      tx = (vw - RENDER.w * s) / 2;
      ty = 0;
      const left = tx + TEXT_X * s;
      section.style.setProperty('--copy-left', `${left}px`);
      section.style.setProperty('--copy-width', `${Math.min(620, vw - gutter - left)}px`);
      section.style.setProperty('--copy-mid', `${ty + ((POLAROID.y0 + POLAROID.y1) / 2) * s}px`);
    } else {
      // Phones/tablets: zoom to the action, Polaroid centred on the screen
      // (the camera has dropped out by the hold, so nothing is cut off),
      // text underneath it
      const top = Math.max(24, vh * 0.04);
      s = Math.min(
        (vw - 2 * gutter) / (ACTION_X1 - POLAROID.x0),
        (vh * 0.5 - top - 20) / (POLAROID.y1 - ACTION_Y0),
      );
      tx = vw / 2 - POLAROID_CX * s;
      ty = top - ACTION_Y0 * s;
      // The camera should still rise centred; that offset eases away as the
      // Polaroid flies out of it
      shift = vw / 2 - (tx + CAMERA_CX * s);
      section.style.setProperty('--copy-top', `${ty + POLAROID.y1 * s + 22}px`);
    }
    // When it starts burning, the Polaroid glides to the middle of the screen
    const centerShift = vw / 2 - (tx + POLAROID_CX * s);
    Object.assign(place, { s, tx, ty, entranceShift: shift, centerShift });
    placeStage(stageFrame, true);
    // Studio light behind the resting Polaroid, firelight under it
    const pcx = tx + ((POLAROID.x0 + POLAROID.x1) / 2) * s;
    section.style.setProperty('--polaroid-x', `${pcx}px`);
    section.style.setProperty('--polaroid-y', `${ty + ((POLAROID.y0 + POLAROID.y1) / 2) * s}px`);
    section.style.setProperty('--polaroid-w', `${(POLAROID.x1 - POLAROID.x0) * s}px`);
    section.style.setProperty('--horizon-y', `${ty + HORIZON_Y * s}px`);
    // Where the flash fires on screen (the camera is still centred then)
    section.style.setProperty('--flash-x', `${tx + shift + FLASH_AT.x * s}px`);
    section.style.setProperty('--flash-y', `${ty + FLASH_AT.y * s}px`);
    // Phones: soften the render's bottom edge, which sits mid-screen there
    fadeFrom = isPortrait ? 0.8 : 1;
    bottomFade = null;
    if (reduceMotion) {
      // Static: the section grows to fit the text instead of pinning
      pin.style.minHeight = isPortrait ? `${text.offsetTop + text.offsetHeight + 64}px` : '';
    }
    if (paintedFrom) paint(current, true);
    return s;
  };

  const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  // The stage moves twice (both follow the scroll smoothly, so they take
  // the unrounded frame):
  // - the Polaroid's flight to the left (100 -> 134) eases away the phone
  //   centring offset, and the studio key light moves from camera to Polaroid
  // - as the bottom edge ignites (194 -> 214, while the text fades out) the
  //   whole stage glides so the burning Polaroid is centred on screen
  //   (200 -> 220, once the text has left, so they never overlap)
  const CENTER_FROM = 200, CENTER_TO = 220;   // starts slowly, after the text is mostly gone
  // The Polaroid comes to rest at a slight angle, as if laid down, and
  // straightens again as it ignites (the whole scene turns about its centre)
  const TILT = -2.5;   // degrees (negative: counter-clockwise)
  const POLAROID_CY = (POLAROID.y0 + POLAROID.y1) / 2;
  let stageFrame = 1;
  let placedP = null, placedQ = null, placedT = null;
  const placeStage = (f, force) => {
    stageFrame = f;
    const p = smooth((f - 100) / (HOLD_FRAME - 100));
    const q = smooth((f - CENTER_FROM) / (CENTER_TO - CENTER_FROM));
    const t = TILT * smooth((f - 112) / (HOLD_FRAME - 112)) * (1 - smooth((f - BURN_FRAME) / 20));
    if (!force && p === placedP && q === placedQ && t === placedT) return;
    placedP = p;
    placedQ = q;
    placedT = t;
    const x = place.tx + place.entranceShift * (1 - p) + (place.centerShift || 0) * q;
    stage.style.transform = `translate(${x}px, ${place.ty}px) scale(${place.s})`
      + ` translate(${POLAROID_CX}px, ${POLAROID_CY}px) rotate(${t.toFixed(3)}deg) translate(${-POLAROID_CX}px, ${-POLAROID_CY}px)`;
    // The reflection lies on the floor under the Polaroid, wherever it is
    section.style.setProperty('--reflect-x', `${x + POLAROID_CX * place.s}px`);
    section.style.setProperty('--reflect-y', `${place.ty + HORIZON_Y * place.s}px`);
    section.style.setProperty('--reflect-w', `${(POLAROID.x1 - POLAROID.x0) * place.s}px`);
    section.style.setProperty('--polaroid-tilt', `${t.toFixed(3)}deg`);
    const subject = CAMERA_CX + (POLAROID_CX - CAMERA_CX) * p;
    section.style.setProperty('--key-x', `${x + subject * place.s}px`);
  };

  // ---------- Canvas painting ----------
  let current = 0;
  let paintedFrom = 0;
  let fadeFrom = 1;
  let bottomFade = null;
  const frames = new Array(FRAME_COUNT + 1);   // 1-based
  let canvasSized = false;

  const nearestLoaded = (f) => {
    for (let d = 0; d < FRAME_COUNT; d++) {
      if (frames[f - d]) return f - d;
      if (frames[f + d]) return f + d;
    }
    return 0;
  };
  const paint = (f, force) => {
    if (f === current && !force) return;
    current = f;
    const use = nearestLoaded(f);
    // Nothing loaded yet: keep whatever is on the canvas
    if (!use || (use === paintedFrom && !force)) return;
    paintedFrom = use;
    const { width: w, height: h } = canvas;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(frames[use], 0, 0, w, h);
    if (fadeFrom < 1) {
      // Fade the bottom edge out (in the canvas itself: a CSS mask on a
      // scaled canvas rasterises blurry)
      if (!bottomFade) {
        bottomFade = ctx.createLinearGradient(0, 0, 0, h);
        bottomFade.addColorStop(0, 'rgba(0,0,0,1)');
        bottomFade.addColorStop(fadeFrom, 'rgba(0,0,0,1)');
        bottomFade.addColorStop(1, 'rgba(0,0,0,0)');
      }
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = bottomFade;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
  };

  // ---------- Portrait: perspective mapping onto the photo area ----------
  // Solve the homography taking the portrait rectangle to the measured quad
  // (same method as the laptop screen)
  const toMatrix3d = (q, W, H) => {
    const src = [[0, 0], [W, 0], [W, H], [0, H]];
    const A = [], b = [];
    src.forEach(([x, y], i) => {
      const X = q[i * 2], Y = q[i * 2 + 1];
      A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); b.push(X);
      A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); b.push(Y);
    });
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = 0; r < 8; r++) {
        if (r === c) continue;
        const k = A[r][c] / A[c][c];
        for (let j = c; j < 8; j++) A[r][j] -= k * A[c][j];
        b[r] -= k * b[c];
      }
    }
    const h = b.map((v, i) => v / A[i][i]);
    return `matrix3d(${h[0]},${h[3]},0,${h[6]},${h[1]},${h[4]},0,${h[7]},0,0,1,0,${h[2]},${h[5]},0,1)`;
  };
  photo.style.transform = toMatrix3d(PHOTO_QUAD, PHOTO_W, PHOTO_H);

  // ---------- Frames: progressive loading ----------
  const initialScale = layout();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  // Light set on small screens, low-memory devices, or when the render is
  // shown small enough that the sharp set wouldn't be noticed
  const useSmall = window.innerWidth < 768
    || (navigator.deviceMemory && navigator.deviceMemory <= 4)
    || CROP.w * initialScale * dpr <= 650;
  const frameSrc = (i) => `images/about/${useSmall ? 'sm' : 'lg'}/frame_${String(i).padStart(4, '0')}.webp`;

  // The intro (1-140) first, then the rest; each part coarse-to-fine so
  // scrubbing works almost immediately
  const loadOrder = (() => {
    const seen = new Set();
    const order = [];
    const add = (i) => { if (i >= 1 && i <= FRAME_COUNT && !seen.has(i)) { seen.add(i); order.push(i); } };
    if (reduceMotion) { add(STATIC_FRAME); return order; }
    add(1); add(HOLD_FRAME); add(STATIC_FRAME); add(BURN_FRAME);
    const pass = (from, to) => [24, 12, 6, 3, 1].forEach((step) => { for (let i = from; i <= to; i += step) add(i); });
    pass(1, 140);
    pass(141, FRAME_COUNT);
    return order;
  })();

  let loadingStarted = false;
  const loadFrames = () => {
    if (loadingStarted) return;
    loadingStarted = true;
    let next = 0;
    const worker = () => {
      if (next >= loadOrder.length || destroyed) return;
      const i = loadOrder[next++];
      const img = new Image();
      img.decoding = 'async';
      img.src = frameSrc(i);
      img.onload = () => {
        if (window.__assets) window.__assets.tick();
        if (destroyed) return;
        frames[i] = img;
        // Size the canvas to the frames once (a new canvas defaults to 300x150)
        if (!canvasSized) {
          canvasSized = true;
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
        }
        // Repaint if this is the frame (or a closer stand-in) we need right now
        if (i === current || Math.abs(i - current) < Math.abs((paintedFrom || 0) - current)) paint(current, true);
        worker();
      };
      img.onerror = () => {   // skip a missing frame; neighbours stand in
        if (window.__assets) window.__assets.tick();
        worker();
      };
    };
    for (let k = 0; k < 6; k++) worker();
  };

  // ---------- Camera flash ----------
  // Played in real time (not scrubbed) so it pops like a real flash however
  // fast the page is scrolled: a hard spike, then a soft fall-off
  const flash = gsap.timeline({ paused: true })
    .fromTo(flashWash, { autoAlpha: 0 }, { autoAlpha: 0.8, duration: 0.05, ease: 'power2.out' }, 0)
    .to(flashWash, { autoAlpha: 0, duration: 0.75, ease: 'power2.out' }, 0.08)
    .fromTo(flashBloom, { autoAlpha: 0, scale: 0.35 }, { autoAlpha: 1, scale: 1, duration: 0.06, ease: 'power2.out' }, 0)
    .to(flashBloom, { autoAlpha: 0, scale: 1.3, duration: 0.6, ease: 'power2.out' }, 0.09);

  let lastFrame = 1;
  const checkFlash = (f) => {
    // Fires when scrolling forward through the click; not when scrolling
    // back, and not when the page jumps far past it (e.g. reload lower down)
    if (lastFrame < FLASH_FRAME && f >= FLASH_FRAME && f - FLASH_FRAME < 30) flash.restart();
    lastFrame = f;
  };

  let destroyed = false;
  const state = { frame: reduceMotion ? STATIC_FRAME : 1 };
  const render = () => {
    const f = Math.min(FRAME_COUNT, Math.max(1, Math.round(state.frame)));
    placeStage(Math.min(FRAME_COUNT, Math.max(1, state.frame)));
    paint(f);
    if (!reduceMotion) checkFlash(f);
  };


  // ---------- God rays, and what they light ----------
  // Every ray gets a random place, slant, width, brightness, life and
  // slide. It fades up (with a dip), drifts slowly sideways and fades out,
  // then is re-rolled somewhere else, so the light never settles into a
  // pattern. Where a ray meets the floor line, the floor glows and the
  // Polaroid's reflection shows: both are masked to those spots, frame by
  // frame. Runs only while the rays are showing.
  {
    const rayEls = [...section.querySelectorAll('.ray')];
    const floorLight = section.querySelector('.about-floorlight');
    const reflCard = section.querySelector('.about-reflection-card');
    const RAY_TOP = -0.2;   // ray tops, as a fraction of the screen height
    const RAY_LEN = 1.7;    // ray length, in screen heights (style.css)
    const rand = (lo, hi) => lo + Math.random() * (hi - lo);
    // a fresh ray; 'at' = when its life starts (seconds)
    const roll = (r, at) => {
      r.x = rand(-0.1, 1.25);                        // across the top (they slant left)
      r.a = (rand(17, 30) * Math.PI) / 180;          // slant
      r.w = Math.random() < 0.3 ? rand(140, 260) : rand(18, 110); // a few broad, most narrow
      r.o = 0.12 + 0.6 * Math.pow(Math.random(), 1.6); // mostly faint, now and then bright
      r.life = rand(7, 20);                          // seconds from fade-in to fade-out
      r.v = rand(0.004, 0.018) * (Math.random() < 0.5 ? -1 : 1); // slide, screen widths a second
      r.dip = rand(0.1, 0.35);                       // how deep it flickers mid-life
      r.start = at;
      r.el.style.setProperty('--x', `${(r.x * 100).toFixed(2)}%`);
      r.el.style.setProperty('--w', `${r.w.toFixed(0)}px`);
    };
    const rayData = rayEls.map((el) => ({ el }));
    // start them part-way through their lives, so they don't all rise together
    rayData.forEach((r) => { roll(r, 0); r.start = -Math.random() * r.life; });
    let clock = null;   // seconds of showing time (pauses while hidden)
    // The ray's own fade along its length (its gradient in style.css)
    const FADE = [[0, 0], [0.09, 0.9], [0.35, 0.55], [0.6, 0.2], [0.75, 0.08], [0.9, 0], [1, 0]];
    const fadeAt = (u) => {
      for (let i = 1; i < FADE.length; i++) {
        if (u <= FADE[i][0]) {
          const [u0, v0] = FADE[i - 1], [u1, v1] = FADE[i];
          return v0 + ((v1 - v0) * (u - u0)) / (u1 - u0);
        }
      }
      return 0;
    };
    // Over a life: up, a dip, up again, out
    const flicker = (u, dip) => Math.pow(Math.sin(Math.PI * u), 1.4) * (1 - dip * (0.5 - 0.5 * Math.cos(4 * Math.PI * u)));
    const band = (c, half, alpha) => `linear-gradient(90deg, rgba(0,0,0,0) ${(c - half).toFixed(1)}px, rgba(0,0,0,${alpha.toFixed(3)}) ${c.toFixed(1)}px, rgba(0,0,0,0) ${(c + half).toFixed(1)}px)`;
    const setMask = (el, layers) => {
      const m = layers.length ? layers.join(', ') : 'linear-gradient(transparent, transparent)';
      el.style.webkitMaskImage = m;
      el.style.maskImage = m;
    };

    const drawRays = (time) => {
      const W = viewportW(), H = viewportH();
      const floorY = parseFloat(section.style.getPropertyValue('--horizon-y')) || H * 0.88;
      const rw = parseFloat(section.style.getPropertyValue('--reflect-w')) || 0;
      const rl = (parseFloat(section.style.getPropertyValue('--reflect-x')) || 0) - rw / 2;
      const topY = RAY_TOP * H;
      const floorBands = [], reflBands = [];
      rayData.forEach((r) => {
        if (time - r.start >= r.life) roll(r, time);
        const age = time - r.start;
        const off = r.v * W * age;
        const op = r.o * flicker(age / r.life, r.dip);
        r.el.style.transform = `translateX(${off.toFixed(1)}px) rotate(${r.a.toFixed(4)}rad)`;
        r.el.style.opacity = op.toFixed(3);
        // where it meets the floor, and how bright it still is there
        const drop = floorY - topY;
        // (the beam reads faint by the floor, so its spot is lifted)
        const lit = op * Math.min(1, 0.35 + 3 * fadeAt(drop / Math.cos(r.a) / (RAY_LEN * H)));
        if (lit < 0.01) return;
        const x = r.x * W + off - Math.tan(r.a) * drop;
        const half = (r.w * 0.6 + 8) / Math.cos(r.a);
        if (x + half > 0 && x - half < W) floorBands.push(band(x, half, Math.min(1, lit * 1.8)));
        if (rw && x + half > rl && x - half < rl + rw) reflBands.push(band(x - rl, half, Math.min(1, lit * 2.2)));
      });
      setMask(floorLight, floorBands);
      if (reflCard) setMask(reflCard, reflBands);
    };

    if (reduceMotion) {
      // a still set: each ray caught near its brightest
      rayData.forEach((r) => { r.start = -r.life * 0.3; r.v = 0; });
      drawRays(0);
      window.addEventListener('resize', () => drawRays(0));
    } else {
      // only while the rays are showing (the timeline fades them in and out)
      let last = null;
      const loop = (now) => {
        if (rays.style.visibility !== 'hidden' && parseFloat(rays.style.opacity) > 0) {
          clock = (clock || 0) + (last === null ? 0 : Math.min(0.1, (now - last) / 1000));
          drawRays(clock);
          last = now;
        } else {
          last = null;
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  }

  // ---------- Reduced motion: a still frame, portrait and text, no scrub ----------
  if (reduceMotion) {
    gsap.set([photo, reflection, rays], { autoAlpha: 1 });
    gsap.set([glow, backdrop], { autoAlpha: 1 });
    gsap.set([firelight, firespill], { autoAlpha: 0 });
    render();
    loadFrames();
    window.addEventListener('resize', layout);
    return;
  }

  // ---------- The master timeline ----------
  // (it waits LEAD screens at the start while the view zooms through the title; see
  // the entrance below)
  const LEAD = 0.65;
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    onUpdate: render,
    scrollTrigger: {
      trigger: section,
      pin,
      start: 'top top',
      end: () => '+=' + Math.round(viewportH() * (total + LEAD)),
      scrub: 0.6,
      anticipatePin: 1,
      invalidateOnRefresh: true,
    },
  });

  // Frames: intro, hold, burn (the hold is still, so it just spans the scroll)
  tl.fromTo(state, { frame: 1 }, { frame: HOLD_FRAME, duration: T_INTRO }, 0);
  tl.fromTo(state, { frame: HOLD_FRAME }, { frame: BURN_FRAME, duration: T_HOLD, immediateRender: false }, HOLD_AT);
  tl.fromTo(state, { frame: BURN_FRAME }, { frame: FRAME_COUNT, duration: T_BURN, immediateRender: false }, BURN_AT);

  // The studio set lights up as the camera fades in (frames 10-20), dims
  // while the fire takes over, and is dark again by the final empty frame
  const introTime = (f) => ((f - 1) / (HOLD_FRAME - 1)) * T_INTRO;
  tl.fromTo(backdrop, { autoAlpha: 0 }, { autoAlpha: 1, duration: introTime(20) - introTime(8), ease: 'power1.out' }, introTime(8));
  tl.to(backdrop, { autoAlpha: 0.25, duration: burnTime(240) - burnTime(205), ease: 'power1.inOut' }, burnTime(205));
  tl.to(backdrop, { autoAlpha: 0, duration: burnTime(312) - burnTime(285) }, burnTime(285));


  // Soft studio light gathers behind the Polaroid as it settles
  tl.fromTo(glow, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6, ease: 'power1.out' }, HOLD_AT - 0.35);

  // The portrait develops like an instant photo: out of the print's dark
  // grey, colourless and flat, slowly into full colour; a gloss passes once
  tl.fromTo(photo, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3, ease: 'power1.out' }, HOLD_AT + 0.05);
  // its faint reflection on the floor appears as it settles, and is gone
  // before the flames rise
  tl.fromTo(reflection, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6, ease: 'power1.out' }, HOLD_AT - 0.2);
  tl.to(reflection, { autoAlpha: 0, duration: burnTime(210) - BURN_AT, ease: 'power1.in' }, BURN_AT);
  // God rays fall onto the print while it's held, and give way to the fire
  tl.fromTo(rays, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.8, ease: 'power1.inOut' }, HOLD_AT - 0.3);
  tl.to(rays, { autoAlpha: 0, duration: burnTime(212) - BURN_AT, ease: 'power1.in' }, BURN_AT);
  tl.fromTo(portrait,
    { filter: 'brightness(0.35) saturate(0) contrast(0.8)' },
    { filter: 'brightness(1) saturate(1) contrast(1)', duration: 1.1, ease: 'power1.out' },
    HOLD_AT + 0.05);
  tl.fromTo(sheen, { xPercent: -130 }, { xPercent: 130, duration: 0.9, ease: 'power1.inOut' }, HOLD_AT + 0.7);

  // Name and intro rise in alongside
  tl.fromTo(copy, { autoAlpha: 0, y: 26 }, { autoAlpha: 1, y: 0, duration: 0.45, ease: 'power2.out', stagger: 0.14 }, HOLD_AT + 0.25);

  // The burn: text leaves as the edge ignites (196-207). The portrait is
  // wiped away from the bottom, following the flame tips (measured from the
  // frames: they reach the photo's bottom edge at 219 and its top by 264),
  // and what's left fades as the paper chars (236-258)
  tl.to(copy, { autoAlpha: 0, y: -16, duration: burnTime(207) - BURN_AT, ease: 'power1.out' }, BURN_AT);
  tl.fromTo(photo, { '--burn': '0%' }, { '--burn': '114%', duration: burnTime(264) - burnTime(219) }, burnTime(219));
  tl.to(photo, { autoAlpha: 0, duration: burnTime(258) - burnTime(236), ease: 'power1.in' }, burnTime(236));
  tl.to(glow, { autoAlpha: 0, duration: 0.5 }, BURN_AT + 0.1);
  // Firelight: kindles with the ignition, is at full strength once the
  // flames climb, rises with them (and the burning pieces) up the print,
  // then dies with the embers. The floor spill stays on the floor.
  const fire = [firelight, firespill];
  tl.fromTo(fire, { autoAlpha: 0 }, { autoAlpha: 1, duration: burnTime(228) - burnTime(197), ease: 'power1.in' }, burnTime(197));
  tl.fromTo(firelight, { y: 0 }, { y: -360, duration: burnTime(295) - burnTime(212), ease: 'power1.inOut' }, burnTime(212));
  tl.to(fire, { autoAlpha: 0, duration: burnTime(312) - burnTime(282), ease: 'power1.in' }, burnTime(282));
  // ...then the empty studio holds until the timeline's end (so the
  // scroll-to-time mapping includes the hold)
  tl.set({}, {}, total);

  // ---------- Entrance: projects -> about, through the title ----------
  // As the projects section ends, "WHO AM I?" appears huge across the screen,
  // cut out of a dark plate like a stencil, platinum light glowing through
  // the letters (their cut edges rimmed in chrome). The plate pushes in
  // slowly while the about section rises behind it, unseen; then the view
  // rushes into the "O" (in a stencil the letter's stroke is the opening)
  // until the screen is all light, and the light clears onto the about
  // section.
  // Drawn in SVG: a full-screen rect masked by the text. The timeline above
  // waits LEAD screens so the zoom is through before the camera rises.
  {
    const TEXT = 'WHO AM I?';
    const PRE = 0.4;      // screens before this section appears: the stencil fades in
                          // over the projects' last, empty frame (its TAIL hold)
    const O_INDEX = 2;    // the letter to fly through
    const NS = 'http://www.w3.org/2000/svg';
    const make = (tag, attrs) => {
      const el = document.createElementNS(NS, tag);
      Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v));
      return el;
    };
    const textAttrs = { 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'stencil-text' };

    const stencil = document.createElement('div');
    stencil.className = 'stencil';
    stencil.setAttribute('aria-hidden', 'true');
    const light = document.createElement('div');
    light.className = 'stencil-light';
    const svg = make('svg', { preserveAspectRatio: 'none' });
    const defs = make('defs');
    const mask = make('mask', { id: 'stencil-mask', maskUnits: 'userSpaceOnUse', maskContentUnits: 'userSpaceOnUse' });
    const maskRect = make('rect', { fill: '#fff' });
    const maskText = make('text', { ...textAttrs, fill: '#000' });
    maskText.textContent = TEXT;
    mask.append(maskRect, maskText);
    // chrome rim along the cut edges
    const rimGrad = make('linearGradient', { id: 'stencil-rim', x1: 0, y1: 0, x2: 0, y2: 1 });
    [[0, '#ffffff'], [0.3, '#c5cbd1'], [0.5, '#3a3f44'], [0.56, '#9aa2aa'], [0.75, '#f8fafc'], [1, '#777f87']]
      .forEach(([o, c]) => rimGrad.appendChild(make('stop', { offset: o, 'stop-color': c })));
    defs.append(mask, rimGrad);
    const zoom = make('g');
    const plate = make('rect', { fill: '#050505', mask: 'url(#stencil-mask)' });
    const rim = make('text', {
      ...textAttrs, fill: 'none', stroke: 'url(#stencil-rim)', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke',
    });
    rim.textContent = TEXT;
    zoom.append(plate, rim);
    svg.append(defs, zoom);
    stencil.append(light, svg);
    document.body.appendChild(stencil);

    // Size the word to span the screen; find the O and how far to zoom
    // until its opening is wider than the screen
    const geo = { w: 0, h: 0, ox: 0, oy: 0, max: 40 };
    const measure = () => {
      const w = viewportW(), h = viewportH();
      geo.w = w;
      geo.h = h;
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      // (the plate reaches well past the screen, so it still covers the
      // edges while zoomed out a little)
      [mask, maskRect, plate].forEach((r) => {
        r.setAttribute('x', -w);
        r.setAttribute('y', -h);
        r.setAttribute('width', w * 3);
        r.setAttribute('height', h * 3);
      });
      [maskText, rim].forEach((t) => {
        t.setAttribute('x', w / 2);
        t.setAttribute('y', h / 2);
        t.setAttribute('font-size', 100);
      });
      const ratio = rim.getComputedTextLength() / 100 || 4.2;
      const size = Math.min((w * 0.9) / ratio, h * 0.62);
      [maskText, rim].forEach((t) => t.setAttribute('font-size', size.toFixed(1)));
      try {
        // Aim at the middle of the O's left stroke: in a stencil the strokes
        // are the openings (the O's centre is solid plate). The stroke is
        // about a third of the letter's width, and straight at mid-height.
        const box = rim.getExtentOfChar(O_INDEX);
        // (measured in Anton: the left stroke runs from 9% to 45% of the
        // character's box)
        geo.stroke = box.width * 0.36;
        geo.ox = box.x + box.width * 0.27;
        geo.oy = box.y + box.height / 2;
        // zoom until the stroke is wider than the screen
        geo.max = (Math.hypot(w, h) / geo.stroke) * 1.5;
      } catch (e) {
        geo.ox = w / 2;
        geo.oy = h / 2;
      }
    };
    const view = { z: 1 };
    const draw = () => {
      const { ox, oy } = geo;
      zoom.setAttribute('transform', `translate(${ox} ${oy}) scale(${view.z}) translate(${-ox} ${-oy})`);
    };
    measure();
    // Re-measure with the real font before every refresh, so the zoom target
    // (read by the timeline when it refreshes) matches the letter
    ScrollTrigger.addEventListener('refreshInit', measure);
    if (document.fonts) document.fonts.load('100px Anton').then(() => { measure(); draw(); ScrollTrigger.refresh(); }).catch(() => {});

    gsap.timeline({
      defaults: { ease: 'none' },
      onUpdate: draw,
      scrollTrigger: {
        trigger: section,
        // begins PRE screens early, while the projects' empty studio is
        // still pinned, so the stencil covers the stage before it moves
        start: () => `top bottom+=${Math.round(viewportH() * PRE)}`,
        end: () => '+=' + Math.round(viewportH() * (PRE + 1 + LEAD)),
        scrub: true,   // Lenis already smooths the scroll
        invalidateOnRefresh: true,
        onRefresh: () => { measure(); draw(); },
      },
    })
      // the plate fades in over the end of the projects, the word glowing
      .fromTo(stencil, { autoAlpha: 0 }, { autoAlpha: 1, duration: PRE - 0.05, ease: 'power1.inOut' }, 0)
      // a slow push in while the about section rises behind it
      .fromTo(view, { z: 0.9 }, { z: 1.08, duration: PRE + 1 }, 0)
      .fromTo(pin, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.001 }, PRE + 0.97)
      // then the rush into the O: its stroke grows past the screen, filling
      // it with light, which then clears onto the about section
      .to(view, { z: () => geo.max, duration: LEAD - 0.25, ease: 'expo.in' }, PRE + 1)
      // as it fills the screen, the plate and the chrome rim fade away, so
      // the screen is all light whatever the screen's shape (a rim drawn at
      // a constant width, or a sliver of plate, would otherwise remain)
      .to([plate, rim], { opacity: 0, duration: 0.1, ease: 'power1.in' }, PRE + 1 + LEAD - 0.35)
      .fromTo(light, { opacity: 1 }, { opacity: 0, duration: 0.2, ease: 'power1.inOut' }, PRE + 1 + LEAD - 0.23)
      .to(stencil, { autoAlpha: 0, duration: 0.01 }, PRE + 1 + LEAD - 0.02);

    window.addEventListener('resize', () => { measure(); draw(); });
    // In-page links to this section land once the zoom is through
    section.dataset.scrollOffset = LEAD;
  }
  tl.shiftChildren(LEAD);

  // ---------- Start ----------
  render();

  // Begin loading while the laptop section is finishing (about two screens
  // before this section arrives), or at once if the page opens further down
  const preload = ScrollTrigger.create({
    trigger: section,
    start: () => `top bottom+=${Math.round(window.innerHeight * 2)}`,
    onEnter: loadFrames,
    onEnterBack: loadFrames,
    onLeave: loadFrames,
    invalidateOnRefresh: true,
  });
  if (preload.progress > 0) loadFrames();

  // With the preloader running, load everything now: it waits for these
  // frames, so the burn (and every other frame) is ready before the page
  // is revealed. (The scroll trigger above stays as a fallback.)
  if (window.__assets && document.documentElement.classList.contains('is-loading')) {
    window.__assets.add(loadOrder.length);
    loadFrames();
  }

  window.addEventListener('resize', () => { layout(); });
  ScrollTrigger.addEventListener('refreshInit', layout);

  // Frees everything if the section is ever removed from the page
  window.aboutDestroy = () => {
    destroyed = true;
    preload.kill();
    tl.scrollTrigger && tl.scrollTrigger.kill();
    tl.kill();
    flash.kill();
    ScrollTrigger.removeEventListener('refreshInit', layout);
    frames.length = 0;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };
})();

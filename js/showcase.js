/* =========================================================
   Laptop showcase: scroll-driven Blender render + HTML screen

   How it works
   - The Blender animation (images/laptop/{lg,sm}/001-252.webp) is drawn
     onto a <canvas>; one GSAP timeline, scrubbed by ScrollTrigger, decides
     which frame shows. Scrolling back simply plays it backwards.
   - The laptop's blank display is covered by real HTML (.screen). Its four
     corners were measured from the render (SCREEN_QUAD below) and a CSS
     matrix3d maps the HTML onto them, so the content sits in the screen's
     exact perspective.
   - The picture and the project info appear together once the lid has
     stopped at its open position, change together project by project, and
     leave together before the lid starts to close.

   Render facts (from the frames themselves)
     1-12   empty          97-143  lid opens
     13-37  drops in       144-156 fully open, still  (the showcase hold)
     37-55  settles        157-199 lid closes (mirror of opening)
     55-95  slides right   217-247 rises out of frame
   ========================================================= */
(() => {
  const section = document.querySelector('.showcase');
  if (!section) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Without GSAP, or with reduced motion, the section stays in its static
  // form (see style.css): the project panels shown as a simple list.
  if (reduceMotion || !window.gsap || !window.ScrollTrigger) return;

  gsap.registerPlugin(ScrollTrigger);
  document.documentElement.classList.add('has-showcase');

  // ---------- Render constants ----------
  const FRAME_COUNT = 252;
  const OPEN_FRAME = 144;            // first frame of the open hold
  const CLOSE_FRAME = 157;           // first frame of the closing motion
  const CROP = { w: 1320, h: 880 };  // frames are cropped to this box
  // Bounding box of the open laptop inside the cropped frame
  const OPEN_BOX = { x0: 340, x1: 1288, y0: 104, y1: 856, cx: 814, cy: 480 };
  const FLOOR_Y = 700;  // studio horizon, in cropped-frame pixels (behind the base)

  // Display corners [TL, TR, BR, BL] in cropped-frame pixels for the open,
  // still laptop (frames 144-156). The picture fills the glass inside the
  // silver frame: left, top and right edges are straight-line fits of the
  // frame's inner edge (the right edge 16px in, leaving a dark strip),
  // the bottom is the line where the chin begins.
  const SCREEN_QUAD = [594, 129, 1274, 164, 1225, 615, 547, 543];
  const SCREEN_W = 1280, SCREEN_H = 800;  // the HTML screen's own size before mapping

  // ---------- Timeline layout (1 unit = one viewport height of scroll) ----------
  const T_OPEN = 1.8;     // drop in, slide right, open
  const T_REVEAL = 0.35;  // picture + first project fade in once the lid has stopped
  const T_PROJECT = 0.85; // per project
  const T_HIDE = 0.35;    // last project + picture fade out before the lid closes
  const T_CLOSE = 1.5;    // close and rise out

  // ---------- Elements ----------
  const pin = section.querySelector('.showcase-pin');
  const stage = section.querySelector('.showcase-stage');
  const canvas = section.querySelector('.showcase-canvas');
  const ctx = canvas.getContext('2d');
  const screen = section.querySelector('.screen');
  const shots = [...section.querySelectorAll('.screen-shot')];
  const ambients = [...section.querySelectorAll('.showcase-ambient span')];  // screen light, per project
  const panels = [...section.querySelectorAll('.project-panel')];
  const intro = section.querySelector('.showcase-intro');
  const word = section.querySelector('.showcase-word');   // "PROJECTS": title, then backdrop
  const wordDim = word.querySelector('.showcase-word-dim');
  const wordChrome = word.querySelector('.showcase-word-chrome');
  const introTitle = intro.querySelector('.showcase-intro-title');
  const glow = section.querySelector('.showcase-glow');
  const PROJECTS = panels.length;
  // Each project's colour (R G B), taken from its screen-light tint
  const tints = ambients.map((a) => `rgb(${a.style.getPropertyValue('--c').trim()})`);

  // Size the word to span the screen (it's measured once at a known size,
  // then scaled), but never taller than ~38% of the screen. Its resting
  // place is the top of the screen; it starts smaller, in the middle, as
  // the section's title (framed by the intro's label and hint).
  let wordRatio = 0;   // rendered width per px of font-size
  const wordStart = { scale: 0.45, y: 0 };
  const fitWord = (vw, vh, gutter) => {
    if (!wordRatio) {
      word.style.setProperty('--word-size', '100px');
      wordRatio = word.offsetWidth / 100;
      if (!wordRatio) return;
    }
    const size = Math.min((vw - 2 * gutter) / wordRatio, (vh * 0.38) / 0.86);
    const top = Math.max(16, vh * 0.04);
    section.style.setProperty('--word-size', `${size}px`);
    word.style.removeProperty('--word-size');
    section.style.setProperty('--word-top', `${top}px`);
    // As a title: about the old serif title's width (wider on phones)
    const width = size * wordRatio;
    const height = size * 0.86;
    wordStart.scale = Math.min(1, (isPortrait ? vw * 0.74 : Math.min(vw * 0.4, 680)) / width);
    // Reserve the title's height in the intro, then centre the word on it
    section.style.setProperty('--intro-word-h', `${height * wordStart.scale}px`);
    const titleMid = introTitle.offsetTop + introTitle.offsetHeight / 2;
    wordStart.y = titleMid - (top + height / 2);
  };
  // Re-measure once the display font has loaded (and re-read the timeline's
  // start values, which depend on it)
  if (document.fonts) document.fonts.load('100px Anton').then(() => { wordRatio = 0; ScrollTrigger.refresh(); }).catch(() => {});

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
  const layout = () => {
    const vw = viewportW();
    const vh = viewportH();
    const gutter = Math.min(56, Math.max(16, vw * 0.04));
    const boxW = OPEN_BOX.x1 - OPEN_BOX.x0;
    const boxH = OPEN_BOX.y1 - OPEN_BOX.y0;
    isPortrait = vw < 820 || vw / vh < 1.1;
    section.classList.toggle('is-portrait', isPortrait);
    fitWord(vw, vh, gutter);
    // Top margin above the laptop (where the old section head ended, so
    // the laptop keeps its size and place)
    const headBottom = (isPortrait ? 76 : Math.min(108, Math.max(84, vh * 0.11))) + 39;
    let s, tx, ty;
    if (!isPortrait) {
      // Laptop on the right, info on the left; the laptop fills the space
      // between the head and the bottom edge, with breathing room
      const top = headBottom + Math.max(14, vh * 0.018);
      const bottom = vh - Math.max(10, vh * 0.012);
      // As large as the height allows, but always leave the info column at
      // least 480px (+40px gap) so titles stay on two lines
      const maxW = Math.min(0.62 * vw, vw - 2 * gutter - 480 - 40);
      s = Math.min((bottom - top) / boxH, maxW / boxW, 1.35);
      tx = vw - gutter - OPEN_BOX.x1 * s;
      ty = top + (bottom - top - boxH * s) / 2 - OPEN_BOX.y0 * s;
    } else {
      // Phones/tablets: laptop on top, info underneath
      s = Math.min((0.96 * vw) / boxW, (0.4 * vh) / boxH);
      tx = vw / 2 - OPEN_BOX.cx * s;
      ty = headBottom + 20 - OPEN_BOX.y0 * s;
    }
    // While it drops in, the closed laptop should sit centred under the
    // intro title; the render has it slightly right of centre, so shift it
    place.entranceShift = vw / 2 - (tx + ENTRANCE_CX * s);
    Object.assign(place, { s, tx, ty });
    placeStage(current || 1, true);
    section.style.setProperty('--laptop-left', `${tx + OPEN_BOX.x0 * s}px`);
    section.style.setProperty('--laptop-mid', `${ty + OPEN_BOX.cy * s}px`);
    // Studio backdrop: lit around the laptop's resting place, horizon just
    // behind the back of the laptop's base
    section.style.setProperty('--laptop-cx', `${tx + OPEN_BOX.cx * s}px`);
    section.style.setProperty('--floor-y', `${ty + FLOOR_Y * s}px`);
    section.style.setProperty('--laptop-bottom', `${ty + OPEN_BOX.y1 * s}px`);
    return s;
  };

  // The centring shift eases away in step with the render's own slide to
  // the right (progress measured from the frames, 50 -> 97), so the two
  // motions read as one
  const ENTRANCE_CX = 459;   // closed laptop's centre in the cropped frame
  const SLIDE_FROM = 50;
  const SLIDE = [0, .003, .003, .003, .009, .009, .015, .021, .034, .04, .052, .071, .089, .107, .129, .153,
    .184, .215, .252, .291, .334, .39, .454, .518, .577, .635, .684, .727, .77, .804, .837, .868, .893, .914,
    .933, .951, .963, .972, .979, .988, .994, .997, 1];
  const slideProgress = (f) => (f < SLIDE_FROM ? 0 : SLIDE[Math.min(f - SLIDE_FROM, SLIDE.length - 1)]);

  const place = { s: 1, tx: 0, ty: 0, entranceShift: 0 };
  let placedShift = null;
  const placeStage = (f, force) => {
    const shift = place.entranceShift * (1 - slideProgress(f));
    if (!force && shift === placedShift) return;
    placedShift = shift;
    stage.style.transform = `translate(${place.tx + shift}px, ${place.ty}px) scale(${place.s})`;
  };

  let current = 0;
  const initialScale = layout();

  // ---------- Frames: progressive loading ----------
  // Sharp set on large/high-density screens, light set elsewhere
  const useLarge = CROP.w * initialScale * Math.min(window.devicePixelRatio || 1, 2) > 900;
  const frameSrc = (i) => `images/laptop/${useLarge ? 'lg' : 'sm'}/${String(i).padStart(3, '0')}.webp`;
  const frames = new Array(FRAME_COUNT + 1);   // 1-based
  let canvasSized = false;

  // Coarse pass first (so scrubbing works almost immediately), then fill in
  const loadOrder = (() => {
    const seen = new Set();
    const order = [];
    const add = (i) => { if (i >= 1 && i <= FRAME_COUNT && !seen.has(i)) { seen.add(i); order.push(i); } };
    add(1); add(OPEN_FRAME);
    [24, 12, 6, 3, 1].forEach((step) => { for (let i = 1; i <= FRAME_COUNT; i += step) add(i); });
    return order;
  })();

  const loadFrames = () => {
    let next = 0;
    const worker = () => {
      if (next >= loadOrder.length) return;
      const i = loadOrder[next++];
      const img = new Image();
      img.decoding = 'async';
      img.src = frameSrc(i);
      const done = () => {
        frames[i] = img;
        // Size the canvas to the frames once (a new canvas defaults to 300x150)
        if (!canvasSized) {
          canvasSized = true;
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
        }
        // Repaint if this is the frame (or a closer stand-in) we need right now
        if (Math.abs(i - current) < Math.abs((paintedFrom || 0) - current) || i === current) paint(current, true);
        worker();
      };
      img.onload = () => { if (window.__assets) window.__assets.tick(); done(); };
      img.onerror = () => {   // skip a missing frame; neighbours stand in
        if (window.__assets) window.__assets.tick();
        worker();
      };
    };
    for (let k = 0; k < 6; k++) worker();
  };

  // ---------- Canvas painting ----------
  let paintedFrom = 0;
  let topFade = null;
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
    if (!use || (use === paintedFrom && !force)) return;
    paintedFrom = use;
    const { width: w, height: h } = canvas;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(frames[use], 0, 0, w, h);
    // Fade the top edge so the laptop emerges from the dark instead of being
    // cut off at the frame's edge. (Done in the canvas itself: a CSS mask on
    // a scaled canvas makes browsers rasterise it blurry.)
    // ('destination-in' clears anything the fill doesn't cover, so the
    // gradient spans the whole canvas: clear at the top, solid from 14%.)
    if (!topFade) {
      topFade = ctx.createLinearGradient(0, 0, 0, h);
      topFade.addColorStop(0, 'rgba(0,0,0,0)');
      topFade.addColorStop(0.14, 'rgba(0,0,0,1)');
      topFade.addColorStop(1, 'rgba(0,0,0,1)');
    }
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = topFade;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  };

  // ---------- Screen overlay: perspective mapping ----------
  // Solve the homography taking the screen rectangle to the measured quad
  const toMatrix3d = (q) => {
    const src = [[0, 0], [SCREEN_W, 0], [SCREEN_W, SCREEN_H], [0, SCREEN_H]];
    const A = [], b = [];
    src.forEach(([x, y], i) => {
      const X = q[i * 2], Y = q[i * 2 + 1];
      A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); b.push(X);
      A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); b.push(Y);
    });
    // Gaussian elimination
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
  screen.style.transform = toMatrix3d(SCREEN_QUAD);

  // The picture only exists on the open, still laptop; its fade in/out is
  // on the timeline, together with the project info
  let screenOn = null;
  const updateScreen = (f) => {
    const on = f >= OPEN_FRAME && f < CLOSE_FRAME;
    if (on === screenOn) return;
    screenOn = on;
    screen.style.visibility = on ? 'visible' : 'hidden';
  };

  // ---------- Active project (focusable panel) ----------
  let activeProject = -1;
  const setActive = (i) => {
    if (i === activeProject) return;
    activeProject = i;
    panels.forEach((p, k) => p.toggleAttribute('inert', k !== i));
  };

  // ---------- Word colour ----------
  // Plain chrome while the laptop arrives and leaves; the current project's
  // colour only while its picture is on the screen (eased by CSS)
  const CHROME_TINT = '#e4e9ee';
  let wordTint = null;
  const setWordTint = (c) => {
    if (c === wordTint) return;
    wordTint = c;
    section.style.setProperty('--word-tint', c);
  };

  // ---------- The master timeline ----------
  const state = { frame: 1 };
  const projectsStart = T_OPEN + T_REVEAL;
  const projectsEnd = projectsStart + PROJECTS * T_PROJECT;
  const closeStart = projectsEnd + T_HIDE;
  // (TAIL: the empty studio holds still at the end. The laptop has fully
  // risen out of view before the next section's "WHO AM I?" stencil fades
  // in over the stage (its last 0.4 screens; see PRE in about.js), with
  // room for the scrub's lag)
  const TAIL = 0.85;
  const total = closeStart + T_CLOSE + TAIL;

  const render = () => {
    const f = Math.min(FRAME_COUNT, Math.max(1, Math.round(state.frame)));
    placeStage(f);
    paint(f);
    updateScreen(f);
    const t = tl.time() - LEAD;   // (the timeline starts after the light clears)
    const active = Math.min(PROJECTS - 1, Math.max(0, Math.floor((t - projectsStart + 0.15) / T_PROJECT)));
    setActive(active);
    // The screen lights up at T_OPEN; the last project leaves at projectsEnd
    const previewing = t >= T_OPEN && t < projectsEnd + T_HIDE * 0.5;
    setWordTint(previewing ? (tints[active] || CHROME_TINT) : CHROME_TINT);
  };

  // ---------- Entrance: hero -> projects, through light ----------
  // The hero holds still (pinned, without adding scroll length) while the
  // projects section moves up underneath it, unseen; light covers the
  // change. Two versions (pick one with ENTRANCE):
  //
  // 'slit'  The hero sinks into the dark. A thin blade of platinum light
  //         streaks across the middle of the screen like an anamorphic
  //         lens flare, then splits open up and down: the projects section
  //         appears through the widening gap, its edges glowing, and the
  //         chrome "PROJECTS" catches a glint as the light passes.
  // 'rays'  Beams of platinum light pour in from the top right, flood the
  //         screen white like overexposed film, and clear over the projects
  //         title, leaving a few beams and dust.
  //
  // The showcase timeline waits LEAD screens at the start (shiftChildren,
  // below) so the light finishes before the laptop starts. Created before
  // the showcase's own pin, so ScrollTrigger measures them in page order.
  // Layers and colours: .light-veil in style.css.
  const ENTRANCE = 'slit';   // 'slit' or 'rays'
  const LEAD = 0.6;          // screens of scroll for the light to finish over the title
  const hero = document.querySelector('.hero');
  const veil = document.querySelector('.light-veil');
  if (hero && veil) {
    veil.classList.add(`is-${ENTRANCE}`);
    ScrollTrigger.create({
      trigger: hero,
      start: 'bottom bottom',
      end: () => '+=' + Math.round(viewportH()),
      pin: true,
      pinSpacing: false,
    });

    const SWAP = 0.97;   // when the hero is swapped for the projects (unseen)
    const enter = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        // (the section's top edge, not the hero: the hero is pinned, and
        // ScrollTrigger would offset a trigger inside a pin)
        trigger: section,
        start: 'top bottom',
        end: () => '+=' + Math.round(viewportH() * (1 + LEAD)),
        scrub: true,   // Lenis already smooths the scroll
        invalidateOnRefresh: true,
      },
    });
    enter.fromTo(veil, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.04 }, 0);

    if (ENTRANCE === 'slit') {
      const blade = veil.querySelector('.slit-blade');
      const flare = veil.querySelector('.slit-flare');
      const core = veil.querySelector('.slit-core');
      const edgeTop = veil.querySelector('.slit-edge-top');
      const edgeBottom = veil.querySelector('.slit-edge-bottom');
      const OPEN = 0.55;   // how long the slit takes to open
      enter
        // the hero sinks into the dark (the page behind it is black)
        .fromTo(hero, { autoAlpha: 1, scale: 1 }, { autoAlpha: 0.03, scale: 0.96, duration: 0.8, ease: 'power1.in' }, 0.05)
        // the blade streaks out from the centre, with its flare and hot core
        .fromTo(blade, { opacity: 0, scaleX: 0 }, { opacity: 1, scaleX: 1, duration: 0.45, ease: 'power3.out' }, 0.5)
        .fromTo(flare, { opacity: 0, scaleX: 0.3 }, { opacity: 1, scaleX: 1, duration: 0.45, ease: 'power2.out' }, 0.55)
        .fromTo(core, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.35, ease: 'power2.out' }, 0.6)
        .to(hero, { autoAlpha: 0, duration: 0.001 }, SWAP)
        .fromTo(pin, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.001 }, SWAP)
        // the slit opens: the projects show through the gap, and the blade
        // splits into two glowing edges that ride its rims out of view
        .fromTo(pin, { clipPath: 'inset(50% 0% 50% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: OPEN, ease: 'power3.inOut' }, 1)
        .fromTo(edgeTop, { y: 0 }, { y: () => -viewportH() / 2, duration: OPEN, ease: 'power3.inOut' }, 1)
        .fromTo(edgeBottom, { y: 0 }, { y: () => viewportH() / 2, duration: OPEN, ease: 'power3.inOut' }, 1)
        .fromTo([edgeTop, edgeBottom], { opacity: 0 }, { opacity: 1, duration: 0.04 }, 1)
        .to([edgeTop, edgeBottom], { opacity: 0, duration: 0.25, ease: 'power1.in' }, 1 + OPEN - 0.25)
        .to(blade, { opacity: 0, duration: 0.12 }, 1)
        .to([flare, core], { opacity: 0, duration: 0.35, ease: 'power1.out' }, 1)
        // the chrome title catches the light as it passes
        .fromTo(wordChrome, { '--glint-pos': '100%' }, { '--glint-pos': '0%', duration: 0.4, ease: 'power1.inOut' }, 1.1);
    } else {
      const raysA = veil.querySelector('.veil-rays-a');
      const raysB = veil.querySelector('.veil-rays-b');
      const vGlow = veil.querySelector('.veil-glow');
      const dust = veil.querySelector('.veil-dust');
      const flood = veil.querySelector('.veil-flood');
      enter
        // the beams reach in and swing into place
        .fromTo(raysA, { opacity: 0, scale: 0.7, rotate: -9 }, { opacity: 1, scale: 1, rotate: 0, duration: 0.85, ease: 'power1.inOut' }, 0)
        .fromTo(raysB, { opacity: 0, scale: 0.85, rotate: 7 }, { opacity: 0.85, scale: 1.06, rotate: 0, duration: 0.9, ease: 'power1.inOut' }, 0.05)
        .fromTo(vGlow, { opacity: 0 }, { opacity: 1, duration: 0.7, ease: 'power1.in' }, 0.1)
        .fromTo(dust, { opacity: 0 }, { opacity: 1, duration: 0.5 }, 0.2)
        .fromTo(dust, { x: 0, y: 0 }, { x: -70, y: 140, duration: 1 + LEAD }, 0)
        // the hero leans into the light and fades a little
        .fromTo(hero, { autoAlpha: 1, scale: 1 }, { autoAlpha: 0.6, scale: 1.04, duration: 0.9, ease: 'power1.in' }, 0)
        // overexposure, then the swap behind it
        .fromTo(flood, { opacity: 0 }, { opacity: 1, duration: SWAP - 0.6, ease: 'power2.in' }, 0.6)
        .to(hero, { autoAlpha: 0, duration: 0.001 }, SWAP)
        .fromTo(pin, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.001 }, SWAP)
        // the light clears over the projects title; beams and dust linger
        .to(flood, { opacity: 0, duration: 0.42, ease: 'power2.out' }, 1)
        .to([raysA, raysB, vGlow], { opacity: 0, duration: LEAD - 0.08, ease: 'power1.inOut' }, 1.05)
        .to(dust, { opacity: 0, duration: LEAD - 0.1 }, 1.08);
    }
    enter.to(veil, { autoAlpha: 0, duration: 0.01 }, 1 + LEAD - 0.01);

    // In-page links to #projects land once the light has finished
    section.dataset.scrollOffset = LEAD;
  }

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

  // Phase 1-3: drop in, slide right, open (the render does the motion)
  tl.to(state, { frame: OPEN_FRAME, duration: T_OPEN }, 0);
  // Intro title lifts away as the laptop drops through it
  tl.fromTo(intro, { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: -80, duration: 0.45, ease: 'power1.in' }, 0.1);
  // The giant word rises in behind as the intro title lifts away, and the
  // floor light arrives as the laptop settles on the right
  // "PROJECTS" starts as the chrome title, then grows up into the backdrop:
  // the chrome layer fades as the pebbled texture takes over
  tl.fromTo(word,
    { y: () => wordStart.y, scale: () => wordStart.scale },
    { y: 0, scale: 1, duration: 1.05, ease: 'power2.inOut' }, 0.05);
  tl.fromTo(wordDim, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6, ease: 'power1.inOut' }, 0.35);
  tl.fromTo(wordChrome, { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.6, ease: 'power1.inOut' }, 0.5);
  tl.fromTo(glow, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5 }, 0.8);
  // Once the lid has stopped: the screen lights up and the first project's
  // info arrives, together
  tl.fromTo(screen, { opacity: 0 }, { opacity: 1, duration: T_REVEAL, ease: 'power1.out' }, T_OPEN);
  if (ambients[0]) tl.fromTo(ambients[0], { autoAlpha: 0 }, { autoAlpha: 1, duration: T_REVEAL, ease: 'power1.out' }, T_OPEN);
  tl.fromTo(panels[0], { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, duration: T_REVEAL, ease: 'power2.out' }, T_OPEN);

  // Phase 4: the showcase. Laptop holds still; info and screen change together
  for (let i = 1; i < PROJECTS; i++) {
    const t = projectsStart + i * T_PROJECT;
    tl.to(panels[i - 1], { autoAlpha: 0, y: -30, duration: 0.28, ease: 'power2.in' }, t - 0.3);
    tl.fromTo(panels[i], { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: 0.35, ease: 'power2.out' }, t - 0.04);
    tl.fromTo(shots[i], { autoAlpha: 0, scale: 1.05 }, { autoAlpha: 1, scale: 1, duration: 0.45, ease: 'power2.out' }, t - 0.25);
    // the room's light shifts to the new project's colour
    if (ambients[i]) {
      tl.fromTo(ambients[i], { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.45, ease: 'power1.inOut' }, t - 0.25);
      tl.to(ambients[i - 1], { autoAlpha: 0, duration: 0.45, ease: 'power1.inOut' }, t - 0.25);
    }
    tl.set(shots[i - 1], { autoAlpha: 0 }, t + 0.21);
  }

  // Phase 5-6: close the lid, then rise out of view
  // The last project and the picture leave together, then the lid closes
  tl.to(panels[PROJECTS - 1], { autoAlpha: 0, y: -30, duration: T_HIDE, ease: 'power2.in' }, projectsEnd);
  tl.to(screen, { opacity: 0, duration: T_HIDE, ease: 'power1.in' }, projectsEnd);
  if (ambients[PROJECTS - 1]) tl.to(ambients[PROJECTS - 1], { autoAlpha: 0, duration: T_HIDE, ease: 'power1.in' }, projectsEnd);
  // (frame 157 looks like 143, so jumping from the 144-156 hold is seamless;
  // immediateRender:false keeps it from touching the frame until it starts)
  tl.fromTo(state, { frame: CLOSE_FRAME }, { frame: FRAME_COUNT, duration: T_CLOSE, immediateRender: false }, closeStart);
  tl.to(glow, { autoAlpha: 0, duration: 0.4 }, closeStart + 0.3);
  tl.to(word, { autoAlpha: 0, y: -40, duration: 0.5, ease: 'power1.in' }, closeStart + 0.8);

  // Everything above waits LEAD screens, while the entrance light clears
  tl.shiftChildren(LEAD);

  // ---------- Start ----------
  gsap.set(word, { xPercent: -50 });
  gsap.set(shots.slice(1), { autoAlpha: 0 });
  gsap.set(panels.slice(1), { autoAlpha: 0 });
  setActive(0);
  render();

  // Start at once: the preloader (index.html) waits for every frame, so the
  // whole sequence is ready before the page is revealed
  if (window.__assets) window.__assets.add(loadOrder.length);
  loadFrames();

  window.addEventListener('resize', () => { layout(); });
  ScrollTrigger.addEventListener('refreshInit', layout);

  // Used by smooth-scroll.js after a fade-and-jump: finish the scrub at once
  // so the laptop doesn't visibly fast-forward to the new scroll position
  window.showcaseSync = () => {
    const scrub = tl.scrollTrigger && tl.scrollTrigger.getTween();
    if (scrub) scrub.progress(1);
    render();
  };
  window.addEventListener('load', () => ScrollTrigger.refresh());
})();

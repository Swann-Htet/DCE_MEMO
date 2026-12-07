/* Draws photo strips onto a canvas. Everything is in "design units" (600 wide = a 2in strip at 300dpi). */
(() => {
  const FONT = '"DM Sans", "Myanmar Text", system-ui, sans-serif';

  const grid = (cols, rows, x, y, w, h, gap) => {
    const slots = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++)
        slots.push({ x: x + c * (w + gap), y: y + r * (h + gap), w, h });
    return slots;
  };

  // Two columns, one person each. Slots run down the left column first, then the right.
  const duo = (rows, h, gap) => ({
    name: `Duo ${rows} + ${rows}`, note: '4 × 6 in', w: 1200, h: 1800, duo: rows,
    slots: [...grid(1, rows, 40, 72, 536, h, gap), ...grid(1, rows, 624, 72, 536, h, gap)],
  });

  const LAYOUTS = {
    strip3:   { name: '3 Pose Strip', note: '2 × 6 in',      w: 600,  h: 1800, slots: grid(1, 3, 36, 78, 528, 440, 22) },
    strip4:   { name: '4 Pose Strip', note: '2 × 6 in',      w: 600,  h: 1800, slots: grid(1, 4, 36, 72, 528, 352, 20) },
    grid4:    { name: '4 Grid',       note: '4 × 6 in',      w: 1200, h: 1800, slots: grid(2, 2, 52, 92, 536, 668, 24) },
    grid6:    { name: '6 Grid',       note: '4 × 6 in',      w: 1200, h: 1800, slots: grid(2, 3, 52, 92, 536, 444, 24) },
    polaroid: { name: 'Polaroid',     note: '4 × 5 in',      w: 1200, h: 1500, slots: grid(1, 1, 64, 100, 1072, 1040, 0) },
    duo2: duo(2, 702, 24),
    duo3: duo(3, 460, 24),
    duo4: duo(4, 342, 20),
  };

  /* ---------- decorations ---------- */
  // Fixed-seed random so a frame looks the same every time it is redrawn.
  const random = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // Points near the left/right edges and the footer, so decorations stay off faces.
  const scatter = (ctx, L, count, seed, draw) => {
    const rnd = random(seed);
    const photoBottom = Math.max(...L.slots.map((s) => s.y + s.h));
    for (let i = 0; i < count; i++) {
      let x, y;
      if (i % 3 === 0) {
        x = rnd() * L.w;
        y = photoBottom + 20 + rnd() * (L.h - photoBottom - 40);
        if (x > L.w * 0.2 && x < L.w * 0.8) x = x < L.w / 2 ? x * 0.25 : L.w - (L.w - x) * 0.25;
      } else {
        x = i % 3 === 1 ? 4 + rnd() * 34 : L.w - 4 - rnd() * 34;
        y = rnd() * L.h;
      }
      draw(x, y, rnd);
    }
  };

  const sparkle = (ctx, x, y, r, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.fill();
  };

  const bubble = (ctx, x, y, r) => {
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,.1)');
    g.addColorStop(0.8, 'rgba(255,255,255,.28)');
    g.addColorStop(1, 'rgba(255,255,255,.85)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.42, y - r * 0.42, r * 0.22, r * 0.13, -Math.PI / 4, 0, Math.PI * 2);
    ctx.fill();
  };

  const gradCap = (ctx, x, y, s, angle, color) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.5);
    ctx.lineTo(s, 0);
    ctx.lineTo(0, s * 0.5);
    ctx.lineTo(-s, 0);
    ctx.fill();
    ctx.fillRect(-s * 0.5, s * 0.2, s, s * 0.5);
    ctx.fillStyle = '#f2b81d';
    ctx.fillRect(s * 0.72, 0, s * 0.1, s * 0.75);
    ctx.restore();
  };

  const linear = (ctx, L, stops) => {
    const g = ctx.createLinearGradient(0, 0, L.w * 0.4, L.h);
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, L.w, L.h);
  };

  /* ---------- frames ---------- */
  const FRAMES = {
    maroon: {
      name: 'DCE Maroon',
      title: '#ffffff', sub: '#efc9c5', edge: 'rgba(255,255,255,.85)', plate: true,
      background(ctx, L) {
        linear(ctx, L, ['#1f0505', '#5a1010', '#7a1a1a']);
        ctx.strokeStyle = 'rgba(255,255,255,.05)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = 60; x < L.w; x += 60) { ctx.moveTo(x, 0); ctx.lineTo(x, L.h); }
        for (let y = 60; y < L.h; y += 60) { ctx.moveTo(0, y); ctx.lineTo(L.w, y); }
        ctx.stroke();
      },
      decorate(ctx, L) {
        scatter(ctx, L, 18, 11, (x, y, r) => sparkle(ctx, x, y, 8 + r() * 14, 'rgba(255,214,110,.9)'));
      },
    },
    cream: {
      name: 'Cream',
      title: '#7a1a1a', sub: '#65565a', edge: '#eadcdb', plate: false,
      background(ctx, L) { ctx.fillStyle = '#fbf7f6'; ctx.fillRect(0, 0, L.w, L.h); },
      decorate(ctx, L) {
        scatter(ctx, L, 16, 5, (x, y, r) => sparkle(ctx, x, y, 8 + r() * 12, '#c13a3a'));
      },
    },
    blush: {
      name: 'Blush',
      title: '#3a1a20', sub: '#8a4a56', edge: '#ffffff', plate: false, italic: true,
      background(ctx, L) { linear(ctx, L, ['#ffe3e6', '#fbcdd4', '#f7b7c2']); },
      decorate(ctx, L) {
        scatter(ctx, L, 14, 23, (x, y, r) => bubble(ctx, x, y, 14 + r() * 36));
      },
    },
    film: {
      name: 'Film',
      title: '#ffffff', sub: '#f2b81d', edge: '#111111', plate: true,
      background(ctx, L) { ctx.fillStyle = '#121011'; ctx.fillRect(0, 0, L.w, L.h); },
      decorate(ctx, L) {
        ctx.fillStyle = '#ffffff';
        for (let y = 18; y < L.h - 10; y += 46) {
          ctx.beginPath();
          ctx.roundRect(9, y, 17, 24, 4);
          ctx.roundRect(L.w - 26, y, 17, 24, 4);
          ctx.fill();
        }
      },
    },
    sunny: {
      name: 'Sunny',
      title: '#7a1a1a', sub: '#4a2c00', edge: '#ffffff', plate: true,
      background(ctx, L) {
        linear(ctx, L, ['#ffe766', '#ffcb2b', '#ffb21c']);
        ctx.fillStyle = 'rgba(255,255,255,.16)';
        const R = Math.hypot(L.w, L.h);
        for (let a = 0; a < 24; a += 2) {
          ctx.beginPath();
          ctx.moveTo(L.w / 2, L.h / 2);
          ctx.arc(L.w / 2, L.h / 2, R, (a * Math.PI) / 12, ((a + 1) * Math.PI) / 12);
          ctx.fill();
        }
      },
      decorate(ctx, L) {
        scatter(ctx, L, 18, 41, (x, y, r) => sparkle(ctx, x, y, 10 + r() * 18, r() > 0.5 ? '#ffffff' : '#e0457b'));
      },
    },
    grad: {
      name: 'Graduate',
      title: '#1d1212', sub: '#9b2323', edge: '#9b2323', plate: false,
      background(ctx, L) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, L.w, L.h);
        ctx.fillStyle = '#9b2323';
        ctx.fillRect(0, 0, L.w, 24);
        ctx.fillRect(0, L.h - 24, L.w, 24);
      },
      decorate(ctx, L) {
        scatter(ctx, L, 12, 97, (x, y, r) =>
          gradCap(ctx, x, y, 16 + r() * 16, r() - 0.5, r() > 0.5 ? '#9b2323' : '#1b2a44'));
      },
    },
  };

  /* ---------- photos ---------- */
  const drawCover = (ctx, img, { x, y, w, h }) => {
    const scale = Math.max(w / img.width, h / img.height);
    const sw = w / scale;
    const sh = h / scale;
    ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
  };

  // An empty slot: a soft wash, so previews show the arrangement without any artwork.
  const drawPlaceholder = (ctx, { x, y, w, h }) => {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#fbf1f0');
    g.addColorStop(1, '#e9c3c0');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  };

  // A heart on the line where the two halves of a duo meet.
  const heart = (ctx, x, y, s) => {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.8);
    ctx.bezierCurveTo(x - s * 1.5, y - s * 0.1, x - s * 0.7, y - s * 1.2, x, y - s * 0.4);
    ctx.bezierCurveTo(x + s * 0.7, y - s * 1.2, x + s * 1.5, y - s * 0.1, x, y + s * 0.8);
    ctx.lineWidth = s * 0.28;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#c13a3a';
    ctx.fill();
  };

  /* ---------- footer ---------- */
  const fitText = (ctx, text, x, y, maxWidth, size, style) => {
    do ctx.font = `${style} ${size}px ${FONT}`;
    while (ctx.measureText(text).width > maxWidth && --size > 10);
    ctx.fillText(text, x, y);
  };

  const drawFooter = (ctx, L, frame, opts) => {
    const top = Math.max(...L.slots.map((s) => s.y + s.h));
    const space = L.h - top;
    const unit = Math.min(L.w / 600, space / 270);
    const cx = L.w / 2;
    const maxWidth = L.w - 90;

    const rows = [];
    if (opts.top) rows.push({ h: 34, draw: (y) => {
      ctx.fillStyle = frame.sub;
      if ('letterSpacing' in ctx) ctx.letterSpacing = `${3 * unit}px`;
      fitText(ctx, opts.top.toUpperCase(), cx, y, maxWidth, 19 * unit, '700');
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    } });
    if (opts.title) rows.push({ h: 78, draw: (y) => {
      ctx.fillStyle = frame.title;
      fitText(ctx, opts.title, cx, y, maxWidth, 60 * unit, frame.italic ? 'italic 800' : '800');
    } });
    if (opts.sub) rows.push({ h: 34, draw: (y) => {
      ctx.fillStyle = frame.sub;
      fitText(ctx, opts.sub, cx, y, maxWidth, 21 * unit, '500');
    } });
    if (opts.logo) rows.push({ h: 92, draw: (y) => {
      const w = 220 * unit;
      const h = w / (opts.logo.width / opts.logo.height);
      if (frame.plate) {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.roundRect(cx - w / 2 - 10 * unit, y - h / 2 - unit, w + 20 * unit, h + 2 * unit, h / 2);
        ctx.fill();
      }
      ctx.drawImage(opts.logo, cx - w / 2, y - h / 2, w, h);
    } });

    let y = top + (space - rows.reduce((sum, r) => sum + r.h * unit, 0)) / 2;
    for (const row of rows) {
      row.draw(y + (row.h * unit) / 2);
      y += row.h * unit;
    }
  };

  /* ---------- custom colour frame ---------- */
  const customFrame = (color = '#7c9cff') => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    const dark = 0.299 * r + 0.587 * g + 0.114 * b < 150;
    return {
      title: dark ? '#ffffff' : '#1d1212',
      sub: dark ? 'rgba(255,255,255,.82)' : 'rgba(29,18,18,.72)',
      edge: '#ffffff',
      plate: true,
      background(ctx, L) { ctx.fillStyle = color; ctx.fillRect(0, 0, L.w, L.h); },
      decorate(ctx, L) {
        scatter(ctx, L, 18, 7, (x, y, rnd) => sparkle(ctx, x, y, 8 + rnd() * 14, dark ? '#ffffff' : '#7a1a1a'));
      },
    };
  };

  /* ---------- stickers (images uploaded in the admin panel) ---------- */
  // Also records the sticker's size (w, h) so the app can tell when it is tapped.
  const drawSticker = (ctx, sticker) => {
    const { image, size } = sticker;
    // naturalWidth is the picture's own size; .width is only how big its button shows it.
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    const scale = size / Math.max(width, height);
    sticker.w = width * scale;
    sticker.h = height * scale;
    ctx.save();
    ctx.translate(sticker.x, sticker.y);
    ctx.rotate(sticker.angle);
    ctx.drawImage(image, -sticker.w / 2, -sticker.h / 2, sticker.w, sticker.h);
    ctx.restore();
  };

  // Outline with a remove handle (top right) and a resize/rotate handle (bottom right).
  const drawSelection = (ctx, sticker, r) => {
    const x = sticker.w / 2;
    const y = sticker.h / 2;
    ctx.save();
    ctx.translate(sticker.x, sticker.y);
    ctx.rotate(sticker.angle);
    ctx.lineWidth = r * 0.28;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(-x, -y, x * 2, y * 2);
    ctx.setLineDash([r * 0.6, r * 0.45]);
    ctx.lineWidth = r * 0.14;
    ctx.strokeStyle = '#7a1a1a';
    ctx.strokeRect(-x, -y, x * 2, y * 2);
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    for (const [hy, fill] of [[-y, '#7a1a1a'], [y, '#ffffff']]) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, hy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    const a = r * 0.36;
    ctx.lineWidth = r * 0.18;
    ctx.beginPath(); // cross
    ctx.strokeStyle = '#ffffff';
    ctx.moveTo(x - a, -y - a); ctx.lineTo(x + a, -y + a);
    ctx.moveTo(x + a, -y - a); ctx.lineTo(x - a, -y + a);
    ctx.stroke();
    ctx.beginPath(); // diagonal arrow
    ctx.strokeStyle = '#7a1a1a';
    ctx.moveTo(x - a, y - a); ctx.lineTo(x + a, y + a);
    ctx.moveTo(x - a, y); ctx.lineTo(x - a, y - a); ctx.lineTo(x, y - a);
    ctx.moveTo(x + a, y); ctx.lineTo(x + a, y + a); ctx.lineTo(x, y + a);
    ctx.stroke();
    ctx.restore();
  };

  /**
   * @param canvas target canvas (resized to the layout)
   * @param options { layout, frame, color, photos, top, title, sub, logo, decor, stickers, scale,
   *                  selected, handle, picked }  (the last three are for the editor only)
   */
  const render = (canvas, options) => {
    const L = LAYOUTS[options.layout];
    const frame = options.frame === 'custom' ? customFrame(options.color) : FRAMES[options.frame];
    const scale = options.scale || 1;
    canvas.width = Math.round(L.w * scale);
    canvas.height = Math.round(L.h * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.imageSmoothingQuality = 'high';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    frame.background(ctx, L);
    L.slots.forEach((slot, i) => {
      ctx.fillStyle = frame.edge;
      ctx.fillRect(slot.x - 6, slot.y - 6, slot.w + 12, slot.h + 12);
      const photo = options.photos[i];
      if (photo) drawCover(ctx, photo, slot);
      else drawPlaceholder(ctx, slot);
    });
    if (options.decor) frame.decorate(ctx, L);
    drawFooter(ctx, L, frame, options);
    if (L.duo) heart(ctx, L.w / 2, Math.max(...L.slots.map((s) => s.y + s.h)) / 2 + 36, 34);
    options.stickers?.forEach((s) => drawSticker(ctx, s));
    const picked = L.slots[options.picked];
    if (picked) {
      ctx.lineWidth = L.w / 40;
      ctx.strokeStyle = '#ffd36b';
      ctx.strokeRect(picked.x, picked.y, picked.w, picked.h);
    }
    if (options.selected) drawSelection(ctx, options.selected, options.handle);
    return canvas;
  };

  /* ---------- filters (pixel based, so they also work in Safari) ---------- */
  const FILTERS = {
    none:    { name: 'Original', css: 'none' },
    bw:      { name: 'B&W', css: 'grayscale(1) contrast(1.1)',
               px: (r, g, b) => { const v = (0.299 * r + 0.587 * g + 0.114 * b - 128) * 1.1 + 128; return [v, v, v]; } },
    soft:    { name: 'Soft', css: 'brightness(1.08) contrast(.92) saturate(1.05)',
               px: (r, g, b) => [r * 0.94 + 24, g * 0.94 + 21, b * 0.94 + 22] },
    warm:    { name: 'Warm', css: 'sepia(.25) saturate(1.2)',
               px: (r, g, b) => [r * 1.08 + 6, g * 1.01 + 2, b * 0.9] },
    cool:    { name: 'Cool', css: 'saturate(.9) hue-rotate(8deg) brightness(1.03)',
               px: (r, g, b) => [r * 0.93, g * 1.01 + 2, b * 1.09 + 6] },
    vintage: { name: 'Vintage', css: 'sepia(.55) contrast(.95)',
               px: (r, g, b) => [r * 0.7 + g * 0.35 + b * 0.05 + 12, r * 0.18 + g * 0.76 + b * 0.08 + 8, r * 0.14 + g * 0.27 + b * 0.57 + 10] },
  };

  const cache = new WeakMap();
  const applyFilter = (photo, key) => {
    const px = FILTERS[key].px;
    if (!px) return photo;
    const versions = cache.get(photo) || cache.set(photo, {}).get(photo);
    if (versions[key]) return versions[key];

    const out = document.createElement('canvas');
    out.width = photo.width;
    out.height = photo.height;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(photo, 0, 0);
    const image = ctx.getImageData(0, 0, out.width, out.height);
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) [d[i], d[i + 1], d[i + 2]] = px(d[i], d[i + 1], d[i + 2]);
    ctx.putImageData(image, 0, 0);
    return (versions[key] = out);
  };

  window.Booth = { LAYOUTS, FRAMES, FILTERS, render, applyFilter };
})();

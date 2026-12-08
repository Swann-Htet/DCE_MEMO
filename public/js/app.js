/* Screens, camera, editor and saving. */
(() => {
  const { LAYOUTS, FRAMES, FILTERS, render, applyFilter } = window.Booth;
  const $ = (id) => document.getElementById(id);
  const all = (selector) => document.querySelectorAll(selector);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const TIMERS = [3, 5, 10];

  const state = {
    step: 1,
    layout: 'strip3',
    frame: 'maroon',
    filter: 'none',
    tab: 'frame',
    timer: 3,
    mirror: true,
    sound: true,
    photos: [],          // one canvas per slot (undefined = not taken yet)
    stream: null,
    cameras: [],
    deviceId: null,
    run: 0,              // bumped to cancel a running countdown
    shooting: false,
    current: -1,
    retake: null,        // slot being re-shot from the editor
    picked: null,        // photo tapped in the editor, waiting to be swapped
    stickers: [],
    stickerLayout: null, // sticker positions only make sense on the layout they were placed on
    selected: null,
    couple: null,        // couple date role: 'first', 'second' or 'done'
  };

  const slotCount = () => LAYOUTS[state.layout].slots.length;
  const slotIndexes = () => Array.from({ length: slotCount() }, (_, i) => i);
  const isComplete = () => slotIndexes().every((i) => state.photos[i]);
  const isStrip = () => LAYOUTS[state.layout].w === 600;
  // The slots this person may shoot: in a couple date, only their own half.
  const ownIndexes = () => {
    const half = LAYOUTS[state.layout].duo;
    if (state.couple === 'first') return slotIndexes().slice(0, half);
    if (state.couple === 'second') return slotIndexes().slice(half);
    return state.couple === 'done' ? [] : slotIndexes();
  };
  const ownComplete = () => ownIndexes().every((i) => state.photos[i]);
  const readyForNext = () => (state.couple === 'first' ? ownComplete() : isComplete());

  function slotName(index) {
    const half = LAYOUTS[state.layout].duo;
    if (half && !state.couple) return `${index < half ? 'Left' : 'Right'} · photo ${(index % half) + 1} of ${half}`;
    return `Photo ${ownIndexes().indexOf(index) + 1} of ${ownIndexes().length}`;
  }

  // The first partner sends a link; everyone else goes on to design.
  function finish() {
    if (!readyForNext()) return;
    if (state.couple === 'first') window.Couple.ready();
    else goTo(3);
  }

  function leaveCouple() {
    if (!state.couple) return;
    state.couple = null;
    state.photos = [];
    state.stickers = [];
    history.replaceState(null, '', location.pathname);
  }

  const element = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  const logo = new Image();
  logo.onload = () => redraw();
  logo.src = 'Assets/Logo/Logo.png';
  const readyLogo = () => (logo.complete && logo.naturalWidth ? logo : null);

  /* ---------- screens ---------- */
  function goTo(step) {
    if (step === 3 && !isComplete()) step = 2;
    if (step === 1) leaveCouple();
    cancelShooting();
    state.step = step;
    for (let i = 1; i <= 3; i++) $(`step${i}`).hidden = i !== step;
    all('.steps li').forEach((li) => {
      const n = Number(li.dataset.step);
      li.classList.toggle('active', n === step);
      li.querySelector('button').disabled = n === 3 && !isComplete();
    });

    if (step !== 2) {
      state.retake = null;
      stopCamera();
    }
    if (step === 2) {
      const slot = LAYOUTS[state.layout].slots[0];
      for (const id of ['stage', 'partnerBox']) $(id).style.setProperty('--ar', slot.w / slot.h);
      drawThumbs();
      startCamera();
    }
    if (step === 3) {
      $('sendBack').hidden = state.couple !== 'second';
      $('hint').textContent = state.couple === 'done' ? 'Your couple memo is complete'
        : 'Tap a photo to swap or retake it';
      if (state.stickerLayout !== state.layout) state.stickers = [];
      state.stickerLayout = state.layout;
      state.picked = state.selected = null;
      $('downloadSheet').hidden = !isStrip();
      $('clip').hidden = slotCount() < 2 || !clipType;
      showTab(state.tab);
      updatePhotoBar();
      drawResult();
    }
    if (step === 1) {
      $('homeTitle').value = $('textTitle').value;
      setTimer(state.timer);
      drawHomeStickers();
      drawRecent();
    }
    window.scrollTo(0, 0);
  }

  function redraw() {
    if (state.step === 1) drawStart();
    if (state.step === 3) { drawResult(); showTab(state.tab); }
  }

  /* ---------- step 1 ---------- */
  const sample = (options) => render(document.createElement('canvas'),
    {
      photos: [], decor: true, title: 'DCE Memo', logo: readyLogo(), scale: 0.25, ...options,
    });

  function drawStart() {
    $('layoutList').replaceChildren(...Object.entries(LAYOUTS).map(([key, layout]) => {
      const button = element('button', { type: 'button', className: 'layout-option' });
      button.setAttribute('aria-pressed', key === state.layout);
      const check = element('span', { className: 'check', innerHTML: window.icon('check') });
      const count = layout.slots.length;
      button.append(
        check,
        element('span', { className: 'thumb' }, sample({ layout: key, frame: state.frame })),
        element('strong', { textContent: layout.name }),
      );
      button.title = `${count} photo${count > 1 ? 's' : ''}, ${layout.note}`;
      button.onclick = () => {
        state.layout = key;
        all('.layout-option').forEach((b) => b.setAttribute('aria-pressed', b === button));
        describeChoice();
      };
      return button;
    }));
    drawFrameShowcase();
    describeChoice();
  }

  const SWATCHES = {
    maroon: 'linear-gradient(135deg, #1f0505, #7a1a1a)',
    cream: '#fbf7f6',
    blush: 'linear-gradient(135deg, #ffe3e6, #f7b7c2)',
    film: 'repeating-linear-gradient(90deg, #121011 0 7px, #3a3638 7px 11px)',
    sunny: 'linear-gradient(135deg, #ffe766, #ffb21c)',
    grad: 'linear-gradient(135deg, #ffffff 50%, #9b2323 50%)',
  };

  /** The two strips floating beside the headline follow the layout, frame and event name. */
  function drawFloating() {
    const design = {
      photos: [], decor: true, layout: state.layout, logo: readyLogo(), scale: 0.4,
      title: $('textTitle').value.trim(), sub: $('textSub').value.trim(),
    };
    render($('floatFront'), { ...design, frame: state.frame });
    render($('floatBack'), { ...design, frame: state.frame === 'cream' ? 'blush' : 'cream' });
  }

  function describeChoice() {
    const layout = LAYOUTS[state.layout];
    const count = layout.slots.length;
    $('layoutNote').textContent = `${count} photo${count > 1 ? 's' : ''} · ${layout.note}`;
    $('frameNote').textContent = FRAMES[state.frame]?.name ?? 'Your colour';
    drawFloating();
  }

  function drawFrameShowcase() {
    $('frameShowcase').replaceChildren(...Object.entries(FRAMES).map(([key, frame]) => {
      const colour = element('span');
      colour.style.background = SWATCHES[key];
      const button = element('button', { type: 'button' }, colour, element('small', { textContent: frame.name }));
      button.setAttribute('aria-pressed', key === state.frame);
      button.onclick = () => {
        state.frame = key;
        drawStart();
        $('frameShowcase').querySelector('[aria-pressed="true"]').focus();
      };
      return button;
    }));
  }

  const emptyNote = (...content) => element('p', { className: 'mini-empty' }, ...content);

  async function drawHomeStickers() {
    const list = $('homeStickerList');
    try {
      const response = await fetch('/api/stickers');
      if (!response.ok) throw new Error('unavailable');
      const stickers = await response.json();
      $('stickerCount').textContent = stickers.length || '';
      list.replaceChildren(...(stickers.length
        ? stickers.slice(0, 3).map((s) => element('img', { src: s.url, alt: s.name }))
        : [emptyNote(element('a', { href: 'admin.html', textContent: 'Add stickers' }))]));
    } catch {
      $('stickerCount').textContent = '';
      list.replaceChildren(emptyNote('Unavailable right now'));
    }
  }

  let recentUrls = [];
  async function drawRecent() {
    let items = [];
    try { items = await window.Gallery.recent(3); } catch { /* storage blocked: show the empty note */ }
    recentUrls.forEach(URL.revokeObjectURL);
    recentUrls = items.map((item) => URL.createObjectURL(item.blob));
    $('recentList').replaceChildren(...(recentUrls.length
      ? recentUrls.map((src) => element('img', { src, alt: 'Saved photo' }))
      : [emptyNote('Saved photos show here')]));
  }

  function setTimer(seconds) {
    state.timer = seconds;
    $('timerValue').textContent = `${seconds}s`;
    $('chipTimerValue').textContent = `${seconds}s`;
    all('[data-timer]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.timer) === seconds));
  }

  /* ---------- camera ---------- */
  let cameraRequest = 0;

  async function startCamera() {
    if (state.stream) return;
    const request = ++cameraRequest;
    $('cameraMessage').hidden = true;
    $('shoot').disabled = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('This page cannot use the camera. Open it on https:// or http://localhost.');
      }
      const video = state.deviceId ? { deviceId: { exact: state.deviceId } } : { facingMode: 'user' };
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { ...video, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      // The user may have left the camera screen while the permission prompt was open.
      if (request !== cameraRequest) return stream.getTracks().forEach((t) => t.stop());
      state.stream = stream;
      $('video').srcObject = stream;
      await $('video').play();
      $('shoot').disabled = false;
      const devices = await navigator.mediaDevices.enumerateDevices();
      state.cameras = devices.filter((d) => d.kind === 'videoinput').map((d) => d.deviceId);
      $('switchCamera').hidden = state.cameras.length < 2;
    } catch (error) {
      if (request !== cameraRequest) return;
      const messages = {
        NotAllowedError: 'Camera permission was blocked. Allow it in your browser’s address bar, then try again.',
        NotFoundError: 'No camera was found. Plug one in, or upload photos instead.',
        NotReadableError: 'The camera is busy in another app. Close that app, then try again.',
      };
      state.deviceId = null;
      $('cameraError').textContent = messages[error.name] || error.message;
      $('cameraMessage').hidden = false;
    }
  }

  function stopCamera() {
    cameraRequest++;
    state.stream?.getTracks().forEach((t) => t.stop());
    state.stream = null;
    $('video').srcObject = null;
  }

  function switchCamera() {
    const active = state.stream?.getVideoTracks()[0]?.getSettings().deviceId;
    state.deviceId = state.cameras[(state.cameras.indexOf(active) + 1) % state.cameras.length];
    cancelShooting();
    stopCamera();
    startCamera();
  }

  /* ---------- shooting ---------- */
  let audio;
  function beep(frequency, duration) {
    if (!state.sound) return;
    audio ||= new AudioContext();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.15, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + duration);
  }

  function grabFrame() {
    const video = $('video');
    const slot = LAYOUTS[state.layout].slots[0];
    const aspect = slot.w / slot.h;
    // Crop to exactly what the preview shows.
    let sw = video.videoWidth;
    let sh = video.videoHeight;
    if (sw / sh > aspect) sw = sh * aspect;
    else sh = sw / aspect;

    const canvas = element('canvas', { width: Math.round(sw), height: Math.round(sh) });
    const ctx = canvas.getContext('2d');
    if (state.mirror) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, (video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2, sw, sh,
      0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async function shoot(indexes) {
    if (state.shooting || !state.stream || !$('video').videoWidth) return;
    state.shooting = true;
    const run = ++state.run;
    updateShutter();

    for (const index of indexes) {
      state.current = index;
      drawThumbs();
      $('shotLabel').textContent = slotName(index);
      for (let n = state.timer; n > 0; n--) {
        $('countdown').textContent = n;
        beep(660, 0.12);
        await sleep(1000);
        if (run !== state.run) return;
      }
      $('countdown').textContent = '';
      state.photos[index] = grabFrame();
      beep(1320, 0.25);
      $('flash').classList.remove('on');
      void $('flash').offsetWidth; // restart the animation
      $('flash').classList.add('on');
      drawThumbs();
      await sleep(900);
      if (run !== state.run) return;
    }

    cancelShooting();
    finish();
  }

  function cancelShooting() {
    state.run++;
    state.shooting = false;
    state.current = -1;
    $('countdown').textContent = '';
    $('shotLabel').textContent = '';
    updateShutter();
    if (state.step === 2) drawThumbs();
  }

  function updateShutter() {
    const button = $('shoot');
    button.classList.toggle('stop', state.shooting);
    button.innerHTML = window.icon(state.shooting ? 'close' : 'camera');
    button.setAttribute('aria-label', state.shooting ? 'Stop' : 'Start shooting');
    $('next').disabled = state.shooting || !readyForNext();
    $('next').firstChild.textContent = state.couple === 'first' ? 'Send to partner ' : 'Design it ';
    if (!state.shooting && state.retake !== null) {
      $('shotLabel').textContent = `Retake photo ${ownIndexes().indexOf(state.retake) + 1}`;
    }
  }

  function startOrStop() {
    if (state.shooting) return cancelShooting();
    if (state.retake !== null) return shoot([state.retake]);
    const missing = ownIndexes().filter((i) => !state.photos[i]);
    shoot(missing.length ? missing : ownIndexes());
  }

  // Small copies keep thumbnails and filter previews fast.
  const smallCopies = new WeakMap();
  function small(photo) {
    if (!smallCopies.has(photo)) {
      const canvas = element('canvas', { width: 200, height: Math.round((200 * photo.height) / photo.width) });
      canvas.getContext('2d').drawImage(photo, 0, 0, canvas.width, canvas.height);
      smallCopies.set(photo, canvas);
    }
    return smallCopies.get(photo);
  }

  function copy(source) {
    const canvas = element('canvas', { width: source.width, height: source.height });
    canvas.getContext('2d').drawImage(source, 0, 0);
    return canvas;
  }

  // The second partner sees the photo each of their poses will sit beside.
  const partnerOf = (index) => state.photos[index - LAYOUTS[state.layout].duo];

  function showPartner() {
    const matching = state.couple === 'second';
    $('partnerBox').hidden = !matching;
    $('stageWrap').classList.toggle('matching', matching);
    $('thumbs').classList.toggle('pairs', matching);
    $('shotsNote').textContent = matching
      ? 'Left is your partner, right is you. Tap yours to take it again.'
      : 'Tap a shot to take it again.';
    if (!matching) return;
    const own = ownIndexes();
    const index = state.current >= 0 ? state.current
      : state.retake ?? own.find((i) => !state.photos[i]) ?? own[own.length - 1];
    const photo = applyFilter(partnerOf(index), state.filter);
    const canvas = $('partnerShot');
    const slot = LAYOUTS[state.layout].slots[0];
    canvas.width = slot.w;
    canvas.height = slot.h;
    // Crop the same way the finished memo will.
    const scale = Math.max(slot.w / photo.width, slot.h / photo.height);
    const sw = slot.w / scale;
    const sh = slot.h / scale;
    canvas.getContext('2d').drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, 0, 0, slot.w, slot.h);
  }

  function drawThumbs() {
    const own = ownIndexes();
    const taken = own.filter((i) => state.photos[i]).length;
    $('shotsTitle').textContent = `Your shots ${taken}/${own.length}`;
    showPartner();
    $('thumbs').replaceChildren(...own.flatMap((i, position) => {
      const photo = state.photos[i];
      const button = element('button', { type: 'button' });
      button.setAttribute('aria-label', photo ? `Retake photo ${position + 1}` : `Take photo ${position + 1}`);
      button.classList.toggle('current', i === state.current);
      button.classList.toggle('filled', Boolean(photo));
      button.append(photo ? copy(applyFilter(small(photo), state.filter)) : String(position + 1));
      button.onclick = () => shoot([i]);
      if (state.couple !== 'second') return [button];
      return [element('span', {}, copy(applyFilter(small(partnerOf(i)), state.filter))), button];
    }));
    updateShutter();
  }

  async function uploadPhotos(files) {
    cancelShooting();
    const images = [];
    for (const file of files) {
      try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
        const canvas = element('canvas', {
          width: Math.round(bitmap.width * scale),
          height: Math.round(bitmap.height * scale),
        });
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        images.push(canvas);
      } catch {
        alert(`Could not read “${file.name}”. Try a JPG or PNG.`);
      }
    }
    if (!images.length) return;
    // A retake replaces that photo; otherwise fill empty slots, or start over from the first.
    let targets = state.retake !== null ? [state.retake] : ownIndexes().filter((i) => !state.photos[i]);
    if (!targets.length) targets = ownIndexes();
    images.slice(0, targets.length).forEach((image, i) => { state.photos[targets[i]] = image; });
    drawThumbs();
    finish();
  }

  /* ---------- editor ---------- */
  function currentDesign() {
    return {
      layout: state.layout,
      frame: state.frame,
      color: $('frameColor')?.value,
      photos: slotIndexes().map((i) => applyFilter(state.photos[i], state.filter)),
      top: $('textTop').value.trim(),
      title: $('textTitle').value.trim(),
      sub: $('textSub').value.trim(),
      decor: $('decor').checked,
      logo: $('showLogo').checked ? readyLogo() : null,
      stickers: state.stickers,
      scale: isStrip() ? 2 : 1.5,
    };
  }

  // Size of a sticker handle: about 15 screen pixels, in design units.
  const handleSize = () => (15 * LAYOUTS[state.layout].w) / ($('result').getBoundingClientRect().width || 300);

  function drawResult() {
    // Draw once to give the canvas its size, so the handles can be measured against it.
    const design = currentDesign();
    render($('result'), { ...design, picked: state.picked });
    if (state.selected) {
      render($('result'), { ...design, picked: state.picked, selected: state.selected, handle: handleSize() });
    }
  }

  /** The finished picture, without any editor outlines. */
  const finished = () => render(document.createElement('canvas'), currentDesign());

  function showTab(tab) {
    state.tab = tab;
    all('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === tab));
    all('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
    if (state.step !== 3) return;
    if (tab === 'frame') drawFrameTiles();
    if (tab === 'filter') drawFilterTiles();
    if (tab === 'sticker') loadStickers();
  }

  // The colour input is created once so it keeps its value and stays open while picking.
  const colourInput = element('input', { id: 'frameColor', type: 'color', value: '#2b4c7e' });
  colourInput.setAttribute('aria-label', 'Your own frame colour');
  const colourTile = element('label', { className: 'tile tile-colour' });
  colourTile.innerHTML = `${window.icon('palette')}<span>Your colour</span>`;
  colourTile.append(colourInput);

  const pressTiles = (container, key) => container.querySelectorAll('.tile').forEach((tile) =>
    tile.setAttribute('aria-pressed', tile.dataset.key === key));

  function setFrame(key) {
    state.frame = key;
    pressTiles($('frameList'), key);
    colourTile.setAttribute('aria-pressed', key === 'custom');
    drawResult();
  }

  function drawFrameTiles() {
    const design = currentDesign();
    const tiles = Object.entries(FRAMES).map(([key, frame]) => {
      const button = element('button', { type: 'button', className: 'tile' });
      button.dataset.key = key;
      button.setAttribute('aria-pressed', key === state.frame);
      const canvas = render(document.createElement('canvas'),
        { ...design, frame: key, stickers: [], scale: 180 / LAYOUTS[state.layout].h });
      button.append(canvas, frame.name);
      button.onclick = () => setFrame(key);
      return button;
    });
    colourTile.setAttribute('aria-pressed', state.frame === 'custom');
    // Keep the colour tile in place so an open colour picker is not closed.
    $('frameList').querySelectorAll('button').forEach((b) => b.remove());
    if (!colourTile.isConnected) $('frameList').append(colourTile);
    colourTile.before(...tiles);
  }

  function drawFilterTiles() {
    $('filterList').replaceChildren(...Object.entries(FILTERS).map(([key, filter]) => {
      const button = element('button', { type: 'button', className: 'tile' });
      button.dataset.key = key;
      button.setAttribute('aria-pressed', key === state.filter);
      button.append(copy(applyFilter(small(state.photos[0]), key)), filter.name);
      button.onclick = () => setFilter(key);
      return button;
    }));
  }

  function setFilter(key) {
    state.filter = key;
    all('#liveFilters button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.key === key));
    $('video').style.filter = FILTERS[key].css;
    if (state.step === 2) drawThumbs();
    if (state.step === 3) {
      pressTiles($('filterList'), key);
      drawResult();
    }
  }

  /* ---------- stickers ---------- */
  let stickerRequest = null;

  // Loaded when the tab is opened, so new uploads show up without refreshing the booth.
  async function loadStickers() {
    if (stickerRequest) return;
    const status = $('stickerStatus');
    if (!$('stickerList').children.length) {
      status.textContent = 'Loading stickers…';
      status.hidden = false;
    }
    stickerRequest = fetch('/api/stickers');
    try {
      const response = await stickerRequest;
      const stickers = await response.json();
      if (!response.ok) throw new Error(stickers.error);
      $('stickerList').replaceChildren(...stickers.map((sticker) => {
        const button = element('button', { type: 'button', title: sticker.name });
        const image = element('img', { src: sticker.url, alt: sticker.name });
        button.append(image);
        button.onclick = () => addSticker(image);
        return button;
      }));
      status.hidden = stickers.length > 0;
      status.textContent = 'No stickers yet. Add them in the admin panel.';
      $('stickerHelp').hidden = !stickers.length;
    } catch {
      status.hidden = false;
      status.textContent = 'Stickers are unavailable right now.';
      $('stickerList').replaceChildren();
      $('stickerHelp').hidden = true;
    } finally {
      stickerRequest = null;
    }
  }

  async function addSticker(source) {
    try {
      await source.decode();
    } catch {
      return alert('That sticker could not be loaded.');
    }
    const L = LAYOUTS[state.layout];
    const offset = (state.stickers.length % 5) * L.w * 0.05;
    const sticker = {
      image: source,
      x: L.w * 0.4 + offset,
      y: L.slots[0].y + L.slots[0].h * 0.4 + offset,
      size: L.w * (isStrip() ? 0.3 : 0.22),
      angle: 0,
    };
    state.stickers.push(sticker);
    state.selected = sticker;
    pick(null);
  }

  function removeSticker() {
    if (!state.selected) return;
    state.stickers.splice(state.stickers.indexOf(state.selected), 1);
    state.selected = null;
    drawResult();
  }

  /* ---------- touching the preview ---------- */
  // Screen position -> design units of the current layout.
  function toDesign(point) {
    const rect = $('result').getBoundingClientRect();
    const L = LAYOUTS[state.layout];
    return { x: ((point.clientX - rect.left) / rect.width) * L.w, y: ((point.clientY - rect.top) / rect.height) * L.h };
  }

  // The same point as seen by a rotated sticker.
  function local(sticker, { x, y }) {
    const cos = Math.cos(-sticker.angle);
    const sin = Math.sin(-sticker.angle);
    return {
      x: (x - sticker.x) * cos - (y - sticker.y) * sin,
      y: (x - sticker.x) * sin + (y - sticker.y) * cos,
    };
  }

  function hitTest(point) {
    const { selected } = state;
    if (selected) {
      const p = local(selected, point);
      const near = (y) => Math.hypot(p.x - selected.w / 2, p.y - y) <= handleSize() * 1.4;
      if (near(selected.h / 2)) return { type: 'resize', sticker: selected };
      if (near(-selected.h / 2)) return { type: 'remove', sticker: selected };
    }
    const sticker = [...state.stickers].reverse().find((s) => {
      const p = local(s, point);
      return Math.abs(p.x) <= s.w / 2 && Math.abs(p.y) <= s.h / 2;
    });
    if (sticker) return { type: 'move', sticker };
    const slot = LAYOUTS[state.layout].slots.findIndex((s) =>
      point.x >= s.x && point.x <= s.x + s.w && point.y >= s.y && point.y <= s.y + s.h);
    return slot >= 0 ? { type: 'photo', slot } : null;
  }

  function pick(slot) {
    state.picked = slot;
    updatePhotoBar();
    drawResult();
  }

  function updatePhotoBar() {
    $('photoBar').hidden = state.picked === null;
    $('hint').hidden = state.picked !== null;
  }

  function tapPhoto(slot) {
    if (!ownIndexes().includes(slot)) return pick(null); // your partner's photos stay as they are
    if (state.picked === null || state.picked === slot) return pick(state.picked === slot ? null : slot);
    const from = state.picked;
    [state.photos[from], state.photos[slot]] = [state.photos[slot], state.photos[from]];
    pick(null);
    showTab(state.tab);
  }

  function enableEditing() {
    const canvas = $('result');
    let drag = null;
    let frameRequest = 0;
    const later = () => { frameRequest ||= requestAnimationFrame(() => { frameRequest = 0; drawResult(); }); };

    canvas.addEventListener('pointerdown', (event) => {
      const point = toDesign(event);
      const hit = hitTest(point);
      if (hit?.type === 'remove') return removeSticker();
      if (hit?.type === 'photo' || !hit) {
        // Wait for pointerup: a finger scrolling the page must not pick a photo.
        drag = { type: 'tap', slot: hit?.slot, x: event.clientX, y: event.clientY };
        return;
      }
      const { sticker } = hit;
      state.selected = sticker;
      drag = hit.type === 'move'
        ? { type: 'move', sticker, dx: sticker.x - point.x, dy: sticker.y - point.y }
        : {
          type: 'resize', sticker, size: sticker.size, angle: sticker.angle,
          distance: Math.hypot(point.x - sticker.x, point.y - sticker.y),
          start: Math.atan2(point.y - sticker.y, point.x - sticker.x),
        };
      canvas.setPointerCapture(event.pointerId);
      pick(null);
    });

    canvas.addEventListener('pointermove', (event) => {
      if (!drag || drag.type === 'tap') return;
      const point = toDesign(event);
      const L = LAYOUTS[state.layout];
      const { sticker } = drag;
      if (drag.type === 'move') {
        sticker.x = Math.max(0, Math.min(L.w, point.x + drag.dx));
        sticker.y = Math.max(0, Math.min(L.h, point.y + drag.dy));
      } else {
        const distance = Math.hypot(point.x - sticker.x, point.y - sticker.y);
        sticker.size = Math.max(L.w * 0.08, Math.min(L.w, drag.size * (distance / drag.distance)));
        sticker.angle = drag.angle + Math.atan2(point.y - sticker.y, point.x - sticker.x) - drag.start;
      }
      later();
    });

    canvas.addEventListener('pointerup', (event) => {
      const tap = drag?.type === 'tap' && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 10 ? drag : null;
      drag = null;
      if (!tap) return;
      state.selected = null;
      if (tap.slot === undefined) pick(null);
      else tapPhoto(tap.slot);
    });
    canvas.addEventListener('pointercancel', () => { drag = null; });

    // Dragging a sticker must not scroll the page; touching anywhere else still does.
    canvas.addEventListener('touchstart', (event) => {
      const hit = hitTest(toDesign(event.touches[0]));
      if (hit && hit.type !== 'photo') event.preventDefault();
    }, { passive: false });
  }

  /* ---------- saving ---------- */
  /** Two identical strips side by side, ready to cut from a 4×6 print. */
  function sheet() {
    const strip = finished();
    const canvas = element('canvas', { width: strip.width * 2, height: strip.height });
    const ctx = canvas.getContext('2d');
    ctx.drawImage(strip, 0, 0);
    ctx.drawImage(strip, strip.width, 0);
    return canvas;
  }

  const toBlob = (canvas) => new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create the image.'))), 'image/png'));

  const fileName = (suffix = '', extension = 'png') => {
    // sv-SE formats as "YYYY-MM-DD HH:MM:SS" in local time.
    const stamp = new Date().toLocaleString('sv-SE').replace(/[-:]/g, '').replace(' ', '-');
    return `dce-memo-${stamp}${suffix}.${extension}`;
  };

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    element('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  const save = async (canvas, suffix) => download(await toBlob(canvas), fileName(suffix));

  async function print() {
    const image = new Image();
    image.src = (isStrip() ? sheet() : finished()).toDataURL('image/png');
    await image.decode();
    $('printArea').replaceChildren(image);
    window.print();
  }

  async function share() {
    const file = new File([await toBlob(finished())], fileName(), { type: 'image/png' });
    try {
      await navigator.share({ files: [file], title: 'DCE Memo' });
    } catch (error) {
      if (error.name !== 'AbortError') alert('Sharing failed. Use Download instead.');
    }
  }

  const label = (id, text, name) => {
    const button = $(id);
    if (name) button.querySelector('i').innerHTML = window.icon(name);
    button.querySelector('span').textContent = text;
  };

  const clipType = window.MediaRecorder && HTMLCanvasElement.prototype.captureStream
    ? ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
    : null;

  /** A short looping video that flips through the photos inside the chosen frame. */
  async function saveClip() {
    $('clip').disabled = true;
    label('clip', 'Making…');
    try {
      const design = currentDesign();
      const frames = design.photos.map((photo) => render(document.createElement('canvas'),
        { ...design, layout: 'polaroid', photos: [photo], stickers: [], scale: 0.6 }));
      const canvas = element('canvas', { width: frames[0].width, height: frames[0].height });
      const ctx = canvas.getContext('2d');
      ctx.drawImage(frames[0], 0, 0);

      const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: clipType, videoBitsPerSecond: 5e6 });
      const chunks = [];
      recorder.ondataavailable = (event) => chunks.push(event.data);
      const stopped = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = reject; });
      recorder.start();
      for (let i = 0; i < frames.length * 3; i++) {
        // Keep painting: a canvas that does not change produces no video frames.
        for (let tick = 0; tick < 6; tick++) {
          ctx.drawImage(frames[i % frames.length], 0, 0);
          await sleep(100);
        }
      }
      recorder.stop();
      await stopped;
      download(new Blob(chunks, { type: clipType }), fileName('', clipType.includes('mp4') ? 'mp4' : 'webm'));
    } catch {
      alert('This browser could not make the video. The photo download still works.');
    } finally {
      $('clip').disabled = false;
      label('clip', 'Video');
    }
  }

  async function keep() {
    $('keep').disabled = true;
    try {
      await window.Gallery.add(await toBlob(finished()));
      label('keep', 'Saved', 'check');
    } catch {
      alert('Could not save to the gallery. Use Download instead.');
    }
    setTimeout(() => { label('keep', 'Save', 'bookmark'); $('keep').disabled = false; }, 1500);
  }

  /* ---------- wiring ---------- */
  $('liveFilters').replaceChildren(...Object.entries(FILTERS).map(([key, filter]) => {
    const button = element('button', { type: 'button', textContent: filter.name });
    button.dataset.key = key;
    button.setAttribute('aria-pressed', key === state.filter);
    button.onclick = () => setFilter(key);
    return button;
  }));

  all('.steps li').forEach((li) => {
    li.querySelector('button').onclick = () => goTo(Number(li.dataset.step));
  });
  $('heroStart').onclick = $('setupStart').onclick = () => goTo(2);
  all('[data-scroll]').forEach((button) => {
    button.onclick = () => $(button.dataset.scroll).scrollIntoView({ behavior: 'smooth' });
  });
  $('statLayouts').textContent = Object.keys(LAYOUTS).length;
  $('statFrames').textContent = Object.keys(FRAMES).length;
  $('statFilters').textContent = Object.keys(FILTERS).length - 1; // "Original" is not a filter
  $('shoot').onclick = startOrStop;
  $('next').onclick = finish;
  $('retryCamera').onclick = startCamera;
  $('switchCamera').onclick = switchCamera;
  $('timer').onclick = () => setTimer(TIMERS[(TIMERS.indexOf(state.timer) + 1) % TIMERS.length]);
  $('chipTimer').onclick = $('timer').onclick;
  all('[data-timer]').forEach((button) => { button.onclick = () => setTimer(Number(button.dataset.timer)); });
  $('homeTitle').oninput = () => { $('textTitle').value = $('homeTitle').value; drawFloating(); };
  $('recentOpen').onclick = () => $('openGallery').click();
  $('gallery').addEventListener('close', drawRecent);
  for (const key of ['mirror', 'sound']) {
    $(key).onclick = () => {
      state[key] = !state[key];
      $(key).setAttribute('aria-pressed', state[key]);
      $('video').classList.toggle('mirrored', state.mirror);
    };
  }
  $('upload').onchange = (event) => {
    uploadPhotos([...event.target.files]);
    event.target.value = '';
  };

  all('[data-tab]').forEach((button) => { button.onclick = () => showTab(button.dataset.tab); });
  colourInput.oninput = () => setFrame('custom');
  colourInput.onclick = () => setFrame('custom');
  ['textTop', 'textTitle', 'textSub'].forEach((id) => { $(id).oninput = drawResult; });
  $('decor').onchange = drawResult;
  $('showLogo').onchange = drawResult;
  enableEditing();
  $('unpick').onclick = () => pick(null);
  $('retakeOne').onclick = () => {
    const slot = state.picked;
    goTo(2);
    state.retake = slot;
    drawThumbs();
  };

  $('download').onclick = () => save(finished()).catch((e) => alert(e.message));
  $('downloadSheet').onclick = () => save(sheet(), '-4x6').catch((e) => alert(e.message));
  $('print').onclick = print;
  $('share').onclick = share;
  $('share').hidden = !navigator.canShare?.({ files: [new File([], 'a.png', { type: 'image/png' })] });
  $('clip').onclick = saveClip;
  $('keep').onclick = keep;
  $('restart').onclick = () => {
    state.photos = [];
    state.stickers = [];
    goTo(1);
    drawStart();
  };

  $('fullscreen').hidden = !document.fullscreenEnabled;
  $('fullscreen').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  };
  document.addEventListener('fullscreenchange', () => {
    const active = Boolean(document.fullscreenElement);
    $('fullscreen').innerHTML = window.icon(active ? 'shrink' : 'expand');
    $('fullscreen').title = active ? 'Exit full screen' : 'Full screen';
    $('fullscreen').setAttribute('aria-label', $('fullscreen').title);
  });

  document.addEventListener('keydown', (event) => {
    if (event.target.closest('button, input, dialog')) return;
    if (state.step === 2 && event.code === 'Space' && !event.repeat) {
      event.preventDefault();
      startOrStop();
    }
    if (state.step === 3 && ['Delete', 'Backspace'].includes(event.key)) removeSticker();
  });

  window.addEventListener('resize', () => { if (state.step === 3 && state.selected) drawResult(); });
  window.addEventListener('beforeunload', (event) => {
    if (state.photos.some(Boolean)) event.preventDefault();
  });

  /* ---------- couple date (used by couple.js) ---------- */
  async function applyDesign(design) {
    state.frame = design.frame;
    if (design.color) colourInput.value = design.color;
    $('textTop').value = design.top ?? '';
    $('textTitle').value = design.title ?? '';
    $('textSub').value = design.sub ?? '';
    $('decor').checked = design.decor !== false;
    $('showLogo').checked = design.logo !== false;
    setFilter(design.filter);
    const loaded = await Promise.all(design.stickers.map(async ({ url, x, y, size, angle }) => {
      const image = new Image();
      image.src = url;
      try { await image.decode(); } catch { return null; } // the sticker may have been removed
      return { image, x, y, size, angle };
    }));
    state.stickers = loaded.filter(Boolean);
  }

  window.App = {
    layout: () => state.layout,
    role: () => state.couple,
    ownPhotos: () => ownIndexes().map((i) => state.photos[i]),
    design: () => ({
      frame: state.frame,
      color: colourInput.value,
      filter: state.filter,
      top: $('textTop').value,
      title: $('textTitle').value,
      sub: $('textSub').value,
      decor: $('decor').checked,
      logo: $('showLogo').checked,
      stickers: (state.stickerLayout === state.layout ? state.stickers : [])
        .map(({ image, x, y, size, angle }) => ({ url: image.getAttribute('src'), x, y, size, angle })),
    }),
    async begin({ role, layout, photos = [], design }) {
      goTo(1);
      state.couple = role;
      state.layout = layout;
      state.photos = [...photos];
      state.stickers = [];
      state.stickerLayout = layout;
      if (design) await applyDesign(design);
      goTo(role === 'done' ? 3 : 2);
    },
    // The second half has been sent: nothing left to change in the photos.
    finished() {
      state.couple = 'done';
      state.picked = null;
      updatePhotoBar();
      $('sendBack').hidden = true;
      $('hint').textContent = 'Your couple memo is complete';
      drawResult();
    },
    home() {
      goTo(1);
      drawStart();
    },
  };

  $('video').classList.add('mirrored');
  $('textSub').value = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  goTo(1);
  drawStart();

  // Canvas text needs the web font loaded before it is drawn.
  Promise.all(['500', '700', '800', 'italic 800'].map((w) => document.fonts.load(`${w} 20px "DM Sans"`)))
    .then(redraw, () => {});
})();

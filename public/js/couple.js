/* Couple date: one partner shoots the left half, sends a private link, the other shoots the right.
 * Photos are encrypted here with the link's secret plus the couple date, so the server cannot read them. */
(() => {
  const { App, Booth } = window;
  const { LAYOUTS, FRAMES, FILTERS } = Booth;
  const $ = (id) => document.getElementById(id);
  const PHOTO_PREFIX = 'data:image/jpeg;base64,';

  let rows = 3;       // photos each, chosen on the first screen
  let room = null;    // { secret, id, token, date, link, first }

  /* ---------- keys ---------- */
  const utf8 = (text) => new TextEncoder().encode(text);
  const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
  const sha = async (text) => hex(await crypto.subtle.digest('SHA-256', utf8(text)));
  const newSecret = () => hex(crypto.getRandomValues(new Uint8Array(16)));

  const roomFor = async (secret) => ({
    secret,
    id: (await sha(`${secret}:id`)).slice(0, 32),
    token: await sha(`${secret}:token`),
    link: `${location.origin}${location.pathname}#couple=${secret}`,
  });

  const keyFor = async (secret, date) => crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: utf8('dce-memo-couple'), iterations: 200000 },
    await crypto.subtle.importKey('raw', utf8(`${secret}|${date}`), 'PBKDF2', false, ['deriveKey']),
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );

  async function lock(data) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv }, await keyFor(room.secret, room.date), utf8(JSON.stringify(data)));
    return new Blob([iv, sealed], { type: 'application/octet-stream' });
  }

  async function unlock(base64) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, 12) }, await keyFor(room.secret, room.date), bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  /* ---------- server ---------- */
  async function call(method, path = '', body) {
    const response = await fetch(`/api/couples/${room.id}${path}`, {
      method,
      body,
      headers: { 'X-Couple-Token': room.token, ...(body && { 'Content-Type': 'application/octet-stream' }) },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
    return result;
  }

  /* ---------- photos ---------- */
  // Small enough to upload quickly, still sharp in print.
  function pack(photo) {
    const scale = Math.min(1, 1100 / Math.max(photo.width, photo.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(photo.width * scale);
    canvas.height = Math.round(photo.height * scale);
    canvas.getContext('2d').drawImage(photo, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  }

  async function unpack(data) {
    if (typeof data !== 'string' || !data.startsWith(PHOTO_PREFIX)) throw new Error('A photo is damaged.');
    const image = new Image();
    image.src = data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas;
  }

  /* ---------- dialog ---------- */
  const dialog = $('coupleDialog');
  const say = (text) => { $('coupleMessage').textContent = text; };

  function view(name, message = '') {
    dialog.querySelectorAll('[data-view]').forEach((v) => { v.hidden = v.dataset.view !== name; });
    say(message);
    if (!dialog.open) dialog.showModal();
  }

  /** Runs one step with the button disabled, showing any problem in the dialog. */
  async function busy(button, text, task) {
    button.disabled = true;
    say(text);
    try {
      await task();
    } catch (error) {
      say(error.message);
    } finally {
      button.disabled = false;
    }
  }

  /* ---------- first partner ---------- */
  function setRows(value) {
    rows = value;
    dialog.querySelectorAll('[data-rows]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.rows) === rows));
  }

  async function shootFirst() {
    room = null;
    dialog.close();
    App.begin({ role: 'first', layout: `duo${rows}` });
  }

  // Called by the booth when the first half is complete.
  function ready() {
    view(room?.sent ? 'link' : 'send');
  }

  async function createLink() {
    const date = $('coupleDateSet').value;
    if (!date) return say('Pick your couple date first.');
    await busy($('coupleCreate'), 'Locking your photos…', async () => {
      const next = { ...(await roomFor(newSecret())), date };
      room = next;
      const body = await lock({ layout: App.layout(), photos: App.ownPhotos().map(pack), design: App.design() });
      const { expiresAt } = await call('PUT', '/first', body);
      room.sent = true;
      $('coupleLink').value = room.link;
      const until = new Date(expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
      $('coupleUntil').textContent = `The link works until ${until}.`;
      view('link');
    });
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(room.link);
      say('Link copied. Send it to your partner.');
    } catch {
      $('coupleLink').select();
      say('Press Ctrl + C to copy the link.');
    }
  }

  async function shareLink() {
    try {
      await navigator.share({ title: 'DCE Memo couple date', text: 'Finish our photo with me.', url: room.link });
    } catch (error) {
      if (error.name !== 'AbortError') copyLink();
    }
  }

  async function removeRoom() {
    if (!confirm('Delete this couple date? The link will stop working.')) return;
    await busy($('coupleDelete'), 'Deleting…', async () => {
      await call('DELETE');
      room = null;
      dialog.close();
      App.home();
    });
  }

  /* ---------- opening a link ---------- */
  async function readLink() {
    const match = /^#couple=([a-f0-9]{32})$/.exec(location.hash);
    if (!match) return;
    room = await roomFor(match[1]);
    view('unlock');
  }

  async function openLink() {
    const date = $('coupleDateOpen').value;
    if (!date) return say('Enter your couple date first.');
    await busy($('coupleOpen'), 'Opening…', async () => {
      room.date = date;
      const stored = await call('GET');
      let first;
      let second = null;
      try {
        first = await unlock(stored.first);
        if (stored.second) second = await unlock(stored.second);
      } catch {
        throw new Error('That date does not match. Try your couple date again.');
      }
      const count = LAYOUTS[first.layout]?.duo;
      if (!count) throw new Error('This couple date cannot be opened.');
      const halves = second ? [first, second] : [first];
      const photos = await Promise.all(halves.flatMap((h) => h.photos.slice(0, count)).map(unpack));
      room.first = { layout: first.layout, photos, design: (second || first).design };
      if (!second) {
        $('couplePreview').replaceChildren(...first.photos.slice(0, count)
          .map((src) => Object.assign(new Image(), { src, alt: "Your partner's photo" })));
        return view('join');
      }
      dialog.close();
      App.begin({ role: 'done', ...room.first, design: clean(room.first.design) });
    });
  }

  function joinDate() {
    dialog.close();
    App.begin({ role: 'second', ...room.first, design: clean(room.first.design) });
  }

  // Only accept values the booth understands.
  function clean(design = {}) {
    return {
      ...design,
      frame: FRAMES[design.frame] || design.frame === 'custom' ? design.frame : 'maroon',
      filter: FILTERS[design.filter] ? design.filter : 'none',
      stickers: (Array.isArray(design.stickers) ? design.stickers : [])
        .filter((s) => typeof s.url === 'string' && s.url.startsWith('/api/stickers/')),
    };
  }

  /* ---------- second partner ---------- */
  async function sendBack() {
    const button = $('sendBack');
    button.disabled = true;
    const label = button.querySelector('span');
    label.textContent = 'Sending…';
    try {
      await call('PUT', '/second', await lock({ photos: App.ownPhotos().map(pack), design: App.design() }));
      App.finished();
      alert('Sent! Your partner can open the same link to see your memo.');
    } catch (error) {
      alert(error.message);
    } finally {
      button.disabled = false;
      label.textContent = 'Send back to partner';
    }
  }

  /* ---------- wiring ---------- */
  document.querySelectorAll('[data-couple]').forEach((b) => { b.onclick = () => view('start'); });
  dialog.querySelectorAll('[data-rows]').forEach((b) => { b.onclick = () => setRows(Number(b.dataset.rows)); });
  $('coupleClose').onclick = () => dialog.close();
  $('coupleLater').onclick = () => dialog.close();
  $('coupleShoot').onclick = shootFirst;
  $('coupleCreate').onclick = createLink;
  $('coupleCopy').onclick = copyLink;
  $('coupleShare').onclick = shareLink;
  $('coupleShare').hidden = !navigator.share;
  $('coupleDelete').onclick = removeRoom;
  $('coupleDone').onclick = () => dialog.close();
  // Once the link exists, the photos are sent, so leaving the dialog ends this shoot.
  dialog.addEventListener('close', () => {
    if (room?.sent && App.role() === 'first') App.home();
  });
  $('coupleOpen').onclick = openLink;
  $('coupleJoin').onclick = joinDate;
  $('sendBack').onclick = sendBack;
  setRows(rows);

  window.Couple = { ready };
  window.addEventListener('hashchange', readLink);
  readLink();
})();

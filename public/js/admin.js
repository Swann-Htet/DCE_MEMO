/* Admin panel: upload and manage stickers. */
(() => {
  const $ = (id) => document.getElementById(id);

  const element = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  async function api(path, { json, ...options } = {}) {
    if (json) {
      options.body = JSON.stringify(json);
      options.headers = { 'Content-Type': 'application/json' };
    }
    let response;
    try {
      response = await fetch(`/api/${path}`, options);
    } catch {
      throw new Error('Cannot reach the server. Is it running?');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && path !== 'admin/login') show(false);
      throw new Error(data.error || 'The request failed.');
    }
    return data;
  }

  function show(signedIn) {
    $('login').hidden = signedIn;
    $('panel').hidden = !signedIn;
    $('logout').hidden = !signedIn;
  }

  const say = (text) => { $('message').textContent = text; };

  function button(name, text, onclick) {
    const node = element('button', { type: 'button', className: 'icon-btn', title: text, innerHTML: window.icon(name), onclick });
    node.setAttribute('aria-label', text);
    return node;
  }

  function card(sticker) {
    const name = element('input', { type: 'text', value: sticker.name, maxLength: 40 });
    name.setAttribute('aria-label', 'Sticker name');
    name.onchange = () => change(sticker.id, { name: name.value });

    return element('li', { className: sticker.active ? 'sticker-row' : 'sticker-row off' },
      element('img', { src: sticker.url, alt: sticker.name, loading: 'lazy' }),
      name,
      element('span', { className: 'status', textContent: sticker.active ? 'Visible' : 'Hidden' }),
      button(sticker.active ? 'eye' : 'eye-off', sticker.active ? 'Hide from booth' : 'Show in booth',
        () => change(sticker.id, { active: !sticker.active })),
      button('trash', 'Delete', () => remove(sticker)),
    );
  }

  const note = (text) => element('li', { className: 'empty', textContent: text });

  async function refresh() {
    try {
      const stickers = await api('admin/stickers');
      const visible = stickers.filter((s) => s.active).length;
      $('count').textContent = stickers.length ? `${stickers.length} total, ${visible} visible` : '0 total';
      $('list').replaceChildren(...(stickers.length
        ? stickers.map(card)
        : [note('No stickers yet. Upload images above and they will be listed here.')]));
    } catch (error) {
      $('count').textContent = '';
      $('list').replaceChildren(note('Could not load the stickers.'));
      say(error.message);
    }
  }

  async function change(id, values) {
    try {
      await api(`admin/stickers/${id}`, { method: 'PATCH', json: values });
      say('');
    } catch (error) {
      say(error.message);
    }
    refresh();
  }

  async function remove(sticker) {
    if (!confirm(`Delete the sticker “${sticker.name}”? This cannot be undone.`)) return;
    try {
      await api(`admin/stickers/${sticker.id}`, { method: 'DELETE' });
      say('Sticker deleted.');
    } catch (error) {
      say(error.message);
    }
    refresh();
  }

  // Every upload becomes a PNG no larger than 600px: transparency is kept and the booth stays fast.
  async function toPng(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 600 / Math.max(bitmap.width, bitmap.height));
    const canvas = element('canvas', {
      width: Math.max(1, Math.round(bitmap.width * scale)),
      height: Math.max(1, Math.round(bitmap.height * scale)),
    });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  }

  async function upload(files) {
    const problems = [];
    let done = 0;
    for (const file of files) {
      say(`Uploading ${done + problems.length + 1} of ${files.length}…`);
      try {
        const body = await toPng(file).catch(() => { throw new Error('This file is not a readable image.'); });
        const name = encodeURIComponent(file.name.replace(/\.[^.]+$/, ''));
        await api(`admin/stickers?name=${name}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body });
        done++;
      } catch (error) {
        problems.push(`${file.name}: ${error.message}`);
      }
    }
    say([done ? `Added ${done} sticker${done > 1 ? 's' : ''}.` : '', ...problems].join(' '));
    refresh();
  }

  $('login').onsubmit = async (event) => {
    event.preventDefault();
    $('loginMessage').textContent = '';
    try {
      await api('admin/login', { method: 'POST', json: { password: $('password').value } });
      $('password').value = '';
      show(true);
      refresh();
    } catch (error) {
      $('loginMessage').textContent = error.message;
    }
  };

  $('logout').onclick = async () => {
    await api('admin/logout', { method: 'POST' }).catch(() => {});
    show(false);
  };

  $('files').onchange = (event) => {
    upload([...event.target.files]);
    event.target.value = '';
  };
  const zone = $('dropzone');
  zone.ondragover = (event) => { event.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = (event) => {
    event.preventDefault();
    zone.classList.remove('over');
    upload([...event.dataTransfer.files]);
  };

  api('admin/me').then(({ signedIn, configured }) => {
    show(signedIn);
    if (signedIn) refresh();
    else if (!configured) $('loginMessage').textContent = 'Set ADMIN_PASSWORD in the .env file, then restart the server.';
  }).catch((error) => {
    show(false);
    $('loginMessage').textContent = error.message;
  });
})();

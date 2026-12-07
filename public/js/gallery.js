/* Saved photos, kept in this browser only (IndexedDB). */
(() => {
  const $ = (id) => document.getElementById(id);

  const open = () => new Promise((resolve, reject) => {
    const request = indexedDB.open('dce-memo', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('memories', { keyPath: 'id', autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  const run = async (mode, action) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('memories', mode);
      const request = action(transaction.objectStore('memories'));
      transaction.oncomplete = () => { db.close(); resolve(request.result); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    });
  };

  let urls = [];
  const release = () => { urls.forEach(URL.revokeObjectURL); urls = []; };

  async function show() {
    const items = await run('readonly', (store) => store.getAll());
    release();
    $('galleryEmpty').hidden = items.length > 0;
    $('galleryClear').hidden = items.length === 0;
    $('galleryList').replaceChildren(...items.reverse().map((item) => {
      const url = URL.createObjectURL(item.blob);
      urls.push(url);
      const figure = document.createElement('figure');
      const image = new Image();
      image.src = url;
      image.alt = `Saved on ${new Date(item.created).toLocaleString()}`;
      const download = document.createElement('a');
      download.href = url;
      download.download = `dce-memo-${item.id}.png`;
      download.className = 'icon-btn';
      download.setAttribute('aria-label', 'Download');
      download.innerHTML = window.icon('download');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'icon-btn';
      remove.setAttribute('aria-label', 'Delete');
      remove.innerHTML = window.icon('trash');
      remove.onclick = async () => {
        if (!confirm('Delete this photo from the gallery?')) return;
        await run('readwrite', (store) => store.delete(item.id));
        show();
      };
      figure.append(image, download, remove);
      return figure;
    }));
    if (!$('gallery').open) $('gallery').showModal();
  }

  const fail = () => alert('The gallery is not available in this browser mode. Use Download instead.');

  $('openGallery').onclick = () => show().catch(fail);
  $('galleryClose').onclick = () => $('gallery').close();
  $('gallery').onclose = release;
  $('galleryClear').onclick = async () => {
    if (!confirm('Delete every photo in the gallery? This cannot be undone.')) return;
    await run('readwrite', (store) => store.clear());
    show();
  };

  window.Gallery = {
    recent: async (count) => (await run('readonly', (store) => store.getAll())).slice(-count).reverse(),
    add: (blob) => run('readwrite', (store) => store.add({ blob, created: Date.now() })),
  };
})();

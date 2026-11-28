(function () {
  'use strict';

  const T = window.NoticeTemplate;

  const PX_PER_MM = 96 / 25.4;
  const PAPER_W = 210 * PX_PER_MM;
  const PAPER_H = 297 * PX_PER_MM;
  const OUT_W = 2480;
  const OUT_H = 3508;

  const OVERFLOW_MSG =
    'নোটিশের লেখা A4 পাতায় ধরছে না। লেখা কমান বা ফন্ট সাইজ কমান। (ন্যূনতম ফন্ট: 13px)';
  const ASSET_MSG =
    'ছবি ফাইল পাওয়া যায়নি। assets/ ফোল্ডারে omkar_logo.png, omkar_signature.png, omkar_seal.png রাখুন';

  const SAMPLE = {
    memoNo: 'OC-32-94-NTC-12',
    date: '১২-১১-২০২৬',
    body: [
      'এতদ্বারা ঔঁ-কার ক্লাবের সকল সদস্য ও সংশ্লিষ্ট ব্যক্তিবর্গের অবগতির জন্য জানানো যাচ্ছে যে,',
      'আগামী শুক্রবার অনুষ্ঠিতব্য রোড শো এর জন্য ক্লাবের সকল সদস্যের জন্য ২০০/- (দুইশত) টাকা করে চাঁদা নির্ধারণ করা হয়েছে। উক্ত চাঁদার টাকা আগামী ১২-১১-২০২৬ তারিখ দুপুর ১:৩০ এর মধ্যে সকল সদস্যকে দেওয়ার জন্য অনুরোধ করা যাচ্ছে।',
      'এছাড়াও, আগামীকাল একটি গুরুত্বপূর্ণ মিটিং হবে। উক্ত মিটিং এ সকল সদস্যের যথাসময়ে উপস্থিতি একান্তভাবে কাম্য।',
      'মিটিং এর সময়: দুপুর ০১:৩০'
    ].join('\n\n')
  };

  const $ = id => document.getElementById(id);
  const ui = {
    memo: $('memoNo'),
    date: $('date'),
    body: $('body'),
    size: $('fontSize'),
    sizeOut: $('fontSizeOut'),
    status: $('status'),
    stage: $('stage'),
    btnDownload: $('btnDownload'),
    btnPrint: $('btnPrint'),
    overlay: $('overlay'),
    host: $('export-host')
  };

  let lastOverflow = false;
  let lastMissing = [];
  let renderId = 0;
  let debounceTimer = null;

    const EMBEDDED = new URLSearchParams(location.search).get('embedded') === '1';

  let pendingExport = false;

  function sendToParent(type, payload = {}) {
    if (!EMBEDDED || window.parent === window) return;

    window.parent.postMessage({
      source: 'omkar-notice-generator',
      type,
      ...payload
    }, location.origin);
  }

  function receiveParentMessage(event) {
    if (event.origin !== location.origin || event.source !== window.parent) return;

    const message = event.data;
    if (!message || message.source !== 'omkar-admin-dashboard') return;

    if (message.type === 'LOAD_NOTICE') {
      ui.memo.value = message.memoNo || '';
      ui.date.value = message.date || '';
      ui.body.value = message.body || '';
      scheduleRender();
    }

    if (message.type === 'EXPORT_NOTICE') {
      if (!pendingExport) {
        pendingExport = true;
        exportJPG();
      }
    }
  }

  function readData() {
    return {
      memoNo: ui.memo.value.trim(),
      date: ui.date.value.trim(),
      body: ui.body.value,
      base: parseFloat(ui.size.value)
    };
  }

  function setStatus(msg, kind) {
    ui.status.textContent = msg;
    ui.status.className = 'status ' + (kind || 'ok');
  }

  function refreshStatus() {
    if (lastMissing.length) setStatus(ASSET_MSG, 'err');
    else if (lastOverflow) setStatus(OVERFLOW_MSG, 'warn');
    else setStatus('প্রস্তুত · A4 প্রতিকৃতি · 210 × 297 mm', 'ok');
  }

  function mount(container, data) {
    const paper = T.build(data);
    container.appendChild(paper);
    const result = T.fit(paper, data.base);
    return { paper, size: result.size, overflow: result.overflow };
  }

  // Resolves to the list of image sources that failed to load.
  function checkAssets(paper) {
    const imgs = Array.from(paper.querySelectorAll('img'));
    return Promise.all(imgs.map(image => new Promise(resolve => {
      const ok = () => resolve(null);
      const bad = () => resolve(image.getAttribute('src'));
      if (image.complete) {
        (image.naturalWidth > 0 ? ok : bad)();
      } else {
        image.addEventListener('load', ok, { once: true });
        image.addEventListener('error', bad, { once: true });
      }
    }))).then(list => list.filter(Boolean));
  }

  function renderPreview() {
    const id = ++renderId;
    const data = readData();

    ui.stage.innerHTML = '';
    const frame = document.createElement('div');
    frame.className = 'frame';
    ui.stage.appendChild(frame);

    const { paper, size, overflow } = mount(frame, data);

    // Scale the preview to fit the stage. Export never uses this scale.
    const avail = Math.max(200, ui.stage.clientWidth - 48);
    const s = Math.min(1, avail / PAPER_W);
    paper.style.transform = `scale(${s})`;
    frame.style.width = PAPER_W * s + 'px';
    frame.style.height = PAPER_H * s + 'px';

    ui.sizeOut.textContent = `${size}px` + (size < data.base ? ' (স্বয়ংক্রিয়ভাবে ছোট)' : '');
    lastOverflow = overflow;

    checkAssets(paper).then(missing => {
      if (id !== renderId) return;
      lastMissing = missing.map(src => src.split('/').pop());
      refreshStatus();
    });

    refreshStatus();
  }

  function scheduleRender() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(renderPreview, 120);
  }

  function download(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  async function exportJPG() {
    const data = readData();
    ui.overlay.hidden = false;
    ui.host.innerHTML = '';
    ui.btnDownload.disabled = true;

    try {
      await document.fonts.ready;

      const { paper, overflow } = mount(ui.host, data);
      if (overflow) throw new Error(OVERFLOW_MSG);

      const missing = await checkAssets(paper);
      if (missing.length) throw new Error(ASSET_MSG);

      // Capture at the browser's own text rendering so Bengali conjuncts
      // and vowel signs are positioned correctly.
      const pixelRatio = OUT_W / paper.offsetWidth;
      const captured = await htmlToImage.toCanvas(paper, {
        pixelRatio,
        backgroundColor: '#ffffff',
        cacheBust: false
      });

      // Normalise to the exact 300 DPI A4 target.
      const out = document.createElement('canvas');
      out.width = OUT_W;
      out.height = OUT_H;
      const ctx = out.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, OUT_W, OUT_H);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(captured, 0, 0, OUT_W, OUT_H);

      const blob = await new Promise((resolve, reject) =>
        out.toBlob(b => (b ? resolve(b) : reject(new Error('JPG তৈরি ব্যর্থ হয়েছে'))), 'image/jpeg', 0.95)
      );

      const safe = (data.memoNo || 'notice').replace(/[^\w-]+/g, '_');

      if (EMBEDDED) {
        sendToParent('NOTICE_JPG_READY', {
          blob,
          filename: `omkar-notice-${safe}.jpg`,
          memoNo: data.memoNo
        });

        setStatus('JPG তৈরি সম্পন্ন। Dashboard-এ পাঠানো হয়েছে।', 'ok');
      } else {
        download(blob, `omkar-notice-${safe}.jpg`);
        setStatus(`JPG ডাউনলোড সম্পন্ন (${OUT_W} × ${OUT_H} px, 300 DPI)`, 'ok');
      }
    } catch (err) {
      setStatus(err.message || 'রপ্তানি ব্যর্থ হয়েছে', 'err');
       } finally {
      ui.host.innerHTML = '';
      ui.overlay.hidden = true;
      ui.btnDownload.disabled = false;
      pendingExport = false;
    }
  }

  function bindEvents() {
    [ui.memo, ui.date, ui.body].forEach(el => el.addEventListener('input', scheduleRender));
    ui.size.addEventListener('input', () => {
      ui.sizeOut.textContent = ui.size.value + 'px';
      scheduleRender();
    });
        ui.btnDownload.addEventListener('click', () => {
      if (EMBEDDED) {
        sendToParent('NOTICE_EXPORT_REQUESTED');
      } else {
        exportJPG();
      }
    });

    window.addEventListener('message', receiveParentMessage);
    ui.btnPrint.addEventListener('click', () => {
      renderPreview();
      window.print();
    });
    window.addEventListener('resize', scheduleRender);
  }

  function init() {
    ui.memo.value = SAMPLE.memoNo;
    ui.date.value = SAMPLE.date;
    ui.body.value = SAMPLE.body;
    ui.size.value = 17;
    ui.sizeOut.textContent = '17px';
    bindEvents();

    // Load both weights before the first measurement so layout is stable.
    Promise.all([
      document.fonts.load('400 17px "Noto Serif Bengali"'),
      document.fonts.load('700 17px "Noto Serif Bengali"')
    ]).catch(() => {}).then(() => document.fonts.ready).then(renderPreview);
  }

  init();
})();

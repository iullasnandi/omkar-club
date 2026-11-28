
/* A4 notice template. Contains no editing controls. */
(function () {
  'use strict';

  const ASSETS = {
    logo: 'assets/omkar_logo.png',
    signature: 'assets/omkar_signature.png',
    seal: 'assets/omkar_seal.png'
  };

  const MIN_FONT_PX = 13;

  function h(tag, cls, kids) {
    const node = document.createElement(tag);

    if (cls) node.className = cls;

    (kids || []).forEach(k => node.append(k));

    return node;
  }

  function img(src, cls, alt) {
    const i = document.createElement('img');

    i.src = src;
    i.alt = alt || '';
    i.className = cls;

    return i;
  }

  // Blank line = new paragraph.
  // Single newlines are kept as line breaks.
  function splitParagraphs(text) {
    return String(text || '')
      .replace(/\r\n?/g, '\n')
      .split(/\n\s*\n/)
      .map(p => p.replace(/^\s+|\s+$/g, ''))
      .filter(Boolean);
  }

  function build(data) {

    // Notice header
    const header = h('header', 'hdr', [
      img(ASSETS.logo, 'hdr-logo', 'ঔঁ-কার ক্লাব লোগো'),

      h('div', 'hdr-text', [
        h('div', 'hdr-line hdr-tagline', [
          'ধর্মীয় ও সাংস্কৃতিক কার্যক্রমে নিবেদিত'
        ]),

        h('div', 'hdr-line hdr-office', [
          'প্রশাসনিক কার্যালয়'
        ]),

        h('div', 'hdr-line hdr-club', [
          'ঔঁ-কার ক্লাব, শেরপুর জেলা'
        ]),

        h('div', 'hdr-line hdr-est', [
          'স্থাপিত : ২০০৩'
        ]),

        h('div', 'hdr-line hdr-contact', [
          'Website: https://omkar-club.vercel.app'
        ]),

        h('div', 'hdr-line hdr-contact', [
          'Email: omkarclub2k23@gmail.com'
        ])
      ]),

      h('div')
    ]);

    // Memo number and date
    const meta = h('div', 'meta', [
      h('span', null, [
        'স্মারক নং: ' + (data.memoNo || '')
      ]),

      h('span', null, [
        'তারিখ: ' + (data.date || '')
      ])
    ]);

    // Notice title
    const title = h('div', 'title', [
      h('h1', null, ['নোটিশ'])
    ]);

    // Notice body
    const body = h('div', 'notice-body');

    splitParagraphs(data.body).forEach(text => {
      body.append(h('p', null, [text]));
    });

    // Signature image
    const signature = img(
      ASSETS.signature,
      'sig',
      'উল্লাস নন্দীর স্বাক্ষর'
    );

    // Signature area
    const signArt = h('div', 'sign-art', [
      signature
    ]);

    // Horizontal line below signature
    const signatureLine = h('div');

    signatureLine.style.width = '55mm';
    signatureLine.style.borderTop = '1px solid #222';
    signatureLine.style.margin = '1mm auto 2mm';

    // Name and designation
    const signName = h('div', 'sign-name', [
      h('div', 'name', [
        'উল্লাস নন্দী'
      ]),

      h('div', null, [
        'প্রচার সম্পাদক'
      ]),

      h('div', null, [
        'ঔঁ-কার ক্লাব, শেরপুর জেলা '
      ])
    ]);

    // Club seal below the club name
    const seal = img(
      ASSETS.seal,
      'seal',
      'ঔঁ-কার ক্লাবের সিল'
    );

    seal.style.display = 'block';
    seal.style.height = '22mm';
    seal.style.width = 'auto';
    seal.style.maxWidth = '34mm';
    seal.style.margin = '2mm auto 0';
    seal.style.objectFit = 'contain';

    // Complete signature block
    const sign = h('div', 'sign', [
      signArt,
      signatureLine,
      signName,
      seal
    ]);

    // Footer
    const footer = h('footer', 'ftr');

    return h('div', 'paper', [
      header,
      meta,
      title,
      body,
      sign,
      footer
    ]);
  }

  // Check whether notice body overflows
  const overflows = el =>
    el.scrollHeight > el.clientHeight + 1;

  // Automatically fit notice text
  function fit(paper, basePx) {
    const body = paper.querySelector('.notice-body');

    let size = basePx;

    body.style.fontSize = size + 'px';

    while (overflows(body) && size > MIN_FONT_PX) {
      size = Math.max(
        MIN_FONT_PX,
        size - 0.5
      );

      body.style.fontSize = size + 'px';
    }

    return {
      size,
      overflow: overflows(body)
    };
  }

  window.NoticeTemplate = {
    build,
    fit,
    splitParagraphs,
    ASSETS,
    MIN_FONT_PX
  };

})();

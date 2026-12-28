// ミツバチの絵。段階(1〜5)ごとの体のふくらみ・羽・表情を数値で持ち、SVG を組み立てる。
(function () {
  'use strict';

  const STAGES = {
    5: { name: '元気いっぱい', line: 'まるまるふくらんで、羽音も絶好調。' },
    4: { name: 'ごきげん', line: 'いい調子で飛んでいます。' },
    3: { name: 'ちょっとおつかれ', line: '高く飛べなくなってきました。' },
    2: { name: 'しょんぼり', line: '体がしぼんで、羽が下がっています。' },
    1: { name: 'しぼしぼ', line: 'ぺたんこです。手をつけてくれるのを待っています。' },
  };

  // mid: 体の中心の高さ / top, bottom: 上下のふくらみ / dent: 背中のへこみ / wing: 羽の角度
  const SHAPE = {
    5: { mid: 104, top: 50, bottom: 46, dent: 0, wing: 0, wingSize: 1, body: '#ffc62e', stripe: '#1d3a5c', tilt: -5 },
    4: { mid: 108, top: 43, bottom: 41, dent: 0, wing: 6, wingSize: 0.95, body: '#ffcb45', stripe: '#1d3a5c', tilt: 0 },
    3: { mid: 118, top: 35, bottom: 34, dent: 3, wing: 28, wingSize: 0.88, body: '#f5cb62', stripe: '#33506e', tilt: 2 },
    2: { mid: 132, top: 27, bottom: 25, dent: 11, wing: 58, wingSize: 0.8, body: '#e6c983', stripe: '#546a80', tilt: 4 },
    1: { mid: 146, top: 18, bottom: 15, dent: 13, wing: 84, wingSize: 0.72, body: '#d8c79f', stripe: '#75838f', tilt: 0 },
  };

  function face(level, m) {
    const ink = 'fill="none" stroke="#1d2f45" stroke-width="4" stroke-linecap="round"';
    const eye = (x, r) =>
      `<circle cx="${x}" cy="${m - 6}" r="${r}" fill="#1d2f45"/><circle cx="${x - 2}" cy="${m - 9}" r="${r * 0.35}" fill="#fff"/>`;
    const cheeks = (o) =>
      `<ellipse cx="55" cy="${m + 8}" rx="7" ry="4.5" fill="#ff8a5c" opacity="${o}"/><ellipse cx="101" cy="${m + 8}" rx="7" ry="4.5" fill="#ff8a5c" opacity="${o}"/>`;
    switch (level) {
      case 5:
        return `${eye(64, 7)}${eye(92, 7)}${cheeks(0.75)}<path d="M69 ${m + 6}Q78 ${m + 25} 87 ${m + 6}Z" fill="#8c2f1b" stroke="#1d2f45" stroke-width="3" stroke-linejoin="round"/>`;
      case 4:
        return `${eye(64, 6.5)}${eye(92, 6.5)}${cheeks(0.55)}<path d="M70 ${m + 7}Q78 ${m + 16} 86 ${m + 7}" ${ink}/>`;
      case 3:
        return `${eye(64, 6)}${eye(92, 6)}<path d="M56 ${m - 14}L69 ${m - 17}M100 ${m - 14}L87 ${m - 17}" ${ink}/><path d="M112 ${m - 25}q-7 10 0 12q7 -2 0 -12Z" fill="#8cc4f5"/><path d="M72 ${m + 10}H85" ${ink}/>`;
      case 2:
        return `${eye(65, 5)}${eye(91, 5)}<path d="M57 ${m - 12}L68 ${m - 16}M99 ${m - 12}L88 ${m - 16}" ${ink}/><path d="M71 ${m + 11}Q78 ${m + 4} 85 ${m + 11}" ${ink}/>`;
      default:
        return `<path d="M58 ${m - 4}Q64 ${m + 1} 70 ${m - 4}M86 ${m - 4}Q92 ${m + 1} 98 ${m - 4}" ${ink}/><path d="M73 ${m + 8}q3 -4 6 0t6 0" ${ink}/>`;
    }
  }

  let serial = 0;

  function svg(level) {
    const s = SHAPE[level];
    const m = s.mid;
    const id = `bee${++serial}`;
    const b = m + s.bottom * 1.33;
    const back = m - s.top + s.dent; // 背中の中央。へこむほど下がる
    const y = m - s.top;
    const body = `M38 ${m}C38 ${m - s.top * 0.6} 56 ${y} 80 ${y}C98 ${y} 100 ${back} 112 ${back}C124 ${back} 126 ${y} 138 ${y}C160 ${y} 174 ${m - s.top * 0.5} 174 ${m}C174 ${b} 38 ${b} 38 ${m}Z`;
    const wingY = back + 6;
    const wing = (x, rot, o) =>
      `<g transform="translate(${x} ${wingY}) rotate(${rot}) scale(${s.wingSize})"><g class="bee-wing"><path d="M0 0C-26 -20 -24 -62 4 -66C32 -62 28 -20 0 0Z" fill="#e3f1ff" fill-opacity="${o}" stroke="#9cc3ea" stroke-width="3"/></g></g>`;
    const droop = (5 - level) * 7;
    const headTop = m - s.top * 0.95;
    const antenna = (x, dir) => {
      const tx = x + dir * (12 + droop * 0.35);
      const ty = headTop - 26 + droop * 1.05;
      return `<path d="M${x} ${headTop + 4}Q${x + dir * 2} ${headTop - 22 + droop * 0.4} ${tx} ${ty}" fill="none" stroke="${s.stripe}" stroke-width="4" stroke-linecap="round"/><circle cx="${tx}" cy="${ty}" r="5.5" fill="${s.stripe}"/>`;
    };
    const wrinkles = level <= 2
      ? `<path d="M104 ${back + 13}q8 5 16 0M44 ${m + 4}q5 4 4 9M166 ${m - 5}q-6 3 -6 9" fill="none" stroke="#a48d57" stroke-width="2.5" stroke-linecap="round"/>`
      : '';
    const stripes = [118, 145].map((x) =>
      `<path d="M${x} ${m - 80}Q${x + 13} ${m} ${x} ${m + 80}" fill="none" stroke="${s.stripe}" stroke-width="14"/>`).join('');

    return `<svg class="bee bee-${level}" viewBox="0 0 210 180" aria-hidden="true" focusable="false">
      <defs><clipPath id="${id}"><path d="${body}"/></clipPath></defs>
      <ellipse class="bee-shadow" cx="106" cy="170" rx="${34 + (5 - level) * 8}" ry="5" fill="#0a1d33" opacity=".28"/>
      <g class="bee-fly"><g transform="rotate(${s.tilt} 106 ${m})">
        ${wing(124, 34 + s.wing, 0.7)}
        <path d="M168 ${m - 7}L190 ${m + 2}L168 ${m + 8}Z" fill="${s.stripe}" stroke="${s.stripe}" stroke-width="4" stroke-linejoin="round"/>
        <path d="${body}" fill="${s.body}"/>
        <g clip-path="url(#${id})">${stripes}<path d="M30 ${b}Q106 ${m + s.bottom * 0.55} 180 ${b}V200H30Z" fill="#b36b00" opacity=".14"/></g>
        ${wrinkles}${antenna(66, -1)}${antenna(90, 1)}
        ${wing(108, 4 + s.wing, 0.9)}
        ${face(level, m)}
      </g></g>
    </svg>`;
  }

  globalThis.Bee = { STAGES, svg };
})();

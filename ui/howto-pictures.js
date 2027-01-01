// Moving diagrams for the guides. Wind always comes from the top of the picture.
const P = {
  // heading, boom angle and jib angle from the centreline (negative = left side), position. Drawn for wind on the right at the start.
  tack: [
    [-48, -14, -14, 52, 56],
    [-26, -9, -12, 24, 22],
    [0, 0, 4, 10, -2],
    [34, 10, 8, 16, -28],
    [48, 14, 14, 50, -54],
  ],
  gybe: [
    [205, -72, -50, 46, -46],
    [190, -74, -46, 22, -14],
    [187, -4, -30, 14, 6],
    [168, 40, 20, 14, 30],
    [155, 72, 50, 36, 56],
  ],
};
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t),
  R = Math.PI / 180;
function turning(move, i, t, flip) {
  const A = P[move],
    [h, boom, jib, x, y] = lerp(A[Math.max(0, i - 1)], A[i], t),
    k = flip ? -1 : 1,
    hot = 'var(--hot)';
  const arm = (x0, y0, a, len) => [x0 + Math.sin(a * R * k) * len, y0 + Math.cos(a * R * k) * len];
  const [bx, by] = arm(0, -6, boom, 27),
    [jx, jy] = arm(0, -29, jib, 21),
    bulge = (a) => (Math.abs(a) < 6 ? 0 : Math.sign(a) * 7 * k);
  const path = A.map((p) => `${p[3] * k},${p[4]}`).join(' ');
  return `<g stroke="var(--soft)" fill="none" stroke-width="2.5" opacity=".8">${[-62, 0, 62].map((q) => `<path d="M${q}-98v20m-6-8 6 8 6-8"/>`).join('')}</g><text x="0" y="-64" text-anchor="middle">wind</text>
  <polyline points="${path}" fill="none" stroke="var(--soft)" stroke-width="2" stroke-dasharray="3 6"/>
  <g transform="translate(${x * k} ${y}) rotate(${h * k})"><path d="M0-32Q17-6 10 28H-10Q-17-6 0-32Z" fill="var(--ink)" stroke="var(--bg)" stroke-width="2"/>
  <path d="M0-6Q${bx / 2 + bulge(boom)} ${(by - 6) / 2} ${bx} ${by}" stroke="${hot}" stroke-width="4.5" fill="none" stroke-linecap="round"/><path d="M0-29Q${jx / 2 + bulge(jib)} ${(jy - 29) / 2} ${jx} ${jy}" stroke="var(--bg)" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="0" cy="-6" r="3" fill="var(--bg)"/></g>
  <text x="0" y="110" text-anchor="middle">boom and mainsail in colour</text>`;
}
// Side view: sail height, slack, front corner made, back corner made
const S = [
  [1, 0, 0, 0],
  [1, 1, 0, 0],
  [0.74, 1, 0.5, 0.35],
  [0.76, 0.7, 1, 0.45],
  [0.76, 0.45, 1, 1],
  [0.76, 0, 1, 1],
];
const MARK = [
  null,
  [18, 70, 'vang and sheet loose'],
  [-44, -52, 'halyard down'],
  [-44, 50, 'front corner on'],
  [56, 50, 'back corner in'],
  [18, 70, 'trim back in'],
];
function reefing(i, t) {
  const [h, sl, front, back] = lerp(S[Math.max(0, i - 1)], S[i], t),
    base = 50,
    top = base - 136 * h,
    full = base - 136,
    lift = (1 - back) * (i >= 2 ? 14 : 0),
    loose = 1 - h;
  const waves = `M-44 ${top}Q${12 + sl * 12} ${(top + base) / 2 - 24} ${34 - sl * 6} ${(top + base) / 2 + 10}T58 ${base - lift}L-44 ${base - (i >= 2 ? (1 - front) * 8 : 0)}Z`;
  const ring = base - 136 * 0.25 + 136 * (1 - h),
    m = MARK[i];
  return `<path d="M-48 92V${full - 8}" stroke="var(--ink)" stroke-width="5"/><path d="M-70 92H78L66 108H-58Z" fill="var(--ink)"/><path d="M-48 ${base + 3}H64" stroke="var(--ink)" stroke-width="5" stroke-linecap="round"/>
  <path d="M-46 ${full}L60 ${base}" stroke="var(--soft)" stroke-dasharray="3 6" stroke-width="1.5" fill="none"/>
  <path d="${waves}" fill="var(--hot)" fill-opacity=".28" stroke="var(--hot)" stroke-width="2.5" stroke-linejoin="round"/>
  ${i < 2 ? `<path d="M-44 ${ring}H34" stroke="var(--hot)" stroke-width="1.5" stroke-dasharray="4 5"/><text x="-38" y="${ring - 5}" class="s">reef line here</text>` : `<path d="M-42 ${base + 7}Q8 ${base + 10 + loose * 34} 58 ${base + 7}" fill="var(--hot)" fill-opacity=".55" stroke="var(--hot)"/>`}
  <path d="M18 ${base + 3}V92" stroke="var(--ink)" stroke-width="2" ${sl > 0.3 ? 'stroke-dasharray="3 4"' : ''}/>
  ${m ? `<circle cx="${m[0]}" cy="${m[1]}" r="11" fill="none" stroke="var(--ink)" stroke-width="3"/><text x="108" y="-86" text-anchor="end">${m[2]}</text>` : ''}`;
}
export const picture = (move, i, t, flip) => (move === 'reef' ? reefing(i, t) : turning(move, i, t, flip));

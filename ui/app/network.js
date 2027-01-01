// Talking to the local map server. Only available when started with `npm run map`.

export const served = /^(localhost|127\.0\.0\.1)$/.test(location.hostname),
  net = {
    wind: false,
    gps: false,
    note: '',
  };

export const isModel = (x) => /model$/.test(x ?? '');

export const ask = async (u) => {
  const r = await fetch(u),
    d = await r.json();
  if (!r.ok) throw new Error(d.error || 'Not available');
  return d;
};

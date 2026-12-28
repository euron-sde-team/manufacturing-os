// Shared input validation helpers. Services throw the `err()` shape
// (Error with .status and .code) that the HTTP layer serialises as
// { error, code } with the matching HTTP status.
export const err = (msg, status = 400, code = 'BAD_REQUEST') => Object.assign(new Error(msg), { status, code });

export const num = (v, what = 'value') => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw err(`${what} must be a number`);
  return n;
};

export const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

export const need = (v, field) => {
  if (v === undefined || v === null || v === '') throw err(`${field} is required`);
  return v;
};

export const numField = (v, field, { min, positive } = {}) => {
  const n = num(v, field);
  if (positive && !(n > 0)) throw err(`${field} must be positive`);
  if (min !== undefined && n < min) throw err(`${field} must be >= ${min}`);
  return n;
};

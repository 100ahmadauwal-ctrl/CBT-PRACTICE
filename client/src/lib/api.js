import axios from 'axios';

/**
 * Axios instance for the API. Auth uses httpOnly cookies, so credentials are always sent.
 * When the short-lived access token expires, one refresh request is made and the
 * original request is retried. Concurrent 401s share the same refresh.
 */
export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  timeout: 30000,
  headers: { 'X-Requested-With': 'XMLHttpRequest' },
});

let refreshPromise = null;
let onSessionEnded = () => {};

export function setSessionEndedHandler(fn) {
  onSessionEnded = fn;
}

const NO_REFRESH = ['/auth/login', '/auth/refresh', '/auth/logout'];

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const { config, response } = error;
    if (!response || !config) return Promise.reject(error);
    const isAuthCall = NO_REFRESH.some((p) => config.url?.startsWith(p));

    if (response.status === 401 && !config._retried && !isAuthCall) {
      config._retried = true;
      try {
        refreshPromise = refreshPromise || api.post('/auth/refresh').finally(() => {
          setTimeout(() => { refreshPromise = null; }, 0);
        });
        await refreshPromise;
        return api(config);
      } catch (refreshError) {
        const data = refreshError.response?.data || response.data;
        onSessionEnded(data?.message, data?.code);
        return Promise.reject(error);
      }
    }
    return Promise.reject(error);
  }
);

/** Plain-English message for any API error. */
export function errorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (!error) return fallback;
  if (error.code === 'ECONNABORTED') return 'The server is taking too long to answer. Check your internet connection and try again.';
  if (!error.response) {
    return navigator.onLine === false
      ? 'You are offline. Check your internet connection and try again.'
      : 'We could not reach the server. Please try again.';
  }
  return error.response.data?.message || fallback;
}

/** Field errors from a 400 response as { field: message }. */
export function fieldErrors(error) {
  const list = error?.response?.data?.errors || [];
  return list.reduce((acc, e) => {
    if (e.path && !acc[e.path]) acc[e.path] = e.message;
    return acc;
  }, {});
}

export const errorCode = (error) => error?.response?.data?.code;

/** Downloads a file from the API (cookies included) and saves it with the server's filename. */
export async function downloadFile(url, fallbackName = 'download') {
  const res = await api.get(url, { responseType: 'blob' });
  const disposition = res.headers['content-disposition'] || '';
  const match = disposition.match(/filename="?([^";]+)"?/);
  const name = match ? match[1] : fallbackName;
  const href = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** Opens a PDF from the API in a new tab (for printing result slips). */
export async function openPdf(url) {
  const win = window.open('', '_blank');
  const res = await api.get(url, { responseType: 'blob' });
  const href = URL.createObjectURL(res.data);
  if (win) win.location.href = href;
  else window.location.href = href;
}

/** Turns an object into a query string, skipping empty values. */
export function qs(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.set(k, v);
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
}

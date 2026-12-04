export default function getApiErrorMessage(error, fallback) {
  if (error.response?.status >= 500) {
    return 'SyncSpace is temporarily unavailable. Your local work is safe; try again shortly.';
  }
  if (error.response?.data?.message) {
    return error.response.data.message;
  }
  if (!error.response && error.code === 'ECONNABORTED') {
    return 'The request timed out. SyncSpace may be unavailable; your local work is safe.';
  }
  if (!error.response && error.code === 'ERR_NETWORK') {
    return 'Could not reach SyncSpace. Check your connection; locally saved work remains available.';
  }
  return fallback;
}

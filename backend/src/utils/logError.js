export default function logError(message, error) {
  if (process.env.NODE_ENV !== 'production') {
    console.error(message, error);
    return;
  }

  const metadata = {};
  if (typeof error?.name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name)) {
    metadata.name = error.name;
  }
  if (
    Number.isInteger(error?.code)
    || (typeof error?.code === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(error.code))
  ) {
    metadata.code = error.code;
  }
  console.error(message, metadata);
}

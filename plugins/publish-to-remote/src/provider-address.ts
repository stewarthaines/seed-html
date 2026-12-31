/**
 * The addresses a storage provider gives for signing in and storing files.
 * They must be https, or http on this computer for a server under development.
 */
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

function parseProviderAddress(value: unknown): URL | null {
  if (typeof value !== 'string') return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol === 'https:') return url;
  return url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname) ? url : null;
}

export function isProviderAddress(value: unknown): value is string {
  return parseProviderAddress(value) !== null;
}

/** The address, parsed. Throws a sentence to show when it can't be used. */
export function requireProviderAddress(value: unknown): URL {
  const url = parseProviderAddress(value);
  if (!url) throw new Error('The provider gave an address that is not https.');
  return url;
}

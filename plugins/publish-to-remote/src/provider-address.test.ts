import { describe, expect, it } from 'vitest';
import { isProviderAddress, requireProviderAddress } from './provider-address.js';

describe('a provider address', () => {
  it.each(['https://idp.example/auth', 'http://localhost:3000/auth', 'http://[::1]:3000/'])(
    'can be %s',
    (address) => {
      expect(isProviderAddress(address)).toBe(true);
      expect(requireProviderAddress(address).href).toBe(address);
    },
  );

  it.each(['http://idp.example/', 'mailto:a@b.example', 'data:text/html,x', 'blob:https://x/1', '/auth', null])(
    'can not be %s',
    (address) => {
      expect(isProviderAddress(address)).toBe(false);
      expect(() => requireProviderAddress(address)).toThrow(/https/);
    },
  );
});

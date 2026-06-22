import { describe, it, expect } from 'vitest';
import { stripSensitiveQuery } from './scrub.js';

describe('stripSensitiveQuery', () => {
  it('removes api_key while keeping other params', () => {
    expect(stripSensitiveQuery('/api/v1/lookup/8.8.8.8?api_key=supersecret&x=1')).toBe(
      '/api/v1/lookup/8.8.8.8?x=1'
    );
  });

  it('drops the query string entirely when only api_key is present', () => {
    expect(stripSensitiveQuery('/api/v1/lookup/8.8.8.8?api_key=supersecret')).toBe(
      '/api/v1/lookup/8.8.8.8'
    );
  });

  it('returns the url unchanged when there is no query string', () => {
    expect(stripSensitiveQuery('/api/v1/lookup/8.8.8.8')).toBe('/api/v1/lookup/8.8.8.8');
  });

  it('removes common secret param aliases', () => {
    expect(stripSensitiveQuery('/x?token=abc&apikey=def&key=ghi&keep=1')).toBe('/x?keep=1');
  });

  it('strips sensitive params case-insensitively', () => {
    expect(stripSensitiveQuery('/x?API_KEY=s&Token=t&keep=1')).toBe('/x?keep=1');
  });
});

import { describe, it, expect } from 'vitest';
import { extractIpsFromCsv } from '../csv-ip-extractor';

describe('extractIpsFromCsv', () => {
  it('should extract IPs from a plain text list (one per line)', () => {
    const content = '8.8.8.8\n1.1.1.1\n192.168.1.1';
    const result = extractIpsFromCsv(content, 'ips.txt');
    expect('ips' in result && result.ips).toEqual(['8.8.8.8', '1.1.1.1', '192.168.1.1']);
  });

  it('should auto-detect the IP column in a multi-column CSV', () => {
    const content = [
      'hostname,ip,status',
      'server1,10.0.0.1,active',
      'server2,10.0.0.2,active',
      'server3,10.0.0.3,down',
    ].join('\n');
    const result = extractIpsFromCsv(content, 'servers.csv');
    expect('ips' in result && result.ips).toEqual(['10.0.0.1', '10.0.0.2', '10.0.0.3']);
    expect('ipColumnIndex' in result && result.ipColumnIndex).toBe(1);
  });

  it('should handle TSV files', () => {
    const content = 'ip\tnote\n8.8.8.8\tGoogle DNS\n1.1.1.1\tCloudflare';
    const result = extractIpsFromCsv(content, 'data.tsv');
    expect('ips' in result && result.ips).toEqual(['8.8.8.8', '1.1.1.1']);
  });

  it('should skip header rows that contain no IPs', () => {
    const content = 'source_ip,dest_ip,bytes\n10.0.0.1,10.0.0.2,1024';
    const result = extractIpsFromCsv(content, 'flows.csv');
    // Should pick the column with the most IPs
    expect('ips' in result && result.ips.length).toBeGreaterThan(0);
  });

  it('should fall back to plaintext extraction when no column has enough IPs', () => {
    const content = 'random,data,here\nfoo,bar,baz\n8.8.8.8,text,more';
    const result = extractIpsFromCsv(content, 'mixed.csv');
    expect('ips' in result && result.ips).toContain('8.8.8.8');
  });

  it('should return error for empty file', () => {
    const result = extractIpsFromCsv('', 'empty.csv');
    expect('message' in result).toBe(true);
  });

  it('should handle IPv6 addresses', () => {
    const content = '2001:4860:4860::8888\n2001:4860:4860::8844';
    const result = extractIpsFromCsv(content, 'ipv6.txt');
    expect('ips' in result && result.ips.length).toBe(2);
  });

  it('should handle comma-separated IPs in a single line', () => {
    const content = '8.8.8.8, 1.1.1.1, 9.9.9.9';
    const result = extractIpsFromCsv(content, 'inline.txt');
    expect('ips' in result && result.ips).toEqual(['8.8.8.8', '1.1.1.1', '9.9.9.9']);
  });
});

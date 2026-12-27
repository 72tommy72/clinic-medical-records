import { escapeHtml, escapeRegex } from './escape.util';

describe('escapeHtml', () => {
  it('neutralises markup and attribute breakouts', () => {
    expect(escapeHtml(`<img src=x onerror="alert('1')">&`)).toBe(
      '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;',
    );
  });

  it('keeps non-Latin text as is', () => {
    expect(escapeHtml('أقراص مرتين يوميا')).toBe('أقراص مرتين يوميا');
  });

  it('renders null and undefined as empty strings', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
  });
});

describe('escapeRegex', () => {
  it('makes every RegExp metacharacter literal', () => {
    const input = '.*+?^${}()|[]\\';
    expect(new RegExp(`^${escapeRegex(input)}$`).test(input)).toBe(true);
    expect(new RegExp(escapeRegex('.*')).test('anything')).toBe(false);
  });
});

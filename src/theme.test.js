import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A custom property that points at another one is resolved where it is
// declared. Tokens built from a color the Pro theme remaps must therefore be
// declared on .pro-theme too, or Pro silently keeps the free color — which is
// exactly how the Take card stayed free-green in Pro (SPEC §13, box 12).
const css = readFileSync(new URL('./theme.css', import.meta.url), 'utf8');

function rules() {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css.replace(/\/\*[\s\S]*?\*\//g, '')))) {
    out.push({ selectors: m[1].split(',').map((s) => s.trim()), body: m[2] });
  }
  return out;
}

const remapped = [...css.replace(/\/\*[\s\S]*?\*\//g, '').match(/\.pro-theme\s*\{([^}]*)\}/)[1].matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);

describe('theme tokens', () => {
  it('the Pro theme remaps at least --forest', () => {
    expect(remapped).toContain('--forest');
  });

  it('every token built from a Pro-remapped color is also declared on .pro-theme', () => {
    const offenders = [];
    for (const { selectors, body } of rules()) {
      for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
        const usesRemapped = remapped.some((r) => new RegExp(`var\\(${r}\\)`).test(value));
        if (usesRemapped && !remapped.includes(name) && !selectors.includes('.pro-theme')) {
          offenders.push(`${name} (${selectors.join(', ')})`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

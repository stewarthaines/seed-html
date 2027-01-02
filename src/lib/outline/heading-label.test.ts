import { describe, it, expect } from 'vitest';
import { headingLabel } from './heading-label.js';

const label = (inner: string) =>
  headingLabel(
    new DOMParser().parseFromString(
      `<h1 xmlns="http://www.w3.org/1999/xhtml">${inner}</h1>`,
      'application/xml'
    ).documentElement
  );

describe('headingLabel', () => {
  it.each([
    ['1<br/>\nChapter One', '1: Chapter One'],
    ['I<br/><span class="heading-second">The Séance</span>', 'I: The Séance'],
    ['<em>XIV<br/></em>The Storm', 'XIV: The Storm'],
    ['Chapter 12<br/>The Storm', 'Chapter 12: The Storm'],
    ['٣<br/>العاصفة', '٣: العاصفة'],
    ['1<br/>The Storm<br/>at Sea', '1: The Storm at Sea'],
  ])('joins a number to its title with a colon: %s', (inner, expected) => {
    expect(label(inner)).toBe(expected);
  });

  it.each([
    ['A Long Title<br/>Cut in Two', 'A Long Title Cut in Two'],
    ['1.<br/>The Storm', '1. The Storm'],
    ['1:<br/>The Storm', '1: The Storm'],
    ['CIVIC<br/>Duty', 'CIVIC Duty'],
  ])('replaces any other break with a space: %s', (inner, expected) => {
    expect(label(inner)).toBe(expected);
  });

  it('leaves no joiner for a break with nothing on one side', () => {
    expect(label('1<br/>')).toBe('1');
    expect(label('<br/>The Storm')).toBe('The Storm');
    expect(label(' <br/> ')).toBe('');
  });

  it('keeps a heading without a break, and its no-break spaces', () => {
    expect(label('The\n  Storm\u00a0!')).toBe('The Storm\u00a0!');
  });

  it('leaves out the readings beside words', () => {
    expect(label('<ruby>紅蓮<rp>（</rp><rt>ヘルフレイム</rt><rp>）</rp></ruby>の章')).toBe(
      '紅蓮の章'
    );
  });
});

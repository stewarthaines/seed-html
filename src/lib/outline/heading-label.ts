/**
 * A heading as a one-line label for the contents, where a line break set for the
 * chapter page would otherwise split the entry in two.
 */

/** `1`, `IV`, or one word before either: `Chapter 1`, `Part IV`. Digits of any script. */
const NUMBER_LINE =
  /^(?:\S+ )?(?:\p{Nd}+|(?=[MDCLXVI])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3}))$/u;

/** The readings beside words, and the brackets round them for where they can't be shown. */
const READINGS = new Set(['rt', 'rp']);

/** The heading's text, cut at each `<br>`; other white space is as a browser shows it. */
function headingLines(heading: Element): string[] {
  const lines = [''];
  const walk = (node: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const { localName } = child as Element;
        if (localName === 'br') lines.push('');
        else if (!READINGS.has(localName)) walk(child);
      } else if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
        lines[lines.length - 1] += child.nodeValue ?? '';
      }
    }
  };
  walk(heading);
  // Not \s, which would also take the no-break spaces an author put there.
  return lines.map(line => line.replace(/[ \t\r\n\f]+/g, ' ').trim()).filter(Boolean);
}

/**
 * The heading's text on one line. A number on a line of its own is joined to the
 * title with a colon ("1: The Storm"); any other line break becomes a space.
 * Readings (`<rt>`) are left out, which would otherwise follow their words.
 */
export function headingLabel(heading: Element): string {
  const [first = '', ...rest] = headingLines(heading);
  if (rest.length === 0) return first;
  return `${first}${NUMBER_LINE.test(first) ? ':' : ''} ${rest.join(' ')}`;
}

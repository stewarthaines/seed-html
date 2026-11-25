<script module>
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import { expect } from 'storybook/test';
  import ChapterSearchResultsDemo from './ChapterSearchResultsDemo.svelte';

  const book = [
    {
      id: 'chapter01',
      text: '# The voyage\n\nThe Petrel left Greenock in the spring of 1852, bound for Port Phillip.\nAlexander kept a diary of the voyage.',
    },
    { id: 'chapter02', text: 'No ships here.' },
    {
      id: 'research',
      text: 'Passenger list: _Petrel_, arrived 1852.\nSee the PROV record for the Petrel.',
    },
  ];

  const { Story } = defineMeta({
    title: 'Components/Sidebar/ChapterSearchResults',
    component: ChapterSearchResultsDemo,
    parameters: { layout: 'centered' },
  });
</script>

<Story
  name="Grouped"
  args={{ chapters: book, query: 'petrel' }}
  play={async ({ canvas, userEvent }) => {
    const hits = await canvas.findAllByRole('button');
    await expect(hits).toHaveLength(3);
    hits[0].focus();
    await userEvent.keyboard('{ArrowDown}');
    await expect(hits[1]).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(hits[1]).toHaveAttribute('aria-current', 'true');
  }}
/>

<Story name="Cut short" args={{ chapters: book, query: 'e', limit: 5 }} />

<Story name="No matches" args={{ chapters: book, query: 'steamship' }} />

<Story
  name="Right-to-left book text"
  args={{
    chapters: [
      { id: 'chapter01', text: 'שלום עולם. זהו ספר קטן על שלום.' },
      { id: 'chapter02', text: 'مرحبا بالعالم' },
    ],
    query: 'שלום',
  }}
/>

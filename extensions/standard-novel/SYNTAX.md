# Standard Novel: the markup it reads

The examples are Djot. Everything here is ordinary Djot, so a book still reads properly without the extension.

## Chapter headings

A backslash at the end of the heading's first line breaks it. The second line is set smaller, under the first. Both lines stay in the heading, so the contents list shows both.

```
# I\
The Séance
```

## Front-matter pages

Give each page a chapter of its own. The class on its first block says what kind of page it is:

| Class | Page |
| --- | --- |
| `titlepage` | Title page |
| `halftitlepage` | Half title, the title alone just before the story starts |
| `dedication` | Dedication |
| `epigraph` | A quotation on a page of its own |
| `copyright-page` | Copyright page |

```
{.titlepage}
# The Title\
A Subtitle

Author Name
```

The class can go on a paragraph when the page has no heading:

```
{.dedication}
For someone
```

A page with no heading is listed in the contents by its chapter's title, so give it one.

An epigraph is usually more than one block, so it goes in a div:

```
::: epigraph
> The words quoted.

Who said them
:::
```

An epigraph for one chapter goes under that chapter's heading. Above the heading, it would be the first block, and the whole chapter would be marked as an epigraph page.

Only the first block counts, and a page with none of these classes is left as it is.

## Verse

Put the class above a quotation, and end each line but the last of a stanza with a backslash. An empty quoted line starts a new stanza.

```
{.verse}
> We seek him here, we seek him there,\
> Those Frenchies seek him everywhere.
>
> Is he in heaven?
```

## Removing it

Removing the extension leaves `Styles/standard-novel.css` in the book, and it still styles every chapter. Delete that file too, to go back to `page.css`.

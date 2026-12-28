# Milestone 1: read texts in Atlas

Approved by the user on 2026-12-28. No AI yet: this builds what the AI will read.

**Done when:** you read a whole book in Atlas, close it, and come back to the same place with your highlights intact.

## Screens

1. **Library:** your sources, with title, author, language and how far you have read. A button adds a file.
2. **Reader:** chapters on the left, the text in the center, and a panel on the right with the tabs Notes, Reading and Links. On a phone, the side panels open over the text.

In this milestone, Reading shows highlights and sections read. Notes and Links explain what is coming.

## From file to text

1. The original file goes to Cloud Storage, in a private bucket, and is never changed.
2. Atlas extracts the text into sections (chapters) and blocks (paragraphs, headings, quotes, footnotes).
3. The person checks title, author and language, then reads.

**When a shared book becomes private again,** the highlights of other people are hidden, and come back if it is shared again.

Files are untrusted: size limits, no scripts, and no HTML from the book reaches the page. Atlas draws the text from its own blocks.

## Data

| Table | Holds |
| --- | --- |
| `sources` | owner, title, author, language, format, original file, status, private or shared |
| `sections` | chapters in order, with their level and whether the author wrote them (a translator's preface is not) |
| `blocks` | paragraphs in order, with type, text, italics and bold, and printed page if known |
| `highlights` | person and passage |
| `section_reads` | person, section and when it was marked as read |
| `reading_positions` | person, source and the block where they stopped |

**The address of a passage:** first block and character, last block and character, plus a copy of the selected words. The copy lets Atlas detect an address that no longer matches. Blocks do not change after extraction: a better extraction creates a new version and moves the highlights by looking for those words.

**Where you stopped:** the paragraph at the top of the screen, saved while reading, because it does not depend on screen or letter size. Progress is shown as chapter and percentage.

**Printed pages:** each block keeps the printed page where it starts, when the file includes it, for citing. Without it, Atlas shows chapter and paragraph, and never invents a page.

## Order of work

1. ✅ Tables, privacy rules and tests with two users.
2. ✅ Plain text and EPUB: extraction, storage and upload.
3. ✅ Library and reader, with the interface in English.
4. ✅ Highlights, sections read and return to the same place.
5. ✅ PDF with selectable text. Measured on nine books printed as PDFs in two layouts: 97.1% of paragraphs come back exactly right (target: 95%). Without rebuilding, it was 26% on the one book tried.

Each step goes online when it works.

## Not in this milestone

AI, notes, links, sharing with only some people, scanned books, two-column pages, tables and italics in PDFs, offline reading and images inside books.

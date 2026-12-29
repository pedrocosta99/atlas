# Atlas: product summary

Decided with the user on 2026-12-28. The milestones are in `guide.md`; the words in bold are defined in [GLOSSARY.md](../GLOSSARY.md).

## What it is

Atlas is a study space where any **concept** leads you to every place it appears: in the authors you uploaded, in your own **notes** and in what you have already read.

**The moment it improves:** you are looking at one source and want to understand something better. Atlas shows what other authors say about it, and what you have written and read about it.

**Why it exists:** to learn AI engineering by building a tool its author uses every day. It is not a commercial product for now.

**First users:** about three invited people, studying philosophy, psychoanalysis and AI engineering.

## Example

You are reading Freud on repetition in *Beyond the Pleasure Principle*. You select the passage. Atlas suggests where Lacan returns to it in *Seminar XI*, how Kierkegaard and Deleuze use the word differently, and the note you wrote two months ago. You confirm the links that matter, and "repetition" becomes a concept you can open at any time.

## Principles

1. **The text comes first.** The main screen is the text, with tabs for Notes, Reading and Links. Calm and book-like: good typography, few buttons.
2. **Atlas suggests, the person decides.** A **suggestion** says briefly why it was made, and only becomes a **link** when accepted.
3. **Every claim leads to its source.** A citation opens the text at the exact place.
4. **The original is never replaced.** Atlas keeps the original file and the full text. Translations and summaries appear beside it, never instead of it.
5. **It is always clear who is speaking:** an author, you, the AI or a website.
6. **Private by default.** Each item can be shared with invited people. Sharing a text never shares the notes on it.

## First version

One complete path, for one person:

1. Upload a text and read it.
2. Select a **passage** and see related passages from other authors and from your notes.
3. Write a note linked to that passage.
4. Save the link as a concept, and open it later to see everywhere it appears.

**Alongside it:** the **Book Map**, the first AI feature, comes right after reading.

**Later, in this order:** chat with citations and **Explain It Back**, other **artifacts**, web search and sharing.

## How it behaves

- **Concept page:** what each author says, what you wrote and, if you added one, your own definition. A concept can have several names: *Trieb*, *drive*, *pulsion* and *pulsão* lead to the same place.
- **Book Map:** made for one chapter or the whole book: the main claim, the arguments behind it, the key concepts and the objections the author answers. Every point leads to its passage. The person edits it and keeps it as an artifact.
- **Explain It Back:** the person explains a concept in their own words, and Atlas shows what is right, missing or mixed up, with passages. It needs the paid tier, because it sends personal writing to the model.
- **Order of the next steps and rules for notes, evaluation, metrics and links:** [notes-and-links.md](notes-and-links.md).
- **Notes:** may start from a passage or be free. Either kind can link to several passages and concepts.
- **Reading record:** built from highlights, notes and sections marked as read, plus where you stopped. Time on the page does not count.
- **Languages:** interface and AI answers in English. Texts stay in their original language (Portuguese, French, German, English), and a search crosses languages. Notes can be in any language.
- **Web search:** only when asked, with results kept apart from the library. A useful page can be saved as a source.
- **Files:** EPUB, plain text and PDFs with selectable text. Scanned books come later.

## Limits to respect

- **Privacy:** on Gemini's free tier, Google may use what is sent to improve its products. No personal notes go to the model until Atlas moves to a paid tier, and then only if the person switches it on. Until then, notes are searched by words only, inside Atlas.
- **Copyright:** start with texts in the public domain where possible. Many translations are still protected. Share a file only with the right to do so.

## How we know it works

The user writes an answer key before the search is built: about 15 well-known passages, each with the passages Atlas should find. Every change to the search is measured against it. For the Book Map, a sample of points is checked by hand: does the linked passage really support the point? Accepted and rejected suggestions can extend it later.

# Syllogism-Builder

An Obsidian plugin for building arguments from premises and following them down to their foundations. Works on the phone and on the computer, in English and German.

- **Premise:** one statement with its certainty, kind of proof, sources and objections.
- **Syllogism:** two or more premises and the conclusion that follows. The conclusion is itself a premise and can carry the next argument.
- **Argument:** what proves a statement, what proves that, and so on.
- **To do:** everything that still needs a source, a rating, a reply or another look.

There are two screens. The **list** has your arguments, all statements and what is left to do. An **argument** always shows two things at once: a map, and a panel about the part of the map you tapped. On the computer the panel stands on the right, on the phone below, where you can pull it up and down. Tapping never leads away from the map, and everything can be read and changed in the panel.

The plugin does not judge whether an argument is valid. That is for you to decide and to note down.

## Trying it out

`demo-vault` is a vault with sample notes. Never develop in your real vault.

```
npm install
npm run build
npm run demo
```

Then open the folder `demo-vault` in Obsidian and allow community plugins. `npm run demo` writes the sample notes anew each time.

## Installing

Needs Obsidian 1.8.7 or newer. On the phone and on the computer:

1. Under Settings → Community plugins, install and switch on **BRAT**.
2. In BRAT, choose “Add beta plugin” and enter `grensingjulian/Syllogism-Builder`.
3. Switch on “Syllogism Builder” under Community plugins.

BRAT also brings the updates. Without BRAT: copy `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/grensingjulian/Syllogism-Builder/releases/latest) to `YourVault/.obsidian/plugins/syllogism-builder/`.

## The notes

Everything is kept in ordinary notes in the folder `Syllogism Builder` (can be changed in the settings), with the subfolders `Premises`, `Syllogisms` and `History`. Properties and headings are always English, the text can be in any language.

A premise:

```
---
type: premise
id: p-7f3k2a
version: 1
certainty: probable     # unrated, doubtful, possible, probable, strong, certain
proof: language-history # scripture, inference, language-history, principle, opinion
topics: [justification]
---

## Statement
## Terms
- term: definition
## Sources
- Rom 4:4-5
## Contradicts
- [[Another premise]]
## Objections
### Title
- Type: denies          (or distinguishes)
- Status: open          (or answered, conceded)
- Source:
- Objection:
- Reply:
## Notes
```

A syllogism has `inference: unchecked`, `valid` or `disputed` and lists `- Major: [[Premise]] (v1)`, `- Minor: …`, `- Premise: …` under `## Premises`. Its `syllogism` code block only shows the card. The content is what stands under the headings.

You can write these notes by hand. Sections may be missing, in another order, or joined by your own. The plugin only changes the section it is asked to change.

## Versions

A new wording or definition raises the version of a premise, other premises or another conclusion raise that of a syllogism. This happens once, when you leave the note. Every version is kept in `History` and never overwritten. Syllogisms that used an older version are marked “needs review”. Changes that arrive through sync are not given a number. They are listed under “To do”, and you decide.

## Privacy

No network access, no telemetry. Only an unfinished new argument and open edits are kept on the device, outside your notes.

## Development

`src/core` holds everything that works without Obsidian: reading, writing, graph, versions, checks, export. `src/vault` is the only place that writes to the vault. `src/ui` draws.

- `npm test` runs the tests of `src/core`.
- `OBSIDIAN=/path/to/obsidian node e2e/run.mjs` tests in the real app with a throwaway copy of the demo vault. Needs Playwright, and Xvfb without a screen. `e2e/speed.mjs` measures with 2,000 notes, `e2e/shots.mjs` takes pictures.

To publish a version, raise the number with `npm version 0.3.0 --no-git-tag-version` and enter the same number in `manifest.json` and `versions.json`. Once that is on `main`, GitHub builds, tests and publishes it. Without a new number, nothing is published.

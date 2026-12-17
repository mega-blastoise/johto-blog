import { parsePtcglLine } from "@johto-ai/decklist";
import type {
  Decklist,
  DecklistCard,
  DecklistSection,
  DecklistSectionKind,
} from "@prize-map/types";

export const DECK_SIZE = 60;

const decklistFence = /^```decklist[^\S\n]*\n([\s\S]*?)\n```[^\S\n]*$/gmu;
const sectionHeader = /^(pok[ée]mon|trainer|energy)\s*:\s*(\d+)$/iu;
const totalLine = /^total cards\s*:\s*(\d+)$/iu;

function sectionKind(label: string): DecklistSectionKind {
  const normalized = label.toLowerCase();
  if (normalized.startsWith("pok")) return "pokemon";
  return normalized === "trainer" ? "trainer" : "energy";
}

/**
 * One card line, read by the shared @johto-ai/decklist parser ("Name SET 123",
 * including digit-led codes such as 30C, or a name-only placeholder). This
 * module keeps only the article rules: sections, declared counts and 60 cards.
 */
function parseCard(line: string): DecklistCard | null {
  const card = parsePtcglLine(line);
  if (!card) return null;
  const { quantity: count, name, setCode, number } = card;
  return setCode && number
    ? { count, name, set: setCode, number }
    : { count, name };
}

/** Parses a PTCG Live export (or the same shape typed by hand) and checks it is a legal 60. */
export function parseDecklist(source: string): Decklist {
  const sections: DecklistSection[] = [];
  let current:
    | { kind: DecklistSectionKind; declared: number; cards: DecklistCard[] }
    | undefined;
  let declaredTotal: number | undefined;

  const closeSection = () => {
    if (!current) return;
    const counted = current.cards.reduce((sum, card) => sum + card.count, 0);
    if (counted !== current.declared) {
      throw new Error(
        `decklist ${current.kind} header says ${current.declared} but the cards add up to ${counted}`,
      );
    }
    sections.push({ kind: current.kind, count: counted, cards: current.cards });
    current = undefined;
  };

  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    const header = sectionHeader.exec(line);
    if (header) {
      closeSection();
      const kind = sectionKind(header[1] ?? "");
      if (sections.some((section) => section.kind === kind)) {
        throw new Error(`decklist has more than one ${kind} section`);
      }
      current = { kind, declared: Number(header[2]), cards: [] };
      continue;
    }

    const total = totalLine.exec(line);
    if (total) {
      closeSection();
      declaredTotal = Number(total[1]);
      continue;
    }

    const card = parseCard(line);
    if (!card) {
      throw new Error(`decklist line is not "<count> <card>": ${line}`);
    }
    if (!current) {
      throw new Error(
        `decklist card appears before a "Pokémon:", "Trainer:" or "Energy:" header: ${line}`,
      );
    }
    if (card.count < 1)
      throw new Error(`decklist card count must be at least 1: ${line}`);
    current.cards.push(card);
  }
  closeSection();

  const total = sections.reduce((sum, section) => sum + section.count, 0);
  if (declaredTotal !== undefined && declaredTotal !== total) {
    throw new Error(
      `decklist "Total Cards: ${declaredTotal}" does not match the ${total} cards listed`,
    );
  }
  if (total !== DECK_SIZE) {
    throw new Error(
      `decklist has ${total} cards; a deck must have exactly ${DECK_SIZE}`,
    );
  }

  return { sections, total, export: source.trim() };
}

/** Returns the bodies of every ```decklist fence in a Markdown document. */
export function findDecklistBlocks(markdown: string): string[] {
  return Array.from(
    markdown.matchAll(decklistFence),
    (match) => match[1] ?? "",
  );
}

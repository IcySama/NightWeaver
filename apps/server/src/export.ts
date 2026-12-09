import { normalizeCard, toV3Json, writeCardPng, writeZip, type CharacterBook, type CharacterCard, type ZipFile } from '@nightweaver/cards';
import { asc, eq, inArray } from 'drizzle-orm';
import sharp from 'sharp';
import type { AssetStore } from './assets.ts';
import { ChatTree } from './chat-tree.ts';
import type { Db } from './db/index.ts';
import { characterReactions, characters, chats, chatSummaries, messages, users, type Character, type Chat, type Message } from './db/schema.ts';

export interface ExportFile {
  filename: string;
  type: string;
  bytes: Buffer;
}

/** A name that is safe as a file name on every OS, keeping non-Latin letters. */
export function safeFileName(name: string, fallback = 'untitled'): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

/** Content-Disposition for a download, with an ASCII fallback for old clients. */
export function attachment(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/** Sends an export as a download. Never cached: it is private data. */
export function download(file: ExportFile): Response {
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      'content-type': file.type,
      'content-length': String(file.bytes.length),
      'content-disposition': attachment(file.filename),
      'cache-control': 'private, no-store',
    },
  });
}

/** Rebuilds a full card from the stored row, starting from the original card so unknown fields survive. */
export function cardFromRow(row: Character): CharacterCard {
  let base: CharacterCard | null = null;
  try {
    base = normalizeCard(row.rawCard).card;
  } catch {
    // Stored raw data is unreadable: fall back to the normalized columns alone.
  }
  return {
    groupOnlyGreetings: base?.groupOnlyGreetings ?? [],
    source: base?.source.length ? base.source : row.sourceUrl ? [row.sourceUrl] : [],
    creationDate: base?.creationDate ?? row.createdAt,
    modificationDate: base?.modificationDate ?? null,
    extensions: base?.extensions ?? {},
    name: row.name,
    nickname: row.nickname,
    description: row.description,
    personality: row.personality,
    scenario: row.scenario,
    firstMessage: row.firstMessage,
    alternateGreetings: row.alternateGreetings,
    exampleMessages: row.exampleMessages,
    systemPrompt: row.systemPrompt,
    postHistoryInstructions: row.postHistoryInstructions,
    creatorNotes: row.creatorNotes,
    creator: row.creator,
    characterVersion: row.characterVersion,
    tags: row.tags,
    characterBook: (row.characterBook as CharacterBook | null) ?? base?.characterBook ?? null,
  };
}

/**
 * The character as a card file other apps (SillyTavern, RisuAI, …) can import: a PNG with the
 * card embedded when there is a portrait, otherwise a V3 JSON card.
 */
export async function characterCardFile(assets: AssetStore, row: Character): Promise<ExportFile> {
  const card = cardFromRow(row);
  const base = safeFileName(row.name, 'character');
  const portrait = row.avatarHash ? await assets.read(row.avatarHash, 'original') : null;
  if (portrait) {
    const png = portrait.type === 'image/png' ? portrait.bytes : await sharp(portrait.bytes).png().toBuffer();
    return { filename: `${base}.png`, type: 'image/png', bytes: writeCardPng(png, card, row.rawCard) };
  }
  return { filename: `${base}.json`, type: 'application/json', bytes: Buffer.from(JSON.stringify(toV3Json(card, row.rawCard), null, 2)) };
}

const shown = (m: Message) => m.content.trim() !== '' && (m.status === 'complete' || m.status === 'cancelled');

/**
 * The conversation currently shown, in SillyTavern's chat format (JSON Lines): a header line,
 * then one line per message. Alternative replies become swipes, so they come along too.
 */
export function chatToJsonl(chat: Chat, tree: ChatTree, characterName: string, userName: string): string {
  const header = { user_name: userName, character_name: characterName, create_date: chat.createdAt.toISOString(), chat_metadata: {} };
  const lines = [JSON.stringify(header)];
  for (const m of tree.pathTo(chat.headMessageId)) {
    if (!shown(m)) continue;
    const isUser = m.role === 'user';
    const line: Record<string, unknown> = {
      name: isUser ? userName : characterName,
      is_user: isUser,
      is_system: false,
      send_date: m.createdAt.toISOString(),
      mes: m.content,
      extra: m.mood ? { nightweaver_mood: m.mood } : {},
    };
    if (!isUser) {
      const alternatives = tree.siblingIds(m).map((id) => tree.byId.get(id)!).filter(shown);
      if (alternatives.length > 1) {
        line.swipes = alternatives.map((a) => a.content);
        line.swipe_id = Math.max(0, alternatives.findIndex((a) => a.id === m.id));
      }
    }
    lines.push(JSON.stringify(line));
  }
  return `${lines.join('\n')}\n`;
}

/** The conversation currently shown, as readable Markdown. */
export function chatToMarkdown(chat: Chat, tree: ChatTree, characterName: string, userName: string): string {
  const out = [`# ${characterName}`, '', `Chat started ${chat.createdAt.toISOString().slice(0, 10)}. Exported from NightWeaver.`, ''];
  for (const m of tree.pathTo(chat.headMessageId)) {
    if (!shown(m)) continue;
    out.push(`### ${m.role === 'user' ? userName : characterName}`, '', m.content.trim(), '');
  }
  return out.join('\n');
}

export function chatFileBase(characterName: string, chat: Chat) {
  return `${safeFileName(characterName, 'chat')} - ${chat.createdAt.toISOString().slice(0, 10)}`;
}

/**
 * Everything one person has in NightWeaver, as a ZIP: their characters as card files, every chat
 * (readable and SillyTavern format), and a complete JSON copy including all branches and
 * summaries. Only ever built for the signed-in user, about themselves.
 */
export async function userArchive(db: Db, assets: AssetStore, userId: string): Promise<ExportFile> {
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  if (!user) throw new Error('user not found');
  const now = new Date();
  const files: ZipFile[] = [];
  const taken = new Set<string>();
  const unique = (path: string) => {
    const dot = path.lastIndexOf('.');
    let candidate = path;
    for (let i = 2; taken.has(candidate.toLowerCase()); i++) candidate = `${path.slice(0, dot)} (${i})${path.slice(dot)}`;
    taken.add(candidate.toLowerCase());
    return candidate;
  };

  const own = db.select().from(characters).where(eq(characters.ownerId, userId)).orderBy(asc(characters.createdAt)).all();
  const characterData = [];
  for (const row of own) {
    const file = await characterCardFile(assets, row);
    const path = unique(`characters/${file.filename}`);
    files.push({ name: path, data: file.bytes, store: file.type === 'image/png' });
    const { rawCard: _raw, ownerId: _owner, ...rest } = row;
    characterData.push({ ...rest, file: path });
  }

  const userChats = db.select().from(chats).where(eq(chats.userId, userId)).orderBy(asc(chats.createdAt)).all();
  const names = new Map(
    userChats.length
      ? db
          .select({ id: characters.id, name: characters.name })
          .from(characters)
          .where(inArray(characters.id, [...new Set(userChats.map((c) => c.characterId))]))
          .all()
          .map((r) => [r.id, r.name])
      : [],
  );
  const chatData = [];
  for (const chat of userChats) {
    const tree = ChatTree.load(db, chat.id);
    const characterName = names.get(chat.characterId) ?? 'Character';
    const base = chatFileBase(characterName, chat);
    files.push({ name: unique(`chats/${base}.md`), data: Buffer.from(chatToMarkdown(chat, tree, characterName, user.displayName)) });
    files.push({ name: unique(`chats/sillytavern/${base}.jsonl`), data: Buffer.from(chatToJsonl(chat, tree, characterName, user.displayName)) });
    const all = db.select().from(messages).where(eq(messages.chatId, chat.id)).orderBy(asc(messages.createdAt)).all();
    const summaries = db.select().from(chatSummaries).where(eq(chatSummaries.chatId, chat.id)).all();
    chatData.push({ ...chat, characterName, messages: all.map(({ chatId: _c, ...m }) => m), summaries: summaries.map(({ chatId: _c, ...s }) => s) });
  }

  const reactions = db
    .select({ characterId: characterReactions.characterId, kind: characterReactions.kind, createdAt: characterReactions.createdAt })
    .from(characterReactions)
    .where(eq(characterReactions.userId, userId))
    .all();

  const data = {
    format: 'nightweaver-export',
    version: 1,
    exportedAt: now.toISOString(),
    account: { username: user.username, displayName: user.displayName, role: user.role, createdAt: user.createdAt },
    characters: characterData,
    chats: chatData,
    reactions,
  };
  files.unshift(
    { name: 'README.txt', data: Buffer.from(README(user.displayName, now, own.length, userChats.length)) },
    { name: 'nightweaver-data.json', data: Buffer.from(JSON.stringify(data, null, 2)) },
  );
  const stamp = now.toISOString().slice(0, 10);
  return { filename: `NightWeaver - ${safeFileName(user.displayName, 'export')} - ${stamp}.zip`, type: 'application/zip', bytes: writeZip(files, now) };
}

const README = (name: string, at: Date, characterCount: number, chatCount: number) => `NightWeaver export for ${name}
Created ${at.toISOString()}

characters/              Your ${characterCount} character(s) as card files (PNG or JSON). Import them into
                         NightWeaver, SillyTavern, RisuAI or other apps that read character cards.
chats/                   Your ${chatCount} chat(s) as readable Markdown (the conversation as last shown).
chats/sillytavern/       The same chats in SillyTavern's format (.jsonl). Alternative replies are swipes.
nightweaver-data.json    Everything, including every branch, edit, regenerated reply and memory summary.

Characters other people shared with you are not included as cards, only your chats with them.
Passwords are never exported.
`;

import { deflateSync } from 'node:zlib';
import { encodeChunk } from '../src/png.ts';

/** Builds a valid 1x1 RGBA PNG with optional extra chunks inserted before IEND. */
export function makePng(extra: Buffer[] = []): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    encodeChunk('IHDR', ihdr),
    encodeChunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 128, 255]))),
    ...extra,
    encodeChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function tEXt(keyword: string, text: string): Buffer {
  return encodeChunk('tEXt', Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0]), Buffer.from(text, 'latin1')]));
}

export function zTXt(keyword: string, text: string): Buffer {
  return encodeChunk('zTXt', Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0, 0]), deflateSync(Buffer.from(text, 'latin1'))]));
}

export const b64 = (o: unknown) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64');

export const v2Card = {
  spec: 'chara_card_v2',
  spec_version: '2.0',
  data: {
    name: 'Seraphine',
    description: '{{char}} is a lighthouse keeper. 🌊',
    personality: 'wry, patient',
    scenario: 'A storm night.',
    first_mes: '*She looks up.* You made it.',
    mes_example: '<START>\n{{user}}: Hi\n{{char}}: Hello.',
    creator_notes: 'Be gentle.',
    system_prompt: '',
    post_history_instructions: '',
    alternate_greetings: ['Another greeting'],
    tags: ['Fantasy', 'fantasy', ' slow burn '],
    creator: 'tester',
    character_version: '1.2',
    extensions: { depth_prompt: { depth: 4, prompt: 'x' } },
    character_book: {
      name: 'Coast lore',
      entries: [
        { keys: ['lighthouse'], content: 'The lighthouse is 200 years old.', enabled: true, insertion_order: 5, comment: 'Lighthouse' },
        { keys: 'storm', content: 'Storms come at night.', constant: true, position: 'before_char' },
      ],
    },
  },
};

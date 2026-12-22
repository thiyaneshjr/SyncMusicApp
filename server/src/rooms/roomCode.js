// Generates 6-character room codes. Letters that look alike (0/O, 1/I/L) are left out,
// so a code read aloud over the phone or typed on a small keyboard is hard to get wrong.
import { randomInt } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6) {
  let code = '';
  for (let i = 0; i < length; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

export function normalizeRoomCode(input) {
  return String(input || '').trim().toUpperCase();
}

export function isValidRoomCode(code) {
  return new RegExp(`^[${ALPHABET}]{6}$`).test(code);
}
